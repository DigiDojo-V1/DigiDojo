"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { Flag, LogOut, MousePointerClick } from "lucide-react";
import { useT } from "@/i18n/hooks";
import { LanguageToggle } from "@/i18n/LanguageToggle";
import { useIsDesktop } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";
import { PanelSlotContext, type PanelSlots } from "@/shells/panel-slot";
import { SimulationBadge } from "@/shells/SimulationBadge";
import { useRunStore } from "./store";

/**
 * The frame around a fake app while playing.
 * - Phones: a 420 px column, as before (640 px on tablets). Choices sit under the app.
 * - Desktop: the app fills the screen in its desktop layout, with the Dojo panel docked on the
 *   right: the Simulation label, language, instructions, flag count, choices and exit.
 */
export function PlayerFrame({
  title,
  backHref,
  call,
  children,
}: {
  /** Scenario title, in the player's language. */
  title: string;
  backHref: string;
  /** This screen is a phone call: the panel makes room for its transcript. */
  call?: "live" | "scripted";
  children: ReactNode;
}) {
  const desktop = useIsDesktop();
  const [controls, setControls] = useState<HTMLElement | null>(null);
  const [feed, setFeed] = useState<HTMLElement | null>(null);
  const [extraFlags, setExtraFlags] = useState(0);
  const slots = useMemo<PanelSlots | null>(
    () =>
      desktop && controls !== null && feed !== null ? { controls, feed, setExtraFlags } : null,
    [desktop, controls, feed],
  );

  return (
    <PanelSlotContext.Provider value={slots}>
      <div className="min-h-dvh lg:flex lg:h-dvh lg:overflow-hidden">
        <div className="relative mx-auto flex min-h-dvh w-full max-w-[420px] flex-col bg-background shadow-xl md:max-w-[640px] lg:h-dvh lg:min-h-0 lg:max-w-none lg:min-w-0 lg:flex-1 lg:shadow-none">
          {children}
        </div>
        {desktop && (
          <DojoPanelAside
            title={title}
            backHref={backHref}
            call={call}
            extraFlags={extraFlags}
            controlsRef={setControls}
            feedRef={setFeed}
          />
        )}
      </div>
    </PanelSlotContext.Provider>
  );
}

/** Width of the docked panel, shared with overlays that must leave it uncovered. */
export const PANEL_WIDTH_CLASS = "w-[340px]";

function DojoPanelAside({
  title,
  backHref,
  call,
  extraFlags,
  controlsRef,
  feedRef,
}: {
  title: string;
  backHref: string;
  call?: "live" | "scripted";
  extraFlags: number;
  controlsRef: (el: HTMLElement | null) => void;
  feedRef: (el: HTMLElement | null) => void;
}) {
  const t = useT();
  const flagCount = useRunStore((s) => Object.keys(s.flags).length) + extraFlags;
  const flagged = (
    <p
      className="flex shrink-0 items-center gap-1.5 self-start rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-200"
      aria-live="polite"
    >
      <Flag className="size-3 fill-red-500" aria-hidden /> {t("panel.flagged")(flagCount)}
    </p>
  );

  return (
    <aside
      aria-label={t("panel.label")}
      className={`relative z-[60] flex h-dvh ${PANEL_WIDTH_CLASS} shrink-0 flex-col border-l border-black/10 bg-white`}
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-black/5 bg-neutral-100 px-4">
        <SimulationBadge />
        <LanguageToggle />
      </div>
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-y-auto p-4",
          call === undefined ? "gap-4" : "gap-3",
        )}
      >
        {/* On a call the top is tighter and holds the count, leaving more height for the transcript. */}
        <div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t("panel.label")}
            </p>
            {call !== undefined && flagged}
          </div>
          <h2 className="mt-0.5 text-lg leading-snug font-semibold">{title}</h2>
        </div>
        <div
          className={cn(
            "flex gap-2.5 rounded-lg bg-neutral-100 leading-snug text-neutral-700",
            call === undefined ? "p-3 text-sm" : "px-3 py-2 text-xs",
          )}
        >
          <MousePointerClick className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{t(call === "live" ? "panel.instructionsCall" : "panel.instructions")}</p>
        </div>
        {call === undefined && flagged}
        {/* A call's transcript renders here through <DojoPanel slot="feed">. */}
        <div ref={feedRef} className="flex min-h-36 flex-1 flex-col empty:hidden" />
        {/* Choices and triage labels render here through <DojoPanel>. */}
        <div ref={controlsRef} className="peer flex flex-col gap-3" />
        <p className="hidden text-sm text-muted-foreground italic peer-empty:block">
          {t("panel.waiting")}
        </p>
      </div>
      <div className="shrink-0 border-t border-black/10 p-3">
        <Link
          href={backHref}
          className="flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-medium text-neutral-600 hover:bg-neutral-100"
        >
          <LogOut className="size-4" aria-hidden /> {t("panel.exit")}
        </Link>
      </div>
    </aside>
  );
}
