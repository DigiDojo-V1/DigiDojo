import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/* WhatsApp's logo, its classic doodle wallpaper, bubble tails, ticks and default avatars.
 * Decorative: callers hide them from screen readers. Used with permission (see CLAUDE.md). */

/** WhatsApp's colours, light theme. */
export const WA = {
  green: "#25d366",
  /** Buttons, the mic, unread times. */
  accent: "#1daa61",
  /** Text on the light green chip and the archive icon. */
  deepGreen: "#15603e",
  text: "#111b21",
  muted: "#667781",
  icon: "#54656f",
  iconSoft: "#8696a0",
  incoming: "#ffffff",
  outgoing: "#d9fdd3",
  tick: "#53bdeb",
  panel: "#f0f2f5",
  border: "#e9edef",
  notice: "#ffeecd",
  noticeText: "#54656f",
} as const;

/** The phone-in-a-speech-bubble glyph, in currentColor. */
const GLYPH_PATH =
  "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z";

/** The one-colour glyph, for icon slots that use currentColor. */
export function WhatsAppGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d={GLYPH_PATH} />
    </svg>
  );
}

/** The app icon: the white glyph on a green circle. */
export function WhatsAppLogo({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("flex shrink-0 items-center justify-center rounded-full text-white", className)}
      style={{ backgroundColor: WA.green }}
    >
      <WhatsAppGlyph className="size-[62%]" />
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* The classic wallpaper: beige with the doodle pattern                 */
/* ------------------------------------------------------------------ */

/** Background for the message area. The tile is drawn at 2× and shown at half size. */
export const WHATSAPP_WALLPAPER: CSSProperties = {
  backgroundColor: "#e5ddd5",
  backgroundImage: "url(/shells/whatsapp/wallpaper.webp)",
  backgroundSize: "380px 698px",
  backgroundRepeat: "repeat",
};

/** WhatsApp's own font stack: the platform's system font. */
export const WHATSAPP_FONT: CSSProperties = {
  fontFamily:
    '"Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Helvetica, Arial, sans-serif',
};

/* ------------------------------------------------------------------ */
/* Bubble tails and ticks                                               */
/* ------------------------------------------------------------------ */

/** The pointed corner on the first bubble of a run, at the top on the sender's side. */
export function BubbleTail({ side, className }: { side: "left" | "right"; className?: string }) {
  return (
    <svg
      viewBox="0 0 8 13"
      aria-hidden
      className={cn(
        "absolute top-0 h-[13px] w-2",
        side === "left" ? "-left-2" : "-right-2",
        className,
      )}
    >
      {side === "left" ? (
        <>
          <path
            opacity=".13"
            fill="#0b141a"
            d="M1.533 3.568 8 12.193V1H2.812C1.042 1 .474 2.156 1.533 3.568z"
          />
          <path
            fill="currentColor"
            d="M1.533 2.568 8 11.193V0H2.812C1.042 0 .474 1.156 1.533 2.568z"
          />
        </>
      ) : (
        <>
          <path
            opacity=".13"
            fill="#0b141a"
            d="M5.188 1H0v11.193l6.467-8.625C7.526 2.156 6.958 1 5.188 1z"
          />
          <path
            fill="currentColor"
            d="M5.188 0H0v11.193l6.467-8.625C7.526 1.156 6.958 0 5.188 0z"
          />
        </>
      )}
    </svg>
  );
}

/** Two ticks: read (blue) on the player's messages. */
export function DoubleTick({ className, read = true }: { className?: string; read?: boolean }) {
  return (
    <svg
      viewBox="0 0 16 11"
      aria-hidden
      className={cn("h-[11px] w-4 shrink-0", className)}
      style={{ color: read ? WA.tick : WA.iconSoft }}
    >
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M1.2 5.9 4.1 8.8 10.8 1.4M6.6 8.1l.8.7 6.7-7.4"
      />
    </svg>
  );
}

/** WhatsApp's filled microphone, in currentColor. */
export function MicGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 1 0-7 0v6A3.5 3.5 0 0 0 12 15Zm6-3.6a.9.9 0 0 0-1.8 0 4.2 4.2 0 0 1-8.4 0 .9.9 0 0 0-1.8 0 6 6 0 0 0 5.1 5.9V20H9.5a.9.9 0 0 0 0 1.8h5a.9.9 0 0 0 0-1.8h-1.6v-2.7a6 6 0 0 0 5.1-5.9Z" />
    </svg>
  );
}

/** The padlock on the end-to-end encryption notice. */
export function LockGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 10 12" className={className} fill="currentColor" aria-hidden>
      <path d="M5.01 0C3.14 0 1.64 1.5 1.64 3.37v1.32h-.3C.6 4.69 0 5.3 0 6.04v4.62C0 11.4.6 12 1.35 12h7.3c.75 0 1.35-.6 1.35-1.34V6.04c0-.75-.6-1.35-1.35-1.35h-.3V3.37C8.35 1.5 6.86 0 5 0Zm0 1.35c1.12 0 2.02.9 2.02 2.02v1.32H2.99V3.37c0-1.12.9-2.02 2.02-2.02Z" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Avatars                                                              */
/* ------------------------------------------------------------------ */

/** A photo, or WhatsApp's grey circle with the white person (or people, for groups). */
export function WhatsAppAvatar({
  src,
  size,
  group = false,
  className,
}: {
  src?: string;
  /** Tailwind size class, e.g. "size-10". */
  size: string;
  group?: boolean;
  className?: string;
}) {
  if (src !== undefined) {
    // Scenario avatars are local files in /public, so a plain img is fine here.
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" className={cn(size, "shrink-0 rounded-full object-cover", className)} />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(size, "flex shrink-0 overflow-hidden rounded-full", className)}
      style={{ backgroundColor: "#dfe5e7" }}
    >
      <svg viewBox="0 0 212 212" className="size-full">
        {group ? (
          <path
            fill="#fff"
            d="M102.8 110.6c11.2 0 20.3-11.7 20.3-26.1s-9.1-26.1-20.3-26.1-20.3 11.7-20.3 26.1 9.1 26.1 20.3 26.1Zm-37.6 4.6c8.7 0 15.8-9.1 15.8-20.3S73.9 74.6 65.2 74.6s-15.8 9.1-15.8 20.3 7.1 20.3 15.8 20.3Zm75.2 0c8.7 0 15.8-9.1 15.8-20.3s-7.1-20.3-15.8-20.3-15.8 9.1-15.8 20.3 7.1 20.3 15.8 20.3ZM102.8 121c-24.2 0-45.6 12.7-52.2 31.9 15.3 13.6 33.4 21 52.2 21s36.9-7.4 52.2-21c-6.6-19.2-28-31.9-52.2-31.9Zm-40.2 3.3c-14.2 1.6-25.6 8.4-30.2 18.3 4.9 7.2 11 13.4 17.8 18.2 2.4-13.6 7.6-26.6 12.4-36.5Zm80.4 0c4.8 9.9 10 22.9 12.4 36.5 6.8-4.8 12.9-11 17.8-18.2-4.6-9.9-16-16.7-30.2-18.3Z"
          />
        ) : (
          <path
            fill="#fff"
            d="M106.3 113.1c18.2 0 33-16.6 33-37.1s-14.8-37.1-33-37.1-33 16.6-33 37.1 14.8 37.1 33 37.1Zm0 13.2c-36.2 0-65.4 22.3-70.6 51.6C53.6 199 78.6 212 106.3 212s52.7-13 70.6-34.1c-5.2-29.3-34.4-51.6-70.6-51.6Z"
          />
        )}
      </svg>
    </span>
  );
}
