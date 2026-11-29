import {
  CircleSlash,
  ShieldAlert,
  ShieldOff,
  ShieldCheck,
  ShieldX,
  type LucideIcon,
} from "lucide-react";
import type { OutcomeResult } from "./schema";

/**
 * Icon and colours per outcome, from the brand tokens in globals.css. Red (`loss`) is only for
 * money lost and green (`safe`) only for safe outcomes. The label is the UI string `outcome.<result>`.
 */
export const OUTCOME_STYLE: Record<
  OutcomeResult,
  { icon: LucideIcon; tone: string; soft: string }
> = {
  safe: {
    icon: ShieldCheck,
    tone: "text-safe",
    soft: "bg-safe/10 ring-safe/25",
  },
  loss: {
    icon: ShieldX,
    tone: "text-loss",
    soft: "bg-loss/10 ring-loss/25",
  },
  "partial-loss": {
    icon: ShieldAlert,
    tone: "text-loss",
    soft: "bg-loss/10 ring-loss/25",
  },
  compromised: {
    icon: ShieldOff,
    tone: "text-ink",
    soft: "bg-ink/5 ring-ink/20",
  },
  "missed-opportunity": {
    icon: CircleSlash,
    tone: "text-thread",
    soft: "bg-thread/10 ring-thread/25",
  },
};
