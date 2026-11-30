import { z } from "zod";
import type { LiveConfig } from "@/server/call-api";

/**
 * One live voice call as the browser sees it, whichever provider runs it. `/api/call/token`
 * says which one; `useLiveCall` only talks to this interface.
 */

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LiveSessionHandlers {
  /** Setup finished: safe to send audio. */
  onReady(): void;
  /** Base64 16-bit PCM at 24 kHz. */
  onAudio(base64: string): void;
  /** The player talked over the caller: stop playback. */
  onInterrupted(): void;
  onCallerText(text: string): void;
  onPlayerText(text: string): void;
  /** The caller finished a turn. */
  onTurnComplete(): void;
  onToolCall(call: ToolCall): void;
  onClose(reason: string): void;
}

export interface VoiceSession {
  connect(): Promise<void>;
  /** Base64 16-bit PCM at 16 kHz from the mic. */
  sendAudio(base64: string): void;
  sendText(text: string): void;
  /** Answer a tool call. `silent` adds it to the context without making the caller speak. */
  respond(call: ToolCall, response: Record<string, unknown>, silent: boolean): void;
  close(): void;
}

export const GeminiTokenSchema = z.object({
  provider: z.literal("gemini"),
  token: z.string().min(1),
  model: z.string().min(1),
  config: z.custom<LiveConfig>((v) => typeof v === "object" && v !== null),
});
export type GeminiToken = z.infer<typeof GeminiTokenSchema>;

export const ElevenLabsTokenSchema = z.object({
  provider: z.literal("elevenlabs"),
  /** A short-lived WebSocket URL for one conversation with the call's agent. */
  signedUrl: z.string().startsWith("wss://"),
});
export type ElevenLabsToken = z.infer<typeof ElevenLabsTokenSchema>;

/** What `/api/call/token` answers. */
export const TokenResponseSchema = z.discriminatedUnion("provider", [
  GeminiTokenSchema,
  ElevenLabsTokenSchema,
]);
export type TokenResponse = z.infer<typeof TokenResponseSchema>;
