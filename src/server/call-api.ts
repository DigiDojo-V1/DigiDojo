import { z } from "zod";
import {
  agentInstructions,
  agentTools,
  CALL_LANGUAGES,
  CALL_ENDINGS,
  CallReportSchema,
  CallTurnSchema,
  callRedFlagIds,
  DEFAULT_MAX_MINUTES,
  LiveFlagSchema,
  liveCallNode,
  MAX_LIVE_FLAGS,
  MAX_QUOTE_CHARS,
  MAX_TURNS,
  possibleSignals,
  resolveOutcome,
  transcriptionVocabulary,
  type CallReport,
} from "@/engine/live-call";
import { capParts, fallbackReport, scoreConversation, sumParts } from "@/engine/call-score";
import type { LiveCallNode, Scenario } from "@/engine/schema";
import { LOCALES, type Locale } from "@/i18n/locale";
import type { TokenResponse } from "@/lib/voice/session";
import type { ApiResult } from "./flag-api";
import { CALL_JUDGE_SYSTEM, callJudgePrompt, callJudgeSchema } from "./call-prompts";

/**
 * The live-call API without Next.js or network clients, so tests can drive it with fakes.
 * The server builds every prompt from scenario data: the client only names the call.
 */

/** One call, as a minter needs it. */
export interface CallToMint {
  scenario: Scenario;
  node: LiveCallNode;
  nodeId: string;
  locale: Locale;
  expireMinutes: number;
}

/**
 * Starts one call with the voice provider and answers what the browser needs to connect. The
 * provider gets the whole config from the server, so the browser can't change the prompt.
 */
export interface TokenMinter {
  mint(call: CallToMint): Promise<TokenResponse>;
}

/** Gemini Live: a short-lived, single-use token locked to this model and the server's config. */
export function geminiMinter(
  model: string,
  mintToken: (request: {
    model: string;
    config: LiveConfig;
    expireMinutes: number;
  }) => Promise<string>,
): TokenMinter {
  return {
    async mint({ scenario, node, locale, expireMinutes }) {
      const config = liveConfig(scenario, node, locale);
      const token = await mintToken({ model, config, expireMinutes });
      return { provider: "gemini", token, model, config };
    },
  };
}

export interface JsonJudge {
  generateJson(request: {
    system: string;
    prompt: string;
    schema: unknown;
    timeoutMs: number;
  }): Promise<unknown>;
}

export interface CallApiDeps {
  allow: () => Promise<boolean>;
  /** Takes one call from today's global AI budget. False once it's spent. */
  withinDailyCap: () => Promise<boolean>;
  getScenario: (dojoId: string, scenarioId: string) => Scenario | undefined;
}

export const REPORT_TIMEOUT_MS = 25_000;
/** Total characters of transcript the judge reads. */
export const MAX_TRANSCRIPT_CHARS = 40_000;

const id = z.string().min(1).max(128);
const CallRef = { dojoId: id, scenarioId: id, nodeId: id, locale: z.enum(LOCALES) };

export const TokenRequestSchema = z.strictObject(CallRef);

export const ReportRequestSchema = z.strictObject({
  ...CallRef,
  transcript: z.array(CallTurnSchema).max(MAX_TURNS),
  flags: z.array(LiveFlagSchema).max(MAX_LIVE_FLAGS),
  signals: z.array(z.string().max(80)).max(20),
  endedBy: z.enum(CALL_ENDINGS),
  durationMs: z
    .number()
    .int()
    .nonnegative()
    .max(30 * 60 * 1000),
});

/** The Live API session config for a call. Plain JSON, the same on the server and the client. */
export interface LiveConfig {
  responseModalities: ["AUDIO"];
  systemInstruction: { parts: { text: string }[] };
  speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } };
  tools: ReturnType<typeof agentTools>;
  temperature: number;
  inputAudioTranscription: { languageCodes: string[]; customVocabulary: string[] };
  outputAudioTranscription: { languageCodes: string[] };
}

export const LIVE_TEMPERATURE = 0.7;

export function liveConfig(scenario: Scenario, node: LiveCallNode, locale: Locale): LiveConfig {
  return {
    responseModalities: ["AUDIO"],
    systemInstruction: { parts: [{ text: agentInstructions(scenario, node, locale) }] },
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: node.agent.voice } } },
    tools: agentTools(node),
    // A little below the default, so the caller keeps one voice and sticks to its script.
    temperature: LIVE_TEMPERATURE,
    // English and Hindi only, plus the call's names and jargon, so the player is heard accurately.
    inputAudioTranscription: {
      languageCodes: [...CALL_LANGUAGES],
      customVocabulary: transcriptionVocabulary(node),
    },
    outputAudioTranscription: { languageCodes: [...CALL_LANGUAGES] },
  };
}

const bad = (status: number, error: string): ApiResult => ({ status, body: { error } });

function findCall(
  deps: CallApiDeps,
  ref: { dojoId: string; scenarioId: string; nodeId: string },
): { scenario: Scenario; node: LiveCallNode } | undefined {
  const scenario = deps.getScenario(ref.dojoId, ref.scenarioId);
  const node = scenario === undefined ? undefined : liveCallNode(scenario, ref.nodeId);
  return scenario === undefined || node === undefined ? undefined : { scenario, node };
}

function logFailure(kind: string, error: unknown) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  console.warn(`Call API ${kind}: ${message.slice(0, 300)}`);
}

/** What the browser needs to connect one live call. The server fixes the whole config. */
export async function handleCallToken(
  raw: unknown,
  deps: CallApiDeps & { minter: TokenMinter | null },
): Promise<ApiResult> {
  const parsed = TokenRequestSchema.safeParse(raw);
  if (!parsed.success) return bad(400, "bad request");
  if (deps.minter === null) return bad(503, "voice is off");
  if (!(await deps.allow())) return bad(429, "too many requests");
  const call = findCall(deps, parsed.data);
  if (call === undefined) return bad(404, "unknown call");
  // Today's voice budget is spent: the call screen falls back to reply options, as with voice off.
  if (!(await deps.withinDailyCap())) return bad(503, "voice is off");

  try {
    const body = await deps.minter.mint({
      scenario: call.scenario,
      node: call.node,
      nodeId: parsed.data.nodeId,
      locale: parsed.data.locale,
      expireMinutes: (call.node.maxMinutes ?? DEFAULT_MAX_MINUTES) + 4,
    });
    return { status: 200, body };
  } catch (error) {
    logFailure("token", error);
    return bad(502, "could not start the call");
  }
}

const ModelMomentSchema = z.object({ quote: z.string(), why: z.string() });
const ModelReportSchema = z.object({
  outcome_id: z.string(),
  scores: z.object({
    secrets: z.number(),
    questions: z.number(),
    pressure: z.number(),
    exit: z.number(),
  }),
  summary: z.string(),
  good_moves: z.array(ModelMomentSchema),
  mistakes: z.array(ModelMomentSchema),
  do_better: z.array(z.string()),
  heard: z.array(z.object({ red_flag_id: z.string(), quote: z.string() })),
  flag_matches: z.array(z.object({ flag: z.number().int(), red_flag_id: z.string() })),
});

const clip = (text: string, max: number) => text.trim().slice(0, max);

/** Reviews a finished call. Always answers 200 with a report; without the judge it's a rough one. */
export async function handleCallReport(
  raw: unknown,
  deps: CallApiDeps & { judge: JsonJudge | null },
): Promise<ApiResult> {
  const parsed = ReportRequestSchema.safeParse(raw);
  if (!parsed.success) return bad(400, "bad request");
  const call = findCall(deps, parsed.data);
  if (call === undefined) return bad(404, "unknown call");
  const { scenario, node } = call;
  const req = parsed.data;

  const allowed = new Set(possibleSignals(node));
  const signals = [...new Set(req.signals)].filter((s) => allowed.has(s));
  // Keep the end of an over-long call: that's where the money is asked for.
  const transcript = [...req.transcript];
  let chars = transcript.reduce((n, t) => n + t.text.length, 0);
  while (chars > MAX_TRANSCRIPT_CHARS && transcript.length > 1)
    chars -= transcript.shift()!.text.length;

  const record = {
    signals,
    endedBy: req.endedBy,
    durationMs: req.durationMs,
    flags: req.flags,
    transcript,
  };
  const legit = scenario.legit === true;
  const fallback = () => ({ status: 200, body: { report: fallbackReport(node, record, legit) } });
  if (deps.judge === null) return fallback();
  if (!(await deps.allow())) return fallback();
  if (!(await deps.withinDailyCap())) return fallback();

  try {
    const answer = ModelReportSchema.parse(
      await deps.judge.generateJson({
        system: CALL_JUDGE_SYSTEM,
        prompt: callJudgePrompt({
          scenario,
          node,
          locale: req.locale,
          transcript,
          flags: req.flags,
          signals,
          endedBy: req.endedBy,
          durationMs: req.durationMs,
        }),
        schema: callJudgeSchema(node),
        timeoutMs: REPORT_TIMEOUT_MS,
      }),
    );
    const redFlagIds = new Set(callRedFlagIds(node));
    const outcome = resolveOutcome(node, signals, answer.outcome_id);
    // The judge marks each part; what the conversation shows for certain binds its marks.
    const facts = scoreConversation(node, record, legit);
    const judged = { ...answer.scores };
    if (facts.leaks > 0) judged.secrets = Math.min(judged.secrets, facts.parts.secrets);
    if (facts.reported) {
      judged.exit = legit ? Math.min(judged.exit, facts.parts.exit) : Math.max(judged.exit, 1.5);
    }
    const parts = capParts(judged, facts.handedOver);
    const moments = (list: z.infer<typeof ModelMomentSchema>[]) =>
      list
        .slice(0, 5)
        .map((m) => ({ quote: clip(m.quote, MAX_QUOTE_CHARS), why: clip(m.why, 300) }));
    const heard: CallReport["heard"] = [];
    for (const h of answer.heard) {
      if (!redFlagIds.has(h.red_flag_id) || heard.some((x) => x.redFlagId === h.red_flag_id))
        continue;
      heard.push({ redFlagId: h.red_flag_id, quote: clip(h.quote, MAX_QUOTE_CHARS) });
    }
    const flagMatches = req.flags.map((_, i) => {
      const match = answer.flag_matches.find((m) => m.flag === i)?.red_flag_id;
      return match !== undefined && redFlagIds.has(match) ? match : null;
    });
    // A flag can only catch a red flag the caller actually used.
    const heardIds = new Set(heard.map((h) => h.redFlagId));
    flagMatches.forEach((match, i) => {
      if (match !== null && !heardIds.has(match)) {
        heard.push({ redFlagId: match, quote: clip(req.flags[i]!.quote, MAX_QUOTE_CHARS) });
        heardIds.add(match);
      }
    });

    const report: CallReport = CallReportSchema.parse({
      outcomeId: outcome.id,
      rating: sumParts(parts),
      parts,
      summary: clip(answer.summary, 500),
      goodMoves: moments(answer.good_moves),
      mistakes: moments(answer.mistakes),
      doBetter: answer.do_better.slice(0, 4).map((d) => clip(d, 280)),
      heard,
      flagMatches,
      analysed: true,
    });
    return { status: 200, body: { report } };
  } catch (error) {
    logFailure("report", error);
    return fallback();
  }
}
