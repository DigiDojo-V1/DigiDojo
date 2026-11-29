"use client";

import Link from "next/link";
import { Check, Phone, RotateCcw } from "lucide-react";
import { motion } from "motion/react";
import { useId, useState, type ReactNode } from "react";
import { BIG_BUTTON, OUTLINE_BUTTON } from "@/components/home/ScreenCard";
import { MONO, SERIF } from "@/components/landing/styles";
import { useT, useText } from "@/i18n/hooks";
import { DURATION, EASE } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { needsFirstHour } from "../drain";
import { FirstHourCard } from "../FirstHourCard";
import type { OutcomeNode, Scenario } from "../schema";
import { EXIT_LINE_MAX, useProgressStore } from "../store";
import { BeatLayout } from "./BeatLayout";

/**
 * Beat 3: the rule as the screen's hero, an exit line the player can make their own and save,
 * the real-world action (plus the First-Hour card after a loss), and the way out.
 */
export function NextTime({
  header,
  scenario,
  scenarioKey,
  outcome,
  instant,
  backHref,
  onReplay,
  onRewind,
}: {
  header: ReactNode;
  scenario: Scenario;
  scenarioKey: string;
  outcome: OutcomeNode | undefined;
  instant: boolean;
  backHref: string;
  onReplay: () => void;
  onRewind?: () => void;
}) {
  const t = useT();
  const text = useText();

  const main = (
    <div className="space-y-8">
      <section>
        <p className={cn(MONO, "text-brand")}>{t("debrief.rule")}</p>
        <motion.p
          initial={instant ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DURATION.story, ease: EASE.out }}
          className={cn(SERIF, "mt-3 text-[clamp(32px,7.5vw,52px)] leading-[1.05] text-ink")}
        >
          {text(scenario.debrief.rule)}
        </motion.p>
      </section>
      <ExitLine
        scenarioKey={scenarioKey}
        suggested={scenario.debrief.exitLine === undefined ? "" : text(scenario.debrief.exitLine)}
      />
    </div>
  );

  const evidence = (
    <div className="space-y-5">
      <section className="flex gap-3">
        <Phone aria-hidden className="mt-1 size-4 shrink-0 text-ink/60" />
        <div>
          <h3 className={cn(MONO, "text-ink/55")}>{t("debrief.inRealLife")}</h3>
          <p className="mt-1.5 text-base leading-relaxed">
            {text(scenario.debrief.realWorldAction)}
          </p>
        </div>
      </section>
      {outcome !== undefined && needsFirstHour(outcome) && <FirstHourCard />}
    </div>
  );

  const footer = (
    <div className="grid gap-3 pt-2 sm:grid-cols-2">
      <Link href={backHref} className={cn(BIG_BUTTON, "sm:order-2")}>
        {t("nav.backToDojo")}
      </Link>
      <button type="button" onClick={onReplay} className={cn(OUTLINE_BUTTON, "sm:order-1")}>
        <RotateCcw aria-hidden className="size-4" /> {t("debrief.playAgain")}
      </button>
      {onRewind !== undefined && (
        <button
          type="button"
          onClick={onRewind}
          className={cn(OUTLINE_BUTTON, "sm:order-3 sm:col-span-2")}
        >
          <RotateCcw aria-hidden className="size-4 -scale-x-100" /> {t("outcome.rewind")}
        </button>
      )}
    </div>
  );

  return <BeatLayout header={header} main={main} evidence={evidence} footer={footer} />;
}

/** A line the player edits and saves. Stored per scenario; it's free text, never a secret. */
function ExitLine({ scenarioKey, suggested }: { scenarioKey: string; suggested: string }) {
  const t = useT();
  const id = useId();
  const saved = useProgressStore((s) => s.exitLines[scenarioKey]);
  const setExitLine = useProgressStore((s) => s.setExitLine);
  const [draft, setDraft] = useState(() => saved ?? suggested);
  const isSaved = saved !== undefined && saved === draft.trim();

  return (
    <section>
      <label htmlFor={id} className={cn(MONO, "text-ink/55")}>
        {t("debrief.exitTitle")}
      </label>
      <p className="mt-1 text-sm text-ink/60">{t("debrief.exitHint")}</p>
      <textarea
        id={id}
        value={draft}
        maxLength={EXIT_LINE_MAX}
        rows={2}
        placeholder={t("debrief.exitPlaceholder")}
        onChange={(e) => setDraft(e.target.value)}
        className="mt-2 w-full resize-none rounded-2xl bg-white px-4 py-3 text-lg leading-snug ring-1 ring-ink/15 outline-none placeholder:text-ink/40 focus-visible:ring-2 focus-visible:ring-ink/50"
      />
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          disabled={draft.trim() === "" || isSaved}
          onClick={() => setExitLine(scenarioKey, draft.trim())}
          className="tap-target inline-flex h-11 items-center gap-1.5 rounded-full bg-ink px-5 text-sm font-semibold text-paper-card transition active:scale-[0.98] disabled:opacity-40"
        >
          {t("debrief.exitSave")}
        </button>
        {isSaved && (
          <span className="flex items-center gap-1 text-sm font-medium" role="status">
            <Check aria-hidden className="size-4" strokeWidth={3} /> {t("debrief.exitSaved")}
          </span>
        )}
      </div>
    </section>
  );
}
