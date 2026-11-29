import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** How a banner drops in from the top of the phone. */
export const BANNER_SPRING = { type: "spring", stiffness: 380, damping: 30 } as const;

/**
 * The look of a phone notification banner (an app label and "now", a sender, a line of text).
 * Presentational only: `PhoneNotifications` and the money drain animate it in their own way.
 */
export function NoticeBanner({
  icon: Icon,
  app,
  time,
  sender,
  text,
  action,
  children,
  className,
}: {
  icon: LucideIcon;
  app: string;
  time: string;
  sender?: string;
  text: string;
  /** Sits at the right of the header row, like a close button. */
  action?: ReactNode;
  /** Under the text, like an attachment to open. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl bg-white/95 p-3 text-slate-900 shadow-xl ring-1 ring-black/10 backdrop-blur",
        className,
      )}
    >
      <div className="flex min-h-8 items-center gap-2 text-xs text-slate-500">
        <Icon className="size-3.5" aria-hidden />
        <span className="font-medium">{app}</span>
        <span>· {time}</span>
        {action}
      </div>
      {sender !== undefined && <p className="text-sm font-semibold">{sender}</p>}
      <p className="mt-0.5 text-sm leading-snug">{text}</p>
      {children}
    </div>
  );
}
