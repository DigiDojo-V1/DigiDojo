"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Captions } from "lucide-react";
import { useT } from "@/i18n/hooks";
import { cn } from "@/lib/utils";
import { DojoPanel } from "../panel-slot";
import { SpeakingBars } from "./parts";

/**
 * A scroll box that follows new lines at the bottom, unless the player has scrolled up to
 * reread. It also stays at the bottom when it changes height (reply choices appearing below).
 */
export function FollowScroll({
  className,
  contentClassName,
  children,
}: {
  className?: string;
  contentClassName?: string;
  children: ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const box = boxRef.current;
    const content = contentRef.current;
    if (box === null || content === null) return;
    const observer = new ResizeObserver(() => {
      if (follow.current) box.scrollTop = box.scrollHeight;
    });
    observer.observe(box);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={boxRef}
      onScroll={(e) => {
        const box = e.currentTarget;
        follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
      }}
      className={cn(
        "min-h-0 flex-1 [scrollbar-width:thin] overflow-y-auto overscroll-contain",
        className,
      )}
      aria-live="polite"
    >
      <div
        ref={contentRef}
        className={cn("flex min-h-full flex-col justify-end", contentClassName)}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Desktop: the call's transcript, in the Dojo panel above the choices, so the phone only shows
 * a call. `captions` adds the button that hides the words (the player can just listen).
 */
export function CallTranscript({
  toolbar,
  captions,
  speaking = false,
  empty,
  children,
}: {
  /** Under the title, e.g. buttons for files the caller sent. */
  toolbar?: ReactNode;
  captions?: { on: boolean; onChange: (on: boolean) => void };
  /** The caller spoke last: shown as moving bars while the words are hidden. */
  speaking?: boolean;
  /** Shown before anyone has spoken. */
  empty?: string;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <DojoPanel slot="feed">
      <section
        aria-label={t("call.transcript")}
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-neutral-100 ring-1 ring-black/10"
      >
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-black/5 bg-white pr-1.5 pl-3">
          <h3 className="text-sm font-semibold">{t("call.transcript")}</h3>
          {captions !== undefined && (
            <button
              type="button"
              aria-pressed={captions.on}
              onClick={() => captions.onChange(!captions.on)}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium",
                captions.on
                  ? "bg-neutral-900 text-white"
                  : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200",
              )}
            >
              <Captions className="size-4" aria-hidden /> {t("call.captions")}
            </button>
          )}
        </div>
        {toolbar}
        {captions?.on === false ? (
          <div className="flex min-h-0 flex-1 items-center justify-center text-sky-600">
            {speaking && <SpeakingBars className="h-8" />}
          </div>
        ) : (
          <FollowScroll contentClassName="gap-2.5 p-3">
            {empty !== undefined && (
              <p className="m-auto px-4 text-center text-sm text-muted-foreground">{empty}</p>
            )}
            {children}
          </FollowScroll>
        )}
      </section>
    </DojoPanel>
  );
}
