"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Where things render inside the docked panel, and how a screen adds its own flags to its count. */
export interface PanelSlots {
  /** Reply choices, triage labels, call buttons. */
  controls: HTMLElement;
  /** Above the controls, taking the height that's left: a call's transcript. */
  feed: HTMLElement;
  /** Flags kept outside the run store, added to the panel's count. */
  setExtraFlags: (count: number) => void;
}

/**
 * On desktop the player docks a "Dojo panel" next to the fake app (`PlayerFrame`). Game
 * controls (reply choices, triage labels) render into it through `<DojoPanel>`; on phones there
 * is no panel and they render where they are, as before.
 */
export const PanelSlotContext = createContext<PanelSlots | null>(null);

/** Whether a docked Dojo panel is showing (desktop player only). */
export function useInDojoPanel(): boolean {
  return useContext(PanelSlotContext) !== null;
}

/** Renders its children in the docked Dojo panel when there is one, otherwise in place. */
export function DojoPanel({
  slot = "controls",
  children,
}: {
  slot?: "controls" | "feed";
  children: ReactNode;
}) {
  const slots = useContext(PanelSlotContext);
  if (slots === null) return <>{children}</>;
  return createPortal(children, slots[slot]);
}

/** Adds a screen's own flags (a live call's) to the panel's count while the screen is open. */
export function usePanelFlags(count: number): void {
  const setExtraFlags = useContext(PanelSlotContext)?.setExtraFlags;
  useEffect(() => {
    setExtraFlags?.(count);
    return () => setExtraFlags?.(0);
  }, [count, setExtraFlags]);
}

/** Width of the docked Dojo panel in px (`w-[340px]` in `PlayerFrame`). Overlays leave it uncovered. */
export const PANEL_WIDTH = 340;
