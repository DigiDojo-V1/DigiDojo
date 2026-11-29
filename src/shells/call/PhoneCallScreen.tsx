"use client";

import type { ReactNode } from "react";
import {
  Grid3x3,
  MicOff,
  Phone,
  UserRoundPlus,
  Video,
  Volume2,
  type LucideIcon,
} from "lucide-react";
import { useT } from "@/i18n/hooks";
import { cn } from "@/lib/utils";
import { CallerAvatar } from "./parts";
import { CameraOffTile, VideoBackdrop } from "./VideoFeed";

/** A call button the player can switch on and off. */
export interface CallToggle {
  on: boolean;
  onChange: (on: boolean) => void;
}

/**
 * What a phone shows during a call, and nothing else: who's calling, the timer, and six buttons.
 * Used in the phone mockup on desktop, where the transcript and the game's own buttons are in
 * the Dojo panel. Buttons without a handler are there for looks, dimmed like unavailable ones.
 */
export function PhoneCallScreen({
  name,
  number,
  label,
  status,
  level,
  video = false,
  mute,
  speaker,
  onEnd,
}: {
  name: string;
  number: string;
  label?: string;
  /** The timer, or "speaking…". */
  status: ReactNode;
  level?: () => number;
  video?: boolean;
  mute?: CallToggle;
  speaker?: CallToggle;
  /** Missing while the player can't hang up yet. */
  onEnd?: () => void;
}) {
  const t = useT();
  return (
    <>
      {video && <VideoBackdrop name={name} level={level} />}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-col items-center px-6 pt-3 text-center [text-shadow:0_1px_8px_rgb(0_0_0/0.35)]">
          <div className="flex h-6 items-center text-[15px] text-white/75 tabular-nums">
            {status}
          </div>
          <p className="max-w-full truncate text-[32px] leading-tight font-semibold tracking-tight">
            {name}
          </p>
          <p className="mt-1 text-[15px] text-white/75">{number}</p>
          {label !== undefined && <p className="text-[13px] text-white/60">{label}</p>}
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center p-4">
          {video ? (
            <CameraOffTile className="mt-auto ml-auto h-28 w-20 rounded-2xl px-1 text-[11px]" />
          ) : (
            <CallerAvatar name={name} level={level} size="xl" />
          )}
        </div>

        <div className="grid shrink-0 grid-cols-3 justify-items-center gap-y-4 px-7 pb-12">
          <KeyButton
            icon={Volume2}
            label={t("call.speaker")}
            pressed={speaker?.on}
            onClick={speaker === undefined ? undefined : () => speaker.onChange(!speaker.on)}
          />
          <KeyButton icon={Video} label={t("call.video")} />
          <KeyButton
            icon={MicOff}
            label={t("call.mute")}
            pressed={mute?.on}
            onClick={mute === undefined ? undefined : () => mute.onChange(!mute.on)}
          />
          <KeyButton icon={UserRoundPlus} label={t("call.add")} />
          <KeyButton icon={Phone} label={t("call.end")} onClick={onEnd} end />
          <KeyButton icon={Grid3x3} label={t("call.keypad")} />
        </div>
      </div>
    </>
  );
}

/** One round glass button with its label. Without `onClick` it's only for looks. */
function KeyButton({
  icon: Icon,
  label,
  onClick,
  pressed,
  end = false,
}: {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  pressed?: boolean;
  end?: boolean;
}) {
  const face = (
    <>
      <span
        className={cn(
          "flex size-[68px] items-center justify-center rounded-full transition",
          end
            ? "bg-[#ff3b30] group-enabled:group-hover:bg-[#ff5147]"
            : pressed === true
              ? "bg-white text-slate-900"
              : "bg-white/15 ring-1 ring-white/10 backdrop-blur-md ring-inset group-enabled:group-hover:bg-white/25",
          "group-enabled:group-active:scale-95",
        )}
      >
        <Icon
          className={cn("size-7", end && "size-8 rotate-[135deg] fill-current")}
          strokeWidth={end ? 0 : 1.9}
          aria-hidden
        />
      </span>
      <span className="text-[13px] text-white/85">{label}</span>
    </>
  );
  const layout = "group flex w-20 flex-col items-center gap-1.5";
  // "End" is always a real button, so it keeps its place for keyboards and screen readers.
  if (onClick === undefined && !end) {
    return (
      <span aria-hidden className={cn(layout, "opacity-45")}>
        {face}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={onClick === undefined}
      aria-pressed={end ? undefined : pressed}
      className={cn(
        layout,
        "rounded-2xl outline-offset-4 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-45",
      )}
    >
      {face}
    </button>
  );
}
