import { afterEach, describe, expect, it, vi } from "vitest";
import { ElevenLabsSession, elevenLabsActions } from "@/lib/voice/elevenlabs-session";
import type { LiveSessionHandlers } from "@/lib/voice/session";

describe("ElevenLabs server events", () => {
  it("maps each event the call uses", () => {
    expect(
      elevenLabsActions({
        type: "conversation_initiation_metadata",
        conversation_initiation_metadata_event: { conversation_id: "c" },
      }),
    ).toEqual([{ kind: "ready" }]);
    expect(
      elevenLabsActions({ type: "audio", audio_event: { audio_base_64: "AAA=", event_id: 3 } }),
    ).toEqual([{ kind: "audio", base64: "AAA=", eventId: 3 }]);
    expect(
      elevenLabsActions({ type: "interruption", interruption_event: { event_id: 4 } }),
    ).toEqual([{ kind: "interrupted", eventId: 4 }]);
    expect(
      elevenLabsActions({
        type: "agent_response",
        agent_response_event: { agent_response: " Hello, sir. " },
      }),
    ).toEqual([{ kind: "caller-text", text: "Hello, sir." }]);
    expect(
      elevenLabsActions({
        type: "user_transcript",
        user_transcription_event: { user_transcript: "Who is this?" },
      }),
    ).toEqual([{ kind: "player-text", text: "Who is this?" }]);
    expect(
      elevenLabsActions({
        type: "client_tool_call",
        client_tool_call: {
          tool_name: "trigger_event",
          tool_call_id: "t1",
          parameters: { event: "otp-sms" },
          expects_response: false,
        },
      }),
    ).toEqual([
      {
        kind: "tool-call",
        call: { id: "t1", name: "trigger_event", args: { event: "otp-sms" } },
        expectsResponse: false,
      },
    ]);
    expect(elevenLabsActions({ type: "ping", ping_event: { event_id: 9, ping_ms: 40 } })).toEqual([
      { kind: "pong", eventId: 9 },
    ]);
  });

  it("ignores unknown, empty and malformed messages", () => {
    expect(elevenLabsActions(null)).toEqual([]);
    expect(elevenLabsActions({ type: "vad_score", vad_score_event: { vad_score: 0.2 } })).toEqual(
      [],
    );
    expect(elevenLabsActions({ type: "audio" })).toEqual([]);
    expect(
      elevenLabsActions({
        type: "user_transcript",
        user_transcription_event: { user_transcript: " " },
      }),
    ).toEqual([]);
  });
});

class FakeSocket {
  static OPEN = 1;
  static last: FakeSocket | null = null;
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.last = this;
  }
  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close() {
    this.onclose?.({ code: 1000, reason: "" });
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

function handlers() {
  const log: string[] = [];
  const h: LiveSessionHandlers = {
    onReady: () => log.push("ready"),
    onAudio: (b) => log.push(`audio ${b}`),
    onInterrupted: () => log.push("interrupted"),
    onCallerText: (t) => log.push(`caller ${t}`),
    onPlayerText: (t) => log.push(`player ${t}`),
    onTurnComplete: () => log.push("turn"),
    onToolCall: (c) => log.push(`tool ${c.name}`),
    onClose: (r) => log.push(`close ${r}`),
  };
  return { log, h };
}

async function connected() {
  vi.stubGlobal("WebSocket", FakeSocket);
  const { log, h } = handlers();
  const session = new ElevenLabsSession(
    { provider: "elevenlabs", signedUrl: "wss://example.test/c" },
    h,
  );
  const connecting = session.connect();
  const socket = FakeSocket.last!;
  socket.open();
  await connecting;
  return { session, socket, log };
}

afterEach(() => vi.unstubAllGlobals());

describe("ElevenLabs session", () => {
  it("starts the conversation, answers pings and sends the mic as audio chunks", async () => {
    const { session, socket, log } = await connected();
    expect(socket.url).toBe("wss://example.test/c");
    expect(socket.sent[0]).toEqual({ type: "conversation_initiation_client_data" });
    socket.receive({
      type: "conversation_initiation_metadata",
      conversation_initiation_metadata_event: {},
    });
    socket.receive({ type: "ping", ping_event: { event_id: 5 } });
    session.sendAudio("UENN");
    expect(socket.sent).toContainEqual({ type: "pong", event_id: 5 });
    expect(socket.sent).toContainEqual({ user_audio_chunk: "UENN" });
    expect(log).toEqual(["ready"]);
  });

  it("drops audio from a reply the player talked over", async () => {
    const { socket, log } = await connected();
    socket.receive({ type: "audio", audio_event: { audio_base_64: "A", event_id: 1 } });
    socket.receive({ type: "interruption", interruption_event: { event_id: 2 } });
    socket.receive({ type: "audio", audio_event: { audio_base_64: "B", event_id: 2 } });
    socket.receive({ type: "audio", audio_event: { audio_base_64: "C", event_id: 3 } });
    expect(log).toEqual(["audio A", "interrupted", "audio C"]);
  });

  it("closes each caller turn, spaces player turns, and never shows its own cues as the player", async () => {
    const { session, socket, log } = await connected();
    session.sendText("(The phone rang.)");
    socket.receive({
      type: "user_transcript",
      user_transcription_event: { user_transcript: "(The phone rang.)" },
    });
    socket.receive({ type: "agent_response", agent_response_event: { agent_response: "Hello." } });
    socket.receive({
      type: "user_transcript",
      user_transcription_event: { user_transcript: "Hi." },
    });
    expect(socket.sent).toContainEqual({ type: "user_message", text: "(The phone rang.)" });
    expect(log).toEqual(["caller Hello.", "turn", "player  Hi."]);
  });

  it("answers tools as context, and a payment's result as a message the caller reacts to", async () => {
    const { session, socket } = await connected();
    const sms = { id: "t1", name: "trigger_event", args: { event: "otp-sms" } };
    session.respond(sms, { status: "delivered" }, true);
    const pay = { id: "t2", name: "trigger_event", args: { event: "kyc-fee" } };
    socket.receive({
      type: "client_tool_call",
      client_tool_call: {
        tool_name: "trigger_event",
        tool_call_id: "t2",
        parameters: {},
        expects_response: true,
      },
    });
    session.respond(pay, { result: "The person declined the request." }, false);
    const types = socket.sent.map((m) => m.type);
    expect(types).toContain("contextual_update");
    expect(socket.sent).toContainEqual(
      expect.objectContaining({ type: "client_tool_result", tool_call_id: "t2", is_error: false }),
    );
    const message = socket.sent.find((m) => m.type === "user_message");
    expect(String(message?.text)).toContain("declined");
  });

  it("reports the line closing once", async () => {
    const { socket, log } = await connected();
    socket.onclose?.({ code: 1006, reason: "" });
    socket.onclose?.({ code: 1006, reason: "" });
    expect(log).toEqual(["close closed (1006)"]);
  });
});
