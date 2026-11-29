"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useInDojoPanel } from "./panel-slot";

/** Height of the status bar beside the Dynamic Island. Immersive screens leave this much on top. */
const STATUS_BAR = "h-[54px]";

/** The side buttons, as [side, top, height] in px. */
const SIDE_BUTTONS = [
  ["left", 116, 30],
  ["left", 170, 56],
  ["left", 238, 56],
  ["right", 186, 88],
  ["right", 372, 60],
] as const;

/**
 * Phone-only apps (SMS, UPI, calls) have no desktop version, so on desktop they appear inside a
 * phone mockup (slim bezel, metal edge, Dynamic Island, no logo) centred next to the Dojo panel.
 * On phones this renders its children as they are.
 *
 * A shell inside it should use `min-h-dvh lg:min-h-full` for its root, so it fills the phone.
 * `immersive` runs a dark screen edge to edge, under the status bar (leave 54 px on top).
 * `position: fixed` sheets inside it cover the phone's screen, not the window.
 */
export function PhoneFrame({
  children,
  immersive = false,
  always = false,
  backdrop = true,
}: {
  children: ReactNode;
  immersive?: boolean;
  /** Draw the mockup even outside the docked player (the money drain on desktop). */
  always?: boolean;
  /** The grey backdrop around the phone. Off when the caller draws its own. */
  backdrop?: boolean;
}) {
  const docked = useInDojoPanel();
  if (!docked && !always) return <>{children}</>;
  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-1 items-center justify-center p-6",
        backdrop && "bg-[radial-gradient(circle_at_50%_40%,#f5f5f5,#d4d4d4)]",
      )}
    >
      <div className="relative h-[min(852px,100%)] w-[402px] shrink-0">
        {SIDE_BUTTONS.map(([side, top, height]) => (
          <span
            key={`${side}-${top}`}
            aria-hidden
            style={{ top, height }}
            className={cn(
              "absolute w-1 bg-gradient-to-b from-neutral-500 via-neutral-400 to-neutral-500",
              side === "left" ? "-left-[3px] rounded-l-[2px]" : "-right-[3px] rounded-r-[2px]",
            )}
          />
        ))}
        {/* Metal edge, then the black bezel, then the screen. */}
        <div className="relative size-full rounded-[64px] bg-[linear-gradient(135deg,#b8bcc2,#6f747b_22%,#8d9299_50%,#5d6167_78%,#a9adb3)] p-[3px] shadow-[0_30px_60px_-15px_rgb(0_0_0/0.45)]">
          <div className="size-full rounded-[61px] bg-black p-[9px] ring-1 ring-black/60">
            <div
              className={cn(
                "relative flex size-full flex-col overflow-hidden rounded-[52px] contain-layout contain-paint",
                immersive ? "bg-slate-950" : "bg-white",
              )}
            >
              <StatusBar immersive={immersive} />
              <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto">
                {children}
              </div>
              {/* Home indicator. */}
              <span
                aria-hidden
                className={cn(
                  "pointer-events-none absolute bottom-2 left-1/2 z-40 h-[5px] w-[134px] -translate-x-1/2 rounded-full",
                  immersive ? "bg-white/90" : "bg-black/90",
                )}
              />
              {/* The Dynamic Island is a cut-out, so it stays on top of sheets and banners. */}
              <span
                aria-hidden
                className="pointer-events-none absolute top-[11px] left-1/2 z-[60] flex h-[35px] w-[118px] -translate-x-1/2 items-center justify-end rounded-full bg-black pr-[11px]"
              >
                <span className="size-[11px] rounded-full bg-[radial-gradient(circle_at_40%_40%,#26324f,#0b0f1a_60%,#05070c)] ring-1 ring-white/5" />
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusBar({ immersive }: { immersive: boolean }) {
  return (
    <div
      aria-hidden
      className={cn(
        "grid shrink-0 grid-cols-[1fr_118px_1fr] items-center",
        STATUS_BAR,
        immersive
          ? "pointer-events-none absolute inset-x-0 top-0 z-30 text-white"
          : "bg-white text-black",
      )}
    >
      <span className="pl-2 text-center text-[16px] font-semibold tracking-tight">9:41</span>
      <span />
      <span className="flex items-center justify-center gap-[5px] pr-2">
        {/* Mobile signal. */}
        <svg viewBox="0 0 18 12" className="h-[11px] w-auto" fill="currentColor">
          <rect x="0" y="8" width="3" height="4" rx="0.9" />
          <rect x="5" y="5.5" width="3" height="6.5" rx="0.9" />
          <rect x="10" y="3" width="3" height="9" rx="0.9" />
          <rect x="15" y="0" width="3" height="12" rx="0.9" />
        </svg>
        {/* Wi-Fi. */}
        <svg
          viewBox="0 0 17 12"
          className="h-[11.5px] w-auto"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M1 4.4 a10.6 10.6 0 0 1 15 0" />
          <path d="M3.7 7.2 a6.8 6.8 0 0 1 9.6 0" />
          <path d="M8.5 11.6 L6.3 9.4 a3.1 3.1 0 0 1 4.4 0 Z" fill="currentColor" stroke="none" />
        </svg>
        {/* Battery. */}
        <svg viewBox="0 0 27 13" className="h-[12.5px] w-auto" fill="currentColor">
          <rect
            x="0.5"
            y="0.5"
            width="23"
            height="12"
            rx="3.8"
            fill="none"
            stroke="currentColor"
            opacity="0.4"
          />
          <rect x="2" y="2" width="20" height="9" rx="2.4" />
          <path d="M25 4.5 v4 c0.9-0.3 1.5-1.1 1.5-2 s-0.6-1.7-1.5-2 Z" opacity="0.5" />
        </svg>
      </span>
    </div>
  );
}
