import { z } from "zod";
import type { ElevenLabsToken, LiveSessionHandlers, ToolCall, VoiceSession } from "./session";

/**
 * One ElevenLabs Agents conversation over a WebSocket, opened from the browser with a signed URL
 * from `/api/call/token`. The agent (prompt, voice, tools) was set up on the server, so the
 * browser can't change what the caller says. Audio in is 16 kHz PCM, audio out 24 kHz PCM:
 * the same as Gemini, so the mic and player in `audio.ts` work unchanged.
 */

/** What one server message asks the session to do. */
export type ElevenLabsAction =
  | { kind: "ready" }
  | { kind: "audio"; base64: string; eventId: number | undefined }
  | { kind: "interrupted"; eventId: number | undefined }
  | { kind: "caller-text"; text: string }
  | { kind: "player-text"; text: string }
  | { kind: "tool-call"; call: ToolCall; expectsResponse: boolean }
  | { kind: "pong"; eventId: number }
  | { kind: "error"; message: string };

const Envelope = z.looseObject({ type: z.string() });
const eventId = z.number().int().optional();

const Events = {
  conversation_initiation_metadata: z.looseObject({}),
  audio: z.looseObject({
    audio_event: z.looseObject({ audio_base_64: z.string(), event_id: eventId }),
  }),
  interruption: z.looseObject({
    interruption_event: z.looseObject({ event_id: eventId }).optional(),
  }),
  agent_response: z.looseObject({
    agent_response_event: z.looseObject({ agent_response: z.string() }),
  }),
  user_transcript: z.looseObject({
    user_transcription_event: z.looseObject({ user_transcript: z.string() }),
  }),
  client_tool_call: z.looseObject({
    client_tool_call: z.looseObject({
      tool_name: z.string(),
      tool_call_id: z.string(),
      parameters: z.record(z.string(), z.unknown()).optional(),
      expects_response: z.boolean().optional(),
    }),
  }),
  ping: z.looseObject({ ping_event: z.looseObject({ event_id: z.number().int() }) }),
  client_error: z.looseObject({
    error_event: z.looseObject({ message: z.string().optional() }).optional(),
  }),
};

/** Turns one server message into actions. Unknown or malformed messages give none. */
export function elevenLabsActions(raw: unknown): ElevenLabsAction[] {
  const envelope = Envelope.safeParse(raw);
  if (!envelope.success) return [];
  const data = envelope.data;
  switch (data.type) {
    case "conversation_initiation_metadata":
      return Events.conversation_initiation_metadata.safeParse(data).success
        ? [{ kind: "ready" }]
        : [];
    case "audio": {
      const e = Events.audio.safeParse(data);
      if (!e.success) return [];
      const { audio_base_64, event_id } = e.data.audio_event;
      return audio_base_64 === ""
        ? []
        : [{ kind: "audio", base64: audio_base_64, eventId: event_id }];
    }
    case "interruption": {
      const e = Events.interruption.safeParse(data);
      return e.success
        ? [{ kind: "interrupted", eventId: e.data.interruption_event?.event_id }]
        : [];
    }
    case "agent_response": {
      const e = Events.agent_response.safeParse(data);
      const text = e.success ? e.data.agent_response_event.agent_response.trim() : "";
      return text === "" ? [] : [{ kind: "caller-text", text }];
    }
    case "user_transcript": {
      const e = Events.user_transcript.safeParse(data);
      const text = e.success ? e.data.user_transcription_event.user_transcript.trim() : "";
      return text === "" ? [] : [{ kind: "player-text", text }];
    }
    case "client_tool_call": {
      const e = Events.client_tool_call.safeParse(data);
      if (!e.success) return [];
      const c = e.data.client_tool_call;
      return [
        {
          kind: "tool-call",
          call: { id: c.tool_call_id, name: c.tool_name, args: c.parameters ?? {} },
          expectsResponse: c.expects_response === true,
        },
      ];
    }
    case "ping": {
      const e = Events.ping.safeParse(data);
      return e.success ? [{ kind: "pong", eventId: e.data.ping_event.event_id }] : [];
    }
    case "client_error": {
      const e = Events.client_error.safeParse(data);
      return [{ kind: "error", message: (e.success && e.data.error_event?.message) || "error" }];
    }
    default:
      return [];
  }
}

export class ElevenLabsSession implements VoiceSession {
  private socket: WebSocket | null = null;
  private closed = false;
  /** Audio from a reply the player talked over can still arrive: drop it. */
  private interruptedAt = -1;
  /** Tool calls the agent waits on, answered with a `client_tool_result`. */
  private awaiting = new Set<string>();
  /** Our own text cues, so an echo of one is never shown as something the player said. */
  private sentTexts = new Set<string>();

  constructor(
    private readonly token: ElevenLabsToken,
    private readonly handlers: LiveSessionHandlers,
  ) {}

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(this.token.signedUrl);
      this.socket = socket;
      let opened = false;
      socket.onopen = () => {
        opened = true;
        if (this.closed) {
          socket.close();
        } else {
          // The agent's config is fixed on the server: nothing to override.
          this.send({ type: "conversation_initiation_client_data" });
        }
        resolve();
      };
      socket.onmessage = (event: MessageEvent) => {
        if (typeof event.data !== "string") return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(event.data);
        } catch {
          return;
        }
        for (const action of elevenLabsActions(parsed)) this.apply(action);
      };
      socket.onerror = () => {
        if (!opened) reject(new Error("connection error"));
        else this.finish("connection error");
      };
      socket.onclose = (event) => {
        if (!opened) reject(new Error(`closed (${event.code})`));
        this.finish(event.reason || `closed (${event.code})`);
      };
    });
  }

  private apply(action: ElevenLabsAction) {
    if (this.closed) return;
    const h = this.handlers;
    switch (action.kind) {
      case "ready":
        h.onReady();
        break;
      case "audio":
        if (action.eventId !== undefined && action.eventId <= this.interruptedAt) return;
        h.onAudio(action.base64);
        break;
      case "interrupted":
        if (action.eventId !== undefined) this.interruptedAt = action.eventId;
        h.onInterrupted();
        break;
      case "caller-text":
        // ElevenLabs sends each caller turn whole.
        h.onCallerText(action.text);
        h.onTurnComplete();
        break;
      case "player-text":
        if (this.sentTexts.delete(action.text)) return;
        // Each utterance arrives whole: a leading space keeps two in a row from running together.
        h.onPlayerText(` ${action.text}`);
        break;
      case "tool-call":
        if (action.expectsResponse) this.awaiting.add(action.call.id);
        h.onToolCall(action.call);
        break;
      case "pong":
        this.send({ type: "pong", event_id: action.eventId });
        break;
      case "error":
        console.warn(`ElevenLabs: ${action.message.slice(0, 200)}`);
        break;
    }
  }

  private send(message: Record<string, unknown>) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private finish(reason: string) {
    if (this.closed) return;
    this.closed = true;
    this.handlers.onClose(reason);
  }

  sendAudio(base64: string): void {
    if (this.closed) return;
    this.send({ user_audio_chunk: base64 });
  }

  sendText(text: string): void {
    if (this.closed) return;
    this.sentTexts.add(text.trim());
    this.send({ type: "user_message", text });
  }

  /**
   * Answer a tool call. Tools don't block the agent, so the answer goes in as context; a
   * non-silent one (a payment's result) goes in as a message, so the caller reacts to it.
   */
  respond(call: ToolCall, response: Record<string, unknown>, silent: boolean): void {
    if (this.closed) return;
    const result = JSON.stringify(response);
    if (this.awaiting.delete(call.id)) {
      this.send({ type: "client_tool_result", tool_call_id: call.id, result, is_error: false });
    }
    const note = `(${call.name} ${JSON.stringify(call.args)}: ${result})`;
    if (silent) {
      this.send({ type: "contextual_update", text: note });
    } else {
      this.sendText(note);
    }
  }

  close(): void {
    this.closed = true;
    this.socket?.close();
  }
}
