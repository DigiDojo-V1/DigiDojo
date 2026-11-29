import { describe, expect, it } from "vitest";
import { drainBanners, drainRoll, hasDrain, needsFirstHour } from "@/engine/drain";
import { OutcomeNodeSchema, ScenarioSchema, type OutcomeNode } from "@/engine/schema";
import { validScenarioInput } from "./fixtures";

function outcome(input: Record<string, unknown>): OutcomeNode {
  return OutcomeNodeSchema.parse({ kind: "outcome", title: "T", body: "B", ...input });
}

function errorsWithLost(lost: Record<string, unknown>): string[] {
  const s = validScenarioInput();
  s.nodes.lost = { ...s.nodes.lost, ...lost } as typeof s.nodes.lost;
  const result = ScenarioSchema.safeParse(s);
  return result.success ? [] : result.error.issues.map((i) => i.message);
}

describe("cascade graph check", () => {
  it("accepts debits that add up to the loss", () => {
    expect(
      errorsWithLost({
        cascade: [
          { text: "A/c XX4821 debited ₹400", amount: 400 },
          { text: "A/c XX4821 debited ₹600", amount: 600 },
        ],
      }),
    ).toEqual([]);
  });

  it("counts a negative amount as money that came back", () => {
    expect(
      errorsWithLost({
        cascade: [
          { text: "₹200 credited", amount: -200 },
          { text: "₹1,200 debited", amount: 1200 },
        ],
      }),
    ).toEqual([]);
  });

  it("rejects debits that don't add up to the loss", () => {
    expect(errorsWithLost({ cascade: [{ text: "debited ₹900", amount: 900 }] })).toContainEqual(
      expect.stringContaining("add up to 900, but the outcome loses 1000"),
    );
  });

  it("skips the sum when any item is an access alert", () => {
    expect(
      errorsWithLost({
        cascade: [{ text: "debited ₹900", amount: 900 }, { text: "New login from a new device" }],
      }),
    ).toEqual([]);
  });

  it("rejects a cascade on a safe outcome", () => {
    const s = validScenarioInput();
    s.nodes.safe = { ...s.nodes.safe, cascade: [{ text: "Hi" }] } as typeof s.nodes.safe;
    const result = ScenarioSchema.safeParse(s);
    expect(result.success).toBe(false);
  });

  it("rejects more than four alerts and an empty cascade", () => {
    const five = Array.from({ length: 5 }, (_, i) => ({ text: `Alert ${i}` }));
    expect(OutcomeNodeSchema.safeParse({ ...baseLoss(), cascade: five }).success).toBe(false);
    expect(OutcomeNodeSchema.safeParse({ ...baseLoss(), cascade: [] }).success).toBe(false);
  });

  it("checks balanceBefore against the loss", () => {
    expect(errorsWithLost({ balanceBefore: 5000 })).toEqual([]);
    expect(errorsWithLost({ balanceBefore: 500 })).toContainEqual(
      expect.stringContaining("smaller than the money lost"),
    );
    expect(errorsWithLost({ balanceBefore: 5000, moneyDelta: undefined })).toContainEqual(
      expect.stringContaining("needs a negative moneyDelta"),
    );
  });

  it("keeps both fields optional", () => {
    expect(errorsWithLost({})).toEqual([]);
  });
});

function baseLoss() {
  return { kind: "outcome", result: "loss", title: "T", body: "B", moneyDelta: -1000 };
}

describe("drain helpers", () => {
  it("drains for money lost or a cascade, and not for safe outcomes", () => {
    expect(hasDrain(outcome({ result: "loss", moneyDelta: -100 }))).toBe(true);
    expect(hasDrain(outcome({ result: "compromised", cascade: [{ text: "New login" }] }))).toBe(
      true,
    );
    expect(hasDrain(outcome({ result: "safe" }))).toBe(false);
    expect(hasDrain(outcome({ result: "safe", moneyDelta: 500 }))).toBe(false);
  });

  it("shows the First-Hour card for loss, partial loss and compromise only", () => {
    expect(needsFirstHour(outcome({ result: "partial-loss" }))).toBe(true);
    expect(needsFirstHour(outcome({ result: "compromised" }))).toBe(true);
    expect(needsFirstHour(outcome({ result: "missed-opportunity" }))).toBe(false);
  });

  it("falls back to one banner for the whole loss", () => {
    expect(drainBanners(outcome({ result: "loss", moneyDelta: -200000 }))).toEqual([
      { kind: "fallback", amount: 200000 },
    ]);
  });

  it("sorts cascade items into debits, credits and alerts", () => {
    const banners = drainBanners(
      outcome({
        result: "loss",
        moneyDelta: -800,
        cascade: [{ text: "back", amount: -200 }, { text: "out", amount: 1000 }, { text: "login" }],
      }),
    );
    expect(banners.map((b) => b.kind)).toEqual(["credit", "debit", "alert"]);
  });

  it("rolls a balance down, or counts the loss up from zero", () => {
    expect(drainRoll(outcome({ result: "loss", moneyDelta: -1000, balanceBefore: 4000 }))).toEqual({
      from: 4000,
      to: 3000,
      mode: "balance",
    });
    expect(drainRoll(outcome({ result: "loss", moneyDelta: -1000 }))).toEqual({
      from: 0,
      to: 1000,
      mode: "lost",
    });
    expect(drainRoll(outcome({ result: "compromised" }))).toBeUndefined();
  });
});
