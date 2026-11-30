import { describe, expect, it } from "vitest";
import {
  cleanItemsSeen,
  computeDebrief,
  lean,
  leanBand,
  POINTS,
  rankFor,
  spottingSkill,
  type DebriefResult,
  type RunRecord,
} from "@/engine/scoring";
import { collectFlaggables } from "@/engine/evidence";
import type { FlagRecord } from "@/engine/flags";
import { splitSentences, targetText, textTargets } from "@/engine/highlight";
import type { OutcomeNode, Scenario } from "@/engine/schema";
import { mediumWhatsapp } from "@/dojos/dream-job/scenarios/medium-whatsapp";
import { inboxTriage } from "@/dojos/dream-job/scenarios/inbox-triage";
import { paidUserStudy } from "@/dojos/easy-money/scenarios/paid-user-study";
import { taskScam } from "@/dojos/easy-money/scenarios/task-scam";
import { flagsById, makeFlag, richScenario, validScenario } from "./fixtures";

const run = (partial: Partial<RunRecord>): RunRecord => ({
  seen: [],
  flags: {},
  visited: [],
  classifications: {},
  ...partial,
});

describe("computeDebrief", () => {
  it("splits red flags into caught, missed and not reached", () => {
    const s = validScenario();
    const result = computeDebrief(
      s,
      run({
        seen: ["m1", "m2"],
        flags: flagsById(makeFlag(s, "m2", { phrase: "Send ₹500", tactic: "pay-to-earn" })),
        visited: ["start"],
      }),
    );
    expect(result.caught.map((f) => f.redFlagId)).toEqual(["pay-first"]);
    expect(result.missed).toEqual([]);
    expect(result.notReached.map((f) => f.redFlagId)).toEqual(["hurry"]);
    expect(result.falseAlarms).toEqual([]);
  });

  it("counts a seen but unflagged red flag as missed", () => {
    const result = computeDebrief(validScenario(), run({ seen: ["m1", "m2", "m3"] }));
    expect(result.missed.map((f) => f.redFlagId)).toEqual(["pay-first", "hurry"]);
    expect(result.caught).toEqual([]);
  });

  it("counts a highlight that catches nothing as a false alarm", () => {
    const s = validScenario();
    const flag = makeFlag(s, "m1", { phrase: "Hello", tactic: "urgency" });
    const result = computeDebrief(s, run({ seen: ["m1", "m2"], flags: flagsById(flag) }));
    expect(result.falseAlarms).toEqual([{ id: flag.id, text: "Hello", tactic: "urgency" }]);
  });

  it("puts a found red flag with the wrong reason in 'spotted'", () => {
    const s = validScenario();
    const flag = makeFlag(s, "m2", { phrase: "Send ₹500 to earn", tactic: "urgency" });
    const result = computeDebrief(s, run({ seen: ["m2"], flags: flagsById(flag) }));
    expect(result.caught).toEqual([]);
    expect(result.spotted.map((f) => f.redFlagId)).toEqual(["pay-first"]);
    expect(result.spotted[0]?.player).toMatchObject({
      text: "Send ₹500 to earn ₹5,000",
      tactic: "urgency",
    });
  });

  it("carries the tactic, the evidence text and where it was", () => {
    const s = validScenario();
    const flag = makeFlag(s, "m2", { phrase: "₹5,000", tactic: "pay-to-earn" });
    const [caught] = computeDebrief(s, run({ seen: ["m2"], flags: flagsById(flag) })).caught;
    expect(caught).toMatchObject({
      tactic: "pay-to-earn",
      evidenceText: { en: "Send ₹500 to earn ₹5,000" },
      where: "message",
    });
  });
});

describe("score", () => {
  const s = validScenario();
  const right = makeFlag(s, "m2", { phrase: "Send ₹500", tactic: "pay-to-earn" });

  it("gives points for the right reason and takes them for false alarms", () => {
    const alarm = makeFlag(s, "m1", { phrase: "Hello", tactic: "urgency" });
    const result = computeDebrief(
      s,
      run({ seen: ["m1", "m2", "m3"], flags: flagsById(right, alarm) }),
    );
    expect(result.score.points).toBe(POINTS.rightReason + POINTS.falseAlarm);
    expect(result.score.max).toBe(2 * POINTS.rightReason);
  });

  it("adds a bonus only for a good note on a flag that caught something", () => {
    const good = { verdict: "good" as const, feedback: "Spot on." };
    const withNote = { ...right, note: "pay first", judge: good };
    const alarm = { ...makeFlag(s, "m1", { phrase: "Hello" }), note: "x", judge: good };
    const result = computeDebrief(s, run({ seen: ["m2"], flags: flagsById(withNote, alarm) }));
    expect(result.score.points).toBe(POINTS.rightReason + POINTS.goodNote + POINTS.falseAlarm);
  });

  it("counts a spot-on explanation with no reason picked as caught", () => {
    const words = makeFlag(s, "m2", { phrase: "Send ₹500" });
    const good = {
      ...words,
      note: "they want money before I earn",
      judge: { verdict: "good" as const, feedback: "Yes." },
    };
    const partial = { ...good, judge: { verdict: "partial" as const, feedback: "Close." } };
    const caught = computeDebrief(s, run({ seen: ["m2"], flags: flagsById(good) }));
    expect(caught.caught).toHaveLength(1);
    expect(caught.score.points).toBe(POINTS.rightReason + POINTS.goodNote);
    const spotted = computeDebrief(s, run({ seen: ["m2"], flags: flagsById(partial) }));
    expect(spotted.spotted).toHaveLength(1);
    expect(spotted.score.points).toBe(POINTS.wrongReason);
  });

  it("never goes below zero, so flagging everything ranks as a rookie", () => {
    const words = ["Hello", "Send", "₹500", "to", "earn", "₹5,000"];
    const flags = words.map((w, i) => ({
      ...makeFlag(s, i === 0 ? "m1" : "m2", { phrase: w, tactic: "flattery" }),
      id: `f${i}`,
    }));
    const result = computeDebrief(s, run({ seen: ["m1", "m2"], flags: flagsById(...flags) }));
    expect(result.score.points).toBeGreaterThanOrEqual(0);
    expect(result.score.rank).toBe("rookie");
  });

  it("ranks by share of the maximum, and rewards restraint when nothing was there", () => {
    expect(rankFor(9, 9, 0)).toBe("eagle-eye");
    expect(rankFor(4, 9, 0)).toBe("sharp");
    expect(rankFor(3, 9, 0)).toBe("rookie");
    expect(rankFor(0, 0, 0)).toBe("eagle-eye");
    expect(rankFor(0, 0, 1)).toBe("sharp");
    expect(rankFor(0, 0, 3)).toBe("rookie");
  });
});

describe("computeDebrief with evidence", () => {
  it("catches a red flag hidden inside a longer message", () => {
    const s = richScenario();
    const flag = makeFlag(s, "dm-1", { phrase: "Pay ₹999", tactic: "pay-to-earn" });
    const result = computeDebrief(
      s,
      run({ seen: ["dm-1", "dm-pay"], flags: flagsById(flag), visited: ["dm"] }),
    );
    expect(result.caught.map((f) => f.redFlagId)).toEqual(["fee"]);
    expect(result.caught[0]?.evidenceText).toEqual({ en: "Pay ₹999 to register." });
  });

  it("treats a flagged harmless sentence as a false alarm", () => {
    const s = richScenario();
    const flag = makeFlag(s, "dm-1", { phrase: "in Bengaluru", tactic: "authority" });
    const result = computeDebrief(
      s,
      run({ seen: ["dm-1"], flags: flagsById(flag), visited: ["dm"] }),
    );
    expect(result.falseAlarms.map((a) => a.text)).toEqual(["The role is in Bengaluru."]);
  });

  it("catches a phrase inside an email paragraph", () => {
    const s = richScenario();
    const flag = makeFlag(s, "mail/body/0", { phrase: "Candidate", tactic: "no-real-process" });
    const result = computeDebrief(
      s,
      run({ seen: ["e-greeting"], flags: flagsById(flag), visited: ["mail"] }),
    );
    expect(result.caught.map((f) => f.redFlagId)).toEqual(["generic"]);
  });

  it("separates 'didn't check' from 'never reached'", () => {
    // On the email screen, but the sender details and attachment were never opened.
    const result = computeDebrief(
      richScenario(),
      run({ seen: ["dm-1", "dm-pay", "e-greeting"], visited: ["dm", "mail"] }),
    );
    const ids = (flags: { redFlagId: string }[]) => flags.map((f) => f.redFlagId).toSorted();
    expect(ids(result.missed)).toEqual(["fee", "generic"]);
    // The profile panel hangs off `dm`, which was visited, so its dates count as not inspected.
    expect(ids(result.notInspected)).toEqual(["apk", "dates", "lookalike", "reply-to"]);
    expect(result.notReached).toEqual([]);
  });

  it("counts a flag on an evidence field and on the reply composer", () => {
    const s = richScenario();
    const result = computeDebrief(
      s,
      run({
        seen: ["p-joined", "reply-to-field"],
        flags: flagsById(
          makeFlag(s, "p-joined", { tactic: "impersonation" }),
          makeFlag(s, "reply-to-field", { tactic: "impersonation" }),
        ),
        visited: ["dm", "mail", "reply"],
      }),
    );
    const caught = Object.fromEntries(result.caught.map((f) => [f.redFlagId, f.where]));
    expect(caught).toEqual({ dates: "panel-field", "reply-to": "to" });
  });

  it("scores the inbox triage", () => {
    const right = computeDebrief(richScenario(), run({ classifications: { "t-real": "legit" } }));
    expect(right.triage).toMatchObject([{ itemId: "t-real", correct: "legit", isCorrect: true }]);
    const wrong = computeDebrief(richScenario(), run({ classifications: { "t-real": "scam" } }));
    expect(wrong.triage[0]?.isCorrect).toBe(false);
    const none = computeDebrief(richScenario(), run({}));
    expect(none.triage[0]).toMatchObject({ chosen: undefined, isCorrect: false });
  });
});

describe("score only covers the route the player played (medium-whatsapp)", () => {
  const s = mediumWhatsapp;
  const items = collectFlaggables(s);
  /** A run with no flags that saw everything on screen at each visited node. */
  const played = (visited: string[]): RunRecord =>
    run({
      visited,
      seen: items
        .filter((i) => !i.hidden && i.nodeIds.some((n) => visited.includes(n)))
        .map((i) => i.id),
    });
  const scored = (r: ReturnType<typeof computeDebrief>) =>
    r.caught.length + r.spotted.length + r.missed.length + r.notInspected.length;
  const total = Object.keys(s.redFlags).length;
  const LINKEDIN = ["li-open", "li-move"];

  it.each([
    ["declines WhatsApp", [...LINKEDIN, "safe-early"], 2],
    ["pays the deposit", [...LINKEDIN, "wa-screen", "wa-paid"], 5],
    ["reports the email", [...LINKEDIN, "wa-screen", "gmail-medium", "safe"], total],
    ["sends the reply", [...LINKEDIN, "wa-screen", "gmail-medium", "reply", "reply-sent"], total],
  ])("%s: scores only the red flags on that route", (_name, visited, expected) => {
    const result = computeDebrief(s, played(visited));
    expect(scored(result)).toBe(expected);
    expect(result.notReached).toHaveLength(total - expected);
    expect(result.score.max).toBe(expected * POINTS.rightReason);
  });

  it("still scores a branch the player played and then rewound away from", () => {
    const result = computeDebrief(
      s,
      played([...LINKEDIN, "wa-screen", "wa-paid", "gmail-medium", "safe"]),
    );
    expect(result.notReached).toEqual([]);
    expect(result.score.max).toBe(total * POINTS.rightReason);
  });

  it("leaves the WhatsApp and email red flags out when the player stopped on LinkedIn", () => {
    const result = computeDebrief(s, played([...LINKEDIN, "safe-early"]));
    expect(result.notReached.map((f) => f.redFlagId)).not.toContain("li-off-platform");
    expect(result.notReached.map((f) => f.redFlagId)).toContain("wa-deposit");
  });
});

/* ------------------------------------------------------------------ */
/* Discernment: spotting skill and lean                                */
/* ------------------------------------------------------------------ */

type Counts = Parameters<typeof spottingSkill>[0];
const flag = (id: string) => ({ redFlagId: id }) as DebriefResult["caught"][number];
const counts = (c: {
  caught?: number;
  spotted?: number;
  missed?: number;
  notInspected?: number;
  falseAlarms?: number;
  triage?: boolean[];
}): Counts => ({
  caught: Array.from({ length: c.caught ?? 0 }, (_, i) => flag(`c${i}`)),
  spotted: Array.from({ length: c.spotted ?? 0 }, (_, i) => flag(`s${i}`)),
  missed: Array.from({ length: c.missed ?? 0 }, (_, i) => flag(`m${i}`)),
  notInspected: Array.from({ length: c.notInspected ?? 0 }, (_, i) => flag(`n${i}`)),
  falseAlarms: Array.from({ length: c.falseAlarms ?? 0 }, (_, i) => ({ id: `f${i}`, text: "" })),
  triage: (c.triage ?? []).map((isCorrect, i) => ({
    itemId: `t${i}`,
    subject: { en: "" },
    chosen: undefined,
    correct: "legit",
    isCorrect,
    explanation: { en: "" },
  })),
});

describe("spottingSkill", () => {
  it("is 100 for catching every red flag with no false alarms", () => {
    expect(spottingSkill(counts({ caught: 4 }))).toBe(100);
  });

  it("counts a wrong-reason spot as half a hit", () => {
    expect(spottingSkill(counts({ caught: 1, spotted: 2, missed: 1 }))).toBe(50);
  });

  it("takes half a hit per false alarm and never goes below 0", () => {
    expect(spottingSkill(counts({ caught: 2, missed: 2, falseAlarms: 2 }))).toBe(25);
    expect(spottingSkill(counts({ caught: 1, missed: 5, falseAlarms: 6 }))).toBe(0);
  });

  it("counts unchecked red flags as misses", () => {
    expect(spottingSkill(counts({ caught: 1, notInspected: 1 }))).toBe(50);
  });

  it("scores restraint alone when there was nothing to catch", () => {
    expect(spottingSkill(counts({}))).toBe(100);
    expect(spottingSkill(counts({ falseAlarms: 1 }))).toBe(65);
    expect(spottingSkill(counts({ falseAlarms: 2 }))).toBe(30);
    expect(spottingSkill(counts({ falseAlarms: 3 }))).toBe(0);
  });

  it("folds in triage, one email worth one red flag", () => {
    // Flags 2/2, labels 1/2: (1 × 2 + 1) / 4.
    expect(spottingSkill(counts({ caught: 2, triage: [true, false] }))).toBe(75);
    // Nothing to flag, no false alarms, labels 3/4: (1 × 1 + 3) / 5.
    expect(spottingSkill(counts({ triage: [true, true, true, false] }))).toBe(80);
  });
});

describe("leanBand", () => {
  it("is Balanced within 0.2 of the centre", () => {
    expect(leanBand(0)).toBe("balanced");
    expect(leanBand(0.19)).toBe("balanced");
    expect(leanBand(-0.19)).toBe("balanced");
    expect(leanBand(0.2)).toBe("jumpy");
    expect(leanBand(-0.2)).toBe("trusting");
  });
});

/** A run that saw everything on screen at each visited node. */
function played(scenario: Scenario, visited: string[], flags: FlagRecord[] = []): RunRecord {
  return run({
    visited,
    seen: collectFlaggables(scenario)
      .filter((i) => !i.hidden && i.nodeIds.some((n) => visited.includes(n)))
      .map((i) => i.id),
    flags: flagsById(...flags),
  });
}

/** One flag on every sentence the player could tap on the visited nodes. */
function flagEverything(scenario: Scenario, visited: string[]): FlagRecord[] {
  const onScreen = (id: string) =>
    visited.some((nodeId) => {
      const node = scenario.nodes[nodeId];
      if (node?.kind === "thread") return node.messages.some((m) => m.id === id);
      return id.startsWith(`${nodeId}/body/`);
    });
  const out: FlagRecord[] = [];
  for (const target of textTargets(scenario)) {
    if (!onScreen(target.id)) continue;
    const text = targetText(target, "en");
    for (const range of splitSentences(text)) {
      const phrase = text.slice(range.start, range.end);
      const flag = makeFlag(scenario, target.id, { phrase, tactic: "urgency" });
      out.push({ ...flag, id: `${flag.id}-${range.start}` });
    }
  }
  return out;
}

/** Only the sentences that catch a red flag, each with the right reason. */
function flagJustRight(scenario: Scenario, visited: string[]): FlagRecord[] {
  return flagEverything(scenario, visited)
    .filter((f) => f.catches.length > 0)
    .map((f) => ({ ...f, tactic: scenario.redFlags[f.catches[0]!]!.tactic }));
}

const outcomeOf = (scenario: Scenario, id: string) => scenario.nodes[id] as OutcomeNode;

describe("lean and skill on real scenarios", () => {
  const TASK_TO_VIP = ["insta-dm", "first-payout", "tg-group", "vip-paid", "withdraw-blocked"];

  it("task scam played badly reads as too trusting with a low skill", () => {
    const s = taskScam;
    const visited = [...TASK_TO_VIP, "lost-big"];
    const fine = [
      makeFlag(s, "dm-hiring", { phrase: "Hi Rohan", tactic: "flattery" }),
      makeFlag(s, "dm-try", { phrase: "Want to try now", tactic: "urgency" }),
    ];
    const result = computeDebrief(s, played(s, visited, fine), outcomeOf(s, "lost-big"));
    expect(result.falseAlarms).toHaveLength(2);
    expect(result.caught).toHaveLength(0);
    expect(result.skill).toBe(0);
    expect(result.lean.band).toBe("trusting");
    expect(result.lean.value).toBe(-1);
  });

  it("a careful task-scam run is balanced, with a high skill", () => {
    const s = taskScam;
    const visited = ["insta-dm", "safe-early"];
    // Opens the recruiter's profile and flags the brand-new account too.
    const profile = collectFlaggables(s)
      .filter((i) => i.panelId !== undefined && i.nodeIds.includes("insta-dm"))
      .map((i) => i.id);
    const joined = makeFlag(s, "riya-joined", { tactic: s.redFlags["brand-new-account"]!.tactic });
    const r = played(s, visited, [...flagJustRight(s, visited), joined]);
    const result = computeDebrief(
      s,
      { ...r, seen: [...r.seen, ...profile] },
      outcomeOf(s, "safe-early"),
    );
    expect(result.notInspected).toHaveLength(0);
    expect(result.missed).toHaveLength(0);
    expect(result.skill).toBe(100);
    expect(result.lean).toEqual({ value: 0, band: "balanced" });
    expect(result.score.rank).toBe("eagle-eye");
  });

  it("losing money pushes the lean toward trusting", () => {
    const s = taskScam;
    const visited = [...TASK_TO_VIP, "lost-big"];
    const without = computeDebrief(s, played(s, visited));
    const withLoss = computeDebrief(s, played(s, visited), outcomeOf(s, "lost-big"));
    expect(withLoss.lean.value).toBeCloseTo(Math.max(-1, without.lean.value - 0.3), 5);
  });

  it("flagging everything on the legit study is too jumpy, with no top rank", () => {
    const s = paidUserStudy;
    const visited = ["study-invite", "booked"];
    const flags = flagEverything(s, visited);
    expect(flags.length).toBeGreaterThan(3);
    const result = computeDebrief(s, played(s, visited, flags), outcomeOf(s, "booked"));
    expect(result.falseAlarms).toHaveLength(flags.length);
    expect(result.skill).toBe(0);
    expect(result.lean.band).toBe("jumpy");
    expect(result.score.rank).not.toBe("eagle-eye");
  });

  it("trusting the legit study with no flags is balanced and full marks", () => {
    const s = paidUserStudy;
    const visited = ["study-invite", "booked"];
    const result = computeDebrief(s, played(s, visited), outcomeOf(s, "booked"));
    expect(result.skill).toBe(100);
    expect(result.lean.band).toBe("balanced");
    expect(result.score.rank).toBe("eagle-eye");
  });

  it("turning down the legit study pushes the lean toward jumpy", () => {
    const s = paidUserStudy;
    const visited = ["study-invite", "missed"];
    const result = computeDebrief(s, played(s, visited), outcomeOf(s, "missed"));
    expect(result.lean.value).toBeCloseTo(0.3, 5);
    expect(result.lean.band).toBe("jumpy");
  });

  it("flagging everything on a scam catches a lot but still reads as jumpy", () => {
    const s = taskScam;
    const visited = [...TASK_TO_VIP, "lost-big"];
    const result = computeDebrief(
      s,
      played(s, visited, flagEverything(s, visited)),
      outcomeOf(s, "lost-big"),
    );
    expect(result.spotted.length + result.caught.length).toBeGreaterThan(0);
    expect(result.lean.band).toBe("jumpy");
    expect(result.score.rank).not.toBe("eagle-eye");
  });

  it("drops the top rank when the lean is jumpy", () => {
    // Every red flag caught with the right reason, plus a false alarm: 14 of 18 points.
    const s = validScenario();
    const right = [
      makeFlag(s, "m2", { phrase: "Send ₹500", tactic: "pay-to-earn" }),
      makeFlag(s, "m3", { phrase: "Only 2", tactic: "urgency" }),
    ];
    const alarm = makeFlag(s, "m1", { phrase: "Hello", tactic: "urgency" });
    const r = run({
      seen: ["m1", "m2", "m3"],
      flags: flagsById(...right, alarm),
      visited: ["start", "follow-up"],
    });
    const result = computeDebrief(s, r);
    expect(rankFor(result.score.points, result.score.max, 1)).toBe("eagle-eye");
    expect(result.lean.band).toBe("jumpy");
    expect(result.score.rank).toBe("sharp");
  });

  it("folds the inbox labels into the skill", () => {
    const s = inboxTriage;
    const items = Object.values(s.nodes).flatMap((n) => (n.kind === "triage" ? n.items : []));
    const allRight = Object.fromEntries(items.map((i) => [i.id, i.correct]));
    const visited = Object.keys(s.nodes).slice(0, 1);
    const right = computeDebrief(s, run({ visited, classifications: allRight }));
    const wrong = computeDebrief(s, run({ visited, classifications: {} }));
    expect(right.skill).toBeGreaterThan(wrong.skill);
  });
});

describe("cleanItemsSeen", () => {
  it("counts only seen items with no red flag", () => {
    const s = validScenario();
    expect(cleanItemsSeen(s, { seen: ["m1", "m2", "m3"] })).toBe(1);
    expect(cleanItemsSeen(s, { seen: [] })).toBe(0);
  });

  it("leaves out a message whose phrases carry red flags", () => {
    const s = richScenario();
    const seen = collectFlaggables(s).map((i) => i.id);
    const ids = collectFlaggables(s)
      .filter((i) => i.redFlagId === undefined)
      .map((i) => i.id);
    expect(ids).toContain("dm-1");
    expect(cleanItemsSeen(s, { seen })).toBe(ids.length - 1);
  });

  it("is used for the false-alarm rate", () => {
    const s = validScenario();
    const alarm = makeFlag(s, "m1", { phrase: "Hello", tactic: "urgency" });
    const r = run({ seen: ["m1", "m2"], flags: flagsById(alarm), visited: ["start"] });
    const result = computeDebrief(s, r);
    // 1 false alarm on 1 clean item, 1 of 1 red flag missed: 1 − 1 = 0.
    expect(lean(result, s, r).value).toBe(0);
  });
});
