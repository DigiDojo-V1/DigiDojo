"use client";

import { motion } from "motion/react";
import { useId, type Ref } from "react";
import { cn } from "@/lib/utils";

/**
 * DigiDojo's mark: a torii gate whose posts close into a shield, one pixel inside it, and the
 * blue thread orbiting it. Geometry is on a 64 × 64 grid. The gate takes `currentColor`; the
 * orbit takes `--mark-orbit` (the landing's thread blue by default).
 *
 * The orbit is a tilted ellipse round the gate. The mark shows just over half of it, from its
 * dot round the front to an open tip, but the whole ellipse is drawn (dashed down to that arc)
 * so the landing can send the thread all the way round: behind the gate on the far side, in
 * front of the shield on the near side.
 */

export const MARK_SIZE = 64;

const ELLIPSE = { cx: 32, cy: 41, rx: 28, ry: 8, tilt: -18 } as const;
/** The shown arc runs from this angle (the dot) back to `TIP_ANGLE` (the open tip), in degrees. */
const DOT_ANGLE = 200;
const TIP_ANGLE = 10;

function onEllipse(deg: number) {
  const a = (deg * Math.PI) / 180;
  const r = (ELLIPSE.tilt * Math.PI) / 180;
  const x = ELLIPSE.rx * Math.cos(a);
  const y = ELLIPSE.ry * Math.sin(a);
  return {
    x: ELLIPSE.cx + x * Math.cos(r) - y * Math.sin(r),
    y: ELLIPSE.cy + x * Math.sin(r) + y * Math.cos(r),
  };
}

/** Length of the ellipse between two angles, by sampling. */
function arcLength(from: number, to: number, steps = 720) {
  let total = 0;
  let prev = onEllipse(from);
  for (let i = 1; i <= steps; i++) {
    const next = onEllipse(from + ((to - from) * i) / steps);
    total += Math.hypot(next.x - prev.x, next.y - prev.y);
    prev = next;
  }
  return total;
}

/** Where the orbit begins (its dot) and ends (its open tip), on the 64 grid. */
export const ORBIT_DOT = onEllipse(DOT_ANGLE);
export const ORBIT_TIP = onEllipse(TIP_ANGLE);
/** The direction the orbit is heading as it leaves the tip (unit vector). */
export const ORBIT_TIP_HEADING = { x: 0.56, y: -0.83 } as const;
/** How much of the whole ellipse the shown arc is. */
export const ORBIT_ARC_SHARE = arcLength(TIP_ANGLE, DOT_ANGLE) / arcLength(0, 360);
/** Orbit stroke width and dot radius, on the 64 grid. */
export const ORBIT_STROKE = 2;
export const ORBIT_DOT_RADIUS = 2.6;

const fmt = (p: { x: number; y: number }) => `${p.x.toFixed(3)} ${p.y.toFixed(3)}`;
const ARC = `${ELLIPSE.rx} ${ELLIPSE.ry} ${ELLIPSE.tilt} 0 0`;
/** The whole ellipse, starting at the dot and running the same way as the shown arc. */
const ORBIT = `M${fmt(ORBIT_DOT)}A${ARC} ${fmt(onEllipse(DOT_ANGLE - 180))}A${ARC} ${fmt(ORBIT_DOT)}Z`;
/** Everything on the viewer's side of the ellipse's long axis: the near half of the orbit. */
const NEAR_SIDE = (() => {
  const r = (ELLIPSE.tilt * Math.PI) / 180;
  const dx = Math.cos(r) * 100;
  const dy = Math.sin(r) * 100;
  const a = { x: ELLIPSE.cx - dx, y: ELLIPSE.cy - dy };
  const b = { x: ELLIPSE.cx + dx, y: ELLIPSE.cy + dy };
  return `M${fmt(a)}L${fmt(b)}L${b.x.toFixed(3)} 200L${a.x.toFixed(3)} 200Z`;
})();

const ROOF = "M5 9.5Q32 15.5 59 9.5L56.5 16Q32 20 7.5 16Z";
const SHIELD = "M20 18V37C20 46 25.5 51.5 32 55.5C38.5 51.5 44 46 44 37V18";

const OUT = [0.22, 1, 0.36, 1] as const;

export function DojoMark({
  className,
  intro = false,
  ref,
}: {
  className?: string;
  /**
   * Draw the gate in on mount and start with the orbit empty: the landing's frame loop draws
   * the orbit (`data-orbit`, `data-orbit-dot`) as part of its thread.
   */
  intro?: boolean;
  ref?: Ref<SVGSVGElement>;
}) {
  const clipId = `mark-near-${useId().replace(/[^\w-]/g, "")}`;
  const hidden = intro ? undefined : false;
  const dash = intro
    ? { strokeDasharray: "0 1", visibility: "hidden" as const }
    : { strokeDasharray: `${ORBIT_ARC_SHARE} ${1 - ORBIT_ARC_SHARE}` };

  const orbit = (
    <path
      data-orbit
      d={ORBIT}
      pathLength={1}
      fill="none"
      stroke="currentColor"
      strokeWidth={ORBIT_STROKE}
      strokeLinecap="round"
      style={dash}
    />
  );
  const dot = (
    <circle
      data-orbit-dot
      cx={ORBIT_DOT.x}
      cy={ORBIT_DOT.y}
      r={intro ? 0 : ORBIT_DOT_RADIUS}
      fill="currentColor"
    />
  );

  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${MARK_SIZE} ${MARK_SIZE}`}
      aria-hidden
      className={cn("shrink-0 overflow-visible", className)}
    >
      <defs>
        <clipPath id={clipId}>
          <path d={NEAR_SIDE} />
        </clipPath>
      </defs>
      {/* The far side of the orbit, which the gate hides. */}
      <g className="text-[var(--mark-orbit,#2f3be0)]">
        {orbit}
        {dot}
      </g>
      <motion.path
        d={ROOF}
        fill="currentColor"
        initial={hidden ?? { opacity: 0, y: -5 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: OUT, delay: 0.1 }}
      />
      <motion.rect
        x="13"
        y="23"
        width="38"
        height="4.2"
        rx="0.6"
        fill="currentColor"
        initial={hidden ?? { opacity: 0, scaleX: 0.4 }}
        animate={{ opacity: 1, scaleX: 1 }}
        style={{ originX: "50%" }}
        transition={{ duration: 0.65, ease: OUT, delay: 0.2 }}
      />
      <motion.path
        d={SHIELD}
        fill="none"
        stroke="currentColor"
        strokeWidth="4.4"
        strokeLinejoin="round"
        initial={hidden ?? { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.8, ease: OUT, delay: 0.15 }}
      />
      <motion.rect
        x="29"
        y="33.5"
        width="6"
        height="6"
        fill="currentColor"
        initial={hidden ?? { opacity: 0, scale: 0 }}
        animate={{ opacity: 1, scale: 1 }}
        style={{ originX: "50%", originY: "50%" }}
        transition={{ duration: 0.4, ease: OUT, delay: 0.5 }}
      />
      {/* The near side, passing in front of the shield. */}
      <g className="text-[var(--mark-orbit,#2f3be0)]" clipPath={`url(#${clipId})`}>
        {orbit}
        {dot}
      </g>
    </svg>
  );
}
