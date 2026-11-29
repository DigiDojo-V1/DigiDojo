"use client";

import {
  Check,
  ChevronDown,
  CircleDashed,
  Eye,
  Flag,
  Inbox,
  Loader2,
  Route,
  Trophy,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { DISPLAY, MONO } from "@/components/landing/styles";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { useT, useText } from "@/i18n/hooks";
import { cn } from "@/lib/utils";
import type { LocalizedText, Scenario, Tactic } from "../schema";
import {
  reasonIsRight,
  type DebriefFlag,
  type DebriefResult,
  type DebriefTriageRow,
} from "../scoring";

/**
 * "See all flags": everything the debrief used to show in one long page. The detailed flag
 * cards (with the player's reason and how their note was judged), false alarms, the triage
 * table, red flags on paths not taken, the points and the pattern behind the scam.
 */
export function AllFlagsSheet({
  open,
  onOpenChange,
  scenario,
  result,
  showScore,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scenario: Scenario;
  result: DebriefResult;
  showScore: boolean;
}) {
  const t = useT();
  const text = useText();
  const found = result.caught.length + result.spotted.length;
  const reachedCount = found + result.missed.length + result.notInspected.length;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="gap-0 overflow-y-auto bg-paper-card p-0 text-ink data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
      >
        <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-ink/10 bg-paper-card px-5 py-4">
          <SheetTitle className="flex-1 text-ink">
            <span className={cn(DISPLAY, "block text-[28px] leading-none")}>
              {t("debrief.allTitle")}
            </span>
          </SheetTitle>
          <SheetClose className="tap-target inline-flex size-9 items-center justify-center rounded-full ring-1 ring-ink/15 transition hover:bg-ink/5">
            <X aria-hidden className="size-4" />
            <span className="sr-only">{t("debrief.close")}</span>
          </SheetClose>
        </div>
        <div className="space-y-5 px-5 py-5">
          <SheetDescription className="sr-only">{text(scenario.title)}</SheetDescription>
          {showScore && <ScoreCard result={result} found={found} reached={reachedCount} />}

          <FlagSection
            title={t("debrief.caught")}
            icon={<Check className="size-4 text-emerald-600" />}
            flags={result.caught}
          />
          {result.spotted.length > 0 && (
            <FlagSection
              title={t("debrief.spotted")}
              icon={<CircleDashed className="size-4 text-amber-600" />}
              flags={result.spotted}
              note={t("debrief.spottedNote")}
            />
          )}
          <FlagSection
            title={t("debrief.missed")}
            icon={<X className="size-4 text-amber-700" />}
            flags={result.missed}
            empty={reachedCount > 0 ? t("debrief.missedNone") : undefined}
          />

          {result.falseAlarms.length > 0 && (
            <section className="space-y-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                <Flag className="size-4 text-ink/50" /> {t("debrief.falseAlarms")}
              </h2>
              {result.falseAlarms.map((alarm) => (
                <Card key={alarm.id} size="sm">
                  <CardContent className="space-y-1">
                    <Quote text={{ en: alarm.text }} />
                    {alarm.tactic !== undefined && (
                      <p className="text-xs text-muted-foreground">
                        {t("debrief.yourReason")}: {t(`tactic.${alarm.tactic}.label`)}
                      </p>
                    )}
                    <p className="text-sm text-muted-foreground">{t("debrief.falseAlarmNote")}</p>
                  </CardContent>
                </Card>
              ))}
            </section>
          )}

          {result.notInspected.length > 0 && (
            <FlagSection
              title={t("debrief.notInspected")}
              icon={<Eye className="size-4 text-amber-600" />}
              flags={result.notInspected}
              note={t("debrief.notInspectedNote")}
            />
          )}

          {result.triage.length > 0 && <TriageSection rows={result.triage} />}

          {scenario.debrief.summary !== undefined && (
            <section className="space-y-1.5">
              <h2 className={cn(MONO, "text-ink/55")}>{t("debrief.pattern")}</h2>
              <p className="text-sm leading-relaxed">{text(scenario.debrief.summary)}</p>
            </section>
          )}

          {result.notReached.length > 0 && <OtherPathsSection flags={result.notReached} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function FlagSection({
  title,
  icon,
  flags,
  empty,
  note,
}: {
  title: string;
  icon: ReactNode;
  flags: DebriefFlag[];
  empty?: string;
  note?: string;
}) {
  if (flags.length === 0 && empty === undefined) return null;
  return (
    <section className="space-y-2">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">
        {icon} {title}
      </h2>
      {flags.length === 0 && <p className="text-sm text-muted-foreground">{empty}</p>}
      {note !== undefined && flags.length > 0 && (
        <p className="text-sm text-muted-foreground">{note}</p>
      )}
      {flags.map((flag) => (
        <FlagCard key={flag.redFlagId} flag={flag} />
      ))}
    </section>
  );
}

/**
 * Red flags on routes the player never played. Shown last and collapsed, because they are
 * extra reading, not part of the result: they never count toward the score.
 */
function OtherPathsSection({ flags }: { flags: DebriefFlag[] }) {
  const t = useT();
  return (
    <details className="group border-t border-foreground/10 pt-1">
      <summary className="flex cursor-pointer list-none items-center gap-2 py-3 text-sm font-semibold select-none [&::-webkit-details-marker]:hidden">
        <Route className="size-4 text-muted-foreground" aria-hidden />
        <span className="flex-1">{t("debrief.notReached")(flags.length)}</span>
        <ChevronDown
          aria-hidden
          className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="space-y-2 pb-2">
        <p className="text-sm text-muted-foreground">{t("debrief.notReachedNote")}</p>
        {flags.map((flag) => (
          <FlagCard key={flag.redFlagId} flag={flag} tag={t("debrief.notReachedTag")} muted />
        ))}
      </div>
    </details>
  );
}

function FlagCard({
  flag,
  tag,
  muted = false,
}: {
  flag: DebriefFlag;
  tag?: string;
  muted?: boolean;
}) {
  const t = useT();
  const text = useText();
  return (
    <Card size="sm" className={cn(muted && "bg-muted/40")}>
      <CardContent className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{text(flag.label)}</span>
          <Badge variant="secondary">{t(`tactic.${flag.tactic}.label`)}</Badge>
          {tag !== undefined && (
            <Badge variant="outline" className="text-muted-foreground">
              {tag}
            </Badge>
          )}
        </div>
        <p className="text-xs font-medium text-muted-foreground">
          {t(`debrief.where.${flag.where}`)}
        </p>
        {flag.player === undefined ? (
          <Quote text={flag.evidenceText} />
        ) : (
          <PlayerFlag player={flag.player} tactic={flag.tactic} />
        )}
        <p className="text-sm">{text(flag.explanation)}</p>
        <p className="text-xs text-muted-foreground">{t(`tactic.${flag.tactic}.explanation`)}</p>
      </CardContent>
    </Card>
  );
}

function ScoreCard({
  result,
  found,
  reached,
}: {
  result: DebriefResult;
  found: number;
  reached: number;
}) {
  const t = useT();
  const { points, max, rank } = result.score;
  return (
    <Card>
      <CardContent className="space-y-2">
        <div className="flex items-center gap-3">
          <Trophy
            className={cn(
              "size-9 shrink-0",
              rank === "eagle-eye"
                ? "text-amber-500"
                : rank === "sharp"
                  ? "text-slate-500"
                  : "text-orange-800",
            )}
            aria-hidden
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t("score.title")}
            </p>
            <p className="text-xl font-bold">{t(`rank.${rank}`)}</p>
          </div>
          <p className="text-right text-sm font-semibold tabular-nums">
            {t("score.points")(points, max)}
          </p>
        </div>
        {max > 0 && <Progress value={Math.min(100, (points / max) * 100)} />}
        {reached > 0 ? (
          <p className="text-sm">
            {t("score.accuracy")(found, reached, result.falseAlarms.length)}
          </p>
        ) : (
          <p className="text-sm">{t("debrief.noFlags")}</p>
        )}
        {result.notReached.length > 0 && (
          <p className="text-xs text-muted-foreground">{t("score.pathOnly")}</p>
        )}
        <p className="text-xs text-muted-foreground">{t("score.howItWorks")}</p>
      </CardContent>
    </Card>
  );
}

/** What the player flagged for this red flag, their reason, and how their note was judged. */
function PlayerFlag({
  player,
  tactic,
}: {
  player: NonNullable<DebriefFlag["player"]>;
  tactic: Tactic;
}) {
  const t = useT();
  const right = reasonIsRight(player, tactic);
  const judge = player.judge;
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{t("debrief.youFlagged")}</p>
      <Quote text={{ en: player.text }} />
      <p className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="text-muted-foreground">{t("debrief.yourReason")}:</span>
        <span className={cn("font-medium", right ? "text-emerald-700" : "text-amber-800")}>
          {player.tactic === undefined ? t("debrief.ownWords") : t(`tactic.${player.tactic}.label`)}
        </span>
        {!right && (
          <>
            <span className="text-muted-foreground">· {t("debrief.rightReason")}:</span>
            <span className="font-medium">{t(`tactic.${tactic}.label`)}</span>
          </>
        )}
      </p>
      {player.note !== undefined && (
        <div className="rounded-lg bg-muted/60 px-2.5 py-2 text-sm">
          <p className="text-xs text-muted-foreground">{t("debrief.yourNote")}</p>
          <p className="italic">“{player.note}”</p>
          {judge === "pending" && (
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <Loader2 className="size-3 animate-spin" aria-hidden /> {t("debrief.judgePending")}
            </p>
          )}
          {judge === "error" && (
            <p className="mt-1 text-xs text-muted-foreground">{t("debrief.judgeError")}</p>
          )}
          {typeof judge === "object" && (
            <p className="mt-1 text-xs">
              <span
                className={cn(
                  "font-semibold",
                  judge.verdict === "good"
                    ? "text-emerald-700"
                    : judge.verdict === "partial"
                      ? "text-amber-700"
                      : "text-amber-800",
                )}
              >
                {t(`debrief.judge.${judge.verdict}`)}
              </span>{" "}
              {judge.feedback}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Quote({ text }: { text: LocalizedText }) {
  const resolve = useText();
  return (
    <blockquote className="border-l-2 pl-2 text-sm text-muted-foreground italic">
      “{resolve(text)}”
    </blockquote>
  );
}

function TriageSection({ rows }: { rows: DebriefTriageRow[] }) {
  const t = useT();
  const text = useText();
  const right = rows.filter((r) => r.isCorrect).length;
  return (
    <section className="space-y-2">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">
        <Inbox className="size-4" /> {t("debrief.triage")}
      </h2>
      <p className="text-sm">{t("debrief.triageScore")(right, rows.length)}</p>
      {rows.map((row) => (
        <Card key={row.itemId} size="sm">
          <CardContent className="space-y-1.5">
            <div className="flex items-start gap-2">
              {row.isCorrect ? (
                <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
              ) : (
                <X className="mt-0.5 size-4 shrink-0 text-amber-700" />
              )}
              <span className="font-medium">{text(row.subject)}</span>
            </div>
            <p className="text-sm">
              {t("debrief.triageYouSaid")}:{" "}
              {row.chosen === undefined ? t("triage.unlabelled") : t(`triage.${row.chosen}`)} ·{" "}
              {t("debrief.triageAnswer")}: {t(`triage.${row.correct}`)}
            </p>
            <p className="text-sm text-muted-foreground">{text(row.explanation)}</p>
          </CardContent>
        </Card>
      ))}
    </section>
  );
}
