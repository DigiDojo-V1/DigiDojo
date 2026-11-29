import { beforeEach, describe, expect, it, vi } from "vitest";
import { trustMeBro } from "@/dojos/trust-me-bro";
import { ScenarioSchema, type Scenario, type ScenarioInput } from "@/engine/schema";
import { useRunStore } from "@/engine/store";
import {
  clonedClipUrl,
  cloneLines,
  clonePending,
  hasClonedVoice,
  useClonedVoices,
} from "@/engine/voice-clone";
import { cloneJob, handleVoiceClone, voiceCloneReady, voiceCloneUrl } from "@/server/voice-clone";
import { validScenarioInput } from "./fixtures";

const SCRIPT = "हाय, कैसे हो? आज कॉलेज में बहुत लंबा दिन था, और कैंटीन में इतनी भीड़ थी कि खाना भी ठंडा मिला।";

function errorsFor(s: unknown): string[] {
  const result = ScenarioSchema.safeParse(s);
  return result.success ? [] : result.error.issues.map((i) => i.message);
}

function withClone(s: ScenarioInput, { line = true, script = true } = {}): ScenarioInput {
  const nodes = structuredClone(s.nodes);
  const first = Object.values(nodes).find((n) => n.kind === "thread");
  if (first?.kind !== "thread") throw new Error("fixture has no thread");
  if (line) first.messages[0]!.voiceNote = { durationSec: 5, clone: "भाई, जल्दी भेज दे।" };
  return {
    ...s,
    nodes,
    ...(script ? { voiceClone: { lang: "hi" as const, script: SCRIPT } } : {}),
  };
}

const bhaiUrgent = (): Scenario => trustMeBro.scenarios.find((s) => s.id === "bhai-urgent")!;

describe("voiceClone in the schema", () => {
  it("accepts a script with at least one clone line", () => {
    expect(errorsFor(withClone(validScenarioInput()))).toEqual([]);
  });

  it("rejects a script with no clone line, and a clone line with no script", () => {
    expect(errorsFor(withClone(validScenarioInput(), { line: false }))).toEqual([
      "voiceClone needs at least one voice note with a clone line",
    ]);
    expect(errorsFor(withClone(validScenarioInput(), { script: false }))[0]).toMatch(
      /has a clone line but the scenario has no voiceClone/,
    );
  });

  it("needs a primer, since the record step opens from its Start button", () => {
    const { primer: _primer, ...noPrimer } = withClone(validScenarioInput());
    expect(errorsFor(noPrimer)).toContain(
      "voiceClone needs a primer: the record step opens from its Start button",
    );
  });

  it("is set on Bhai, urgent: a Devanagari script and both voice notes in Hindi", () => {
    const s = bhaiUrgent();
    expect(s.voiceClone?.lang).toBe("hi");
    expect(s.voiceClone?.script).toMatch(/[ऀ-ॿ]/);
    expect(cloneLines(s).map((m) => m.id)).toEqual(["ask-voice", "ct-voice"]);
    for (const m of cloneLines(s)) {
      // Numbers in words and no Latin letters, so the model reads it as Hindi.
      expect(m.voiceNote?.clone, m.id).not.toMatch(/[0-9A-Za-z₹]/);
    }
  });
});

describe("the clone bridge (server side)", () => {
  it("is on by default in development only, and VOICE_CLONE_URL=off turns it off", () => {
    expect(voiceCloneUrl({ NODE_ENV: "development" })).toBe("http://127.0.0.1:8765");
    expect(voiceCloneUrl({ NODE_ENV: "production" })).toBeUndefined();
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

  it("takes the text from the scenario, never from the request", () => {
    const s = bhaiUrgent();
    expect(cloneJob(s, "ask-voice")).toEqual({
      script: s.voiceClone!.script,
      text: cloneLines(s)[0]!.voiceNote!.clone,
    });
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
    expect(sent.prompt_text).toBe(bhaiUrgent().voiceClone!.script);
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
