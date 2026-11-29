import type { LocalizedText, OutcomeNode, OutcomeResult } from "./schema";

/** Outcomes that show the First-Hour card: something was taken. */
export const FIRST_HOUR_RESULTS: readonly OutcomeResult[] = ["loss", "partial-loss", "compromised"];

export function needsFirstHour(outcome: OutcomeNode): boolean {
  return FIRST_HOUR_RESULTS.includes(outcome.result);
}

/** Whether the money drain plays before this outcome's card. */
export function hasDrain(outcome: OutcomeNode): boolean {
  return (outcome.moneyDelta ?? 0) < 0 || (outcome.cascade?.length ?? 0) > 0;
}

/** One banner in the drain: a debit (amount > 0), a credit back (amount < 0) or an access alert. */
export type DrainBanner =
  | { kind: "debit" | "credit"; text: LocalizedText; amount: number }
  | { kind: "alert"; text: LocalizedText }
  /** No cascade: one debit for the whole loss, worded by the UI string `drain.debitFallback`. */
  | { kind: "fallback"; amount: number };

/** The banners to stack in: the outcome's cascade, or one fallback debit for the whole loss. */
export function drainBanners(outcome: OutcomeNode): DrainBanner[] {
  if (outcome.cascade !== undefined && outcome.cascade.length > 0) {
    return outcome.cascade.map((item) =>
      item.amount === undefined
        ? { kind: "alert", text: item.text }
        : { kind: item.amount > 0 ? "debit" : "credit", text: item.text, amount: item.amount },
    );
  }
  const lost = -(outcome.moneyDelta ?? 0);
  return lost > 0 ? [{ kind: "fallback", amount: lost }] : [];
}

/**
 * What the number roll counts between. With a starting balance it rolls the balance down;
 * without one, the lost amount counts up from ₹0. No roll when no money moved.
 */
export function drainRoll(
  outcome: OutcomeNode,
): { from: number; to: number; mode: "balance" | "lost" } | undefined {
  const delta = outcome.moneyDelta ?? 0;
  if (delta >= 0) return undefined;
  if (outcome.balanceBefore !== undefined) {
    return { from: outcome.balanceBefore, to: outcome.balanceBefore + delta, mode: "balance" };
  }
  return { from: 0, to: -delta, mode: "lost" };
}

/** Banner stagger: about 600 ms for the whole stack, at most 4 banners. Seconds. */
export function bannerDelay(index: number, count: number): number {
  if (count <= 1) return 0;
  return (index * 0.6) / count;
}
