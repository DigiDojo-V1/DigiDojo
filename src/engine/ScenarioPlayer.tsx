"use client";

import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check, RotateCcw } from "lucide-react";
import { HomeShell } from "@/components/home/HomeShell";
import { BIG_BUTTON, CardBack, OUTLINE_BUTTON, ScreenCard } from "@/components/home/ScreenCard";
import { DISPLAY, MONO, NUMERALS } from "@/components/landing/styles";
import { useLocale, useT, useText } from "@/i18n/hooks";
import type { Locale } from "@/i18n/locale";
import { formatRupees } from "@/lib/format";
import { DURATION, SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { CallShell } from "@/shells/CallShell";
import { ChatShell } from "@/shells/ChatShell";
import { SmsShell } from "@/shells/SmsShell";
import type { ShellProps } from "@/shells/types";
import { UpiShell } from "@/shells/UpiShell";
import { Debrief } from "./Debrief";
import { hasDrain, needsFirstHour } from "./drain";
import { FirstHourCard } from "./FirstHourCard";
import { MoneyDrain } from "./MoneyDrain";
import { Flagging, useFlagActions } from "./Flagging";
import { HowToPlay } from "./HowToPlay";
import { LiveCallView } from "./LiveCallView";
import { PlayerFrame } from "./PlayerFrame";
import { messageRevealIds } from "./evidence";
import {
  ChoiceFooter,
  ComposeView,
  EmailView,
  EvidenceStack,
  EvidenceToolbar,
  flaggedInPanels,
  TriageView,
  useEvidence,
} from "./PlayViews";
import { OUTCOME_STYLE } from "./outcome-style";
import type { OutcomeNode, Scenario, ThreadApp, ThreadNode } from "./schema";
import { scenarioKey } from "./keys";
import { ScenarioIntro } from "./ScenarioIntro";
import { currentNodeId, useProgressStore, useRunStore } from "./store";
import { channelTransition, priorTranscript, toBubble } from "./transcript";
import { useLiveVoice } from "./live-voice";
import { voiceNoteSrc } from "./voice";
import { clonedClipUrl, clonePending, hasClonedVoice, useClonedVoices } from "./voice-clone";
import { VoiceCloneSetup } from "./VoiceCloneSetup";

const DEFAULT_DELAY_MS = 800;

interface ScenarioPlayerProps {
  scenario: Scenario;
  /** Where "Back" and "Back to dojo" go. */
  backHref: string;
  /** Whether the AI marks the player's written explanations (FLAG_AI on). */
  notesGraded: boolean;
}

/** Plays one scenario: how to play (first time only) → primer → threads → outcome → debrief. */
export function ScenarioPlayer({ scenario, backHref, notesGraded }: ScenarioPlayerProps) {
  const key = scenarioKey(scenario.dojoId, scenario.id);
  const activeKey = useRunStore((s) => s.scenarioKey);
  const phase = useRunStore((s) => s.phase);
  const trail = useRunStore((s) => s.trail);
  const seen = useRunStore((s) => s.seen);
  const flags = useRunStore((s) => s.flags);
  const visited = useRunStore((s) => s.visited);
  const classifications = useRunStore((s) => s.classifications);
  const liveCalls = useRunStore((s) => s.liveCalls);
  const rewinds = useRunStore((s) => s.rewinds);
  const start = useRunStore((s) => s.start);
  const reset = useRunStore((s) => s.reset);
  const beginSimulation = useRunStore((s) => s.beginSimulation);
  const openVoiceSetup = useRunStore((s) => s.openVoiceSetup);
  const backToPrimer = useRunStore((s) => s.backToPrimer);
  const finishTutorial = useRunStore((s) => s.finishTutorial);
  const openTutorial = useRunStore((s) => s.openTutorial);
  const markTutorialSeen = useProgressStore((s) => s.markTutorialSeen);
  const rewind = useRunStore((s) => s.rewind);
  const openDebrief = useRunStore((s) => s.openDebrief);
  const text = useText();

  // A fresh run every time the player opens the scenario. "How to play" opens the very first one.
  // Runs on the client only, after the saved progress has loaded.
  useEffect(() => {
    start(key, scenario, { tutorial: !useProgressStore.getState().tutorialSeen });
    return () => {
      reset();
      useLiveVoice.getState().clear();
      // The player's cloned voice never outlives the scenario.
      useClonedVoices.getState().clear();
    };
  }, [key, scenario, start, reset]);

  // Every screen opens at its top. Screens change on the same page, so the browser would keep the
  // old scroll: on a short phone, tapping Start low on the intro opened the call scrolled past the
  // caller, and See debrief opened the debrief halfway down. Before paint, and before the chat
  // shells scroll their newest message into view (they do that in a later effect).
  const screenKey = `${phase}-${trail.length}-${rewinds}`;
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [screenKey]);

  if (activeKey !== key) return null;

  const nodeId = currentNodeId({ trail });
  const node = nodeId === undefined ? undefined : scenario.nodes[nodeId];

  if (phase === "tutorial") {
    return (
      <HomeShell>
        <HowToPlay
          onDone={() => {
            markTutorialSeen();
            finishTutorial();
          }}
        />
      </HomeShell>
    );
  }

  if (phase === "primer" && scenario.primer !== undefined) {
    return (
      <HomeShell>
        <ScenarioIntro
          title={scenario.title}
          primer={scenario.primer}
          backHref={backHref}
          onStart={
            // A replay keeps the voice recorded on the first run.
            scenario.voiceClone !== undefined && !hasClonedVoice(key)
              ? openVoiceSetup
              : beginSimulation
          }
          onHowToPlay={openTutorial}
        />
      </HomeShell>
    );
  }

  if (phase === "voice" && scenario.voiceClone !== undefined) {
    return (
      <HomeShell>
        <VoiceCloneSetup
          scenarioKey={key}
          scenario={{ ...scenario, voiceClone: scenario.voiceClone }}
          onDone={beginSimulation}
          onBack={backToPrimer}
        />
      </HomeShell>
    );
  }

  if (phase === "debrief") {
    return (
      <HomeShell>
        <Debrief
          scenario={scenario}
          outcome={node?.kind === "outcome" ? node : undefined}
          run={{ seen, flags, visited, classifications, liveCalls }}
          backHref={backHref}
          onReplay={() => start(key, scenario)}
          onRewind={
            node?.kind === "outcome" && node.rewindToNodeId !== undefined
              ? () => rewind(node.rewindToNodeId!)
              : undefined
          }
        />
      </HomeShell>
    );
  }

  if (node === undefined) return null;

  if (node.kind === "outcome") {
    const rewindTarget = node.rewindToNodeId;
    return (
      <OutcomeScreen
        key={`${trail.length}-${rewinds}`}
        outcome={node}
        backHref={backHref}
        onRewind={rewindTarget !== undefined ? () => rewind(rewindTarget) : undefined}
        onDebrief={openDebrief}
      />
    );
  }

  // Remount for every visit so each screen starts fresh (messages reveal again, instantly if seen).
  const visitKey = `${trail.length}-${rewinds}`;
  return (
    <PlayerFrame
      title={text(scenario.title)}
      backHref={backHref}
      call={
        node.kind === "live-call"
          ? "live"
          : node.kind === "thread" && node.app === "call"
            ? "scripted"
            : undefined
      }
    >
      <Flagging scenario={scenario} graded={notesGraded}>
        {node.kind === "thread" && (
          <ThreadView key={visitKey} scenario={scenario} node={node} backHref={backHref} />
        )}
        {node.kind === "email" && nodeId !== undefined && (
          <EmailView
            key={visitKey}
            scenario={scenario}
            nodeId={nodeId}
            node={node}
            backHref={backHref}
          />
        )}
        {node.kind === "compose" && <ComposeView key={visitKey} node={node} backHref={backHref} />}
        {node.kind === "triage" && (
          <TriageView key={visitKey} scenario={scenario} node={node} backHref={backHref} />
        )}
        {node.kind === "live-call" && nodeId !== undefined && (
          <LiveCallView
            key={visitKey}
            scenario={scenario}
            nodeId={nodeId}
            node={node}
            backHref={backHref}
          />
        )}
      </Flagging>
    </PlayerFrame>
  );
}

/* ------------------------------------------------------------------ */

function ThreadView({
  scenario,
  node,
  backHref,
}: {
  scenario: Scenario;
  node: ThreadNode;
  backHref: string;
}) {
  const trail = useRunStore((s) => s.trail);
  const { itemIds: flagged } = useFlagActions();
  const reveal = useRunStore((s) => s.reveal);
  const choose = useRunStore((s) => s.choose);
  const t = useT();
  const text = useText();
  const locale = useLocale();

  // Messages seen before this visit (after a rewind) appear without waiting.
  const [seenBefore] = useState(() => new Set(useRunStore.getState().seen));
  const [revealed, setRevealed] = useState(0);

  const next = node.messages[revealed];
  // The player's voice: cloned clips stand in for the stock recordings. A clip still being made
  // holds its message back (the contact keeps "typing") rather than play the wrong voice.
  const runKey = scenarioKey(scenario.dojoId, scenario.id);
  const cloned = useClonedVoices();
  const waitingForVoice = next !== undefined && clonePending(cloned, runKey, next.id);
  useEffect(() => {
    if (next === undefined || waitingForVoice) return;
    const delay = seenBefore.has(next.id) ? 0 : (next.delayMs ?? DEFAULT_DELAY_MS);
    const timer = setTimeout(() => {
      reveal(messageRevealIds(next));
      setRevealed((r) => r + 1);
    }, delay);
    return () => clearTimeout(timer);
  }, [next, seenBefore, reveal, waitingForVoice]);

  const liveUrl = useLiveVoice((s) => s.url);
  // Text is resolved on every render, so switching language mid-run just re-renders this screen.
  const prior = useMemo(() => priorTranscript(scenario, trail, locale), [scenario, trail, locale]);
  const messages = useMemo(
    () =>
      [...prior, ...node.messages.slice(0, revealed).map((m) => toBubble(m, locale))].map((b) =>
        b.voiceNote === undefined
          ? b
          : {
              ...b,
              voiceNote: {
                ...b.voiceNote,
                src:
                  clonedClipUrl(cloned, runKey, b.id) ??
                  voiceSrcFor(scenario, b.id, locale, liveUrl),
              },
            },
      ),
    [prior, node.messages, revealed, locale, scenario, cloned, runKey, liveUrl],
  );

  const typing = next !== undefined && next.from === "them" && !seenBefore.has(next.id);
  const done = next === undefined;
  // Decided once per screen, so the hint doesn't vanish (and shift the chat) on the first tap.
  const [showHint] = useState(
    () => scenario.coldRun !== true && Object.keys(useRunStore.getState().flags).length === 0,
  );

  const evidence = useEvidence(scenario);
  const network = node.app === "linkedin";
  const hangUp = done ? node.choices.find((c) => c.hangUp === true) : undefined;
  const footer = done ? (
    <ChoiceFooter
      choices={node.choices}
      variant={node.app === "call" ? "call" : network ? "composer" : "default"}
    />
  ) : undefined;
  const transition = useMemo(
    () => channelTransition(scenario, trail, locale),
    [scenario, trail, locale],
  );
  // Tapping the contact opens their profile, if the screen offers one.
  const profileId = node.evidence?.find((id) => scenario.evidence?.[id]?.kind === "profile");
  const split = node.layout === "split" && node.evidence !== undefined;

  const shellProps: ShellProps = {
    contact: {
      name: text(node.contact.name),
      subtitle: node.contact.subtitle === undefined ? undefined : text(node.contact.subtitle),
      avatar: node.contact.avatar,
    },
    messages,
    typing,
    typingSender: typing && next?.sender !== undefined ? text(next.sender) : undefined,
    backHref,
    hint: showHint ? t("thread.hint") : undefined,
    toolbar: (
      <EvidenceToolbar
        scenario={scenario}
        panelIds={node.evidence}
        onOpen={evidence.open}
        variant={network ? "network" : "default"}
      />
    ),
    footer,
    onHangUp: hangUp === undefined ? undefined : () => choose(hangUp),
    onContactClick: profileId === undefined ? undefined : () => evidence.open(profileId),
    aside:
      split && node.evidence !== undefined
        ? {
            label: t("split.evidence"),
            flaggedCount: flaggedInPanels(scenario, node.evidence, flagged),
            content: <EvidenceStack scenario={scenario} panelIds={node.evidence} />,
          }
        : undefined,
    transition,
  };

  return (
    <div className="flex flex-1 flex-col lg:min-h-0">
      <Shell app={node.app} {...shellProps} />
      {evidence.sheet}
    </div>
  );
}

function Shell({ app, ...props }: ShellProps & { app: ThreadApp }) {
  switch (app) {
    case "whatsapp":
    case "telegram":
    case "instagram":
    case "linkedin":
      return <ChatShell theme={app} {...props} />;
    case "sms":
      return <SmsShell {...props} />;
    case "upi":
      return <UpiShell {...props} />;
    case "call":
      return <CallShell {...props} />;
  }
}

/**
 * The recording for a voice note bubble, found by its message id. A `live` voice note plays the
 * player's live clone instead, when one was made.
 */
function voiceSrcFor(
  scenario: Scenario,
  messageId: string,
  locale: Locale,
  liveUrl: string | null,
): string | undefined {
  for (const node of Object.values(scenario.nodes)) {
    if (node.kind !== "thread") continue;
    const message = node.messages.find((m) => m.id === messageId);
    if (message === undefined) continue;
    if (message.voiceNote?.live === true && liveUrl !== null) return liveUrl;
    return voiceNoteSrc(scenario.dojoId, scenario.id, message, locale);
  }
  return undefined;
}

/* ------------------------------------------------------------------ */

/** An outcome: the money drain first when something was taken, then the outcome card. */
function OutcomeScreen({
  outcome,
  backHref,
  onRewind,
  onDebrief,
}: {
  outcome: OutcomeNode;
  backHref: string;
  onRewind?: () => void;
  onDebrief: () => void;
}) {
  const [drained, setDrained] = useState(() => !hasDrain(outcome));
  // The drain covers the page, so the card underneath opens at its top.
  useLayoutEffect(() => {
    if (drained) window.scrollTo(0, 0);
  }, [drained]);
  if (!drained) return <MoneyDrain outcome={outcome} onDone={() => setDrained(true)} />;
  return (
    <HomeShell>
      <OutcomeView
        outcome={outcome}
        backHref={backHref}
        onRewind={onRewind}
        onDebrief={onDebrief}
      />
    </HomeShell>
  );
}

function OutcomeView({
  outcome,
  backHref,
  onRewind,
  onDebrief,
}: {
  outcome: OutcomeNode;
  backHref: string;
  onRewind?: () => void;
  onDebrief: () => void;
}) {
  const t = useT();
  const text = useText();
  const reduced = useReducedMotion() === true;
  const style = OUTCOME_STYLE[outcome.result];
  const Icon = style.icon;
  const delta = outcome.moneyDelta ?? 0;
  return (
    <ScreenCard className="bg-paper-card text-ink">
      <CardBack href={backHref} label={t("nav.back")} />
      <motion.div
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={reduced ? { duration: DURATION.quick } : SPRING.house}
        className="mt-4 flex flex-col items-center text-center md:mt-6"
      >
        <span
          className={cn("flex size-12 items-center justify-center rounded-full ring-1", style.soft)}
        >
          <Icon className={cn("size-6", style.tone)} aria-hidden />
        </span>
        <p className={cn(MONO, "mt-3", style.tone)}>{t(`outcome.${outcome.result}`)}</p>

        {delta !== 0 && (
          <p
            className={cn(
              NUMERALS,
              "mt-2 text-[clamp(64px,19vw,112px)] leading-[0.95] font-medium tracking-tight tabular-nums",
              delta < 0 ? "text-loss" : "text-safe",
            )}
          >
            {formatRupees(delta, { signed: true })}
          </p>
        )}
        {delta === 0 && outcome.result === "safe" && (
          <p
            className={cn(NUMERALS, "mt-2 flex items-center gap-3 text-5xl font-medium text-safe")}
          >
            {t("outcome.nothingLost")}
            <span
              aria-hidden
              className="flex size-9 -rotate-12 items-center justify-center rounded-full ring-2 ring-safe"
            >
              <Check className="size-5" strokeWidth={3} />
            </span>
          </p>
        )}

        <h1 className={`${DISPLAY} mt-3 text-[clamp(36px,9vw,56px)] leading-[0.92]`}>
          {text(outcome.title)}
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-ink/70">{text(outcome.body)}</p>
        {outcome.result === "missed-opportunity" && (
          <p className="mt-3 text-base leading-relaxed text-ink/80">{t("outcome.missedLine")}</p>
        )}
      </motion.div>

      {needsFirstHour(outcome) && <FirstHourCard className="mt-7" />}

      <div className="mt-7 flex flex-col gap-3">
        <button type="button" onClick={onDebrief} className={BIG_BUTTON}>
          {t("outcome.seeDebrief")}
        </button>
        {onRewind !== undefined && (
          <button type="button" onClick={onRewind} className={OUTLINE_BUTTON}>
            <RotateCcw aria-hidden className="size-4" /> {t("outcome.rewind")}
          </button>
        )}
      </div>
    </ScreenCard>
  );
}
