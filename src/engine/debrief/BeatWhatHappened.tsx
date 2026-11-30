"use client";

import { Check } from "lucide-react";
import { MONO, NUMERALS } from "@/components/landing/styles";
import { useT, useText } from "@/i18n/hooks";
import { cn } from "@/lib/utils";
import { CallReportCard } from "../CallReportCard";
import type { Scenario } from "../schema";
import type { DebriefResult, RunRecord } from "../scoring";
import { CountUp, LeanMeter, QuoteLine, RankStamp } from "./parts";
import { BeatLayout } from "./BeatLayout";
import type { ReactNode } from "react";

/**
 * Beat 1: what the player caught first, then spotting skill (the beat's hero, counting up),
 * the lean meter and the rank. Live calls show their report; legit scenarios say why they
 * were safe.
 */
export function WhatHappened({
  header,
  scenario,
  run,
  result,
  showScore,
  instant,
}: {
  header: ReactNode;
  scenario: Scenario;
  run: RunRecord;
  result: DebriefResult;
  showScore: boolean;
  instant: boolean;
}) {
  const t = useT();
  const text = useText();
  const found = [...result.caught, ...result.spotted];
  const reached = found.length + result.missed.length + result.notInspected.length;
  const greenFlags = scenario.debrief.greenFlags ?? [];
  const calls = Object.values(run.liveCalls ?? {});

  const lead =
    reached > 0
      ? found.length > 0
        ? t("debrief.caughtLead")(found.length, reached)
        : t("debrief.caughtNone")
      : scenario.legit
        ? t("debrief.legitLead")
        : t("debrief.nothingToCatch");

  const main = (
    <div>
      <div>
        <p className="text-xl leading-snug font-semibold">{lead}</p>
        {found.length > 0 && (
          <ul className="mt-3 space-y-3">
            {found.map((flag) => (
              <li key={flag.redFlagId} className="flex gap-2.5">
                <Check aria-hidden className="mt-1 size-4 shrink-0 text-safe" strokeWidth={3} />
                <div className="min-w-0">
                  <p className={cn(MONO, "text-ink/55")}>{t(`tactic.${flag.tactic}.label`)}</p>
                  <QuoteLine className="line-clamp-2 text-[17px]">
                    {flag.player?.text ?? text(flag.evidenceText)}
                  </QuoteLine>
                </div>
              </li>
            ))}
          </ul>
        )}
        {greenFlags.length > 0 && (
          <section className="mt-5 rounded-2xl bg-safe/8 p-4 ring-1 ring-safe/25">
            <h3 className={cn(MONO, "text-safe")}>{t("debrief.safeTitle")}</h3>
            <ul className="mt-3 space-y-2">
              {greenFlags.map((flag, i) => (
                <li key={i} className="flex gap-2.5 text-base leading-snug">
                  <Check aria-hidden className="mt-1 size-4 shrink-0 text-safe" strokeWidth={3} />
                  {text(flag)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );

  // Phones read it top to bottom: successes first, then the score. From lg, side by side.
  const evidence = (
    <div className="space-y-7">
      {showScore && (
        <>
          <div>
            <p className={cn(MONO, "text-ink/55")}>{t("debrief.skill")}</p>
            <p className="mt-1 flex items-baseline gap-2">
              <span
                className={cn(
                  NUMERALS,
                  "text-[clamp(72px,20vw,112px)] leading-[0.85] font-medium tabular-nums",
                )}
              >
                <CountUp value={result.skill} instant={instant} />
              </span>
              <span className="text-sm text-ink/55">{t("debrief.skillOf")}</span>
            </p>
            <p className="mt-2 text-sm text-ink/60">{t("debrief.skillHow")}</p>
          </div>
          <LeanMeter lean={result.lean} instant={instant} />
          <RankStamp label={t(`rank.${result.score.rank}`)} instant={instant} />
        </>
      )}
      {calls.map((record) => (
        <CallReportCard key={record.nodeId} scenario={scenario} record={record} />
      ))}
    </div>
  );

  return <BeatLayout header={header} main={main} evidence={evidence} />;
}
