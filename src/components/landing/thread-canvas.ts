import { clamp, lerp, NEAR_LIMIT, perspectiveScale, smoothstep } from "./camera";
import type { Viewport } from "./engine";
import { STAR_FIELD, TETHER, THREAD, THREAD_HEAD } from "./world";

/**
 * Draws the blue thread, its lead dot and the starfield onto the overlay canvas. The thread is
 * tied to the header's logo: at the hero it runs out of the orbit's tip, and at the finale the
 * lead dot flies home into the orbit's dot.
 */

const THREAD_RGB = "47, 59, 224";
const THREAD_RGB_NIGHT = "104, 114, 255";
const LEAD_RADIUS = 3.2;

interface Star {
  x: number;
  y: number;
  z: number;
  size: number;
  twinkle: number;
}

/** Deterministic pseudo-random numbers, so the sky is the same on every visit. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STARS: Star[] = (() => {
  const rand = mulberry32(1930);
  return Array.from({ length: STAR_FIELD.count }, () => ({
    x: (rand() - 0.5) * 3400,
    y: (rand() - 0.5) * 2000,
    z: lerp(STAR_FIELD.zFrom, STAR_FIELD.zTo, rand()),
    size: 0.6 + rand() * 1.4,
    twinkle: rand() * Math.PI * 2,
  }));
})();

export interface Point {
  x: number;
  y: number;
}

/** The header logo's orbit, in screen px. */
export interface LogoAnchors {
  /** Where the orbit ends, and the direction it's heading there (unit vector). */
  tip: Point;
  heading: Point;
  /** The orbit's dot, where the thread comes home. */
  dot: Point;
  /** The orbit's stroke width and dot radius, so the thread meets the logo at its weight. */
  stroke: number;
  dotRadius: number;
}

export interface ThreadDrawState {
  camZ: number;
  vp: Viewport;
  /** 0 → 1 while the thread draws itself in on first load. */
  drawIn: number;
  /** 0 = paper, 1 = night. */
  night: number;
  now: number;
  /** Null until the header's logo has been measured. */
  anchors: LogoAnchors | null;
  /** 0 → 1 as the lead dot flies home to the logo at the finale. */
  homing: number;
}

/** One straight piece of the line on screen. */
interface Segment {
  a: Point;
  b: Point;
  width: number;
  alpha: number;
}

export function drawScene(ctx: CanvasRenderingContext2D, state: ThreadDrawState) {
  const { camZ, vp, night, now, anchors } = state;
  ctx.clearRect(0, 0, vp.w, vp.h);
  if (night > 0.01) drawStars(ctx, state);

  const rgb = night > 0.5 ? THREAD_RGB_NIGHT : THREAD_RGB;
  ctx.lineCap = "round";

  const zHead = camZ + THREAD_HEAD;
  // How far the thread's tail has slid off the logo (0 = still tied to the orbit's tip).
  const release = smoothstep((camZ - TETHER.rootZ) / (TETHER.releaseZ - TETHER.rootZ));
  let lead: Point | null = null;

  if (anchors && release < 1) {
    // Tied to the logo: the tether, then the thread from its root, drawn in by length.
    const segments = [
      ...tetherOut(anchors, camZ, vp),
      ...threadSegments(TETHER.rootZ, zHead, camZ, vp),
    ];
    const tetherLength = length(segments.slice(0, TETHER_STEPS));
    const total = length(segments);
    lead = strokeRange(ctx, segments, release * tetherLength, state.drawIn * total, rgb);
  } else {
    const zNear = camZ + NEAR_LIMIT + 0.02;
    const zEnd = lerp(zNear, zHead, state.drawIn);
    lead = strokeRange(ctx, threadSegments(zNear, zEnd, camZ, vp), 0, Infinity, rgb);
  }

  let leadRadius = LEAD_RADIUS;
  if (state.drawIn >= 1) {
    lead = projectPoint(THREAD.pointAtZ(zHead), camZ, vp);
    if (anchors && state.homing > 0) {
      const home = tetherHome(anchors, camZ, vp);
      lead = strokeRange(ctx, home, 0, state.homing * length(home), rgb);
      leadRadius = lerp(LEAD_RADIUS, anchors.dotRadius, smoothstep((state.homing - 0.6) / 0.4));
    }
  }
  // Home: the logo's own dot takes over.
  if (!lead || state.homing >= 1) return;

  // The lead dot, with a faint halo that breathes once it has settled.
  const settled = state.drawIn >= 1 && state.homing === 0;
  const pulse = settled ? 0.5 + 0.5 * Math.sin(now / 650) : 0;
  if (settled) {
    ctx.fillStyle = `rgba(${rgb}, ${0.12 + 0.1 * pulse})`;
    ctx.beginPath();
    ctx.arc(lead.x, lead.y, 7 + 2 * pulse, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = `rgba(${rgb}, 0.95)`;
  ctx.beginPath();
  ctx.arc(lead.x, lead.y, leadRadius, 0, Math.PI * 2);
  ctx.fill();
}

/** The 3D thread between two depths, projected, darker and thicker close up. */
function threadSegments(zFrom: number, zTo: number, camZ: number, vp: Viewport): Segment[] {
  const points = THREAD.points;
  const out: Segment[] = [];
  let i = Math.max(1, THREAD.indexAtZ(zFrom));
  let prev = projectPoint(THREAD.pointAtZ(Math.max(zFrom, points[0].z)), camZ, vp);
  for (; i < points.length && points[i].z <= zTo; i++) {
    const next = projectPoint(points[i], camZ, vp);
    const d = points[i].z - camZ;
    // Fading into the distance (the video's fog).
    const alpha = d <= 0 ? 0.95 : lerp(0.95, 0.2, smoothstep(d / THREAD_HEAD));
    out.push({ a: prev, b: next, width: clamp(1.25 * next.scale, 0.9, 5), alpha });
    prev = next;
  }
  return out;
}

const TETHER_STEPS = 40;

/** From the logo's orbit tip, out across the top and back in to the thread's root. */
function tetherOut(anchors: LogoAnchors, camZ: number, vp: Viewport): Segment[] {
  const root = projectPoint(THREAD.pointAtZ(TETHER.rootZ), camZ, vp);
  const ahead = projectPoint(THREAD.pointAtZ(TETHER.rootZ + 0.05), camZ, vp);
  const dir = unit({ x: ahead.x - root.x, y: ahead.y - root.y });
  const { tip, heading } = anchors;
  const reach = Math.hypot(root.x - tip.x, root.y - tip.y);
  const c1 = { x: tip.x + heading.x * reach * 0.12, y: tip.y + heading.y * reach * 0.12 };
  // Swing wide so it arrives at the root already travelling along the thread.
  const c2 = { x: root.x - dir.x * reach * 0.42, y: root.y - dir.y * reach * 0.42 };
  return bezierSegments(tip, c1, c2, root, (t) => ({
    width: lerp(anchors.stroke, clamp(1.25 * root.scale, 0.9, 5), t),
    alpha: 0.95,
  }));
}

/**
 * From the lead dot, straight up out of the finale, along the top and into the logo's dot from
 * the lower right, the way the orbit leaves it.
 */
function tetherHome(anchors: LogoAnchors, camZ: number, vp: Viewport): Segment[] {
  const zHead = camZ + THREAD_HEAD;
  const head = projectPoint(THREAD.pointAtZ(zHead), camZ, vp);
  const before = projectPoint(THREAD.pointAtZ(zHead - 0.05), camZ, vp);
  const dir = unit({ x: head.x - before.x, y: head.y - before.y });
  const { dot } = anchors;
  const reach = Math.hypot(head.x - dot.x, head.y - dot.y);
  // Carry on along the thread a little before turning up, so the turn is a curve, not a corner.
  const c1 = { x: head.x + dir.x * reach * 0.14, y: head.y + dir.y * reach * 0.14 - reach * 0.45 };
  const c2 = { x: dot.x + reach * 0.28, y: dot.y + reach * 0.1 };
  const startWidth = clamp(1.25 * head.scale, 0.9, 5);
  return bezierSegments(head, c1, c2, dot, (t) => ({
    width: lerp(startWidth, anchors.stroke, t),
    alpha: lerp(0.5, 0.95, smoothstep(t * 2)),
  }));
}

function bezierSegments(
  p0: Point,
  p1: Point,
  p2: Point,
  p3: Point,
  style: (t: number) => { width: number; alpha: number },
): Segment[] {
  const at = (t: number): Point => {
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    return {
      x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
      y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    };
  };
  const out: Segment[] = [];
  let prev = p0;
  for (let i = 1; i <= TETHER_STEPS; i++) {
    const t = i / TETHER_STEPS;
    const next = at(t);
    out.push({ a: prev, b: next, ...style(t) });
    prev = next;
  }
  return out;
}

/**
 * Strokes the part of the line between two distances along it and returns where it ends, or
 * null if nothing was drawn.
 */
function strokeRange(
  ctx: CanvasRenderingContext2D,
  segments: readonly Segment[],
  from: number,
  to: number,
  rgb: string,
): Point | null {
  let travelled = 0;
  let end: Point | null = null;
  for (const seg of segments) {
    const len = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y);
    const start = travelled;
    travelled += len;
    if (travelled <= from) continue;
    if (start >= to) break;
    const t0 = len > 0 ? clamp((from - start) / len) : 0;
    const t1 = len > 0 ? clamp((to - start) / len) : 1;
    const a = mixPoint(seg.a, seg.b, t0);
    const b = mixPoint(seg.a, seg.b, t1);
    ctx.strokeStyle = `rgba(${rgb}, ${seg.alpha})`;
    ctx.lineWidth = seg.width;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    end = b;
  }
  return end;
}

const length = (segments: readonly Segment[]) =>
  segments.reduce((sum, s) => sum + Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y), 0);

const mixPoint = (a: Point, b: Point, t: number): Point => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
});

function unit(v: Point): Point {
  const len = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / len, y: v.y / len };
}

function projectPoint(p: { x: number; y: number; z: number }, camZ: number, vp: Viewport) {
  const scale = perspectiveScale(p.z - camZ);
  return { x: vp.w / 2 + p.x * vp.sx * scale, y: vp.h / 2 + p.y * vp.sy * scale, scale };
}

function drawStars(ctx: CanvasRenderingContext2D, { camZ, vp, night, now }: ThreadDrawState) {
  for (const star of STARS) {
    const d = star.z - camZ;
    if (d < -0.85 || d > 3) continue;
    const scale = perspectiveScale(d);
    const x = vp.w / 2 + star.x * scale;
    const y = vp.h / 2 + star.y * scale;
    if (x < -10 || x > vp.w + 10 || y < -10 || y > vp.h + 10) continue;
    const fadeIn = smoothstep((3 - d) / 1.6);
    const fadeOut = smoothstep((d + 0.85) / 0.4);
    const twinkle = 0.75 + 0.25 * Math.sin(now / 900 + star.twinkle);
    const alpha = night * fadeIn * fadeOut * twinkle * 0.85;
    ctx.fillStyle = `rgba(236, 233, 226, ${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, Math.min(star.size * scale, 3.2), 0, Math.PI * 2);
    ctx.fill();
  }
}
