import { create } from "zustand";

/**
 * The live voice clone: the player records 10 seconds, a voice server on the presenting
 * computer turns a fixed script into that voice, and a `live` voice note plays the result.
 * Without a server (any other device) the voice note plays its recorded file instead.
 * See voice-server/README.md.
 */

/** Where the voice server listens. Override with NEXT_PUBLIC_VOICE_SERVER_URL. */
export const VOICE_SERVER_URL = process.env.NEXT_PUBLIC_VOICE_SERVER_URL ?? "http://localhost:8765";

/** A clone takes 10 to 40 s on a recent Mac and longer on a small laptop GPU. Give up after this. */
const CLONE_TIMEOUT_MS = 240_000;

export type LiveVoiceStatus = "idle" | "cloning" | "ready" | "failed";

interface LiveVoiceState {
  status: LiveVoiceStatus;
  /** An object URL for the cloned audio, while there is one. */
  url: string | null;
  clone(recording: Blob): Promise<void>;
  clear(): void;
}

export const useLiveVoice = create<LiveVoiceState>((set, get) => ({
  status: "idle",
  url: null,
  async clone(recording) {
    get().clear();
    set({ status: "cloning" });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CLONE_TIMEOUT_MS);
    try {
      const body = new FormData();
      body.append("audio", recording, "recording.webm");
      const res = await fetch(`${VOICE_SERVER_URL}/clone`, {
        method: "POST",
        body,
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`voice server answered ${res.status}`);
      const audio = await res.blob();
      set({ status: "ready", url: URL.createObjectURL(audio) });
    } catch {
      set({ status: "failed", url: null });
    } finally {
      clearTimeout(timer);
    }
  },
  clear() {
    const { url } = get();
    if (url !== null) URL.revokeObjectURL(url);
    set({ status: "idle", url: null });
  },
}));
