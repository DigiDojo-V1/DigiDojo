/**
 * Short vibrations for DigiDojo's own layers. Android Chrome supports the Vibration API; iOS
 * Safari never has, and desktops ignore it. Does nothing on the server, without `vibrate`, or when
 * the player asked for reduced motion.
 */
export type HapticKind = "tick" | "tap" | "warning" | "success";

export const HAPTIC_PATTERNS: Record<HapticKind, number | number[]> = {
  tick: 8,
  tap: 12,
  warning: [30, 60, 30],
  success: [12, 40, 12],
};

export function haptic(kind: HapticKind): void {
  if (typeof window === "undefined" || typeof navigator === "undefined") return;
  if (typeof navigator.vibrate !== "function") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true) return;
  try {
    navigator.vibrate(HAPTIC_PATTERNS[kind]);
  } catch {
    // Some browsers throw when vibration isn't allowed yet (no user gesture). Haptics are extra.
  }
}
