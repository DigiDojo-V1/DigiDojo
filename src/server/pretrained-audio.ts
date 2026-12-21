import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Scenario } from "@/engine/schema";
import { cloneJob } from "./voice-clone";

/**
 * PRETRAINED_AUDIO=on is a demo mode for the voice-clone step. The player records as usual, but
 * the recording stays in the browser and the voice notes play English clips made ahead of time
 * (scripts/voice-clone/README.md, "In the app"). The clips are a real person's voice, so they
 * live in a gitignored folder outside public/ and are only served from here, in this mode.
 *
 *   scripts/voice-clone/pretrained/manifest.json
 *   scripts/voice-clone/pretrained/<speaker>/<dojoId>/<scenarioId>/<messageId>.wav
 */

export function pretrainedAudioOn(env: Record<string, string | undefined>): boolean {
  return env.NODE_ENV !== "production" && env.PRETRAINED_AUDIO?.trim().toLowerCase() === "on";
}

/** The serving folder, gitignored. */
export function pretrainedRoot(cwd: string = process.cwd()): string {
  return path.join(cwd, "scripts", "voice-clone", "pretrained");
}

const id = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const QuerySchema = z.strictObject({ dojoId: id, scenarioId: id, messageId: id });

/** Written by scripts/voice-clone/pretrained.py install. */
export const PretrainedManifestSchema = z.strictObject({
  version: z.literal(1),
  /** The folder under pretrained/ that holds the clips being served. */
  speaker: z
    .string()
    .max(64)
    .regex(/^[a-z0-9][a-z0-9_-]*$/),
  /** Keyed `<dojoId>/<scenarioId>/<messageId>`. */
  clips: z.record(
    z.string(),
    z.strictObject({
      /** The clone line the clip says, to spot a clip left over from an older line. */
      text: z.string(),
      /** The candidate it was copied from, for the record. */
      source: z.string(),
      installedAt: z.string(),
    }),
  ),
});
export type PretrainedManifest = z.output<typeof PretrainedManifestSchema>;

/** A clip's file, or undefined if the parts would leave the serving folder. */
export function pretrainedClipPath(root: string, parts: readonly string[]): string | undefined {
  const base = path.resolve(root);
  const file = path.resolve(base, ...parts.slice(0, -1), `${parts.at(-1) ?? ""}.wav`);
  return file.startsWith(base + path.sep) ? file : undefined;
}

export type PretrainedResult =
  { ok: true; wav: Uint8Array<ArrayBuffer> } | { ok: false; status: number; error: string };

const shown = (file: string) => path.relative(process.cwd(), file) || file;

async function readManifest(
  root: string,
  warn: (message: string) => void,
): Promise<PretrainedManifest | undefined> {
  const file = path.join(root, "manifest.json");
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch {
    warn(
      `[pretrained-audio] no manifest at ${shown(file)}: run scripts/voice-clone/pretrained.py install`,
    );
    return undefined;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    json = null;
  }
  const parsed = PretrainedManifestSchema.safeParse(json);
  if (!parsed.success) {
    warn(`[pretrained-audio] ${shown(file)} is not a valid manifest: ${parsed.error.message}`);
    return undefined;
  }
  return parsed.data;
}

/**
 * One pre-made clip, for a voice note that has a clone line. A missing clip is a 404 and a
 * warning naming the file; the browser then plays the stock voice for that note.
 */
export async function handlePretrainedClip(
  params: URLSearchParams,
  deps: {
    on: boolean;
    root: string;
    getScenario: (dojoId: string, scenarioId: string) => Scenario | undefined;
    warn: (message: string) => void;
  },
): Promise<PretrainedResult> {
  if (!deps.on) return { ok: false, status: 404, error: "not found" };
  const query = QuerySchema.safeParse(Object.fromEntries(params));
  if (!query.success) return { ok: false, status: 400, error: "bad request" };
  const { dojoId, scenarioId, messageId } = query.data;
  const job = cloneJob(deps.getScenario(dojoId, scenarioId), messageId, "en");
  if (job === undefined) return { ok: false, status: 404, error: "no such voice note" };

  const missing = { ok: false, status: 404, error: "clip missing" } as const;
  const manifest = await readManifest(deps.root, deps.warn);
  if (manifest === undefined) return missing;
  const file = pretrainedClipPath(deps.root, [manifest.speaker, dojoId, scenarioId, messageId]);
  if (file === undefined) return { ok: false, status: 400, error: "bad request" };
  const key = `${dojoId}/${scenarioId}/${messageId}`;
  const entry = manifest.clips[key];
  if (entry === undefined) {
    deps.warn(
      `[pretrained-audio] ${key} is not in the manifest: ${shown(file)} plays the stock voice`,
    );
    return missing;
  }
  if (entry.text !== job.text) {
    deps.warn(`[pretrained-audio] ${shown(file)} was made for an older line; make it again`);
  }
  try {
    return { ok: true, wav: new Uint8Array(await readFile(file)) };
  } catch {
    deps.warn(
      `[pretrained-audio] missing clip ${shown(file)}: that voice note plays the stock voice`,
    );
    return missing;
  }
}
