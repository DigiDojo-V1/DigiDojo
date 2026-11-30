import { create } from "zustand";
import type { Message, Scenario } from "./schema";

/**
 * The player's cloned voice notes, in memory only: never persisted, and the object URLs are
 * revoked when the player leaves the scenario. The recording itself is dropped once every
 * clip is made.
 */

export type ClipStatus = "pending" | "ready" | "failed";

interface Clip {
  status: ClipStatus;
  url?: string;
}

interface ClonedVoiceState {
  /** The scenario the clips belong to. */
  scenarioKey: string | null;
  clips: Record<string, Clip>;
  begin: (key: string, messageIds: readonly string[]) => void;
  settle: (key: string, messageId: string, url: string | null) => void;
  /** Drop every clip and free its audio. */
  clear: () => void;
}

function revokeAll(clips: Record<string, Clip>) {
  for (const clip of Object.values(clips)) {
    if (clip.url !== undefined) URL.revokeObjectURL(clip.url);
  }
}

export const useClonedVoices = create<ClonedVoiceState>()((set, get) => ({
  scenarioKey: null,
  clips: {},
  begin: (key, messageIds) => {
    revokeAll(get().clips);
    set({
      scenarioKey: key,
      clips: Object.fromEntries(messageIds.map((id) => [id, { status: "pending" as const }])),
    });
  },
  settle: (key, messageId, url) => {
    if (get().scenarioKey !== key) {
      // The player left while it was being made.
      if (url !== null) URL.revokeObjectURL(url);
      return;
    }
    set((s) => ({
      clips: {
        ...s.clips,
        [messageId]: url === null ? { status: "failed" } : { status: "ready", url },
      },
    }));
  },
  clear: () => {
    revokeAll(get().clips);
    set({ scenarioKey: null, clips: {} });
  },
}));

/** The voice notes the player's voice will say, in story order. */
export function cloneLines(scenario: Scenario): Message[] {
  return Object.values(scenario.nodes).flatMap((node) =>
    node.kind === "thread" ? node.messages.filter((m) => m.voiceNote?.clone !== undefined) : [],
  );
}

/** Whether this scenario already has the player's voice from an earlier run (a replay). */
export function hasClonedVoice(key: string): boolean {
  const { scenarioKey, clips } = useClonedVoices.getState();
  return scenarioKey === key && Object.values(clips).some((c) => c.status !== "failed");
}

/** The cloned clip for a voice note, if it's ready. */
export function clonedClipUrl(
  state: Pick<ClonedVoiceState, "scenarioKey" | "clips">,
  key: string,
  messageId: string,
): string | undefined {
  return state.scenarioKey === key ? state.clips[messageId]?.url : undefined;
}

/** Whether a voice note is still being made, so the chat waits for it. */
export function clonePending(
  state: Pick<ClonedVoiceState, "scenarioKey" | "clips">,
  key: string,
  messageId: string,
): boolean {
  return state.scenarioKey === key && state.clips[messageId]?.status === "pending";
}

export async function voiceCloneAvailable(): Promise<boolean> {
  try {
    const res = await fetch("/api/voice-clone/status", { cache: "no-store" });
    const body: unknown = await res.json();
    return typeof body === "object" && body !== null && "ready" in body && body.ready === true;
  } catch {
    return false;
  }
}

async function cloneOne(scenario: Scenario, messageId: string, audio: Blob): Promise<string> {
  const form = new FormData();
  form.set("dojoId", scenario.dojoId);
  form.set("scenarioId", scenario.id);
  form.set("messageId", messageId);
  form.set("audio", audio);
  const res = await fetch("/api/voice-clone", { method: "POST", body: form });
  if (!res.ok) throw new Error(`voice clone failed: ${res.status}`);
  return URL.createObjectURL(await res.blob());
}

/**
 * Make every voice note in the player's voice, one at a time (the model does one at once).
 * Resolves when the first is ready, so the chat can start; the rest finish in the background
 * and the chat waits for any still pending. Rejects only if the first one fails.
 */
export async function cloneVoiceNotes(key: string, scenario: Scenario, audio: Blob): Promise<void> {
  const ids = cloneLines(scenario).map((m) => m.id);
  const { begin, settle } = useClonedVoices.getState();
  begin(key, ids);
  const [first, ...rest] = ids;
  if (first === undefined) return;
  try {
    settle(key, first, await cloneOne(scenario, first, audio));
  } catch (err) {
    useClonedVoices.getState().clear();
    throw err;
  }
  void (async () => {
    for (const id of rest) {
      if (useClonedVoices.getState().scenarioKey !== key) return;
      settle(key, id, await cloneOne(scenario, id, audio).catch(() => null));
    }
  })();
}
