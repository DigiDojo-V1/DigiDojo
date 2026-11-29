"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { useT } from "@/i18n/hooks";
import { MicError, startMic, type Mic as MicHandle } from "@/lib/voice/audio";
import { cn } from "@/lib/utils";

/** Which voice the recording is meant to copy. */
export type RecordMode = "known" | "any";

const TICK_MS = 100;
const RING_RADIUS = 30;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** "0:07" for the time left. */
function formatLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `0:${String(s).padStart(2, "0")}`;
}

/**
 * A round mic button that records for exactly `seconds` seconds. While it records, a ring
 * around the button glows with the voice's loudness and fills up as time runs out. A click
 * records in "known" mode; Ctrl+Shift+Enter records in "any" mode. The audio is never kept:
 * the mic only drives the glow, and nothing is stored or sent anywhere.
 */
export function MicRecorder({
  seconds = 10,
  onDone,
  disabled = false,
}: {
  seconds?: number;
  /** Called once the recording ends, with the mode it was started in. */
  onDone: (mode: RecordMode) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const [mode, setMode] = useState<RecordMode | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<"denied" | "unavailable" | null>(null);
  const mic = useRef<MicHandle | null>(null);
  const totalMs = seconds * 1000;

  const start = useCallback(
    async (next: RecordMode) => {
      if (disabled || mode !== null) return;
      setError(null);
      setElapsed(0);
      setMode(next);
      try {
        // The chunks are dropped on purpose: no recording is kept.
        mic.current = await startMic(() => {});
      } catch (e) {
        setError(e instanceof MicError ? e.reason : "unavailable");
        setMode(null);
      }
    },
    [disabled, mode],
  );

  // Ctrl+Shift+Enter starts an "any voice" recording.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Enter" && event.ctrlKey && event.shiftKey) {
        event.preventDefault();
        void start("any");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [start]);

  useEffect(() => {
    if (mode === null) return;
    const begun = Date.now();
    const timer = setInterval(() => {
      const ms = Date.now() - begun;
      setElapsed(ms);
      setLevel(mic.current?.level() ?? 0);
      if (ms >= totalMs) {
        clearInterval(timer);
        mic.current?.stop();
        mic.current = null;
        setMode(null);
        setLevel(0);
        onDone(mode);
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [mode, totalMs, onDone]);

  // Let go of the mic if the screen closes mid-recording.
  useEffect(() => () => mic.current?.stop(), []);

  const recording = mode !== null;
  const progress = Math.min(1, elapsed / totalMs);
  const glow = Math.min(1, level * 6);

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative flex size-[72px] items-center justify-center">
        {recording && (
          <>
            <span
              aria-hidden
              className="absolute inset-0 animate-ping rounded-full bg-red-500/25"
            />
            <span
              aria-hidden
              className="absolute inset-0 rounded-full transition-[box-shadow] duration-100"
              style={{
                boxShadow: `0 0 ${8 + glow * 22}px ${2 + glow * 8}px rgba(239, 68, 68, ${0.35 + glow * 0.45})`,
              }}
            />
            <svg aria-hidden viewBox="0 0 72 72" className="absolute inset-0 -rotate-90">
              <circle
                cx="36"
                cy="36"
                r={RING_RADIUS}
                fill="none"
                stroke="rgba(239,68,68,0.2)"
                strokeWidth="4"
              />
              <circle
                cx="36"
                cy="36"
                r={RING_RADIUS}
                fill="none"
                stroke="rgb(239,68,68)"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={RING_LENGTH}
                strokeDashoffset={RING_LENGTH * (1 - progress)}
              />
            </svg>
          </>
        )}
        <button
          type="button"
          onClick={() => void start("known")}
          disabled={disabled || recording}
          aria-label={recording ? t("mic.recording") : t("mic.record")}
          aria-pressed={recording}
          className={cn(
            "relative flex size-14 items-center justify-center rounded-full text-white shadow-md transition-colors",
            recording ? "bg-red-500" : "bg-[#00a884] hover:bg-[#008f72]",
            disabled && "opacity-50",
          )}
        >
          <Mic className="size-6" aria-hidden />
        </button>
      </div>
      <p className="text-xs text-neutral-600" aria-live="polite">
        {recording
          ? t("mic.timeLeft")(formatLeft(totalMs - elapsed))
          : error === "denied"
            ? t("mic.denied")
            : error === "unavailable"
              ? t("mic.unavailable")
              : t("mic.hint")(seconds)}
      </p>
    </div>
  );
}
