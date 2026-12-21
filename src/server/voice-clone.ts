import { z } from "zod";
import type { CloneLang, Scenario } from "@/engine/schema";

/**
 * The bridge to the local voice-clone model (scripts/voice-clone/server.py, `npm run
 * voice-server`). It runs on the same machine as the dev server, so it's on by default in
 * development and off in production. VOICE_CLONE_URL=off turns it off during development too.
 *
 * The player's recording passes through in memory: nothing here stores or logs it.
 */

export const DEFAULT_CLONE_URL = "http://127.0.0.1:8765";
/** A 20 s recording is ~300 KB as Opus; well under this. */
export const MAX_RECORDING_BYTES = 5 * 1024 * 1024;
const SEED = 1234;

export function voiceCloneUrl(env: Record<string, string | undefined>): string | undefined {
  if (env.NODE_ENV === "production") return undefined;
  const set = env.VOICE_CLONE_URL?.trim();
  if (set === "off") return undefined;
  if (set !== undefined && set !== "") return set.replace(/\/+$/, "");
  return env.NODE_ENV === "development" ? DEFAULT_CLONE_URL : undefined;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Whether the model is loaded and answering. */
export async function voiceCloneReady(url: string | undefined, fetchImpl: Fetch): Promise<boolean> {
  if (url === undefined) return false;
  try {
    const res = await fetchImpl(`${url}/health`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return false;
    const body: unknown = await res.json();
    return z.object({ ready: z.literal(true) }).safeParse(body).success;
  } catch {
    return false;
  }
}

const FieldsSchema = z.strictObject({
  dojoId: z.string().min(1).max(64),
  scenarioId: z.string().min(1).max(64),
  messageId: z.string().min(1).max(64),
});

/**
 * The script the player read and the line to say, from the scenario data only, in `lang`
 * (Hindi for the live clone, English for pretrained clips).
 */
export function cloneJob(
  scenario: Scenario | undefined,
  messageId: string,
  lang: CloneLang = "hi",
): { script: string; text: string } | undefined {
  if (scenario?.voiceClone === undefined) return undefined;
  for (const node of Object.values(scenario.nodes)) {
    if (node.kind !== "thread") continue;
    const clone = node.messages.find((m) => m.id === messageId)?.voiceNote?.clone;
    if (clone !== undefined) return { script: scenario.voiceClone.script[lang], text: clone[lang] };
  }
  return undefined;
}

export type CloneResult =
  { ok: true; wav: ArrayBuffer } | { ok: false; status: number; error: string };

/**
 * One voice note in the player's voice. The form carries the recording (`audio`) and which
 * voice note it's for; the text always comes from the scenario, so the endpoint can't be
 * made to say anything else. With PRETRAINED_AUDIO on it takes no recordings at all.
 */
export async function handleVoiceClone(
  form: FormData,
  deps: {
    url: string | undefined;
    fetch: Fetch;
    getScenario: (dojoId: string, scenarioId: string) => Scenario | undefined;
    /** PRETRAINED_AUDIO is on: the voice notes are pre-made, so no recording is accepted. */
    pretrained?: boolean;
  },
): Promise<CloneResult> {
  if (deps.pretrained === true) {
    return { ok: false, status: 409, error: "recordings aren't accepted in this mode" };
  }
  if (deps.url === undefined) return { ok: false, status: 503, error: "voice cloning is off" };
  const fields = FieldsSchema.safeParse({
    dojoId: form.get("dojoId"),
    scenarioId: form.get("scenarioId"),
    messageId: form.get("messageId"),
  });
  if (!fields.success) return { ok: false, status: 400, error: "bad request" };
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0 || audio.size > MAX_RECORDING_BYTES) {
    return { ok: false, status: 400, error: "recording missing or too large" };
  }
  const { dojoId, scenarioId, messageId } = fields.data;
  const job = cloneJob(deps.getScenario(dojoId, scenarioId), messageId);
  if (job === undefined) return { ok: false, status: 404, error: "no such voice note" };

  const bytes = Buffer.from(await audio.arrayBuffer());
  let res: Response;
  try {
    res = await deps.fetch(`${deps.url}/clone`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        audio: bytes.toString("base64"),
        prompt_text: job.script,
        text: job.text,
        seed: SEED,
      }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    return { ok: false, status: 503, error: "voice clone server unreachable" };
  }
  if (!res.ok) {
    const status = res.status === 400 ? 422 : 502;
    const body: unknown = await res.json().catch(() => null);
    const parsed = z.object({ error: z.string() }).safeParse(body);
    return { ok: false, status, error: parsed.success ? parsed.data.error : "cloning failed" };
  }
  return { ok: true, wav: await res.arrayBuffer() };
}
