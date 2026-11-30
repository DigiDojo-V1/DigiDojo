"use client";

import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties } from "react";
import { cn } from "@/lib/utils";
import {
  MARK_SIZE,
  ORBIT_ARC_SHARE,
  ORBIT_DOT_RADIUS,
  ORBIT_STROKE,
  ORBIT_TIP,
  ORBIT_TIP_HEADING,
} from "@/components/brand/DojoMark";
import { clamp, depthFade, easeInOutCubic, lerp, perspectiveScale, smoothstep } from "./camera";
import {
  EngineProvider,
  resolveOffset,
  type Frame,
  type LandingEngine,
  type RegisteredNode,
  type Viewport,
} from "./engine";
import { landingFontVars } from "./fonts";
import { LandingHeader } from "./LandingHeader";
import { SectionRail } from "./SectionRail";
import { Dojos } from "./sections/Dojos";
import { EnterDojo } from "./sections/EnterDojo";
import { Finale } from "./sections/Finale";
import { Hero } from "./sections/Hero";
import { Numbers } from "./sections/Numbers";
import { Pretenders } from "./sections/Pretenders";
import { ScamWave } from "./sections/ScamWave";
import { Tactics } from "./sections/Tactics";
import { Why } from "./sections/Why";
import { drawScene, type LogoAnchors, type OrbitState } from "./thread-canvas";
import { NIGHT_BANDS, NIGHT_RAMP, TETHER, TIMELINE } from "./world";

export const PAPER = [232, 228, 222] as const;
export const NIGHT = [14, 15, 16] as const;
const INK = [18, 18, 18] as const;
const CHALK = [236, 233, 226] as const;
const THREAD_DAY = [47, 59, 224] as const;
const THREAD_NIGHT = [104, 114, 255] as const;

/** Eased progress through a [start, duration] window (seconds) of the load sequence. */
const phase = (t: number, [start, duration]: readonly [number, number]) =>
  easeInOutCubic((t - start) / duration);

const mix = (a: readonly number[], b: readonly number[], t: number) =>
  `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], t))).join(", ")})`;

function nightAt(camZ: number): number {
  let night = 0;
  for (const [from, to] of NIGHT_BANDS) {
    const rise = smoothstep((camZ - (from - NIGHT_RAMP)) / NIGHT_RAMP);
    const fall = 1 - smoothstep((camZ - to) / NIGHT_RAMP);
    night = Math.max(night, Math.min(rise, fall));
  }
  return night;
}

function measure(): Viewport {
  const w = window.innerWidth;
  const h = window.innerHeight;
  // Narrow or portrait screens (phones, tablets upright) stack side-by-side layouts.
  const mobile = w < 900 || w / h < 0.85;
  return { w, h, sx: clamp(w / 1280, 0.3, 1.25), sy: clamp(h / 800, 0.7, 1.2), mobile };
}

/** The header logo's orbit: its SVG parts, and where it sits on screen. */
interface Mark {
  /** The orbit's far and near halves are separate copies of the same ellipse. */
  paths: SVGPathElement[];
  dots: SVGCircleElement[];
  /** The whole ellipse's length in the logo's own units. */
  length: number;
  anchors: LogoAnchors | null;
  /** The last state written, so unchanged frames don't touch the DOM. */
  shown: string;
}

function findMark(el: SVGSVGElement | null): Mark | null {
  if (!el) return null;
  const paths = Array.from(el.querySelectorAll<SVGPathElement>("[data-orbit]"));
  const dots = Array.from(el.querySelectorAll<SVGCircleElement>("[data-orbit-dot]"));
  if (paths.length === 0) return null;
  const length = paths[0].getTotalLength();
  const mark: Mark = { paths, dots, length, anchors: null, shown: "" };
  measureMark(el, mark);
  return mark;
}

function measureMark(el: SVGSVGElement, mark: Mark) {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0) {
    mark.anchors = null;
    return;
  }
  const k = rect.width / MARK_SIZE;
  // The logo sits in the header next to the wordmark; the line passes just above its end.
  const lockup = el.parentElement?.getBoundingClientRect() ?? rect;
  mark.anchors = {
    tip: { x: rect.left + ORBIT_TIP.x * k, y: rect.top + ORBIT_TIP.y * k },
    heading: ORBIT_TIP_HEADING,
    clear: { x: lockup.right + 22, y: Math.max(5, rect.top - 8) },
    orbitLength: mark.length * ORBIT_ARC_SHARE * k,
    stroke: ORBIT_STROKE * k,
    dotRadius: ORBIT_DOT_RADIUS * k,
  };
}

/**
 * Shows the part of the thread that's inside the logo. `spin` (in laps) carries it on round
 * the whole ellipse, the way it came in.
 */
function showOrbit(mark: Mark, orbit: OrbitState, spin: number) {
  // Orbit fractions (of the shown arc) → fractions of the whole ellipse, turned by the spin.
  const lap = (f: number) => f * ORBIT_ARC_SHARE - spin;
  const from = lap(clamp(orbit.from));
  const span = Math.max(0, clamp(orbit.to) - clamp(orbit.from)) * ORBIT_ARC_SHARE;
  const dotKey = orbit.dot ? `${lap(orbit.dot.at).toFixed(4)} ${orbit.dot.size.toFixed(3)}` : "-";
  const key = `${from.toFixed(4)} ${span.toFixed(4)} ${dotKey}`;
  if (key === mark.shown) return;
  mark.shown = key;
  for (const path of mark.paths) {
    // A zero-length dash with round caps would still paint a dot, so hide it instead.
    path.style.visibility = span > 0.001 ? "visible" : "hidden";
    // One dash per lap, so it wraps round the closed ellipse.
    path.style.strokeDasharray = `${span} ${1 - span}`;
    path.style.strokeDashoffset = `${-from}`;
  }
  const at = orbit.dot && orbit.dot.size > 0.001 ? orbit.dot : null;
  const p = at ? mark.paths[0].getPointAtLength((((lap(at.at) % 1) + 1) % 1) * mark.length) : null;
  for (const dot of mark.dots) {
    if (at && p) {
      dot.setAttribute("cx", p.x.toFixed(2));
      dot.setAttribute("cy", p.y.toFixed(2));
      dot.setAttribute("r", (ORBIT_DOT_RADIUS * at.size).toFixed(2));
    } else {
      dot.setAttribute("r", "0");
    }
  }
}

/** Laps done `time` seconds after the line got home, easing up to full speed. */
function lapsAt(time: number): number {
  const { period, rampUp } = TETHER.spin;
  return (time - rampUp * (1 - Math.exp(-time / rampUp))) / period;
}

function updateNode(node: RegisteredNode, frame: Frame) {
  const { spec, el } = node;
  const { vp } = frame;
  const d = spec.z - frame.camZ;
  const opacity = (spec.fade ?? depthFade)(d);
  const scale = perspectiveScale(d);
  if (el) {
    if (opacity < 0.005) {
      if (node.visible) {
        el.style.visibility = "hidden";
        el.style.setProperty("--pe", "none");
        node.visible = false;
      }
    } else {
      const x =
        (vp.mobile ? resolveOffset(spec.mx, vp, 1) : undefined) ??
        resolveOffset(spec.x, vp, vp.sx) ??
        0;
      const y =
        (vp.mobile ? resolveOffset(spec.my, vp, 1) : undefined) ??
        resolveOffset(spec.y, vp, vp.sy) ??
        0;
      if (!node.visible) {
        el.style.visibility = "visible";
        node.visible = true;
      }
      el.style.transform = `translate3d(${x * scale}px, ${y * scale}px, 0) scale(${scale})`;
      el.style.opacity = opacity.toFixed(3);
      el.style.setProperty("--pe", opacity > 0.6 ? "auto" : "none");
    }
  }
  node.onFrame?.({ ...frame, d, scale, opacity });
}

/**
 * The landing page: a camera flying through a 3D world as you scroll. Sections are HTML
 * nodes at different depths; a canvas on top draws the blue thread and the stars.
 * With reduced motion it renders the same sections as a normal page.
 */
export function Landing() {
  const reduced = useReducedMotion();
  // False during SSR and hydration, so the server HTML and first client render match.
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const isStatic = hydrated && reduced === true;
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nodesRef = useRef(new Map<string, RegisteredNode>());
  const listenersRef = useRef(new Set<(frame: Frame) => void>());
  const lenisRef = useRef<Lenis | null>(null);
  const markElRef = useRef<SVGSVGElement | null>(null);
  const markRef = useRef<Mark | null>(null);

  const engine = useMemo<LandingEngine>(
    () => ({
      isStatic,
      register(id, node) {
        nodesRef.current.set(id, node);
        return () => {
          nodesRef.current.delete(id);
        };
      },
      listen(fn) {
        listenersRef.current.add(fn);
        return () => {
          listenersRef.current.delete(fn);
        };
      },
      scrollToZ(z, opts) {
        const lenis = lenisRef.current;
        if (!lenis) return;
        lenis.scrollTo(TIMELINE.zToU(z) * lenis.limit, {
          immediate: opts?.immediate,
          duration: 2.2,
          force: true,
        });
      },
      lock(locked) {
        const lenis = lenisRef.current;
        if (locked) lenis?.stop();
        else lenis?.start();
      },
      setMark(el) {
        markElRef.current = el;
        markRef.current = findMark(el);
      },
    }),
    [isStatic],
  );

  useEffect(() => {
    if (isStatic) return;
    const root = rootRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!root || !canvas || !ctx) return;

    const lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.8, touchMultiplier: 1.4 });
    lenisRef.current = lenis;

    const remeasure = () => {
      const el = markElRef.current;
      if (el && markRef.current) measureMark(el, markRef.current);
    };
    let vp = measure();
    const resize = () => {
      vp = measure();
      remeasure();
      root.dataset.layout = vp.mobile ? "stacked" : "wide";
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(vp.w * dpr);
      canvas.height = Math.round(vp.h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    // The header shifts a little when its fonts swap in.
    void document.fonts.ready.then(remeasure);

    const start = performance.now();
    let lastNight = -1;
    let raf = 0;
    let lastNow = start;
    // Linear progress of the flight home; eased when drawn.
    let home = 0;
    // Once home, how long it has been circling, and how many laps that makes.
    let spinTime = 0;
    let spin = 0;
    const tick = (now: number) => {
      lenis.raf(now);
      const u = lenis.limit > 0 ? clamp(lenis.scroll / lenis.limit) : 0;
      const camZ = TIMELINE.uToZ(u);
      const dt = Math.min(0.1, Math.max(0, now - lastNow) / 1000);
      lastNow = now;
      if (camZ >= TETHER.homeZ) {
        home = Math.min(1, home + dt / TETHER.homeIn);
        if (home >= 1) {
          spinTime += dt;
          spin = lapsAt(spinTime);
        }
      } else if (spin > 0) {
        // Leaving: finish the lap at cruising speed, then the line can slide back out.
        const rest = Math.ceil(spin - 1e-6);
        spin = Math.min(rest, spin + dt / TETHER.spin.windDown);
        if (spin >= rest) spin = 0;
        spinTime = 0;
      } else {
        home = Math.max(0, home - dt / TETHER.homeOut);
      }
      const frame: Frame = { camZ, u, vp, now };

      for (const node of nodesRef.current.values()) updateNode(node, frame);

      const night = nightAt(camZ);
      if (Math.abs(night - lastNight) > 0.002) {
        root.style.setProperty("--land-bg", mix(PAPER, NIGHT, night));
        root.style.setProperty("--land-fg", mix(INK, CHALK, night));
        root.style.setProperty("--land-night", night.toFixed(3));
        root.style.setProperty("--mark-orbit", mix(THREAD_DAY, THREAD_NIGHT, night));
        lastNight = night;
      }

      const t = (now - start) / 1000;
      const { intro } = TETHER;
      const mark = markRef.current;
      const orbit = drawScene(ctx, {
        camZ,
        vp,
        night,
        now,
        anchors: mark?.anchors ?? null,
        intro: {
          dot: phase(t, intro.dot),
          head: phase(t, intro.head),
          tail: phase(t, intro.tail),
          settle: phase(t, intro.settle),
        },
        // The tail sets off a beat after the head, so the line gathers itself up as it goes.
        home: { head: easeInOutCubic(home), tail: easeInOutCubic((home - 0.1) / 0.9) },
      });
      if (mark) showOrbit(mark, orbit, spin);
      for (const fn of listenersRef.current) fn(frame);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [isStatic]);

  const rootStyle = {
    "--land-bg": mix(PAPER, NIGHT, 0),
    "--land-fg": mix(INK, CHALK, 0),
    "--land-night": "0",
    "--land-thread": "#2f3be0",
    "--land-orange": "#ec7230",
  } as CSSProperties;

  const sections = (
    <>
      <Hero />
      <Why />
      <Numbers />
      <ScamWave />
      <Pretenders />
      <Tactics />
      <Dojos />
      <EnterDojo />
      <Finale />
    </>
  );

  return (
    <EngineProvider value={engine}>
      <div
        ref={rootRef}
        className={cn(
          landingFontVars,
          "group/land relative min-h-dvh bg-[var(--land-bg)] text-[var(--land-fg)] antialiased",
        )}
        style={rootStyle}
      >
        <LandingHeader />
        {isStatic ? (
          <main className="pt-16">{sections}</main>
        ) : (
          <>
            {/* The scroll distance the camera travels; the stage itself stays fixed. */}
            <div aria-hidden style={{ height: `${(TIMELINE.units + 1) * 100}vh` }} />
            <main className="fixed inset-0 overflow-hidden">
              {sections}
              <canvas
                ref={canvasRef}
                aria-hidden
                className="pointer-events-none absolute inset-0 z-10 h-full w-full"
              />
            </main>
            <SectionRail />
          </>
        )}
      </div>
    </EngineProvider>
  );
}
