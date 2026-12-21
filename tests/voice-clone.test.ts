import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trustMeBro } from "@/dojos/trust-me-bro";
import { ScenarioSchema, type Scenario, type ScenarioInput } from "@/engine/schema";
import { useRunStore } from "@/engine/store";
import {
  clonedClipUrl,
  cloneLang,
  cloneLines,
  clonePending,
  hasClonedVoice,
  loadPretrainedVoiceNotes,
  PRETRAINED_JITTER_MS,
  PRETRAINED_WAIT_MS,
  pretrainedWaitMs,
  useClonedVoices,
  voiceCloneStatus,
} from "@/engine/voice-clone";
import {
  handlePretrainedClip,
  pretrainedAudioOn,
  pretrainedClipPath,
  type PretrainedManifest,
} from "@/server/pretrained-audio";
import { cloneJob, handleVoiceClone, voiceCloneReady, voiceCloneUrl } from "@/server/voice-clone";
import { validScenarioInput } from "./fixtures";

const SCRIPT = {
  hi: "हाय, कैसे हो? आज कॉलेज में बहुत लंबा दिन था, और कैंटीन में इतनी भीड़ थी कि खाना भी ठंडा मिला।",
  en: "Hey, how are you? Today was such a long day at college, and the canteen was packed.",
};
const LINE = { hi: "भाई, जल्दी भेज दे।", en: "Bhai, just send it fast." };

function errorsFor(s: unknown): string[] {
  const result = ScenarioSchema.safeParse(s);
  return result.success ? [] : result.error.issues.map((i) => i.message);
}

function withClone(
  s: ScenarioInput,
  { line = LINE, script = SCRIPT }: { line?: unknown; script?: unknown } = {},
): ScenarioInput {
  const nodes = structuredClone(s.nodes);
  const first = Object.values(nodes).find((n) => n.kind === "thread");
  if (first?.kind !== "thread") throw new Error("fixture has no thread");
  if (line !== null) {
    first.messages[0]!.voiceNote = { durationSec: 5, clone: line } as { durationSec: number };
  }
  return { ...s, nodes, ...(script !== null ? { voiceClone: { script } } : {}) } as ScenarioInput;
}

const bhaiUrgent = (): Scenario => trustMeBro.scenarios.find((s) => s.id === "bhai-urgent")!;

describe("voiceClone in the schema", () => {
  it("accepts a script with at least one clone line", () => {
    expect(errorsFor(withClone(validScenarioInput()))).toEqual([]);
  });

  it("rejects a script with no clone line, and a clone line with no script", () => {
    expect(errorsFor(withClone(validScenarioInput(), { line: null }))).toEqual([
      "voiceClone needs at least one voice note with a clone line",
    ]);
    expect(errorsFor(withClone(validScenarioInput(), { script: null }))[0]).toMatch(
      /has a clone line but the scenario has no voiceClone/,
    );
  });

  it("needs a primer, since the record step opens from its Start button", () => {
    const { primer: _primer, ...noPrimer } = withClone(validScenarioInput());
    expect(errorsFor(noPrimer)).toContain(
      "voiceClone needs a primer: the record step opens from its Start button",
    );
  });

  it("needs every line in Hindi and English, numbers in words, each in its own script", () => {
    const v = validScenarioInput();
    expect(errorsFor(withClone(v, { line: "भाई, जल्दी भेज दे।" }))).not.toEqual([]); // the old shape
    expect(errorsFor(withClone(v, { line: { hi: LINE.hi } }))).not.toEqual([]);
    expect(errorsFor(withClone(v, { script: { hi: SCRIPT.hi } }))).not.toEqual([]);
    expect(errorsFor(withClone(v, { line: { ...LINE, en: "Send ₹5,000 fast." } }))).toContain(
      "write numbers in words",
    );
    expect(errorsFor(withClone(v, { line: { ...LINE, hi: "भाई, UPI पे भेज।" } }))).toContain(
      "hi: no Latin letters, so the model reads it as Hindi",
    );
    expect(errorsFor(withClone(v, { line: { ...LINE, en: LINE.hi } }))).toContain(
      "en: write it in Latin script",
    );
    expect(errorsFor(withClone(v, { script: { ...SCRIPT, en: "Hi there." } }))[0]).toMatch(
      />=40 characters/,
    );
  });

  it("is set on Bhai, urgent: Hindi and English scripts, both voice notes in both", () => {
    const s = bhaiUrgent();
    expect(s.voiceClone?.script.hi).toMatch(/[ऀ-ॿ]/);
    expect(s.voiceClone?.script.en).toMatch(/^[^ऀ-ॿ]+$/);
    expect(cloneLines(s).map((m) => m.id)).toEqual(["ask-voice", "ct-voice"]);
    for (const m of cloneLines(s)) {
      // Numbers in words; no Latin letters in Hindi, so the model reads it as Hindi.
      expect(m.voiceNote?.clone?.hi, m.id).not.toMatch(/[0-9A-Za-z₹]/);
      expect(m.voiceNote?.clone?.en, m.id).not.toMatch(/[0-9₹ऀ-ॿ]/);
    }
    expect(cloneLines(s)[0]!.voiceNote?.clone?.en).toContain("five thousand rupee");
  });
});

describe("the clone bridge (server side)", () => {
  it("is on by default in development only, and VOICE_CLONE_URL=off turns it off", () => {
    expect(voiceCloneUrl({ NODE_ENV: "development" })).toBe("http://127.0.0.1:8765");
    expect(voiceCloneUrl({ NODE_ENV: "production" })).toBeUndefined();
    expect(
      voiceCloneUrl({ NODE_ENV: "production", VOICE_CLONE_URL: "http://127.0.0.1:9000" }),
    ).toBeUndefined();
    expect(voiceCloneUrl({ NODE_ENV: "development", VOICE_CLONE_URL: "off" })).toBeUndefined();
    expect(voiceCloneUrl({ VOICE_CLONE_URL: "http://127.0.0.1:9000/" })).toBe(
      "http://127.0.0.1:9000",
    );
  });

  it("reports ready only when the model says so", async () => {
    const ok = vi.fn(async () => Response.json({ ready: true }));
    const loading = vi.fn(async () => Response.json({ ready: false }));
    const down = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    expect(await voiceCloneReady("http://x", ok)).toBe(true);
    expect(await voiceCloneReady("http://x", loading)).toBe(false);
    expect(await voiceCloneReady("http://x", down)).toBe(false);
    expect(await voiceCloneReady(undefined, ok)).toBe(false);
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it("takes the text from the scenario, never from the request: Hindi live, English pretrained", () => {
    const s = bhaiUrgent();
    expect(cloneJob(s, "ask-voice")).toEqual({
      script: s.voiceClone!.script.hi,
      text: cloneLines(s)[0]!.voiceNote!.clone!.hi,
    });
    expect(cloneJob(s, "ask-voice", "en")).toEqual({
      script: s.voiceClone!.script.en,
      text: cloneLines(s)[0]!.voiceNote!.clone!.en,
    });
    expect(cloneLang("live")).toBe("hi");
    expect(cloneLang("pretrained")).toBe("en");
    expect(cloneJob(s, "nn-hi")).toBeUndefined(); // a text message, not a voice note
    expect(cloneJob(undefined, "ask-voice")).toBeUndefined();
  });

  function form(fields: Record<string, string | Blob>): FormData {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  }
  const recording = new Blob([new Uint8Array(1000)], { type: "audio/webm" });
  const getScenario = (dojoId: string, scenarioId: string) =>
    dojoId === "trust-me-bro" && scenarioId === "bhai-urgent" ? bhaiUrgent() : undefined;

  it("forwards the recording with the scenario's script and line, and returns the WAV", async () => {
    const fetch = vi.fn(
      async (_url: string, _init?: RequestInit) => new Response(new Uint8Array([1, 2, 3])),
    );
    const result = await handleVoiceClone(
      form({
        dojoId: "trust-me-bro",
        scenarioId: "bhai-urgent",
        messageId: "ct-voice",
        audio: recording,
      }),
      { url: "http://clone", fetch, getScenario },
    );
    expect(result.ok).toBe(true);
    expect(fetch.mock.calls[0]![0]).toBe("http://clone/clone");
    const sent = JSON.parse(String(fetch.mock.calls[0]![1]!.body)) as Record<string, unknown>;
    expect(sent.text).toBe(cloneJob(bhaiUrgent(), "ct-voice")!.text);
    expect(sent.prompt_text).toBe(bhaiUrgent().voiceClone!.script.hi);
    expect(Buffer.from(String(sent.audio), "base64").length).toBe(1000);
  });

  it("refuses unknown voice notes, missing audio, and runs with cloning off", async () => {
    const fetch = vi.fn(async () => new Response("x"));
    const deps = { url: "http://clone", fetch, getScenario };
    const base = { dojoId: "trust-me-bro", scenarioId: "bhai-urgent" };
    const bad = await handleVoiceClone(
      form({ ...base, messageId: "nn-hi", audio: recording }),
      deps,
    );
    expect(bad).toMatchObject({ ok: false, status: 404 });
    const noAudio = await handleVoiceClone(form({ ...base, messageId: "ask-voice" }), deps);
    expect(noAudio).toMatchObject({ ok: false, status: 400 });
    const off = await handleVoiceClone(
      form({ ...base, messageId: "ask-voice", audio: recording }),
      {
        ...deps,
        url: undefined,
      },
    );
    expect(off).toMatchObject({ ok: false, status: 503 });
    const pretrained = await handleVoiceClone(
      form({ ...base, messageId: "ask-voice", audio: recording }),
      { ...deps, pretrained: true },
    );
    expect(pretrained).toMatchObject({ ok: false, status: 409 });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("cloned clips in the browser", () => {
  beforeEach(() => {
    vi.stubGlobal("URL", Object.assign(URL, { revokeObjectURL: vi.fn() }));
    useClonedVoices.getState().clear();
  });

  it("belong to one scenario and are dropped on clear", () => {
    const store = useClonedVoices.getState();
    store.begin("trust-me-bro/bhai-urgent", ["ask-voice", "ct-voice"]);
    store.settle("trust-me-bro/bhai-urgent", "ask-voice", "blob:a");
    const s = useClonedVoices.getState();
    expect(clonedClipUrl(s, "trust-me-bro/bhai-urgent", "ask-voice")).toBe("blob:a");
    expect(clonedClipUrl(s, "trust-me-bro/other", "ask-voice")).toBeUndefined();
    expect(clonePending(s, "trust-me-bro/bhai-urgent", "ct-voice")).toBe(true);
    expect(hasClonedVoice("trust-me-bro/bhai-urgent")).toBe(true);
    useClonedVoices.getState().clear();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:a");
    expect(hasClonedVoice("trust-me-bro/bhai-urgent")).toBe(false);
  });

  it("frees a clip that arrives after the player left", () => {
    useClonedVoices.getState().begin("trust-me-bro/bhai-urgent", ["ask-voice"]);
    useClonedVoices.getState().clear();
    useClonedVoices.getState().settle("trust-me-bro/bhai-urgent", "ask-voice", "blob:late");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:late");
    expect(useClonedVoices.getState().clips).toEqual({});
  });
});

describe("the voice record step in a run", () => {
  it("opens from the primer and goes back to it", () => {
    const run = useRunStore.getState();
    run.start("trust-me-bro/bhai-urgent", bhaiUrgent());
    expect(useRunStore.getState().phase).toBe("primer");
    useRunStore.getState().openVoiceSetup();
    expect(useRunStore.getState().phase).toBe("voice");
    useRunStore.getState().backToPrimer();
    expect(useRunStore.getState().phase).toBe("primer");
    useRunStore.getState().openVoiceSetup();
    useRunStore.getState().beginSimulation();
    expect(useRunStore.getState().phase).toBe("playing");
    useRunStore.getState().openVoiceSetup(); // only from the primer
    expect(useRunStore.getState().phase).toBe("playing");
  });
});

describe("pretrained audio (PRETRAINED_AUDIO=on)", () => {
  const getScenario = (dojoId: string, scenarioId: string) =>
    dojoId === "trust-me-bro" && scenarioId === "bhai-urgent" ? bhaiUrgent() : undefined;
  const WAV = new Uint8Array([82, 73, 70, 70, 1, 2, 3]);
  let root: string;
  let warn: ReturnType<typeof vi.fn<(message: string) => void>>;

  const manifest = (clips: string[], text?: string): PretrainedManifest => ({
    version: 1,
    speaker: "demo",
    clips: Object.fromEntries(
      clips.map((id) => [
        `trust-me-bro/bhai-urgent/${id}`,
        {
          text: text ?? cloneJob(bhaiUrgent(), id, "en")!.text,
          source: `out/pretrained/demo/candidates/${id}.wav`,
          installedAt: "2026-11-30T00:00:00Z",
        },
      ]),
    ),
  });

  async function install(m: PretrainedManifest | null, files: string[]) {
    if (m !== null) await writeFile(path.join(root, "manifest.json"), JSON.stringify(m));
    const dir = path.join(root, "demo", "trust-me-bro", "bhai-urgent");
    await mkdir(dir, { recursive: true });
    for (const id of files) await writeFile(path.join(dir, `${id}.wav`), WAV);
  }

  const ask = (messageId: string, extra: Record<string, string> = {}, on = true) =>
    handlePretrainedClip(
      new URLSearchParams({
        dojoId: "trust-me-bro",
        scenarioId: "bhai-urgent",
        messageId,
        ...extra,
      }),
      { on, root, getScenario, warn },
    );

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "pretrained-"));
    warn = vi.fn<(message: string) => void>();
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it("is on only for PRETRAINED_AUDIO=on", () => {
    expect(pretrainedAudioOn({ PRETRAINED_AUDIO: "on" })).toBe(true);
    expect(pretrainedAudioOn({ PRETRAINED_AUDIO: " ON " })).toBe(true);
    expect(pretrainedAudioOn({ PRETRAINED_AUDIO: "off" })).toBe(false);
    expect(pretrainedAudioOn({ PRETRAINED_AUDIO: "true" })).toBe(false);
    expect(pretrainedAudioOn({ PRETRAINED_AUDIO: "" })).toBe(false);
    expect(pretrainedAudioOn({})).toBe(false);
  });

  it("serves an installed clip when on", async () => {
    await install(manifest(["ask-voice", "ct-voice"]), ["ask-voice", "ct-voice"]);
    const result = await ask("ask-voice");
    expect(result).toEqual({ ok: true, wav: WAV });
    expect(warn).not.toHaveBeenCalled();
  });

  it("answers nothing when off, even with the clip installed", async () => {
    await install(manifest(["ask-voice"]), ["ask-voice"]);
    expect(await ask("ask-voice", {}, false)).toMatchObject({ ok: false, status: 404 });
  });

  it("refuses messages without a clone line, and unknown scenarios", async () => {
    await install(manifest(["ask-voice"]), ["ask-voice"]);
    expect(await ask("nn-hi")).toMatchObject({ ok: false, status: 404 }); // a text message
    expect(await ask("no-such-message")).toMatchObject({ ok: false, status: 404 });
    expect(await ask("ask-voice", { scenarioId: "other" })).toMatchObject({ status: 404 });
  });

  it("warns, naming the file, when a clip or the manifest is missing", async () => {
    await install(manifest(["ask-voice", "ct-voice"]), ["ask-voice"]);
    expect(await ask("ct-voice")).toMatchObject({ ok: false, status: 404 });
    expect(warn.mock.calls[0]![0]).toMatch(
      /missing clip .*demo\/trust-me-bro\/bhai-urgent\/ct-voice\.wav/,
    );

    await rm(path.join(root, "manifest.json"));
    expect(await ask("ask-voice")).toMatchObject({ ok: false, status: 404 });
    expect(warn.mock.calls[1]![0]).toMatch(/no manifest at .*manifest\.json/);
  });

  it("warns about a clip not in the manifest or made for an older line", async () => {
    await install(manifest(["ask-voice"]), ["ask-voice", "ct-voice"]);
    expect(await ask("ct-voice")).toMatchObject({ ok: false, status: 404 });
    expect(warn.mock.calls[0]![0]).toMatch(/not in the manifest/);

    await install(manifest(["ask-voice"], "an older line"), []);
    expect(await ask("ask-voice")).toMatchObject({ ok: true });
    expect(warn.mock.calls[1]![0]).toMatch(/older line/);
  });

  it("rejects path traversal and anything but the three ids", async () => {
    await install(manifest(["ask-voice"]), ["ask-voice"]);
    await writeFile(path.join(root, "secret.wav"), WAV);
    for (const messageId of ["../../secret", "..", "ask-voice.wav", "a/b", "%2e%2e", ""]) {
      expect(await ask(messageId), messageId).toMatchObject({ ok: false, status: 400 });
    }
    expect(await ask("ask-voice", { dojoId: "../trust-me-bro" })).toMatchObject({ status: 400 });
    expect(await ask("ask-voice", { extra: "1" })).toMatchObject({ status: 400 });
    // A manifest can't point outside the folder either.
    await writeFile(
      path.join(root, "manifest.json"),
      JSON.stringify({ ...manifest(["ask-voice"]), speaker: "../.." }),
    );
    expect(await ask("ask-voice")).toMatchObject({ ok: false, status: 404 });
    expect(warn.mock.calls.at(-1)![0]).toMatch(/not a valid manifest/);
    expect(pretrainedClipPath(root, ["..", "x"])).toBeUndefined();
    expect(pretrainedClipPath(root, ["demo", "a", "b", "c"])).toBe(
      path.join(root, "demo", "a", "b", "c.wav"),
    );
  });

  it("the route sends the WAV uncached, and only when on", async () => {
    const { GET } = await import("@/app/api/voice-clone/pretrained/route");
    await mkdir(path.join(root, "scripts", "voice-clone", "pretrained"), { recursive: true });
    const served = root;
    root = path.join(root, "scripts", "voice-clone", "pretrained");
    await install(manifest(["ask-voice"]), ["ask-voice"]);
    vi.spyOn(process, "cwd").mockReturnValue(served);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const url = "http://x/api/voice-clone/pretrained?dojoId=trust-me-bro&scenarioId=bhai-urgent";

    vi.stubEnv("PRETRAINED_AUDIO", "on");
    const res = await GET(new Request(`${url}&messageId=ask-voice`));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("audio/wav");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(WAV);
    const traversal = await GET(new Request(`${url}&messageId=..%2F..%2Fmanifest`));
    expect(traversal.status).toBe(400);

    vi.stubEnv("PRETRAINED_AUDIO", "off");
    expect((await GET(new Request(`${url}&messageId=ask-voice`))).status).toBe(404);
    root = served;
  });

  it("the status route says which mode is on, without asking the voice server when pretrained", async () => {
    const { GET } = await import("@/app/api/voice-clone/status/route");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("ECONNREFUSED"));
    vi.stubEnv("PRETRAINED_AUDIO", "on");
    expect(await (await GET()).json()).toEqual({ ready: true, mode: "pretrained" });
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.stubEnv("PRETRAINED_AUDIO", "");
    vi.stubEnv("VOICE_CLONE_URL", "http://127.0.0.1:1");
    expect(await (await GET()).json()).toEqual({ ready: false, mode: "live" });
  });

  it("keeps both clone modes offline in production even with local settings present", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PRETRAINED_AUDIO", "on");
    vi.stubEnv("VOICE_CLONE_URL", "http://127.0.0.1:8765");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected fetch"));
    const { GET } = await import("@/app/api/voice-clone/status/route");
    const { POST } = await import("@/app/api/voice-clone/route");
    const pretrained = await import("@/app/api/voice-clone/pretrained/route");

    expect(await (await GET()).json()).toEqual({ ready: false, mode: "live" });
    expect((await POST(new Request("http://x/api/voice-clone", { method: "POST" }))).status).toBe(
      503,
    );
    expect((await pretrained.GET(new Request("http://x/api/voice-clone/pretrained"))).status).toBe(
      404,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("pretrained clips in the browser", () => {
  let made = 0;
  beforeEach(() => {
    made = 0;
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        revokeObjectURL: vi.fn(),
        createObjectURL: vi.fn(() => `blob:clip-${++made}`),
      }),
    );
    useClonedVoices.getState().clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("waits about nine seconds, give or take one", () => {
    expect(pretrainedWaitMs(() => 0.5)).toBe(PRETRAINED_WAIT_MS);
    expect(pretrainedWaitMs(() => 0)).toBe(PRETRAINED_WAIT_MS - PRETRAINED_JITTER_MS);
    expect(pretrainedWaitMs(() => 0.999999)).toBeLessThanOrEqual(
      PRETRAINED_WAIT_MS + PRETRAINED_JITTER_MS,
    );
    expect(PRETRAINED_WAIT_MS).toBe(9000);
  });

  it("loads every clip with GETs only, during the wait, into the live store", async () => {
    vi.useFakeTimers();
    const fetchSpy = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(
      async (input) =>
        input.includes("messageId=ct-voice")
          ? new Response("missing", { status: 404 })
          : new Response(new Uint8Array([1, 2, 3])),
    );
    vi.stubGlobal("fetch", fetchSpy);
    const key = "trust-me-bro/bhai-urgent";
    let done = false;
    const loading = loadPretrainedVoiceNotes(key, bhaiUrgent(), 9000).then(() => {
      done = true;
    });
    expect(clonePending(useClonedVoices.getState(), key, "ask-voice")).toBe(true);
    await vi.advanceTimersByTimeAsync(8000);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    await loading;

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetchSpy.mock.calls) {
      expect(url).toMatch(/^\/api\/voice-clone\/pretrained\?/);
      expect(init?.method ?? "GET").toBe("GET");
    }
    const s = useClonedVoices.getState();
    expect(clonedClipUrl(s, key, "ask-voice")).toBe("blob:clip-1");
    // The missing clip falls back to the stock voice: not pending, no URL.
    expect(clonePending(s, key, "ct-voice")).toBe(false);
    expect(clonedClipUrl(s, key, "ct-voice")).toBeUndefined();
    expect(hasClonedVoice(key)).toBe(true); // a replay skips the record step
  });

  it("reads the mode from the status route, and treats an old or broken answer as live", async () => {
    const answer = (body: unknown) =>
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json(body)),
      );
    answer({ ready: true, mode: "pretrained" });
    expect(await voiceCloneStatus()).toEqual({ ready: true, mode: "pretrained" });
    answer({ ready: true });
    expect(await voiceCloneStatus()).toEqual({ ready: true, mode: "live" });
    answer({ nope: 1 });
    expect(await voiceCloneStatus()).toEqual({ ready: false, mode: "live" });
  });
});
