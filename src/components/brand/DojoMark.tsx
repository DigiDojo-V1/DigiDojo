"use client";

import { motion } from "motion/react";
import type { Ref } from "react";
import { cn } from "@/lib/utils";

/**
 * DigiDojo's mark: a torii gate whose posts close into a shield, one pixel inside it, and the
 * blue thread orbiting it. Geometry is on a 64 × 64 grid. The gate takes `currentColor`; the
 * orbit takes `--mark-orbit` (the landing's thread blue by default).
 */

export const MARK_SIZE = 64;

/** Where the orbit begins (its dot) and ends (its open tip), on the 64 grid. */
export const ORBIT_DOT = { x: 6.13, y: 46.53 } as const;
export const ORBIT_TIP = { x: 58.65, y: 33.8 } as const;
/** The direction the orbit is heading as it leaves the tip (unit vector). */
export const ORBIT_TIP_HEADING = { x: 0.56, y: -0.83 } as const;
/** Orbit stroke width and dot radius, on the 64 grid. */
export const ORBIT_STROKE = 2;
export const ORBIT_DOT_RADIUS = 2.6;

const ROOF = "M5 9.5Q32 15.5 59 9.5L56.5 16Q32 20 7.5 16Z";
const SHIELD = "M20 18V37C20 46 25.5 51.5 32 55.5C38.5 51.5 44 46 44 37V18";
const ORBIT = `M${ORBIT_DOT.x} ${ORBIT_DOT.y}A28 8 -18 1 0 ${ORBIT_TIP.x} ${ORBIT_TIP.y}`;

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
  const hidden = intro ? undefined : false;
  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${MARK_SIZE} ${MARK_SIZE}`}
      aria-hidden
      className={cn("shrink-0 overflow-visible", className)}
    >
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
      <g className="text-[var(--mark-orbit,#2f3be0)]">
        <path
          data-orbit
          d={ORBIT}
          pathLength={1}
          fill="none"
          stroke="currentColor"
          strokeWidth={ORBIT_STROKE}
          strokeLinecap="round"
          style={intro ? { strokeDasharray: "0 2", visibility: "hidden" } : undefined}
        />
        <circle
          data-orbit-dot
          cx={ORBIT_DOT.x}
          cy={ORBIT_DOT.y}
          r={intro ? 0 : ORBIT_DOT_RADIUS}
          fill="currentColor"
        />
      </g>
    </svg>
  );
}
