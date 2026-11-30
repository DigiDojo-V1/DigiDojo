import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * One beat: its chapter header, the hero content and the evidence (quotes, the call report).
 * Phones stack them in one column; from lg the evidence sits in a column on the right.
 */
export function BeatLayout({
  header,
  main,
  evidence,
  footer,
}: {
  header: ReactNode;
  main: ReactNode;
  evidence?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6">
      {header}
      <div
        className={cn(
          "grid gap-8",
          evidence !== undefined && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12",
        )}
      >
        <div className="min-w-0">{main}</div>
        {evidence !== undefined && <div className="min-w-0">{evidence}</div>}
      </div>
      {footer}
    </div>
  );
}
