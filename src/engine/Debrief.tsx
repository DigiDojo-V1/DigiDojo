"use client";

import { ChevronLeft, ChevronRight, ListChecks } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { BIG_BUTTON, CardBack, OUTLINE_BUTTON, ScreenCard } from "@/components/home/ScreenCard";
import { DISPLAY, MONO } from "@/components/landing/styles";
import { useT, useText } from "@/i18n/hooks";
import { DURATION, SPRING, useSkippable } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { AllFlagsSheet } from "./debrief/AllFlagsSheet";
import { NextTime } from "./debrief/BeatNextTime";
import { WhatHappened } from "./debrief/BeatWhatHappened";
import { WhyItWorked } from "./debrief/BeatWhy";
import { ChapterHeader, useStill } from "./debrief/parts";
import { scenarioKey } from "./keys";
import { OUTCOME_STYLE } from "./outcome-style";
import type { OutcomeNode, Scenario } from "./schema";
import { computeDebrief, type RunRecord } from "./scoring";
import { useProgressStore } from "./store";

interface DebriefProps {
  scenario: Scenario;
  outcome: OutcomeNode | undefined;
  run: RunRecord;
  backHref: string;
  onReplay: () => void;
  /** Back to where the player could have stopped, when the outcome has a rewind point. */
  onRewind?: () => void;
}

const BEATS = 3;
/** A horizontal swipe longer than this (px), and mostly sideways, changes beat. */
const SWIPE = 60;

/** Typing in a field must not change beats. */
function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

/**
 * The debrief in three short beats, an after-action review under a minute: what happened
 * (successes first, spotting skill, lean, rank), why it worked (the trick, one tactic sticker
 * per red flag) and next time (the rule, an exit line, the real-world action). Every detail of
 * the old long page lives in the "See all flags" sheet.
 */
export function Debrief({ scenario, outcome, run, backHref, onReplay, onRewind }: DebriefProps) {
  const t = useT();
  const text = useText();
  const still = useStill();
  const markComplete = useProgressStore((s) => s.markComplete);
  const key = scenarioKey(scenario.dojoId, scenario.id);
  const [beat, setBeat] = useState(0);
  const [direction, setDirection] = useState(1);
  const [sheetOpen, setSheetOpen] = useState(false);
  // Times each beat has been opened. Its chapter header animates in on the first only.
  const [visits, setVisits] = useState<readonly number[]>([1, 0, 0]);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  // Reaching the debrief completes the scenario.
  useEffect(() => markComplete(key), [key, markComplete]);

  const result = useMemo(() => computeDebrief(scenario, run, outcome), [scenario, run, outcome]);
  // A call-only run with nothing flagged has no flag score: the call's own score says it all.
  const showScore =
    Object.keys(run.liveCalls ?? {}).length === 0 ||
    result.score.max > 0 ||
    result.falseAlarms.length > 0;

  const go = (next: number) => {
    const to = Math.min(BEATS - 1, Math.max(0, next));
    if (to === beat) return;
    setDirection(to > beat ? 1 : -1);
    setBeat(to);
    setVisits((v) => v.map((n, i) => (i === to ? n + 1 : n)));
  };
  const goRef = useRef(go);
  const beatRef = useRef(beat);
  useLayoutEffect(() => {
    goRef.current = go;
    beatRef.current = beat;
  });

  // Arrow keys move between beats on desktop.
  useEffect(() => {
    if (sheetOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === "ArrowRight") goRef.current(beatRef.current + 1);
      if (event.key === "ArrowLeft") goRef.current(beatRef.current - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheetOpen]);
  // Each beat opens at the top of the card.
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
  }, [beat]);

  const onPointerDown = (event: PointerEvent) => {
    swipe.current =
      event.pointerType === "touch" && !isTyping(event.target)
        ? { x: event.clientX, y: event.clientY }
        : null;
  };
  const onPointerUp = (event: PointerEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (start === null) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    go(beat + (dx < 0 ? 1 : -1));
  };

  const titles = [
    t("debrief.beat1"),
    scenario.legit ? t("debrief.beat2Legit") : t("debrief.beat2"),
    t("debrief.beat3"),
  ];
  const header = (i: number) => (
    <ChapterHeader index={i} title={titles[i]!} enter={visits[i] === 1} />
  );
  const style = outcome !== undefined ? OUTCOME_STYLE[outcome.result] : undefined;

  return (
    <ScreenCard width="wide" className="bg-paper-card text-ink lg:max-w-[1120px] lg:p-12">
      <div className="flex items-center gap-2">
        <CardBack href={backHref} label={t("nav.backToDojo")} />
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="tap-target ml-auto inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold ring-1 ring-ink/15 transition hover:bg-ink/5"
        >
          <ListChecks aria-hidden className="size-4" /> {t("debrief.seeAll")}
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className={cn(MONO, "text-ink/55")}>{t("debrief.eyebrow")}</p>
        {outcome !== undefined && style !== undefined && (
          <p className={cn(MONO, style.tone)}>· {t(`outcome.${outcome.result}`)}</p>
        )}
      </div>
      <h1 className={cn(DISPLAY, "mt-2 text-[clamp(28px,6vw,40px)] leading-[0.92] text-ink/80")}>
        {text(scenario.title)}
      </h1>

      <nav aria-label={t("debrief.beatsAria")} className="mt-5 flex gap-2">
        {titles.map((title, i) => (
          <button
            key={i}
            type="button"
            onClick={() => go(i)}
            aria-label={t("debrief.goTo")(title)}
            aria-current={i === beat ? "step" : undefined}
            className="group tap-target flex h-6 flex-1 items-center"
          >
            <span
              className={cn(
                "h-1.5 w-full rounded-full transition-colors duration-200",
                i === beat ? "bg-ink" : i < beat ? "bg-ink/45" : "bg-ink/15",
              )}
            />
          </button>
        ))}
      </nav>

      <div
        className="mt-6 touch-pan-y"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (swipe.current = null)}
      >
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={beat}
            custom={direction}
            initial={still ? { opacity: 0 } : { opacity: 0, x: 28 * direction }}
            animate={{ opacity: 1, x: 0 }}
            exit={
              still
                ? { opacity: 0, transition: { duration: DURATION.instant } }
                : { opacity: 0, x: -16 * direction, transition: { duration: DURATION.instant } }
            }
            transition={still ? { duration: DURATION.quick } : SPRING.house}
          >
            <Beat
              index={beat}
              header={header(beat)}
              scenario={scenario}
              scenarioKey={key}
              outcome={outcome}
              run={run}
              result={result}
              showScore={showScore}
              still={still}
              backHref={backHref}
              onReplay={onReplay}
              onRewind={onRewind}
              onSkip={() => go(BEATS - 1)}
            />
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="mt-8 flex gap-3">
        {beat > 0 && (
          <button
            type="button"
            onClick={() => go(beat - 1)}
            className={cn(OUTLINE_BUTTON, "h-14 w-auto flex-none px-6")}
          >
            <ChevronLeft aria-hidden className="size-4" /> {t("debrief.back")}
          </button>
        )}
        {beat < BEATS - 1 && (
          <button
            type="button"
            onClick={() => go(beat + 1)}
            className={cn(BIG_BUTTON, "flex-1 lg:ml-auto lg:max-w-sm")}
          >
            {t("debrief.next")} <ChevronRight aria-hidden className="size-4" />
          </button>
        )}
      </div>

      <AllFlagsSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        scenario={scenario}
        result={result}
        showScore={showScore}
      />
    </ScreenCard>
  );
}

/**
 * The current beat. Its own `useSkippable`, so a tap anywhere in it jumps that beat's hero
 * animation to its end state.
 */
function Beat({
  index,
  still,
  onSkip,
  ...props
}: {
  index: number;
  header: ReactNode;
  scenario: Scenario;
  scenarioKey: string;
  outcome: OutcomeNode | undefined;
  run: RunRecord;
  result: ReturnType<typeof computeDebrief>;
  showScore: boolean;
  still: boolean;
  backHref: string;
  onReplay: () => void;
  onRewind?: () => void;
  onSkip: () => void;
}) {
  const { skipped, skip } = useSkippable();
  const instant = still || skipped;
  return (
    // A tap only skips animations; buttons inside still get their own click.
    <div onClick={skip}>
      {index === 0 && <WhatHappened {...props} instant={instant} />}
      {index === 1 && <WhyItWorked {...props} instant={instant} onSkip={onSkip} />}
      {index === 2 && <NextTime {...props} instant={instant} />}
    </div>
  );
}
