"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { useT } from "@/i18n/hooks";
import { cn } from "@/lib/utils";

/** Which voice the recording is meant to copy. */
export type RecordMode = "known" | "any";

const TICK_MS = 100;
const RING_RADIUS = 30;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

interface Recording {
  /** Loudness right now, 0 to about 1. */
  level(): number;
  /** Stops the mic. With `keep`, resolves to the audio; otherwise to null. */
  stop(keep: boolean): Promise<Blob | null>;
}

const AUDIO: MediaTrackConstraints = {
  channelCount: 1,
  echoCancellation: true,
  noiseSuppression: true,
};

/** Phone-as-webcam apps add mics that record silence when no phone is connected. */
const VIRTUAL_MIC = /iriun|camo|droidcam|epoccam|virtual|obs|voicemeeter/i;

/**
 * If the browser picked a virtual mic and a real one exists, switch to the real one.
 * Device names are only readable once the player has allowed the mic.
 */
async function preferRealMic(stream: MediaStream): Promise<MediaStream> {
  const label = stream.getAudioTracks()[0]?.label ?? "";
  if (!VIRTUAL_MIC.test(label)) return stream;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const real = devices.find(
      (d) =>
        d.kind === "audioinput" &&
        d.deviceId !== "default" &&
        d.deviceId !== "communications" &&
        d.label !== "" &&
        !VIRTUAL_MIC.test(d.label),
    );
    if (real === undefined) return stream;
    const better = await navigator.mediaDevices.getUserMedia({
      audio: { ...AUDIO, deviceId: { exact: real.deviceId } },
    });
    stream.getTracks().forEach((track) => track.stop());
    return better;
  } catch {
    return stream;
  }
}

/** Opens the mic. Audio is only kept in memory, and only when the caller asks for it. */
async function record(): Promise<Recording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO });
  } catch (error) {
    const denied = error instanceof DOMException && error.name === "NotAllowedError";
    throw new Error(denied ? "denied" : "unavailable");
  }
  stream = await preferRealMic(stream);
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const chunks: Blob[] = [];
  const recorder = typeof MediaRecorder === "undefined" ? null : new MediaRecorder(stream);
  if (recorder !== null) {
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.start();
  }
  return {
    level() {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += v * v;
      return Math.sqrt(sum / samples.length);
    },
    stop(keep) {
      const release = () => {
        stream.getTracks().forEach((track) => track.stop());
        void ctx.close();
      };
      if (recorder === null || recorder.state === "inactive") {
        release();
        return Promise.resolve(null);
      }
      return new Promise((resolve) => {
        recorder.onstop = () => {
          release();
          resolve(keep && chunks.length > 0 ? new Blob(chunks, { type: recorder.mimeType }) : null);
          chunks.length = 0;
        };
        recorder.stop();
      });
    },
  };
}

/** "0:07" for the time left. */
function formatLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `0:${String(s).padStart(2, "0")}`;
}

/**
 * A round mic button that records for exactly `seconds` seconds. While it records, a ring
 * around the button glows with the voice's loudness and fills up as time runs out. A click
 * records in "any" mode and hands the audio to `onDone`, in memory only, for a live voice clone.
 * Ctrl+Shift+Enter records in "known" mode, where the audio is thrown away.
 */
export function MicRecorder({
  seconds = 10,
  onDone,
  disabled = false,
}: {
  seconds?: number;
  /** Called once the recording ends: the mode, and the audio in "any" mode. */
  onDone: (mode: RecordMode, audio: Blob | null) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const [mode, setMode] = useState<RecordMode | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<"denied" | "unavailable" | null>(null);
  const mic = useRef<Recording | null>(null);
  const totalMs = seconds * 1000;

  const start = useCallback(
    async (next: RecordMode) => {
      if (disabled || mode !== null) return;
      setError(null);
      setElapsed(0);
      setMode(next);
      try {
        mic.current = await record();
      } catch (e) {
        setError(e instanceof Error && e.message === "denied" ? "denied" : "unavailable");
        setMode(null);
      }
    },
    [disabled, mode],
  );

  // Ctrl+Shift+Enter starts a "known voice" recording, which keeps no audio.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Enter" && event.ctrlKey && event.shiftKey) {
        event.preventDefault();
        void start("known");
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
        const current = mic.current;
        mic.current = null;
        setMode(null);
        setLevel(0);
        void (current?.stop(mode === "any") ?? Promise.resolve(null)).then((audio) =>
          onDone(mode, audio),
        );
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [mode, totalMs, onDone]);

  // Let go of the mic if the screen closes mid-recording.
  useEffect(() => () => void mic.current?.stop(false), []);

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
          onClick={() => void start("any")}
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
