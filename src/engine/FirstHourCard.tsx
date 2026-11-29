"use client";

import { ExternalLink, Phone } from "lucide-react";
import type { ReactNode } from "react";
import { DISPLAY, NUMERALS } from "@/components/landing/styles";
import { useT } from "@/i18n/hooks";
import { cn } from "@/lib/utils";

const LINK =
  "inline-flex items-center gap-1.5 underline decoration-ink/30 underline-offset-4 transition hover:decoration-ink focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink/40";

/**
 * What to do in the first hour after money or access is taken: real helplines, so the loss ends
 * in a step the player can take. Shown on loss, partial-loss and compromised outcome cards.
 */
export function FirstHourCard({ className }: { className?: string }) {
  const t = useT();
  const rows: { title: ReactNode; detail: string }[] = [
    {
      title: (
        <a href="tel:1930" className={LINK}>
          <Phone aria-hidden className="size-4 shrink-0" />
          {t("firstHour.call")}
        </a>
      ),
      detail: t("firstHour.callDetail"),
    },
    {
      title: (
        <a
          href="https://cybercrime.gov.in"
          target="_blank"
          rel="noopener noreferrer"
          className={LINK}
        >
          {t("firstHour.file")}
          <ExternalLink aria-hidden className="size-3.5 shrink-0" />
        </a>
      ),
      detail: t("firstHour.fileDetail"),
    },
    { title: t("firstHour.bank"), detail: t("firstHour.bankDetail") },
    { title: t("firstHour.keep"), detail: t("firstHour.keepDetail") },
  ];

  return (
    <section
      aria-labelledby="first-hour-title"
      className={cn("rounded-[22px] bg-paper p-5 text-left ring-1 ring-ink/10 sm:p-6", className)}
    >
      <h2 id="first-hour-title" className={`${DISPLAY} text-[28px] leading-none tracking-[0.02em]`}>
        {t("firstHour.title")}
      </h2>
      <ol className="mt-4 space-y-3.5">
        {rows.map((row, i) => (
          <li key={i} className="flex gap-3.5">
            <span
              aria-hidden
              className={`${NUMERALS} w-6 shrink-0 text-[28px] leading-[0.9] font-medium text-brand`}
            >
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="text-base leading-snug font-semibold">{row.title}</p>
              <p className="mt-0.5 text-sm leading-snug text-ink/65">{row.detail}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-5 border-t border-ink/10 pt-4 text-sm leading-relaxed text-ink/75">
        {t("firstHour.note")}
      </p>
    </section>
  );
}
