"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { MotionConfig } from "motion/react";
import {
  Archive,
  BellOff,
  ChevronDown,
  CircleDashed,
  EllipsisVertical,
  Image as ImageIcon,
  MessageCirclePlus,
  MessageSquareText,
  Plus,
  Radio,
  Search,
  Settings,
  Smile,
  Users,
  Video,
} from "lucide-react";
import { useT } from "@/i18n/hooks";
import { cn } from "@/lib/utils";
import { ContactButton } from "../chat-parts";
import type { ShellProps } from "../types";
import { formatVoiceLength } from "../VoiceNote";
import {
  DoubleTick,
  MicGlyph,
  WA,
  WHATSAPP_FONT,
  WHATSAPP_WALLPAPER,
  WhatsAppAvatar,
} from "./brand";
import { WhatsAppMessages, WhatsAppStatus, isGroupChat, useMessageTime } from "./parts";

/**
 * WhatsApp Web: the icon rail, the chat list, the open chat on the classic doodle wallpaper with
 * the floating message box, and the evidence column on the right. Same props, messages and
 * flagging as every chat shell; choices render into the Dojo panel.
 *
 * Widths (the Dojo panel takes 340 px): the chat list shows from xl, or 2xl with evidence open.
 */
export function WhatsAppDesktop({
  contact,
  messages,
  typing,
  typingSender,
  hint,
  toolbar,
  footer,
  onContactClick,
  aside,
  transition,
}: ShellProps) {
  const t = useT();
  const timeOf = useMessageTime();
  const endRef = useRef<HTMLDivElement>(null);
  const group = isGroupChat(messages);

  // Keep the newest message in view inside the thread's own scroll.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, typing]);

  const lastIndex = messages.findLastIndex((m) => m.from !== "system");
  const last = messages[lastIndex];

  const thread = (
    <section className="flex min-w-0 flex-1 flex-col">
      <header
        className="relative z-10 flex h-16 shrink-0 items-center gap-3 border-b bg-white pr-4 pl-4"
        style={{ borderColor: WA.border, color: WA.text }}
      >
        <ContactButton onClick={onContactClick} label={t("chat.viewProfile")(contact.name)}>
          <WhatsAppAvatar src={contact.avatar} size="size-10" group={group} />
          <span className="min-w-0 flex-1 text-left leading-tight">
            <span className="block truncate text-base">{contact.name}</span>
            <WhatsAppStatus
              contact={contact}
              typing={typing}
              typingSender={typingSender}
              className="mt-0.5 text-[13px]"
            />
          </span>
        </ContactButton>
        <span aria-hidden className="flex items-center gap-3" style={{ color: WA.icon }}>
          <span className="flex h-9 items-center gap-1 rounded-full border border-[#d1d7db] px-3">
            <Video className="size-5" strokeWidth={1.75} />
            <ChevronDown className="size-4" strokeWidth={2} />
          </span>
          <Search className="size-5" strokeWidth={2} />
          <EllipsisVertical className="size-5" />
        </span>
      </header>
      {toolbar}
      <div className="flex min-h-0 flex-1 flex-col" style={WHATSAPP_WALLPAPER}>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex w-full flex-col px-[4%] pt-3 pb-3 xl:px-[6%]">
            <WhatsAppMessages
              contact={contact}
              messages={messages}
              typing={typing}
              hint={hint}
              transition={transition}
              desktop
            />
            <div ref={endRef} />
          </div>
        </div>
        <Composer />
      </div>
      {/* Choices render into the Dojo panel. */}
      {footer}
    </section>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="flex h-full min-h-0 flex-1 bg-white"
        style={{ ...WHATSAPP_FONT, color: WA.text }}
      >
        <IconRail />
        <ChatList
          className={aside === undefined ? "hidden xl:flex" : "hidden 2xl:flex"}
          openName={contact.name}
          active={
            <ChatRow
              active
              avatar={<WhatsAppAvatar src={contact.avatar} size="size-[49px]" group={group} />}
              name={contact.name}
              time={last === undefined ? "" : timeOf(last, lastIndex)}
              preview={
                typing
                  ? t("chat.typing")(typingSender)
                  : last === undefined
                    ? (contact.subtitle ?? "")
                    : last.voiceNote !== undefined
                      ? `🎤 ${formatVoiceLength(last.voiceNote.durationSec)}`
                      : last.text
              }
              typing={typing}
              sentByMe={!typing && last?.from === "me"}
            />
          }
        />
        {thread}
        {aside !== undefined && (
          <section
            aria-label={aside.label}
            className="w-[380px] shrink-0 overflow-y-auto border-l xl:w-[420px]"
            style={{ borderColor: WA.border }}
          >
            {aside.content}
          </section>
        )}
      </div>
    </MotionConfig>
  );
}

/** WhatsApp Web's floating message box: attach, emoji, "Type a message", mic. Decorative. */
function Composer() {
  const t = useT();
  return (
    <div aria-hidden className="flex w-full shrink-0 px-4 pt-1 pb-3 xl:px-[3%]">
      <div
        className="flex h-[52px] min-w-0 flex-1 items-center gap-2 rounded-full bg-white px-2 shadow-[0_1px_2px_rgba(11,20,26,0.12)]"
        style={{ color: WA.icon }}
      >
        <span className="flex size-10 shrink-0 items-center justify-center">
          <Plus className="size-6" strokeWidth={1.75} />
        </span>
        <span className="flex size-10 shrink-0 items-center justify-center">
          <Smile className="size-6" strokeWidth={1.75} />
        </span>
        <span className="flex-1 truncate text-[15px]" style={{ color: WA.muted }}>
          {t("wa.typeMessage")}
        </span>
        <span className="flex size-10 shrink-0 items-center justify-center">
          <MicGlyph className="size-6" />
        </span>
      </div>
    </div>
  );
}

/** Far-left icon column: Chats, Status, Channels, Communities; settings and profile below. */
function IconRail() {
  const top = [MessageSquareText, CircleDashed, Radio, Users];
  return (
    <nav
      aria-hidden
      className="flex w-16 shrink-0 flex-col items-center gap-1 border-r py-3"
      style={{ backgroundColor: "#f7f5f3", borderColor: WA.border, color: WA.icon }}
    >
      {top.map((Icon, i) => (
        <span
          key={i}
          className={cn(
            "relative flex size-10 items-center justify-center rounded-full",
            i === 0 && "bg-black/[0.08]",
          )}
        >
          <Icon className="size-6" strokeWidth={i === 0 ? 2.25 : 1.75} />
          {i === 0 && (
            <span
              className="absolute -top-0.5 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] font-semibold text-white"
              style={{ backgroundColor: WA.green }}
            >
              6
            </span>
          )}
          {i === 1 && (
            <span
              className="absolute top-1 right-1 size-2 rounded-full"
              style={{ backgroundColor: WA.green }}
            />
          )}
        </span>
      ))}
      <span className="mt-auto flex flex-col items-center gap-3">
        <span className="h-px w-8 bg-black/10" />
        <ImageIcon className="size-6" strokeWidth={1.75} />
        <Settings className="size-6" strokeWidth={1.75} />
        <WhatsAppAvatar size="size-8" />
      </span>
    </nav>
  );
}

/** Fictional other chats: family, friends and college groups.
 * Photos: Unsplash License stock images in /public/shells/whatsapp (see docs/IMAGE_CREDITS.md). */
const OTHER_CHATS = [
  { n: 1, unread: 2, src: "/shells/whatsapp/chat-1.jpg" },
  { n: 2, unread: 23, muted: true, group: true, src: "/shells/whatsapp/chat-2.jpg" },
  { n: 3, unread: 0, src: "/shells/whatsapp/chat-3.jpg" },
  { n: 4, unread: 0, sentByMe: true, src: "/shells/whatsapp/chat-4.jpg" },
  { n: 5, unread: 0 },
  { n: 6, unread: 1, src: "/shells/whatsapp/chat-6.jpg" },
  { n: 7, unread: 12, muted: true, group: true, src: "/shells/whatsapp/chat-7.jpg" },
  { n: 8, unread: 0, src: "/shells/whatsapp/chat-8.jpg" },
] as const;

/** The chat list: title, search, filter chips, Archived, the open chat and the others. */
function ChatList({
  className,
  active,
  openName,
}: {
  className: string;
  active: ReactNode;
  /** The open chat's name, so it isn't listed twice. */
  openName: string;
}) {
  const t = useT();
  const filters = [
    t("wa.filterAll"),
    t("wa.filterUnread"),
    t("wa.filterFavourites"),
    t("wa.filterGroups"),
  ];
  return (
    <aside
      aria-hidden
      className={cn("w-[380px] shrink-0 flex-col border-r bg-white", className)}
      style={{ borderColor: WA.border }}
    >
      <div className="flex h-16 shrink-0 items-center gap-2 pr-3 pl-5">
        <h2 className="flex-1 text-[22px] font-bold tracking-tight" style={{ color: WA.accent }}>
          {t("wa.appName")}
        </h2>
        <span className="flex items-center gap-1" style={{ color: WA.icon }}>
          <span className="flex size-10 items-center justify-center">
            <MessageCirclePlus className="size-6" strokeWidth={1.75} />
          </span>
          <span className="flex size-10 items-center justify-center">
            <EllipsisVertical className="size-5" />
          </span>
        </span>
      </div>
      <div className="px-3 pb-2">
        <span
          className="flex h-10 items-center gap-4 rounded-full px-4 text-[15px]"
          style={{ backgroundColor: WA.panel, color: WA.muted }}
        >
          <Search className="size-[18px] shrink-0" strokeWidth={2} />
          <span className="truncate">{t("wa.search")}</span>
        </span>
      </div>
      <div className="flex gap-2 px-3 pt-1 pb-2">
        {filters.map((label, i) => (
          <span
            key={label}
            className={cn(
              "rounded-full border px-3 py-1 text-[15px]",
              i === 0 ? "border-transparent font-medium" : "border-[#e9edef]",
            )}
            style={
              i === 0 ? { backgroundColor: WA.outgoing, color: WA.deepGreen } : { color: WA.muted }
            }
          >
            {label}
          </span>
        ))}
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div
          className="flex h-[50px] items-center gap-6 px-[26px] text-base"
          style={{ color: WA.text }}
        >
          <Archive className="size-5" style={{ color: WA.accent }} strokeWidth={1.75} />
          <span className="flex-1">{t("wa.archived")}</span>
          <span className="text-xs font-medium" style={{ color: WA.accent }}>
            3
          </span>
        </div>
        {active}
        {OTHER_CHATS.map((chat) => {
          const name = t(`wa.chat${chat.n}.name`);
          if (name === openName) return null;
          return (
            <ChatRow
              key={chat.n}
              avatar={
                <WhatsAppAvatar
                  src={"src" in chat ? chat.src : undefined}
                  size="size-[49px]"
                  group={"group" in chat}
                />
              }
              name={name}
              preview={t(`wa.chat${chat.n}.preview`)}
              time={t(`wa.chat${chat.n}.time`)}
              unread={chat.unread}
              muted={"muted" in chat}
              sentByMe={"sentByMe" in chat}
            />
          );
        })}
      </div>
    </aside>
  );
}

function ChatRow({
  avatar,
  name,
  preview,
  time,
  unread = 0,
  muted = false,
  sentByMe = false,
  typing = false,
  active = false,
}: {
  avatar: ReactNode;
  name: string;
  preview: string;
  time: string;
  unread?: number;
  muted?: boolean;
  sentByMe?: boolean;
  typing?: boolean;
  active?: boolean;
}) {
  return (
    <div
      className="mx-2 flex h-[72px] items-center gap-3 rounded-lg px-3"
      style={active ? { backgroundColor: WA.panel } : undefined}
    >
      {avatar}
      <span
        className="flex h-full min-w-0 flex-1 flex-col justify-center border-b leading-tight"
        style={{ borderColor: active ? "transparent" : WA.border }}
      >
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[17px]" style={{ color: WA.text }}>
            {name}
          </span>
          <span
            className={cn("shrink-0 text-xs", unread > 0 && "font-medium")}
            style={{ color: unread > 0 ? WA.accent : WA.muted }}
          >
            {time}
          </span>
        </span>
        <span className="mt-1 flex items-center gap-1.5">
          {sentByMe && <DoubleTick />}
          <span
            className="min-w-0 flex-1 truncate text-sm"
            style={{ color: typing ? WA.accent : WA.muted }}
          >
            {preview}
          </span>
          {muted && <BellOff className="size-4 shrink-0" style={{ color: WA.iconSoft }} />}
          {unread > 0 && (
            <span
              className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-semibold text-white"
              style={{ backgroundColor: WA.green }}
            >
              {unread}
            </span>
          )}
        </span>
      </span>
    </div>
  );
}
