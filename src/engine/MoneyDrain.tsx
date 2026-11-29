"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type MotionValue,
} from "motion/react";
import { BatteryFull, Check, Landmark, ShieldAlert, Signal, Wifi } from "lucide-react";
import { DISPLAY, MONO, NUMERALS } from "@/components/landing/styles";
import { useT, useText } from "@/i18n/hooks";
import { formatRupees } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { DURATION, EASE, SPRING, useSkippable } from "@/lib/motion";
import { useIsDesktop } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";
import { BANNER_SPRING, NoticeBanner } from "@/shells/NoticeBanner";
import { PhoneFrame } from "@/shells/PhoneFrame";
import { SimulationBadge } from "@/shells/SimulationBadge";
import { bannerDelay, drainBanners, drainRoll, type DrainBanner } from "./drain";
import type { OutcomeNode } from "./schema";

/**
 * Beats of the drain, in ms from the start. Money: tick → banners → roll → pull-back → card,
 * about 3 s. Access (compromised, no money): banners → pull-back → card.
 */
const MONEY_TIMELINE = { banners: 250, roll: 850, rollMs: 1400, pullBack: 2350, done: 3200 };
const ACCESS_TIMELINE = { banners: 0, roll: 0, rollMs: 0, pullBack: 1500, done: 2400 };
/** Reduced motion: everything shows at once; hold long enough to read, then the card. */
const STATIC_HOLD_MS = 2600;

type Step = "tick" | "banners" | "roll" | "pullBack";

/**
 * The money visibly leaving the fake phone, before the outcome card: a payment tick, debit
 * banners stacking in, the rupees rolling, then the camera pulls back and the loss is the hero.
 * A tap (or Enter / Space) skips to the card. Reduced motion shows the end state, still.
 */
export function MoneyDrain({ outcome, onDone }: { outcome: OutcomeNode; onDone: () => void }) {
  const t = useT();
  const reduced = useReducedMotion() === true;
  const desktop = useIsDesktop();
  const { skipped, bind } = useSkippable();
  const containerRef = useRef<HTMLDivElement>(null);

  const banners = useMemo(() => drainBanners(outcome), [outcome]);
  const roll = useMemo(() => drainRoll(outcome), [outcome]);
  const money = roll !== undefined;
  const timeline = money ? MONEY_TIMELINE : ACCESS_TIMELINE;
  const lost = -(outcome.moneyDelta ?? 0);

  const [step, setStep] = useState<Step>(reduced ? "pullBack" : money ? "tick" : "banners");
  const shown: Step = reduced ? "pullBack" : step;

  // The number on the phone: rolls without re-rendering React on every frame.
  const value = useMotionValue(roll === undefined ? 0 : reduced ? roll.to : roll.from);
  const rupees = useTransform(value, (v) => formatRupees(Math.round(v)));

  // Keep the latest onDone without restarting the timeline.
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (skipped) onDoneRef.current();
  }, [skipped]);

  useEffect(() => {
    if (reduced) {
      if (roll !== undefined) value.set(roll.to);
      const timer = setTimeout(() => onDoneRef.current(), STATIC_HOLD_MS);
      return () => clearTimeout(timer);
    }
    const timers = [
      setTimeout(() => setStep("banners"), timeline.banners),
      ...(money ? [setTimeout(() => setStep("roll"), timeline.roll)] : []),
      setTimeout(() => {
        setStep("pullBack");
        haptic("warning");
      }, timeline.pullBack),
      setTimeout(() => onDoneRef.current(), timeline.done),
    ];
    return () => timers.forEach(clearTimeout);
  }, [reduced, money, timeline, roll, value]);

  useEffect(() => {
    if (shown !== "roll" || roll === undefined) return;
    const controls = animate(value, roll.to, {
      duration: timeline.rollMs / 1000,
      ease: EASE.in,
    });
    return () => controls.stop();
  }, [shown, roll, value, timeline.rollMs]);

  const pulledBack = shown === "pullBack";
  const bannersIn = shown !== "tick";
  const summary = money ? t("drain.summaryMoney")(formatRupees(lost)) : t("drain.summaryAccess");

  const screen = (
    <PhoneScreen
      banners={banners}
      bannersIn={bannersIn}
      money={money}
      rollLabel={roll?.mode === "balance" ? t("drain.balance") : t("drain.debited")}
      rupees={rupees}
      tickAmount={formatRupees(lost)}
      reduced={reduced}
      pulledBack={pulledBack}
      framed={desktop}
    />
  );

  return (
    <div
      ref={containerRef}
      {...bind}
      aria-label={t("drain.skip")}
      className="fixed inset-0 z-50 overflow-hidden bg-paper text-ink outline-none select-none"
    >
      <p role="status" className="sr-only">
        {summary}
      </p>

      <motion.div
        initial={false}
        animate={{ scale: pulledBack && !reduced ? 0.86 : 1 }}
        transition={SPRING.settle}
        className={cn(
          "absolute inset-0 flex items-center justify-center",
          // Reduced motion: no scale; the static end state is a smaller phone.
          reduced && "scale-[0.86]",
        )}
      >
        {desktop ? (
          <PhoneFrame always backdrop={false}>
            {screen}
          </PhoneFrame>
        ) : (
          <div className="relative flex h-full w-full flex-col overflow-hidden rounded-[32px] bg-slate-100">
            <StatusBar />
            {screen}
          </div>
        )}
      </motion.div>

      {/* The loss, outside the phone, as the hero. */}
      <motion.div
        aria-hidden
        initial={false}
        animate={pulledBack ? { opacity: 1, y: 0 } : { opacity: 0, y: reduced ? 0 : 16 }}
        transition={{ duration: reduced ? 0 : DURATION.move, ease: EASE.out }}
        className="pointer-events-none absolute inset-x-0 bottom-[14%] flex flex-col items-center px-4 text-center"
      >
        <p className={cn(MONO, "rounded-full bg-paper px-3 py-1 text-ink/70")}>
          {money ? t("drain.lost") : t("drain.accessLost")}
        </p>
        {money ? (
          <p
            className={cn(
              NUMERALS,
              "mt-2 rounded-[22px] bg-paper-card px-5 pt-1 text-[clamp(56px,18vw,112px)] leading-none font-medium tracking-tight text-loss tabular-nums shadow-sm ring-1 ring-ink/10",
            )}
          >
            {formatRupees(-lost, { signed: true })}
          </p>
        ) : (
          <p
            className={cn(
              DISPLAY,
              "mt-2 rounded-[22px] bg-paper-card px-5 pt-2 text-[clamp(48px,14vw,96px)] leading-none shadow-sm ring-1 ring-ink/10",
            )}
          >
            {t("outcome.compromised")}
          </p>
        )}
      </motion.div>

      <p
        className={cn(
          MONO,
          "pointer-events-none absolute inset-x-0 bottom-3 z-10 text-center text-ink/50",
          "pb-[env(safe-area-inset-bottom)]",
        )}
      >
        {t("drain.skip")}
      </p>
    </div>
  );
}

/** A generic phone screen: no real app, no real bank. */
function PhoneScreen({
  banners,
  bannersIn,
  money,
  rollLabel,
  rupees,
  tickAmount,
  reduced,
  pulledBack,
  framed,
}: {
  banners: DrainBanner[];
  bannersIn: boolean;
  money: boolean;
  rollLabel: string;
  rupees: MotionValue<string>;
  tickAmount: string;
  reduced: boolean;
  pulledBack: boolean;
  framed: boolean;
}) {
  const t = useT();
  const text = useText();
  return (
    <div className={cn("relative flex flex-1 flex-col bg-slate-100", framed && "min-h-full")}>
      <div className="flex justify-end px-3 pt-2">
        <SimulationBadge />
      </div>

      {/* Banners stack in from the top. */}
      <div className="relative z-10 space-y-2 px-2 pt-2">
        {banners.map((banner, i) => (
          <motion.div
            key={i}
            initial={reduced ? false : { opacity: 0, y: -40 }}
            animate={bannersIn ? { opacity: 1, y: 0 } : { opacity: 0, y: -40 }}
            transition={{ ...BANNER_SPRING, delay: bannerDelay(i, banners.length) }}
          >
            <NoticeBanner
              icon={banner.kind === "alert" ? ShieldAlert : Landmark}
              app={banner.kind === "alert" ? t("drain.securityAlert") : t("drain.bankAlert")}
              time={t("drain.now")}
              text={
                banner.kind === "fallback"
                  ? t("drain.debitFallback")(formatRupees(banner.amount))
                  : text(banner.text)
              }
            />
          </motion.div>
        ))}
      </div>

      {/* Centre: a payment tick and the rolling number, or a lock-screen clock. */}
      <div
        className={cn(
          "flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-slate-900",
          framed ? "py-4" : "pb-16",
        )}
      >
        {money ? (
          <>
            <motion.span
              initial={reduced ? false : { scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: DURATION.quick, ease: EASE.out }}
              className="flex size-16 items-center justify-center rounded-full bg-emerald-500 text-white"
            >
              <Check className="size-9" strokeWidth={3} aria-hidden />
            </motion.span>
            <p className="text-lg font-semibold">{t("drain.paymentSuccessful")}</p>
            <p className="text-sm text-slate-500">{tickAmount}</p>
            <div className="mt-2 w-full max-w-[280px] rounded-2xl bg-white px-4 py-3 shadow-sm ring-1 ring-black/5">
              <p className="text-xs text-slate-500">{rollLabel}</p>
              <motion.p className="mt-0.5 text-3xl font-semibold tabular-nums">{rupees}</motion.p>
            </div>
          </>
        ) : (
          <p className="text-6xl font-light tabular-nums">9:41</p>
        )}
      </div>

      {/* The pre-styled grey layer: its opacity fades, never a filter. */}
      <motion.div
        aria-hidden
        initial={false}
        animate={{ opacity: pulledBack ? 1 : 0 }}
        transition={{ duration: reduced ? 0 : DURATION.move, ease: EASE.out }}
        className="pointer-events-none absolute inset-0 z-20 bg-[rgb(150_148_144/0.82)]"
      />
    </div>
  );
}

function StatusBar() {
  return (
    <div
      aria-hidden
      className="flex h-9 shrink-0 items-center justify-between px-6 pt-[env(safe-area-inset-top)] text-xs font-semibold text-slate-900"
    >
      <span>9:41</span>
      <span className="flex items-center gap-1">
        <Signal className="size-3.5" />
        <Wifi className="size-3.5" />
        <BatteryFull className="size-4" />
      </span>
    </div>
  );
}
