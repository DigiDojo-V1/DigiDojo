"use client";

import { useCallback, useMemo, useState, type KeyboardEvent } from "react";

/**
 * Motion tokens for DigiDojo's own layers (outcome, debrief, flagging, panels). Fake app shells
 * keep their real app's timing instead. Seconds, as `motion` expects.
 */
export const DURATION = {
  /** Taps. */
  instant: 0.1,
  /** Chips and popovers. */
  quick: 0.2,
  /** Sheets (usually as `SPRING.house`). */
  move: 0.3,
  /** Hero beats only, at most one per screen. */
  story: 0.6,
  storyLong: 1.2,
} as const;

export const EASE = {
  /** UI entering or responding. */
  out: [0.22, 1, 0.36, 1],
  /** Money leaving: slow at first, then faster. */
  in: [0.55, 0, 0.9, 0.4],
  inOut: [0.65, 0, 0.35, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>;

export const SPRING = {
  /** Spatial, with a slight overshoot: every DigiDojo-layer sheet, popover and card. */
  house: { type: "spring", stiffness: 420, damping: 32, mass: 1 },
  /** Critically damped, for effects that must not bounce. */
  settle: { type: "spring", stiffness: 300, damping: 2 * Math.sqrt(300), mass: 1 },
} as const;

/** Delay for the item at `index` in a stagger, capped so long lists don't drag. Seconds. */
export function staggerDelay(
  index: number,
  { step = 0.04, cap = 0.4 }: { step?: number; cap?: number } = {},
): number {
  return Math.min(Math.max(0, index) * step, cap);
}

/** Whether a key press should skip an animation (Enter or Space). */
export function isSkipKey(key: string): boolean {
  return key === "Enter" || key === " " || key === "Spacebar";
}

/**
 * Lets the player tap (or press Enter or Space) to jump a hero sequence to its end state.
 * Spread `bind` on the container; read `skipped` to render the end state.
 */
export function useSkippable(): {
  skipped: boolean;
  skip: () => void;
  bind: {
    onClick: () => void;
    onKeyDown: (event: KeyboardEvent) => void;
    tabIndex: number;
  };
} {
  const [skipped, setSkipped] = useState(false);
  const skip = useCallback(() => setSkipped(true), []);
  const bind = useMemo(
    () => ({
      // A click, not pointerdown: the screen underneath must not receive the same tap.
      onClick: skip,
      onKeyDown: (event: KeyboardEvent) => {
        if (!isSkipKey(event.key)) return;
        event.preventDefault();
        skip();
      },
      tabIndex: 0,
    }),
    [skip],
  );
  return { skipped, skip, bind };
}
