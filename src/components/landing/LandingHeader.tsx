"use client";

import { ArrowRight, X } from "lucide-react";
import { animate, AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DojoMark } from "@/components/brand/DojoMark";
import { useT } from "@/i18n/hooks";
import { EntranceLink } from "./EntranceLink";
import { useEngine, useFrame } from "./engine";
import { currentSection, SECTIONS } from "./world";

const DISPLAY = "font-[family-name:var(--font-land-display)]";
const MONO = "font-mono text-[10px] tracking-[0.18em] uppercase";
const EASE = [0.7, 0, 0.2, 1] as const;

/** Three-line menu icon. */
function MenuIcon() {
  return (
    <span aria-hidden className="flex w-5 flex-col gap-[5px]">
      <span className="h-px w-full bg-current" />
      <span className="h-px w-full bg-current" />
      <span className="h-px w-3/5 bg-current" />
    </span>
  );
}

/**
 * Top bar: the menu button and wordmark on the left, and the section menu as a drawer that
 * slides in from the left, one row per section.
 */
export function LandingHeader() {
  const t = useT();
  const engine = useEngine();
  const [open, setOpen] = useState(false);
  const currentRef = useRef(0);
  const [current, setCurrent] = useState(0);
  const markRef = useRef<SVGSVGElement>(null);
  const ringRef = useRef<SVGCircleElement>(null);
  const homeRef = useRef(false);

  // The landing's thread runs out of this logo and, at the finale, back into it.
  useLayoutEffect(() => {
    engine.setMark(markRef.current);
    return () => engine.setMark(null);
  }, [engine]);

  useFrame(({ camZ, homing }) => {
    const index = currentSection(camZ);
    if (index !== currentRef.current) {
      currentRef.current = index;
      setCurrent(index);
    }
    // The thread's lead dot just landed in the logo: one soft ripple from its dot.
    const home = homing >= 1;
    if (home && !homeRef.current && ringRef.current) {
      animate(
        ringRef.current,
        { scale: [1, 3.4], opacity: [0.8, 0] },
        { duration: 1.1, ease: [0.22, 1, 0.36, 1] },
      );
    }
    homeRef.current = home;
  });

  useEffect(() => {
    engine.lock(open);
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, engine]);

  const go = (z: number) => {
    // Unlock before scrolling: unlocking restarts the smooth scroller, which cancels any scroll
    // already under way, so doing it after (when `open` turns false) would undo the jump.
    engine.lock(false);
    setOpen(false);
    engine.scrollToZ(z);
    if (engine.isStatic) {
      // No camera on the reduced-motion page: jump to the section's heading instead.
      document.getElementById(`land-${SECTIONS.find((s) => s.z === z)?.id}`)?.scrollIntoView();
    }
  };

  return (
    <>
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center gap-5 px-4 py-4 text-[var(--land-fg)] sm:gap-6 sm:px-5">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          className={`${MONO} pointer-events-auto tap-target flex items-center gap-2.5`}
        >
          <MenuIcon />
          {t("landing.menu")}
        </button>
        <span aria-hidden className="h-4 w-px bg-current opacity-25" />
        <button
          type="button"
          onClick={() => go(SECTIONS[0].z)}
          className={`${DISPLAY} pointer-events-auto tap-target flex items-center gap-2 text-lg leading-none tracking-[0.06em] uppercase`}
        >
          <DojoMark ref={markRef} ringRef={ringRef} intro={!engine.isStatic} className="size-8" />
          {t("landing.brand")}
        </button>
      </header>

      <AnimatePresence>
        {open && (
          <>
            <motion.div
              aria-hidden
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-40 bg-[#121212]/45"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35 }}
            />
            <motion.nav
              aria-label={t("landing.menu")}
              className="fixed inset-y-0 left-0 z-50 flex w-full flex-col bg-[#e8e4de] text-[#121212] shadow-2xl sm:w-[440px]"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ duration: 0.5, ease: EASE }}
            >
              <div className="flex items-center justify-between px-4 py-4 sm:px-6">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className={`${MONO} tap-target flex items-center gap-2.5`}
                  autoFocus
                >
                  <X className="size-4" />
                  {t("landing.menu.close")}
                </button>
                <span
                  className={`${DISPLAY} flex items-center gap-2 text-lg leading-none tracking-[0.06em] uppercase`}
                >
                  <DojoMark className="size-8" />
                  {t("landing.brand")}
                </span>
              </div>

              <ol className="flex-1 overflow-y-auto border-t border-[#121212]/12 px-2 py-3 sm:px-3">
                {SECTIONS.map((section, i) => {
                  const active = i === current;
                  return (
                    <motion.li
                      key={section.id}
                      initial={{ opacity: 0, x: -16 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{
                        delay: 0.18 + i * 0.035,
                        duration: 0.4,
                        ease: [0.2, 0.7, 0.2, 1],
                      }}
                      className="border-b border-[#121212]/10 last:border-b-0"
                    >
                      <button
                        type="button"
                        onClick={() => go(section.z)}
                        aria-current={active ? "location" : undefined}
                        className={`group my-1 flex w-full items-center gap-4 rounded-xl px-3 py-3.5 text-left transition-colors hover:bg-[#121212]/[0.06] focus-visible:bg-[#121212]/[0.06] focus-visible:outline-none ${
                          active ? "bg-[#2f3be0]/[0.08] text-[#2f3be0]" : ""
                        }`}
                      >
                        <span
                          className={`w-6 shrink-0 font-mono text-[11px] tabular-nums ${
                            active ? "text-[#2f3be0]" : "text-[#121212]/45"
                          }`}
                        >
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <span
                          className={`${DISPLAY} flex-1 text-[1.95rem] leading-none tracking-[0.02em] uppercase transition-colors group-hover:text-[#2f3be0] sm:text-[2.2rem]`}
                        >
                          {t(section.label)}
                        </span>
                        <ArrowRight
                          aria-hidden
                          className={`size-4 shrink-0 transition-all group-hover:translate-x-0 group-hover:opacity-100 ${
                            active ? "opacity-100" : "-translate-x-1 opacity-30"
                          }`}
                        />
                      </button>
                    </motion.li>
                  );
                })}
              </ol>

              <div className="border-t border-[#121212]/12 px-4 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
                <EntranceLink
                  className={`flex w-full items-center justify-center gap-2.5 rounded-full bg-[#121212] px-5 py-4 font-mono text-[15px] tracking-[0.16em] text-[#e8e4de] uppercase transition-colors hover:bg-[#2f3be0]`}
                >
                  {t("landing.menu.openApp")}
                  <ArrowRight className="size-[18px]" />
                </EntranceLink>
              </div>
            </motion.nav>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
