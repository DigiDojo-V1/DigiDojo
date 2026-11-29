"use client";

import { useRef } from "react";
import { VideoOff } from "lucide-react";
import { useT } from "@/i18n/hooks";
import { cn } from "@/lib/utils";
import { CallTimer, useAnimationLevel } from "./parts";

/**
 * The caller's "video": a flat illustration of a uniformed officer at a desk, not a real person
 * or a real force's uniform. The mouth moves with the caller's voice.
 */
function OfficerScene({
  name,
  level,
  className,
}: {
  name: string;
  level?: () => number;
  className: string;
}) {
  const mouth = useRef<SVGRectElement>(null);
  const head = useRef<SVGGElement>(null);
  useAnimationLevel(level, (v) => {
    mouth.current?.setAttribute("height", String(2 + v * 9));
    mouth.current?.setAttribute("y", String(118 - v * 4));
    head.current?.setAttribute("transform", `translate(0 ${v * 1.5})`);
  });
  return (
    <svg
      viewBox="0 0 240 260"
      preserveAspectRatio="xMidYMin slice"
      className={className}
      role="img"
      aria-label={name}
    >
      <defs>
        <linearGradient id="wall" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#1e3a5f" />
          <stop offset="1" stopColor="#0f172a" />
        </linearGradient>
      </defs>
      <rect width="240" height="260" fill="url(#wall)" />
      {/* A made-up wall crest: a plain shield, no real emblem. */}
      <g opacity="0.35" transform="translate(178 22)">
        <path d="M20 0 L40 8 V24 C40 36 30 44 20 48 C10 44 0 36 0 24 V8 Z" fill="#cbd5e1" />
        <circle cx="20" cy="22" r="7" fill="#1e3a5f" />
      </g>
      <rect x="16" y="30" width="70" height="44" rx="3" fill="#334155" opacity="0.5" />
      <g ref={head}>
        {/* Shoulders and uniform. */}
        <path d="M40 260 C44 196 76 172 120 172 C164 172 196 196 200 260 Z" fill="#334a63" />
        <path d="M104 174 L120 206 L136 174 Z" fill="#e2e8f0" />
        <rect x="72" y="196" width="22" height="5" rx="1" fill="#facc15" opacity="0.8" />
        <rect x="146" y="196" width="22" height="5" rx="1" fill="#facc15" opacity="0.8" />
        {/* Neck and face. */}
        <rect x="108" y="140" width="24" height="36" rx="8" fill="#b07a55" />
        <ellipse cx="120" cy="112" rx="34" ry="40" fill="#c58b62" />
        <circle cx="107" cy="106" r="3.5" fill="#1f2937" />
        <circle cx="133" cy="106" r="3.5" fill="#1f2937" />
        <path d="M100 96 h14 M126 96 h14" stroke="#3f2a1d" strokeWidth="3" strokeLinecap="round" />
        <path d="M108 124 q12 4 24 0" stroke="#3f2a1d" strokeWidth="4" fill="none" opacity="0.8" />
        <rect ref={mouth} x="113" y="118" width="14" height="2" rx="2" fill="#6b2f2a" />
        {/* Peaked cap. */}
        <path d="M82 84 C84 56 156 56 158 84 Z" fill="#1e2f45" />
        <rect x="80" y="80" width="80" height="9" rx="4" fill="#0f1b2b" />
        <circle cx="120" cy="70" r="6" fill="#facc15" opacity="0.85" />
      </g>
      {/* Desk edge. */}
      <rect x="0" y="244" width="240" height="16" fill="#3b2f2a" />
    </svg>
  );
}

/** Where the player would be. Their own camera is never used: the tile just says it's off. */
export function CameraOffTile({ className }: { className?: string }) {
  const t = useT();
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-1 bg-slate-800 text-center leading-tight text-white/60 ring-1 ring-white/15",
        className,
      )}
    >
      <VideoOff className="size-4" aria-hidden />
      {t("call.cameraOff")}
    </div>
  );
}

/** The caller's video filling the whole phone screen, shaded behind the name and the buttons. */
export function VideoBackdrop({ name, level }: { name: string; level?: () => number }) {
  return (
    <div className="absolute inset-0 overflow-hidden bg-[#1e3a5f]">
      {/* Starts lower than the screen, so his cap stays clear of the name. */}
      <OfficerScene
        name={name}
        level={level}
        className="absolute inset-x-0 top-12 h-[calc(100%-3rem)] w-full"
      />
      <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgb(2_6_23/0.6),transparent_28%)]" />
      <div className="absolute inset-x-0 bottom-0 h-80 bg-[linear-gradient(to_top,rgb(2_6_23/0.95)_55%,transparent)]" />
    </div>
  );
}

/** "REC" and the call's timer, on video calls. */
export function RecordingTimer({ since }: { since: number | null }) {
  const t = useT();
  return (
    <span className="flex items-center gap-2">
      <span className="flex items-center gap-1 rounded-full bg-black/40 px-2 py-0.5 text-xs font-semibold text-white">
        <span className="size-2 animate-pulse rounded-full bg-red-500" /> {t("call.rec")}
      </span>
      <CallTimer since={since} />
    </span>
  );
}

/** Phones: the caller's video as a card above the captions. */
export function VideoFeed({
  name,
  label,
  level,
  since,
}: {
  name: string;
  label?: string;
  level?: () => number;
  since: number | null;
}) {
  const t = useT();
  return (
    <div className="relative mx-3 shrink-0 overflow-hidden rounded-2xl bg-slate-900 ring-1 ring-white/10">
      {/* Short enough to leave room for captions; the slice crops the desk, never the face. */}
      <OfficerScene name={name} level={level} className="block h-[min(30dvh,250px)] w-full" />

      <div className="absolute inset-x-0 top-0 flex items-center justify-between p-2.5 text-xs font-semibold">
        <span className="flex items-center gap-1 rounded-full bg-black/40 px-2 py-0.5">
          <span className="size-2 animate-pulse rounded-full bg-red-500" /> {t("call.rec")}
        </span>
        <span className="rounded-full bg-black/40 px-2 py-0.5 tabular-nums">
          <CallTimer since={since} />
        </span>
      </div>
      <div className="absolute bottom-2.5 left-2.5 max-w-[60%] rounded-lg bg-black/45 px-2 py-1 leading-tight">
        <p className="truncate text-sm font-semibold">{name}</p>
        {label !== undefined && <p className="truncate text-[11px] text-white/70">{label}</p>}
      </div>
      <CameraOffTile className="absolute right-2.5 bottom-2.5 h-20 w-16 rounded-lg text-[10px]" />
    </div>
  );
}
