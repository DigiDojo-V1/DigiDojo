"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Loader2, Mic, RotateCcw, Square } from "lucide-react";
import { BIG_BUTTON, OUTLINE_BUTTON, ScreenCard } from "@/components/home/ScreenCard";
import { DISPLAY, MONO } from "@/components/landing/styles";
import { useT } from "@/i18n/hooks";
import { cn } from "@/lib/utils";
import type { Scenario } from "./schema";
import {
  cloneLang,
  cloneVoiceNotes,
  loadPretrainedVoiceNotes,
  voiceCloneStatus,
  type VoiceCloneMode,
} from "./voice-clone";

/** Done unlocks here; most players finish the script in 15 to 18 s. */
export const MIN_RECORD_S = 10;
/** Recording stops by itself here. */
export const MAX_RECORD_S = 20;
/** The mark on the bar: aim for at least this. */
const TARGET_S = 15;

const NOTE_KEY = {
  short: "clone.note.short",
  failed: "clone.note.failed",
  denied: "clone.note.denied",
} as const;

type Step =
  | { kind: "checking" }
  | { kind: "offline" }
  | { kind: "ready"; note?: "short" | "failed" | "denied" }
  | { kind: "recording"; startedAt: number }
  | { kind: "review"; blob: Blob; url: string }
  | { kind: "processing" };

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((t) =>
    MediaRecorder.isTypeSupported(t),
  );
}

/**
 * Between the intro and the chat: the player reads a short passage aloud and the local model
 * copies their voice for the scenario's voice notes. Skippable; without the model (or a
 * microphone) the stock voices play.
 *
 * In pretrained mode (PRETRAINED_AUDIO=on) the screen looks and works the same, with the English
 * script, but the recording is dropped here and never sent: the voice notes play clips made
 * ahead of time, loaded while "Copying your voice…" shows.
 */
export function VoiceCloneSetup({
  scenarioKey,
  scenario,
  onDone,
  onBack,
}: {
  scenarioKey: string;
  scenario: Scenario & { voiceClone: NonNullable<Scenario["voiceClone"]> };
  onDone: () => void;
  onBack: () => void;
}) {
  const t = useT();
  const [step, setStep] = useState<Step>({ kind: "checking" });
  const [mode, setMode] = useState<VoiceCloneMode>("live");
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const reviewUrl = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    void voiceCloneStatus().then((status) => {
      if (!live) return;
      setMode(status.mode);
      setStep(status.ready ? { kind: "ready" } : { kind: "offline" });
    });
    return () => {
      live = false;
    };
  }, []);

  const releaseMic = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    void audioCtx.current?.close().catch(() => undefined);
    audioCtx.current = null;
    setLevel(0);
  }, []);

  const dropReview = useCallback(() => {
    if (reviewUrl.current !== null) URL.revokeObjectURL(reviewUrl.current);
    reviewUrl.current = null;
  }, []);

  // Leaving the screen stops the microphone and drops the recording.
  useEffect(
    () => () => {
      if (recorder.current?.state === "recording") recorder.current.stop();
      releaseMic();
      dropReview();
    },
    [releaseMic, dropReview],
  );

  const stop = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  // The timer, and the automatic stop at MAX_RECORD_S.
  const startedAt = step.kind === "recording" ? step.startedAt : null;
  useEffect(() => {
    if (startedAt === null) return;
    const timer = setInterval(() => {
      const s = (performance.now() - startedAt) / 1000;
      setElapsed(s);
      if (s >= MAX_RECORD_S) stop();
    }, 100);
    return () => clearInterval(timer);
  }, [startedAt, stop]);

  const record = async () => {
    dropReview();
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      setStep({ kind: "ready", note: "denied" });
      return;
    }
    stream.current = media;

    // A small level meter, so the player can see they're being heard.
    try {
      const ctx = new AudioContext();
      // Made after the permission prompt, so it may start suspended.
      void ctx.resume().catch(() => undefined);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(media).connect(analyser);
      audioCtx.current = ctx;
      const buf = new Float32Array(analyser.fftSize);
      const tick = () => {
        if (audioCtx.current !== ctx) return;
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 6));
        requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // No meter; recording still works.
    }

    const mimeType = pickMimeType();
    const rec = new MediaRecorder(media, mimeType === undefined ? undefined : { mimeType });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const began = performance.now();
    rec.onstop = () => {
      releaseMic();
      const seconds = (performance.now() - began) / 1000;
      if (seconds < MIN_RECORD_S - 0.5) {
        setStep({ kind: "ready", note: "short" });
        return;
      }
      const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
      const url = URL.createObjectURL(blob);
      reviewUrl.current = url;
      setStep({ kind: "review", blob, url });
    };
    recorder.current = rec;
    rec.start();
    setElapsed(0);
    setStep({ kind: "recording", startedAt: began });
  };

  const submit = async (blob: Blob) => {
    setStep({ kind: "processing" });
    if (mode === "pretrained") {
      // The recording goes nowhere: drop it before the wait.
      dropReview();
      await loadPretrainedVoiceNotes(scenarioKey, scenario);
      onDone();
      return;
    }
    try {
      await cloneVoiceNotes(scenarioKey, scenario, blob);
      dropReview();
      onDone();
    } catch {
      setStep({ kind: "ready", note: "failed" });
    }
  };

  const recording = step.kind === "recording";
  const canStop = recording && elapsed >= MIN_RECORD_S;
  const showScript = step.kind === "ready" || recording;
  const lang = cloneLang(mode);

  return (
    <ScreenCard>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          disabled={recording || step.kind === "processing"}
          className={`${MONO} tap-target -ml-2 h-8 rounded-full px-3 text-black/55 transition hover:bg-black/5 hover:text-black/80 disabled:opacity-40`}
        >
          {t("nav.back")}
        </button>
        <span className={`${MONO} text-black/45`}>{t("clone.kicker")}</span>
      </div>

      <h1 className={`${DISPLAY} mt-6 text-[clamp(36px,9vw,56px)] leading-[0.95]`}>
        {t(
          step.kind === "checking" || step.kind === "offline"
            ? "clone.offlineTitle"
            : "clone.title",
        )}
      </h1>
      {step.kind !== "checking" && step.kind !== "offline" && (
        <p className="mt-4 text-lg leading-relaxed text-black/70">{t("clone.body")}</p>
      )}

      {step.kind === "checking" && (
        <p className="mt-8 flex items-center gap-2 text-black/55">
          <Loader2 className="size-4 animate-spin" aria-hidden /> {t("clone.checking")}
        </p>
      )}

      {step.kind === "offline" && (
        <div className="mt-8 flex flex-col gap-4">
          <div className="rounded-2xl bg-black/[0.04] p-4 leading-snug text-black/70">
            <p role="status">{t("clone.offline")}</p>
            <a
              href="https://github.com/DigiDojo-V1/DigiDojo/blob/main/scripts/voice-clone/README.md#in-the-app-clone-the-players-voice"
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-block font-medium underline underline-offset-4"
            >
              {t("clone.setupLink")}
            </a>
          </div>
          <button type="button" onClick={onDone} className={BIG_BUTTON}>
            {t("clone.continue")} <ArrowRight aria-hidden className="size-5" />
          </button>
        </div>
      )}

      {showScript && (
        <div className="mt-8 border-t border-black/10 pt-6">
          <p className={`${MONO} text-black/45`}>{t("clone.readThis")}</p>
          <p
            lang={lang}
            className={cn(
              "mt-3 rounded-2xl p-4 text-[20px] leading-[1.7] transition-colors",
              recording ? "bg-[#fff4e5] text-black" : "bg-black/[0.04] text-black/80",
            )}
          >
            {scenario.voiceClone.script[lang]}
          </p>
        </div>
      )}

      {step.kind === "ready" && (
        <div className="mt-6 flex flex-col gap-3">
          {step.note !== undefined && (
            <p role="alert" className="rounded-2xl bg-[#fdecea] p-4 leading-snug text-[#8a1c12]">
              {t(NOTE_KEY[step.note])}
            </p>
          )}
          <button type="button" onClick={() => void record()} className={BIG_BUTTON}>
            <Mic aria-hidden className="size-5" /> {t("clone.record")}
          </button>
          <button type="button" onClick={onDone} className={OUTLINE_BUTTON}>
            {t("clone.skip")}
          </button>
          <p className="text-sm leading-snug text-black/50">{t("clone.privacy")}</p>
        </div>
      )}

      {recording && (
        <div className="mt-6 flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <span className="relative flex size-3" aria-hidden>
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-500/60" />
              <span className="relative inline-flex size-3 rounded-full bg-red-600" />
            </span>
            <span className="tabular-nums" aria-live="polite">
              {t("clone.recording")(Math.floor(elapsed))}
            </span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-black/10" aria-hidden>
              <span
                className="block h-full rounded-full bg-black/60 transition-[width] duration-75"
                style={{ width: `${Math.round(level * 100)}%` }}
              />
            </span>
          </div>
          <div className="relative h-1.5 overflow-hidden rounded-full bg-black/10" aria-hidden>
            <span
              className="absolute inset-y-0 left-0 rounded-full bg-red-600"
              style={{ width: `${Math.min(100, (elapsed / MAX_RECORD_S) * 100)}%` }}
            />
            <span
              className="absolute inset-y-0 w-0.5 bg-black/40"
              style={{ left: `${(TARGET_S / MAX_RECORD_S) * 100}%` }}
            />
          </div>
          <p className="text-sm text-black/55">
            {canStop ? t("clone.hint.canStop") : t("clone.hint.keepGoing")}
          </p>
          <button type="button" onClick={stop} disabled={!canStop} className={BIG_BUTTON}>
            <Square aria-hidden className="size-4 fill-current" /> {t("clone.stop")}
          </button>
        </div>
      )}

      {step.kind === "review" && (
        <div className="mt-8 flex flex-col gap-3 border-t border-black/10 pt-6">
          <p className={`${MONO} text-black/45`}>{t("clone.yourRecording")}</p>
          <audio src={step.url} controls className="w-full" />
          <button
            type="button"
            onClick={() => void submit(step.blob)}
            className={cn(BIG_BUTTON, "mt-3")}
          >
            {t("clone.use")} <ArrowRight aria-hidden className="size-5" />
          </button>
          <button type="button" onClick={() => void record()} className={OUTLINE_BUTTON}>
            <RotateCcw aria-hidden className="size-4" /> {t("clone.again")}
          </button>
        </div>
      )}

      {step.kind === "processing" && (
        <div className="mt-8 flex flex-col items-center gap-3 border-t border-black/10 pt-8 text-center">
          <Loader2 className="size-8 animate-spin text-black/60" aria-hidden />
          <p className="text-lg font-semibold" aria-live="polite">
            {t("clone.processing")}
          </p>
          <p className="text-sm text-black/55">{t("clone.processingHint")}</p>
        </div>
      )}
    </ScreenCard>
  );
}
