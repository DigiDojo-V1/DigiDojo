import { z } from "zod";
import { create } from "zustand";
import type { CloneLang, Message, Scenario } from "./schema";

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

/**
 * `live`: the player's recording is cloned on this computer, in Hindi. `pretrained`
 * (PRETRAINED_AUDIO=on, a demo mode): the recording stays in the browser and the voice notes
 * play English clips made ahead of time.
 */
export type VoiceCloneMode = "live" | "pretrained";

const StatusSchema = z.object({
  ready: z.boolean(),
  mode: z.enum(["live", "pretrained"]).catch("live"),
});
export type VoiceCloneStatus = z.output<typeof StatusSchema>;

/** The language the player reads and the voice notes speak in each mode. */
export function cloneLang(mode: VoiceCloneMode): CloneLang {
  return mode === "pretrained" ? "en" : "hi";
}

export async function voiceCloneStatus(): Promise<VoiceCloneStatus> {
  try {
    const res = await fetch("/api/voice-clone/status", { cache: "no-store" });
    const parsed = StatusSchema.safeParse(await res.json());
    return parsed.success ? parsed.data : { ready: false, mode: "live" };
  } catch {
    return { ready: false, mode: "live" };
  }
}

/** Pretrained mode holds "Copying your voice…" this long, give or take the jitter. */
export const PRETRAINED_WAIT_MS = 9000;
export const PRETRAINED_JITTER_MS = 1000;

export function pretrainedWaitMs(random: () => number = Math.random): number {
  return Math.round(PRETRAINED_WAIT_MS + (random() * 2 - 1) * PRETRAINED_JITTER_MS);
}

async function fetchPretrained(scenario: Scenario, messageId: string): Promise<string | null> {
  const query = new URLSearchParams({
    dojoId: scenario.dojoId,
    scenarioId: scenario.id,
    messageId,
  });
  try {
    const res = await fetch(`/api/voice-clone/pretrained?${query}`, { cache: "no-store" });
    return res.ok ? URL.createObjectURL(await res.blob()) : null;
  } catch {
    return null;
  }
}

/**
 * Pretrained mode: load the pre-made clips into the same store a live clone fills, while the
 * "Copying your voice…" screen shows for `waitMs`. Takes no recording: it never leaves the
 * browser. A clip that fails to load is marked failed, so that note plays the stock voice.
 */
export async function loadPretrainedVoiceNotes(
  key: string,
  scenario: Scenario,
  waitMs: number = pretrainedWaitMs(),
): Promise<void> {
  const ids = cloneLines(scenario).map((m) => m.id);
  const { begin, settle } = useClonedVoices.getState();
  begin(key, ids);
  await Promise.all([
    new Promise((resolve) => setTimeout(resolve, waitMs)),
    ...ids.map(async (id) => settle(key, id, await fetchPretrained(scenario, id))),
  ]);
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
