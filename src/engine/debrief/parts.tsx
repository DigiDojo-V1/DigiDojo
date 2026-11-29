"use client";

import { animate, motion, useReducedMotion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";
import { DISPLAY, MONO, NUMERALS, OUTLINE, SERIF } from "@/components/landing/styles";
import { useT } from "@/i18n/hooks";
import { DURATION, EASE, SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { DebriefLean, LeanBand } from "../scoring";

/** True when motion should be skipped: the OS asks for reduced motion. */
export function useStill(): boolean {
  return useReducedMotion() === true;
}

/**
 * A beat's chapter header: a numeral and a Bebas title. It animates in the first time the beat
 * opens (`enter`), and shows still after that.
 */
export function ChapterHeader({
  index,
  title,
  enter,
}: {
  index: number;
  title: string;
  enter: boolean;
}) {
  const still = useStill();
  const animateIn = enter && !still;
  return (
    <motion.header
      initial={animateIn ? { opacity: 0, y: 10 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DURATION.move, ease: EASE.out }}
      className="flex items-baseline gap-3"
    >
      <span className={cn(NUMERALS, "text-[22px] leading-none font-medium text-brand")}>
        {String(index + 1).padStart(2, "0")}
      </span>
      <h2 className={cn(DISPLAY, "text-[clamp(30px,7vw,44px)] leading-[0.9]")}>{title}</h2>
    </motion.header>
  );
}

/**
 * The landing's outline-to-fill lettering: the outline is always there, and the filled copy
 * wipes in from the left when `filled`. `animated` false shows the end state at once.
 */
export function OutlineFill({
  text,
  filled,
  animated,
  duration = DURATION.move,
  className,
}: {
  text: string;
  filled: boolean;
  animated: boolean;
  duration?: number;
  className?: string;
}) {
  return (
    <span className={cn("relative inline-block [--outline:var(--color-ink)]", className)}>
      <span className={OUTLINE}>{text}</span>
      {filled && (
        <motion.span
          aria-hidden
          className="absolute inset-0"
          initial={animated ? { clipPath: "inset(-10% 100% -10% 0%)" } : false}
          animate={{ clipPath: "inset(-10% 0% -10% 0%)" }}
          transition={{ duration, ease: EASE.out }}
        >
          {text}
        </motion.span>
      )}
    </span>
  );
}

/** Counts up from 0 to `value` once. Shows `value` at once when `instant`. */
export function CountUp({ value, instant }: { value: number; instant: boolean }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (instant) return;
    const controls = animate(0, value, {
      duration: DURATION.storyLong,
      ease: EASE.out,
      onUpdate: (v) => setShown(Math.round(v)),
    });
    return () => controls.stop();
  }, [value, instant]);
  return <>{instant ? value : shown}</>;
}

const BAND_LABEL = {
  trusting: "lean.trusting",
  balanced: "lean.balanced",
  jumpy: "lean.jumpy",
} as const satisfies Record<LeanBand, string>;

const BAND_VERDICT = {
  trusting: "lean.verdict.trusting",
  balanced: "lean.verdict.balanced",
  jumpy: "lean.verdict.jumpy",
} as const satisfies Record<LeanBand, string>;

/**
 * Too trusting · Balanced · Too jumpy, with a needle that springs from the centre to the
 * player's lean. Still under reduced motion or once skipped.
 */
export function LeanMeter({ lean, instant }: { lean: DebriefLean; instant: boolean }) {
  const t = useT();
  const pct = ((lean.value + 1) / 2) * 100;
  const label = t(BAND_LABEL[lean.band]);
  return (
    <div>
      <p className={cn(MONO, "text-ink/55")}>{t("lean.title")}</p>
      {/* The moving layer is as wide as the track, so the padding box clips it at the ends. */}
      <div role="img" aria-label={t("lean.aria")(label)} className="mt-2 overflow-hidden px-3 py-1">
        <div className="relative h-8">
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-ink/10" />
          {/* Balanced is |lean| < 0.2: 40% to 60% of the track. */}
          <div className="absolute top-1/2 left-[40%] h-1.5 w-[20%] -translate-y-1/2 rounded-full bg-ink/25" />
          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            initial={instant ? false : { x: "50%" }}
            animate={{ x: `${pct}%` }}
            transition={SPRING.house}
          >
            <span className="absolute top-0 left-0 h-full w-[3px] -translate-x-1/2 rounded-full bg-ink" />
            <span className="absolute top-1/2 left-0 size-3 -translate-1/2 rounded-full bg-brand ring-2 ring-paper-card" />
          </motion.div>
        </div>
      </div>
      <div className="mt-1 grid grid-cols-3 text-xs">
        {(["trusting", "balanced", "jumpy"] as const).map((band, i) => (
          <span
            key={band}
            className={cn(
              i === 1 ? "text-center" : i === 2 ? "text-right" : "",
              band === lean.band ? "font-semibold text-ink" : "text-ink/50",
            )}
          >
            {t(BAND_LABEL[band])}
          </span>
        ))}
      </div>
      <p className="mt-3 text-base leading-snug">{t(BAND_VERDICT[lean.band])}</p>
    </div>
  );
}

/** The rank as a slightly tilted stamp, its letters filling in. */
export function RankStamp({ label, instant }: { label: string; instant: boolean }) {
  const t = useT();
  return (
    <div className="flex items-center gap-3">
      <p className={cn(MONO, "text-ink/55")}>{t("debrief.rankLabel")}</p>
      <motion.span
        initial={instant ? false : { opacity: 0, scale: 1.25 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ ...SPRING.house, delay: instant ? 0 : 0.2 }}
        className="inline-block -rotate-3 rounded-lg px-3 pt-1.5 pb-0.5 ring-2 ring-ink"
      >
        <OutlineFill
          text={label}
          filled
          animated={!instant}
          className={cn(DISPLAY, "text-[34px] leading-none")}
        />
      </motion.span>
    </div>
  );
}

/** A quoted line from the chat, in the serif. */
export function QuoteLine({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <blockquote className={cn(SERIF, "text-[20px] leading-snug text-ink/85 italic", className)}>
      “{children}”
    </blockquote>
  );
}
