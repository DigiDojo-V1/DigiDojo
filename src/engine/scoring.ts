import { collectFlaggables, type EvidenceWhere, type Flaggable } from "./evidence";
import type { FlagRecord, JudgeState } from "./flags";
import type { LiveCallRecord } from "./live-call";
import type {
  LocalizedText,
  OutcomeNode,
  RedFlag,
  Scenario,
  ScenarioData,
  Tactic,
  TriageLabel,
} from "./schema";

export interface DebriefFlag {
  redFlagId: string;
  label: LocalizedText;
  tactic: Tactic;
  explanation: LocalizedText;
  /** Text of the item carrying this red flag: the one seen if any, else the first. */
  evidenceText: LocalizedText;
  where: EvidenceWhere;
  /** For spotted red flags: what the player flagged, the reason they picked and how their note was judged. */
  player?: {
    text: string;
    tactic?: Tactic;
    note?: string;
    judge?: JudgeState;
  };
}

export interface DebriefTriageRow {
  itemId: string;
  subject: LocalizedText;
  chosen: TriageLabel | undefined;
  correct: TriageLabel;
  isCorrect: boolean;
  explanation: LocalizedText;
}

/**
 * The top rank is "Eagle eye", not "Scam-proof": a rank that reads as invulnerability breeds the
 * overconfidence that makes people easier to scam.
 */
export const RANKS = ["rookie", "sharp", "eagle-eye"] as const;
export type Rank = (typeof RANKS)[number];

export interface DebriefScore {
  points: number;
  /**
   * Points for catching every red flag on screens the player reached, with the right reason.
   * Red flags on routes the player never played (`notReached`) never add to it.
   */
  max: number;
  rank: Rank;
}

/** Points per result. Flagging everything costs more than it earns. */
export const POINTS = {
  rightReason: 3,
  wrongReason: 1,
  falseAlarm: -1,
  goodNote: 1,
} as const;

export interface DebriefResult {
  /** Red flags the player flagged with the right reason. */
  caught: DebriefFlag[];
  /** Red flags the player flagged, with a wrong reason or none. */
  spotted: DebriefFlag[];
  /** Red flags the player saw but didn't flag. */
  missed: DebriefFlag[];
  /** Red flags on a screen the player reached, hidden behind an inspection they never did. */
  notInspected: DebriefFlag[];
  /** Red flags on screens the player never reached. Shown as extras; never scored. */
  notReached: DebriefFlag[];
  /** Flags that caught no red flag. */
  falseAlarms: { id: string; text: string; tactic?: Tactic }[];
  /** One row per inbox email, if the scenario had a triage. */
  triage: DebriefTriageRow[];
  score: DebriefScore;
  /** Spotting skill, 0 to 100: hits minus false alarms. See `spottingSkill`. */
  skill: number;
  /** Too trusting (−1) to too jumpy (+1). See `lean`. */
  lean: DebriefLean;
}

export const LEAN_BANDS = ["trusting", "balanced", "jumpy"] as const;
export type LeanBand = (typeof LEAN_BANDS)[number];

export interface DebriefLean {
  /** −1 (too trusting) to +1 (too jumpy). */
  value: number;
  band: LeanBand;
}

/** How the run ended, for the lean: the outcome the player reached, if any. */
export type RunOutcome = Pick<OutcomeNode, "result" | "moneyDelta">;

export interface RunRecord {
  seen: readonly string[];
  flags: Readonly<Record<string, FlagRecord>>;
  /** Nodes entered during the run. */
  visited: readonly string[];
  classifications: Readonly<Record<string, TriageLabel>>;
  /** Live voice calls taken during the run, by node id. */
  liveCalls?: Readonly<Record<string, LiveCallRecord>>;
}

/** What the reviewed live calls add: red flags the caller used, and what the player flagged. */
interface LiveEvidence {
  heard: Map<string, string>;
  flags: { redFlagId: string | null; tactic: Tactic; quote: string }[];
}

function liveEvidence(liveCalls: RunRecord["liveCalls"]): LiveEvidence {
  const heard = new Map<string, string>();
  const flags: LiveEvidence["flags"] = [];
  for (const call of Object.values(liveCalls ?? {})) {
    const report = call.report;
    // A rough local report (the judge failed) has no flag matches: don't count them as false alarms.
    if (typeof report !== "object" || !report.analysed) continue;
    for (const h of report.heard) if (!heard.has(h.redFlagId)) heard.set(h.redFlagId, h.quote);
    call.flags.forEach((flag, i) =>
      flags.push({
        redFlagId: report.flagMatches[i] ?? null,
        tactic: flag.tactic,
        quote: flag.quote,
      }),
    );
  }
  return { heard, flags };
}

export function rankFor(points: number, max: number, falseAlarms: number): Rank {
  // With nothing to catch (a legit scenario), restraint is the whole score.
  const share = max === 0 ? (falseAlarms === 0 ? 1 : falseAlarms === 1 ? 0.5 : 0) : points / max;
  if (share >= 0.75) return "eagle-eye";
  if (share >= 0.4) return "sharp";
  return "rookie";
}

const goodNote = (f: Pick<FlagRecord, "judge">) =>
  typeof f.judge === "object" && f.judge.verdict === "good";

/**
 * Whether a flag named the right trick: the right reason chip, or no chip and an explanation
 * the marker judged "good".
 */
export function reasonIsRight(flag: Pick<FlagRecord, "tactic" | "judge">, tactic: Tactic): boolean {
  return flag.tactic === tactic || (flag.tactic === undefined && goodNote(flag));
}

/** The best flag for a red flag: right reason with a good note, then right reason, then a good note, then any. */
function bestFlag(flags: FlagRecord[], tactic: Tactic): FlagRecord | undefined {
  return (
    flags.find((f) => reasonIsRight(f, tactic) && goodNote(f)) ??
    flags.find((f) => reasonIsRight(f, tactic)) ??
    flags.find(goodNote) ??
    flags[0]
  );
}

/**
 * Builds the debrief. A red flag can sit on several items; flagging any one of them catches it,
 * seeing any one of them without flagging misses it.
 */
export function computeDebrief(
  scenario: Scenario,
  run: RunRecord,
  outcome?: RunOutcome,
): DebriefResult {
  const seen = new Set(run.seen);
  const visited = new Set(run.visited);
  const flags = Object.values(run.flags);
  const items = collectFlaggables(scenario);
  const live = liveEvidence(run.liveCalls);
  const result: DebriefResult = {
    caught: [],
    spotted: [],
    missed: [],
    notInspected: [],
    notReached: [],
    falseAlarms: [],
    triage: [],
    score: { points: 0, max: 0, rank: "rookie" },
    skill: 0,
    lean: { value: 0, band: "balanced" },
  };
  let points = 0;

  for (const [redFlagId, redFlag] of Object.entries(scenario.redFlags) as [string, RedFlag][]) {
    const carriers = items.filter((item) => item.redFlagId === redFlagId);
    const entry = (carrier: Flaggable | undefined, flag?: FlagRecord): DebriefFlag => ({
      redFlagId,
      label: redFlag.label,
      tactic: redFlag.tactic,
      explanation: redFlag.explanation,
      evidenceText: carrier?.text ?? { en: "" },
      where: carrier?.where ?? "message",
      player:
        flag === undefined
          ? undefined
          : { text: flag.text, tactic: flag.tactic, note: flag.note, judge: flag.judge },
    });

    const catching = flags.filter((f) => f.catches.includes(redFlagId));
    const seenCarrier = carriers.find((c) => seen.has(c.id));
    const reachable = carriers.find((c) => c.hidden && c.nodeIds.some((id) => visited.has(id)));
    const shown = seenCarrier ?? carriers[0];

    const liveCatching = live.flags.filter((f) => f.redFlagId === redFlagId);
    const heardQuote = live.heard.get(redFlagId);
    const onCall = (quote: string, player?: DebriefFlag["player"]): DebriefFlag => ({
      ...entry(undefined),
      evidenceText: { en: quote },
      where: "call",
      player,
    });

    if (catching.length > 0) {
      const flag = bestFlag(catching, redFlag.tactic)!;
      const right = reasonIsRight(flag, redFlag.tactic);
      (right ? result.caught : result.spotted).push(entry(shown, flag));
      points += right ? POINTS.rightReason : POINTS.wrongReason;
      if (goodNote(flag)) points += POINTS.goodNote;
      result.score.max += POINTS.rightReason;
    } else if (liveCatching.length > 0) {
      const flag = liveCatching.find((f) => f.tactic === redFlag.tactic) ?? liveCatching[0]!;
      const right = flag.tactic === redFlag.tactic;
      const item = onCall(heardQuote ?? flag.quote, { text: flag.quote, tactic: flag.tactic });
      (right ? result.caught : result.spotted).push(item);
      points += right ? POINTS.rightReason : POINTS.wrongReason;
      result.score.max += POINTS.rightReason;
    } else if (seenCarrier !== undefined) {
      result.missed.push(entry(seenCarrier));
      result.score.max += POINTS.rightReason;
    } else if (heardQuote !== undefined) {
      result.missed.push(onCall(heardQuote));
      result.score.max += POINTS.rightReason;
    } else if (reachable !== undefined) {
      result.notInspected.push(entry(reachable));
      result.score.max += POINTS.rightReason;
    } else {
      result.notReached.push(entry(carriers[0]));
    }
  }

  for (const flag of flags) {
    if (flag.catches.length > 0) continue;
    result.falseAlarms.push({ id: flag.id, text: flag.text, tactic: flag.tactic });
    points += POINTS.falseAlarm;
  }
  live.flags.forEach((flag, i) => {
    if (flag.redFlagId !== null && flag.redFlagId in scenario.redFlags) return;
    result.falseAlarms.push({ id: `live-${i}`, text: flag.quote, tactic: flag.tactic });
    points += POINTS.falseAlarm;
  });

  for (const node of Object.values(scenario.nodes)) {
    if (node.kind !== "triage") continue;
    for (const item of node.items) {
      const chosen = run.classifications[item.id];
      result.triage.push({
        itemId: item.id,
        subject: item.email.subject,
        chosen,
        correct: item.correct,
        isCorrect: chosen === item.correct,
        explanation: item.explanation,
      });
    }
  }

  result.score.points = Math.max(0, points);
  result.skill = spottingSkill(result);
  result.lean = lean(result, scenario, run, outcome);
  result.score.rank = rankFor(result.score.points, result.score.max, result.falseAlarms.length);
  // Catching everything by flagging everything is not the top rank.
  if (result.score.rank === "eagle-eye" && result.lean.band === "jumpy") result.score.rank = "sharp";
  return result;
}

/* ------------------------------------------------------------------ */
/* Discernment: spotting skill and lean                                */
/* ------------------------------------------------------------------ */

type Counts = Pick<
  DebriefResult,
  "caught" | "spotted" | "missed" | "notInspected" | "falseAlarms" | "triage"
>;

/** Red flags on screens the player reached: the ones that count. */
function reachedCount(result: Counts): number {
  return (
    result.caught.length +
    result.spotted.length +
    result.missed.length +
    result.notInspected.length
  );
}

/** What one false alarm costs a run with nothing to catch (a legit scenario). */
const CLEAN_FALSE_ALARM_COST = 0.35;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Spotting skill, 0 to 100: how well the player told red flags from fine messages.
 *
 * - R = red flags on screens the player reached (caught + spotted + missed + not inspected)
 * - H = caught + 0.5 × spotted (found, wrong reason, is half a hit)
 * - FA = false alarms
 * - flag share = (H − 0.5 × FA) / R. With R = 0 (a legit scenario, or a path with no red
 *   flags) it is restraint alone: 1 − 0.35 × FA.
 * - With an inbox triage, each email label is worth as much as one red flag:
 *   share = (flag share × max(R, 1) + right labels) / (max(R, 1) + emails).
 * - skill = clamp(round(100 × share), 0, 100)
 */
export function spottingSkill(result: Counts): number {
  const r = reachedCount(result);
  const hits = result.caught.length + 0.5 * result.spotted.length;
  const falseAlarms = result.falseAlarms.length;
  const flagShare =
    r === 0 ? 1 - CLEAN_FALSE_ALARM_COST * falseAlarms : (hits - 0.5 * falseAlarms) / r;
  const emails = result.triage.length;
  const weight = Math.max(r, 1);
  const right = result.triage.filter((row) => row.isCorrect).length;
  const share = emails === 0 ? flagShare : (flagShare * weight + right) / (weight + emails);
  return clamp(Math.round(100 * share), 0, 100);
}

/**
 * Flaggable items the player saw that carry no red flag: the chances to raise a false alarm.
 * A message whose phrases carry red flags isn't counted on its own; its phrases are.
 */
export function cleanItemsSeen(scenario: ScenarioData, run: Pick<RunRecord, "seen">): number {
  const seen = new Set(run.seen);
  const containers = new Set<string>();
  for (const node of Object.values(scenario.nodes)) {
    if (node.kind !== "thread") continue;
    for (const message of node.messages) {
      if (message.segments?.some((s) => s.redFlagId !== undefined)) containers.add(message.id);
    }
  }
  return collectFlaggables(scenario).filter(
    (item) => item.redFlagId === undefined && !containers.has(item.id) && seen.has(item.id),
  ).length;
}

/** How far the final decision pushes the lean. */
const DECISION_LEAN = 0.3;

/** Under this distance from 0 the lean is "Balanced". */
export const BALANCED_WITHIN = 0.2;

export function leanBand(value: number): LeanBand {
  if (Math.abs(value) < BALANCED_WITHIN) return "balanced";
  return value < 0 ? "trusting" : "jumpy";
}

/**
 * Which way the player's mistakes lean, from −1 (too trusting) to +1 (too jumpy).
 *
 * - missRate = (missed + not inspected) / R, or 0 with nothing to catch
 * - faRate = false alarms / clean items seen (never more than 1)
 * - lean = faRate − missRate, then the decision: −0.3 for losing money or access in a scam
 *   scenario, +0.3 for turning down a legit one (`missed-opportunity`)
 * - clamped to [−1, 1]. |lean| < 0.2 is Balanced.
 */
export function lean(
  result: Counts,
  scenario: Scenario,
  run: RunRecord,
  outcome?: RunOutcome,
): DebriefLean {
  const r = reachedCount(result);
  const missRate = r === 0 ? 0 : (result.missed.length + result.notInspected.length) / r;
  const falseAlarms = result.falseAlarms.length;
  // Live-call flags aren't seen items, so the false alarms can outnumber them.
  const clean = Math.max(cleanItemsSeen(scenario, run), falseAlarms, 1);
  let value = falseAlarms / clean - missRate;
  if (outcome !== undefined) {
    const lost =
      (outcome.moneyDelta ?? 0) < 0 ||
      outcome.result === "loss" ||
      outcome.result === "partial-loss" ||
      outcome.result === "compromised";
    if (!scenario.legit && lost) value -= DECISION_LEAN;
    if (scenario.legit && outcome.result === "missed-opportunity") value += DECISION_LEAN;
  }
  value = clamp(value, -1, 1);
  // Round so the band never flips on floating-point noise.
  value = Math.round(value * 100) / 100;
  return { value, band: leanBand(value) };
}
