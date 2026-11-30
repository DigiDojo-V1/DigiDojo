"use client";

import { ChevronRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { DISPLAY, MONO } from "@/components/landing/styles";
import { useT, useText } from "@/i18n/hooks";
import { DURATION, EASE, SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { Scenario } from "../schema";
import type { DebriefFlag, DebriefResult } from "../scoring";
import { BeatLayout } from "./BeatLayout";
import { OutlineFill, QuoteLine } from "./parts";

type StickerStatus = "caught" | "spotted" | "missed" | "notInspected";

interface Sticker {
  flag: DebriefFlag;
  status: StickerStatus;
}

const STATUS_LABEL = {
  caught: "debrief.caught",
  spotted: "debrief.spotted",
  missed: "debrief.missed",
  notInspected: "debrief.notInspected",
} as const satisfies Record<StickerStatus, string>;

/** Caught first, then the rest: successes before failures. */
export function stickersFor(result: DebriefResult): Sticker[] {
  return [
    ...result.caught.map((flag) => ({ flag, status: "caught" as const })),
    ...result.spotted.map((flag) => ({ flag, status: "spotted" as const })),
    ...result.missed.map((flag) => ({ flag, status: "missed" as const })),
    ...result.notInspected.map((flag) => ({ flag, status: "notInspected" as const })),
  ];
}

/**
 * Beat 2: the trick revealed (the primer's title and body, finally shown), then one tactic
 * sticker per red flag, one at a time. False alarms are quiet grey chips.
 */
export function WhyItWorked({
  header,
  scenario,
  result,
  instant,
  onSkip,
}: {
  header: ReactNode;
  scenario: Scenario;
  result: DebriefResult;
  instant: boolean;
  onSkip: () => void;
}) {
  const t = useT();
  const text = useText();
  const stickers = stickersFor(result);
  const [index, setIndex] = useState(0);
  const current = stickers[index];
  const primer = scenario.primer;

  const main = (
    <div className="space-y-8">
      {primer !== undefined && (
        <section>
          <p className={cn(MONO, "text-brand")}>{t("debrief.trick")}</p>
          <h3 className={cn(DISPLAY, "mt-2 text-[clamp(44px,12vw,72px)] leading-[0.88]")}>
            <OutlineFill
              text={text(primer.title)}
              filled
              animated={!instant}
              duration={DURATION.story}
            />
          </h3>
          <p className="mt-3 text-lg leading-relaxed text-ink/75">{text(primer.body)}</p>
        </section>
      )}

      {stickers.length === 0 && !scenario.legit && (
        <p className="text-base text-ink/65">{t("debrief.noStickers")}</p>
      )}

      {current !== undefined && (
        <section aria-live="polite">
          <div className="flex items-center justify-between gap-3">
            <p className={cn(MONO, "text-ink/55")}>
              {t("debrief.flagCount")(index + 1, stickers.length)}
            </p>
            <div className="flex gap-1.5" aria-hidden>
              {stickers.map((s, i) => (
                <span
                  key={s.flag.redFlagId}
                  className={cn("size-2 rounded-full", i === index ? "bg-ink" : "bg-ink/20")}
                />
              ))}
            </div>
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={current.flag.redFlagId}
              initial={instant ? { opacity: 0 } : { opacity: 0, x: 24, rotate: -1 }}
              animate={{ opacity: 1, x: 0, rotate: -1.5 }}
              exit={{ opacity: 0, transition: { duration: DURATION.instant } }}
              transition={instant ? { duration: DURATION.quick } : SPRING.house}
              className="mt-3 rounded-2xl bg-paper px-5 py-5 ring-1 ring-ink/15"
            >
              <span
                className={cn(
                  MONO,
                  "inline-block rounded-full px-2.5 py-1",
                  current.status === "caught"
                    ? "bg-safe/12 text-safe"
                    : "bg-amber-500/15 text-amber-800",
                )}
              >
                {t(STATUS_LABEL[current.status])}
              </span>
              <p className={cn(DISPLAY, "mt-3 text-[clamp(38px,10vw,56px)] leading-[0.9]")}>
                <OutlineFill
                  text={t(`tactic.${current.flag.tactic}.label`)}
                  filled={current.status === "caught" || current.status === "spotted"}
                  animated={!instant}
                />
              </p>
              <p className="mt-2 text-base leading-snug text-ink/75">
                {t(`tactic.${current.flag.tactic}.short`)}
              </p>
            </motion.div>
          </AnimatePresence>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
            {index < stickers.length - 1 && (
              <button
                type="button"
                onClick={() => setIndex(index + 1)}
                className="tap-target inline-flex h-11 items-center gap-1 rounded-full bg-ink px-5 text-sm font-semibold text-paper-card transition active:scale-[0.98]"
              >
                {t("debrief.nextFlag")} <ChevronRight aria-hidden className="size-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onSkip}
              className="tap-target text-sm font-semibold underline decoration-ink/30 underline-offset-4 hover:decoration-ink"
            >
              {t("debrief.skipToSummary")}
            </button>
          </div>
        </section>
      )}
    </div>
  );

  const evidence =
    current === undefined && result.falseAlarms.length === 0 ? undefined : (
      <div className="space-y-6">
        {current !== undefined && (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={current.flag.redFlagId}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: DURATION.instant } }}
              transition={{ duration: DURATION.quick, ease: EASE.out }}
            >
              <p className={cn(MONO, "text-ink/55")}>
                {text(current.flag.label)} · {t(`debrief.where.${current.flag.where}`)}
              </p>
              <QuoteLine className="mt-2">
                {current.flag.player?.text ?? text(current.flag.evidenceText)}
              </QuoteLine>
            </motion.div>
          </AnimatePresence>
        )}
        {result.falseAlarms.length > 0 && (
          <section>
            <h3 className={cn(MONO, "text-ink/55")}>{t("debrief.fineTitle")}</h3>
            <ul className="mt-2 flex flex-col gap-2">
              {result.falseAlarms.map((alarm) => (
                <li
                  key={alarm.id}
                  className="rounded-2xl bg-ink/5 px-3 py-2 text-sm leading-snug text-ink/65"
                >
                  <span className="font-semibold">{t("debrief.fine")}</span>
                  <span className="line-clamp-2">“{alarm.text}”</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    );

  return <BeatLayout header={header} main={main} evidence={evidence} />;
}
