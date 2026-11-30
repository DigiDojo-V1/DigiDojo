"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  Camera,
  EllipsisVertical,
  Flag,
  IndianRupee,
  Paperclip,
  Phone,
  Smile,
  Video,
} from "lucide-react";
import { useT } from "@/i18n/hooks";
import { cn } from "@/lib/utils";
import { ContactButton, MessageText, TransitionCard } from "../chat-parts";
import type { ChannelTransitionView, ChatBubble, ShellContact } from "../types";
import { VoiceNote, type VoiceNoteTone } from "../VoiceNote";
import { BubbleTail, DoubleTick, LockGlyph, MicGlyph, WA, WhatsAppAvatar } from "./brand";

/* Pieces of the WhatsApp chat screen shared by the phone (Android) and desktop (WhatsApp Web)
 * layouts: the bubbles with their top-corner tails, a time in every bubble, the yellow
 * encryption notice, and the "Not a contact" card WhatsApp shows when a stranger writes. */

/** A group chat: other people's messages carry a sender name. */
export function isGroupChat(messages: ChatBubble[]): boolean {
  return messages.some((m) => m.from === "them" && m.sender !== undefined);
}

/** The chat's name is a bare phone number: WhatsApp shows it when the sender isn't saved. */
export function isUnknownNumber(name: string): boolean {
  return /^\+?[\d\s()-]{8,}$/.test(name.trim());
}

/** Scenario messages rarely have a time, but WhatsApp shows one in every bubble. */
const CLOCK_START = 19 * 60 + 42;

/** The time shown in a message: its own, or one a minute after the message before it. */
export function useMessageTime(): (message: ChatBubble | undefined, index: number) => string {
  const t = useT();
  return (message, index) => message?.time ?? t("wa.time")(CLOCK_START + index);
}

/** Sender-name colours in groups. */
const NAME_COLORS = ["#1fa855", "#a05eb5", "#e26a3f", "#3b8ed6", "#c2507b", "#d1a21a", "#008f95"];

function nameColor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return NAME_COLORS[hash % NAME_COLORS.length];
}

/** Voice notes: a bare grey play icon, a blue knob while unheard, grey bars. */
const VOICE_THEM: VoiceNoteTone = {
  button: "text-[#8696a0]",
  played: "bg-[#667781]",
  idle: "bg-[#c6ccd0]",
  muted: "text-[#667781]",
  knob: "bg-[#53bdeb]",
};
const VOICE_ME: VoiceNoteTone = {
  button: "text-[#8696a0]",
  played: "bg-[#667781]",
  idle: "bg-[#aecdaa]",
  muted: "text-[#667781]",
  knob: "bg-[#1daa61]",
};

const BUBBLE_SHADOW = "shadow-[0_1px_0.5px_rgba(11,20,26,0.13)]";

/** Date chip, the encryption notice and other info lines: centred, small, on the wallpaper. */
const CHIP = cn("mx-auto rounded-[7.5px] px-3 py-[5px] text-center text-[12.5px]", BUBBLE_SHADOW);

/** Card, notice, date chip, hint, then the bubbles in runs. */
export function WhatsAppMessages({
  contact,
  messages,
  typing,
  hint,
  transition,
  desktop = false,
}: {
  contact: ShellContact;
  messages: ChatBubble[];
  typing: boolean;
  hint?: string;
  transition?: ChannelTransitionView;
  desktop?: boolean;
}) {
  const t = useT();
  const timeOf = useMessageTime();
  const group = isGroupChat(messages);

  return (
    <>
      {transition !== undefined && <TransitionCard transition={transition} />}
      {isUnknownNumber(contact.name) && <UnknownSenderCard contact={contact} />}
      <p
        className={cn(CHIP, "my-1 flex max-w-[min(520px,92%)] items-start gap-1.5 text-left")}
        style={{ backgroundColor: WA.notice, color: WA.noticeText }}
      >
        <LockGlyph className="mt-[3px] h-3 w-2.5 shrink-0" />
        <span>{t("wa.encrypted")}</span>
      </p>
      <p
        aria-hidden
        className={cn(CHIP, "my-2 bg-white font-medium tracking-wide uppercase")}
        style={{ color: WA.noticeText }}
      >
        {t("wa.today")}
      </p>
      {hint !== undefined && (
        <p className="mx-auto my-1 flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1 text-xs text-[#54656f] shadow-sm">
          <Flag className="size-3" aria-hidden /> {hint}
        </p>
      )}
      <AnimatePresence initial={false}>
        {messages.map((m, i) => (
          <WhatsAppBubble
            key={m.id}
            message={m}
            previous={messages[i - 1]}
            time={timeOf(m, i)}
            group={group}
            contact={contact}
            desktop={desktop}
          />
        ))}
        {typing && <WhatsAppTyping key="typing" continues={messages.at(-1)?.from === "them"} />}
      </AnimatePresence>
    </>
  );
}

/** "Not a contact · No groups in common": WhatsApp's card at the top of a chat with a stranger. */
function UnknownSenderCard({ contact }: { contact: ShellContact }) {
  const t = useT();
  return (
    <div
      className={cn(
        "mx-auto my-2 flex w-[min(340px,92%)] flex-col items-center rounded-xl bg-white px-4 pt-5 pb-4 text-center",
        BUBBLE_SHADOW,
      )}
    >
      <WhatsAppAvatar src={contact.avatar} size="size-[72px]" />
      <p className="mt-2.5 text-[17px] leading-tight" style={{ color: WA.text }}>
        {contact.name}
      </p>
      <p className="mt-1 text-[13px]" style={{ color: WA.muted }}>
        {t("wa.notContact")}
      </p>
      <span
        aria-hidden
        className="mt-3 rounded-full border border-[#d1d7db] px-4 py-1.5 text-[13px] font-medium"
        style={{ color: WA.accent }}
      >
        {t("wa.safetyTools")}
      </span>
      <span aria-hidden className="mt-3 grid w-full grid-cols-2 gap-2 text-sm font-medium">
        <span className="rounded-full bg-[#f0f2f5] py-2 text-[#ea0038]">{t("wa.block")}</span>
        <span className="rounded-full bg-[#f0f2f5] py-2" style={{ color: WA.accent }}>
          {t("wa.add")}
        </span>
      </span>
    </div>
  );
}

/** Same sender, one after the other: WhatsApp draws them as one run with one tail. */
function sameRun(a: ChatBubble | undefined, b: ChatBubble): boolean {
  return a !== undefined && a.from !== "system" && a.from === b.from && a.sender === b.sender;
}

const enter = {
  initial: { opacity: 0, y: 8, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1 },
  transition: { duration: 0.18 },
};

function WhatsAppBubble({
  message,
  previous,
  time,
  group,
  contact,
  desktop,
}: {
  message: ChatBubble;
  previous: ChatBubble | undefined;
  time: string;
  group: boolean;
  contact: ShellContact;
  desktop: boolean;
}) {
  if (message.from === "system") {
    return (
      <motion.div layout="position" {...enter} className="my-2 flex justify-center">
        <div
          className={cn(CHIP, "max-w-[85%] bg-white leading-snug")}
          style={{ color: WA.noticeText }}
        >
          <MessageText message={message} />
        </div>
      </motion.div>
    );
  }

  const isMe = message.from === "me";
  const first = !sameRun(previous, message);
  const sender = message.sender ?? contact.name;
  const showName = group && !isMe && first;
  const voice = message.voiceNote;

  return (
    <motion.div
      layout="position"
      {...enter}
      className={cn("flex", isMe ? "justify-end" : "justify-start", first ? "mt-3" : "mt-0.5")}
    >
      <div
        className={cn(
          "relative min-w-0 rounded-[7.5px] px-[9px] pt-1.5 pb-2 text-left",
          desktop
            ? "max-w-[65%] text-[14.2px] leading-[19px]"
            : "max-w-[85%] text-base leading-[21px]",
          BUBBLE_SHADOW,
          // Every bubble leaves room for the tail, so a run lines up.
          isMe ? "mr-2" : "ml-2",
          first && (isMe ? "rounded-tr-none" : "rounded-tl-none"),
        )}
        style={{ backgroundColor: isMe ? WA.outgoing : WA.incoming, color: WA.text }}
      >
        {first && (
          <BubbleTail
            side={isMe ? "right" : "left"}
            className={isMe ? "text-[#d9fdd3]" : "text-white"}
          />
        )}
        {showName && (
          <span
            className="block truncate text-[13px] leading-[22px] font-medium"
            style={{ color: nameColor(sender) }}
          >
            {sender}
          </span>
        )}
        {voice === undefined ? (
          <MessageText message={message} />
        ) : (
          <VoiceNote
            id={message.id}
            durationSec={voice.durationSec}
            src={voice.src}
            speech={message.text}
            transcript={<MessageText message={message} />}
            tone={isMe ? VOICE_ME : VOICE_THEM}
            look="whatsapp"
            avatarSide={isMe ? "right" : "left"}
            avatar={
              <span className="relative shrink-0">
                <WhatsAppAvatar
                  src={isMe ? undefined : contact.avatar}
                  size={desktop ? "size-[55px]" : "size-12"}
                />
                <MicGlyph
                  className={cn(
                    "absolute bottom-0 size-[19px] text-[#25d366] drop-shadow-[0_0_1px_white]",
                    isMe && "text-[#53bdeb]",
                    isMe ? "-left-1" : "-right-1",
                  )}
                />
              </span>
            }
          />
        )}
        {/* Room for the time on the last line, as WhatsApp wraps text around it. */}
        <span aria-hidden className={cn("inline-block h-3", isMe ? "w-[78px]" : "w-[58px]")} />
        <span
          className="absolute right-[7px] bottom-[5px] flex items-center gap-[3px] text-[11px] leading-none"
          style={{ color: WA.muted }}
        >
          {time}
          {isMe && <DoubleTick />}
        </span>
      </div>
    </motion.div>
  );
}

/** The three dots WhatsApp shows in the chat while the other person types. */
function WhatsAppTyping({ continues }: { continues: boolean }) {
  const t = useT();
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      aria-label={t("chat.typingAria")}
      className={cn("flex", continues ? "mt-0.5" : "mt-3")}
    >
      <div
        className={cn(
          "relative ml-2 flex gap-1 rounded-[7.5px] bg-white px-3.5 py-3",
          BUBBLE_SHADOW,
          !continues && "rounded-tl-none",
        )}
      >
        {!continues && <BubbleTail side="left" className="text-white" />}
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            className="size-[7px] rounded-full bg-[#8696a0]"
            animate={{ opacity: [0.35, 1, 0.35] }}
            transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.18 }}
          />
        ))}
      </div>
    </motion.div>
  );
}

/** "online", "last seen …" or "typing…". */
export function WhatsAppStatus({
  contact,
  typing,
  typingSender,
  className,
}: {
  contact: ShellContact;
  typing: boolean;
  typingSender?: string;
  className?: string;
}) {
  const t = useT();
  const text = typing ? t("chat.typing")(typingSender) : contact.subtitle;
  if (text === undefined || text === "") return null;
  return (
    <span className={cn("block truncate", className)} style={{ color: WA.muted }}>
      {text}
    </span>
  );
}

/** Android's chat header: back arrow, the chat, video and voice call, and the overflow menu. */
export function WhatsAppMobileHeader({
  contact,
  group,
  typing,
  typingSender,
  backHref,
  onContactClick,
}: {
  contact: ShellContact;
  group: boolean;
  typing: boolean;
  typingSender?: string;
  backHref: string;
  onContactClick?: () => void;
}) {
  const t = useT();
  return (
    <header
      className="flex h-16 items-center gap-0.5 bg-white pr-1 pl-0.5 shadow-[0_1px_0_rgba(11,20,26,0.06)]"
      style={{ color: "#0b141a" }}
    >
      <Link
        href={backHref}
        aria-label={t("nav.back")}
        className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-black/5"
      >
        <ArrowLeft className="size-6" strokeWidth={2} />
      </Link>
      <ContactButton onClick={onContactClick} label={t("chat.viewProfile")(contact.name)}>
        <WhatsAppAvatar src={contact.avatar} size="size-10" group={group} />
        <span className="min-w-0 flex-1 text-left leading-tight">
          <span className="block truncate text-[17px] font-medium">{contact.name}</span>
          <WhatsAppStatus
            contact={contact}
            typing={typing}
            typingSender={typingSender}
            className="mt-0.5 text-[13px]"
          />
        </span>
      </ContactButton>
      <span className="flex size-11 shrink-0 items-center justify-center">
        <Video className="size-6" strokeWidth={1.75} aria-label={t("chat.videoCall")} />
      </span>
      <span className="flex size-11 shrink-0 items-center justify-center">
        <Phone className="size-[21px]" strokeWidth={1.75} aria-label={t("chat.call")} />
      </span>
      <span className="flex size-10 shrink-0 items-center justify-center">
        <EllipsisVertical className="size-6" aria-label={t("chat.more")} />
      </span>
    </header>
  );
}

/** Android's message bar: emoji, "Message", attach, ₹ pay, camera, and the green mic button.
 * Decorative: the player replies with the choices. */
export function WhatsAppMobileComposer() {
  const t = useT();
  return (
    <div aria-hidden className="sticky bottom-0 z-10 flex items-end gap-1.5 px-1.5 pt-1 pb-2">
      <div
        className={cn(
          "flex h-12 min-w-0 flex-1 items-center gap-3 rounded-full bg-white pr-3.5 pl-3",
          BUBBLE_SHADOW,
        )}
        style={{ color: WA.iconSoft }}
      >
        <Smile className="size-6 shrink-0" strokeWidth={1.75} />
        <span className="flex-1 truncate text-[17px]">{t("wa.messagePlaceholder")}</span>
        <Paperclip className="size-[22px] shrink-0 -rotate-45" strokeWidth={1.75} />
        <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full border-[1.75px] border-current">
          <IndianRupee className="size-3" strokeWidth={2.5} />
        </span>
        <Camera className="size-6 shrink-0" strokeWidth={1.75} />
      </div>
      <span
        className="flex size-12 shrink-0 items-center justify-center rounded-full text-white shadow-[0_1px_2px_rgba(11,20,26,0.2)]"
        style={{ backgroundColor: WA.accent }}
      >
        <MicGlyph className="size-6" />
      </span>
    </div>
  );
}
