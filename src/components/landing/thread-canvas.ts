import { clamp, lerp, NEAR_LIMIT, perspectiveScale, smoothstep } from "./camera";
import type { Viewport } from "./engine";
import { STAR_FIELD, TETHER, THREAD, THREAD_HEAD } from "./world";

/**
 * Draws the blue thread, its lead dot and the starfield onto the overlay canvas.
 *
 * The thread is one line that lives in the header logo's orbit. On load it slides out of the
 * orbit's tip into the scene, dot and all, leaving the logo without any blue; at the finale it
 * slides back the same way, the dot leading, until it is the orbit again. Near the logo it's
 * handled as a stretch [tail, head] of one path measured in screen px, whose first (or last)
 * piece is the orbit itself. The canvas draws what lies outside the orbit and returns the rest
 * as an `OrbitState` for the logo's SVG to show.
 */

const THREAD_RGB = "47, 59, 224";
const THREAD_RGB_NIGHT = "104, 114, 255";
const LEAD_RADIUS = 3.2;
/** Over this many px the dot eases between the logo's size and the scene's. */
const DOT_MORPH = 160;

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
  /** A point just above the end of the wordmark, so the line clears the letters. */
  clear: Point;
  /** Length of the orbit from its dot to its tip. */
  orbitLength: number;
  /** Its stroke width and dot radius. */
  stroke: number;
  dotRadius: number;
}

/** The part of the line inside the logo, as fractions of the orbit from its dot (0) to its tip (1). */
export interface OrbitState {
  from: number;
  to: number;
  /** The dot riding one end of the line inside the logo, sized as a fraction of full size. */
  dot: { at: number; size: number } | null;
}

export const FULL_ORBIT: OrbitState = { from: 0, to: 1, dot: { at: 0, size: 1 } };
export const EMPTY_ORBIT: OrbitState = { from: 0, to: 0, dot: null };

export interface ThreadDrawState {
  camZ: number;
  vp: Viewport;
  /** 0 = paper, 1 = night. */
  night: number;
  now: number;
  /** Null until the header's logo has been measured. */
  anchors: LogoAnchors | null;
  /** The load sequence, each 0 → 1 (eased). */
  intro: {
    /** The dot appearing in the logo. */
    dot: number;
    /** The orbit drawing in behind it. */
    orbit: number;
    /** The line's head and tail travelling out into the scene. */
    head: number;
    tail: number;
    /** The lead dot's halo fading in once it has arrived. */
    settle: number;
  };
  /** The flight home at the finale, head and tail each 0 → 1 (eased). */
  home: { head: number; tail: number };
}

/** One straight piece of the line on screen. */
interface Segment {
  a: Point;
  b: Point;
  width: number;
  alpha: number;
}

export function drawScene(ctx: CanvasRenderingContext2D, state: ThreadDrawState): OrbitState {
  const { camZ, vp, night, anchors } = state;
  ctx.clearRect(0, 0, vp.w, vp.h);
  if (night > 0.01) drawStars(ctx, state);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const rgb = night > 0.5 ? THREAD_RGB_NIGHT : THREAD_RGB;

  if (!anchors) {
    drawFree(ctx, state, rgb);
    return FULL_ORBIT;
  }
  if (state.home.head > 0 || state.home.tail > 0) return drawHome(ctx, state, anchors, rgb);
  if (camZ < TETHER.releaseZ) return drawLaunch(ctx, state, anchors, rgb);
  drawFree(ctx, state, rgb);
  return EMPTY_ORBIT;
}

/** Out in the scene: the thread from the camera to the lead dot. */
function drawFree(ctx: CanvasRenderingContext2D, state: ThreadDrawState, rgb: string) {
  const { camZ, vp } = state;
  const zNear = camZ + NEAR_LIMIT + 0.02;
  const zHead = camZ + THREAD_HEAD;
  strokeRange(ctx, threadSegments(zNear, zHead, camZ, vp), 0, Infinity, rgb);
  const lead = projectPoint(THREAD.pointAtZ(zHead), camZ, vp);
  drawLead(ctx, lead, LEAD_RADIUS, state.intro.settle, state.now, rgb);
}

/**
 * The load: path = orbit → tether (tip to the thread's root) → thread (root to lead dot). The
 * orbit draws in, then the whole line slides along the path until its tail waits off-screen on
 * the tether and its head is the lead dot.
 */
function drawLaunch(
  ctx: CanvasRenderingContext2D,
  state: ThreadDrawState,
  anchors: LogoAnchors,
  rgb: string,
): OrbitState {
  const { camZ, vp, intro } = state;
  const orbit = anchors.orbitLength;
  const tether = tetherOut(anchors, camZ, vp);
  const segments = [
    ...tether.segments,
    ...threadSegments(TETHER.rootZ, camZ + THREAD_HEAD, camZ, vp),
  ];
  const total = orbit + length(segments);

  const head = intro.head > 0 ? lerp(orbit, total, intro.head) : orbit * intro.orbit;
  const tail = (orbit + tether.restAt) * intro.tail;

  const end = strokeRange(ctx, segments, tail - orbit, head - orbit, rgb);
  if (end && head > orbit) {
    const grow = smoothstep((head - orbit) / DOT_MORPH);
    const radius = lerp(anchors.stroke / 2, LEAD_RADIUS, grow);
    drawLead(ctx, end, radius, intro.settle, state.now, rgb);
  }

  if (tail >= orbit) return EMPTY_ORBIT;
  return {
    from: tail / orbit,
    to: Math.min(head, orbit) / orbit,
    // The logo's dot is the line's tail end: it rides out with it, shrinking to the line.
    dot: { at: tail / orbit, size: intro.dot * lerp(1, 0.4, smoothstep(tail / orbit)) },
  };
}

/**
 * The flight home: path = thread (from where it comes onto the screen to the lead dot) →
 * tether (lead dot to the orbit's tip) → orbit, run backwards from tip to dot. The line slides
 * along it until it fills the orbit again, its lead dot coming to rest as the logo's dot.
 */
function drawHome(
  ctx: CanvasRenderingContext2D,
  state: ThreadDrawState,
  anchors: LogoAnchors,
  rgb: string,
): OrbitState {
  const { camZ, vp, home } = state;
  const orbit = anchors.orbitLength;
  const thread = visibleThread(camZ, vp);
  const segments = [...thread, ...tetherHome(anchors, camZ, vp)];
  const onScreen = length(thread);
  const outside = length(segments);

  const head = lerp(onScreen, outside + orbit, home.head);
  const tail = outside * home.tail;

  const end = strokeRange(ctx, segments, tail, Math.min(head, outside), rgb);
  if (end && head < outside) {
    const shrink = smoothstep((head - (outside - DOT_MORPH)) / DOT_MORPH);
    const halo = 1 - smoothstep(home.head * 5);
    drawLead(ctx, end, lerp(LEAD_RADIUS, anchors.dotRadius, shrink), halo, state.now, rgb);
  }

  if (head <= outside) return EMPTY_ORBIT;
  // Distances into the orbit from its tip, as fractions from its dot.
  const headIn = Math.min(head - outside, orbit) / orbit;
  const tailIn = clamp((tail - outside) / orbit);
  return { from: 1 - headIn, to: 1 - tailIn, dot: { at: 1 - headIn, size: 1 } };
}

function drawLead(
  ctx: CanvasRenderingContext2D,
  at: Point,
  radius: number,
  settle: number,
  now: number,
  rgb: string,
) {
  // A faint halo that breathes once the dot has arrived.
  if (settle > 0) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 650);
    ctx.fillStyle = `rgba(${rgb}, ${(0.12 + 0.1 * pulse) * settle})`;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 7 + 2 * pulse, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = `rgba(${rgb}, 0.95)`;
  ctx.beginPath();
  ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
  ctx.fill();
}

/** The 3D thread between two depths, projected, darker and thicker close up. */
function threadSegments(zFrom: number, zTo: number, camZ: number, vp: Viewport): Segment[] {
  const points = THREAD.points;
  const out: Segment[] = [];
  let prev = projectPoint(THREAD.pointAtZ(Math.max(zFrom, points[0].z)), camZ, vp);
  const push = (z: number, next: ReturnType<typeof projectPoint>) => {
    const d = z - camZ;
    // Fading into the distance (the video's fog).
    const alpha = d <= 0 ? 0.95 : lerp(0.95, 0.2, smoothstep(d / THREAD_HEAD));
    out.push({ a: prev, b: next, width: clamp(1.25 * next.scale, 0.9, 5), alpha });
    prev = next;
  };
  for (let i = Math.max(1, THREAD.indexAtZ(zFrom)); i < points.length && points[i].z < zTo; i++) {
    if (points[i].z > zFrom) push(points[i].z, projectPoint(points[i], camZ, vp));
  }
  // End exactly on zTo, so the line meets the lead dot.
  push(zTo, projectPoint(THREAD.pointAtZ(zTo), camZ, vp));
  return out;
}

/** The thread from where it last comes onto the screen up to the lead dot. */
function visibleThread(camZ: number, vp: Viewport): Segment[] {
  const all = threadSegments(camZ + NEAR_LIMIT + 0.02, camZ + THREAD_HEAD, camZ, vp);
  const margin = 24;
  const inside = (p: Point) =>
    p.x > -margin && p.x < vp.w + margin && p.y > -margin && p.y < vp.h + margin;
  let first = all.length;
  while (first > 0 && inside(all[first - 1].a)) first--;
  return all.slice(Math.max(0, first - 1));
}

const TETHER_STEPS = 64;

/** The hop between the orbit's tip and the point above the wordmark, either way round. */
function overWordmark(anchors: LogoAnchors, outward: boolean, width: (t: number) => number) {
  const { tip, heading, clear } = anchors;
  const span = clear.x - tip.x;
  const nearTip = { x: tip.x + heading.x * 22, y: tip.y + heading.y * 22 };
  const nearClear = { x: clear.x - span * 0.55, y: clear.y };
  const style = (t: number) => ({ width: width(t), alpha: 0.95 });
  return outward
    ? bezierSegments(tip, nearTip, nearClear, clear, style)
    : bezierSegments(clear, nearClear, nearTip, tip, style);
}

/**
 * From the logo's orbit tip, up over the wordmark, out past the right edge and back in to the
 * thread's root, arriving along the thread. `restAt` is where the line's tail waits: the
 * curve's right-most point, off-screen.
 */
function tetherOut(anchors: LogoAnchors, camZ: number, vp: Viewport) {
  const root = projectPoint(THREAD.pointAtZ(TETHER.rootZ), camZ, vp);
  const ahead = projectPoint(THREAD.pointAtZ(TETHER.rootZ + 0.05), camZ, vp);
  const dir = unit({ x: ahead.x - root.x, y: ahead.y - root.y });
  const { clear, stroke } = anchors;
  const reach = Math.hypot(root.x - clear.x, root.y - clear.y);
  const c1 = { x: clear.x + reach * 0.35, y: clear.y };
  // A handle long enough that the curve swings past the right edge before coming back in.
  const handle = dir.x < 0 ? Math.max(reach * 0.42, (vp.w * 1.6 - root.x) / -dir.x) : reach * 0.42;
  const c2 = { x: root.x - dir.x * handle, y: root.y - dir.y * handle };
  const rootWidth = clamp(1.25 * root.scale, 0.9, 5);
  const segments = [
    ...overWordmark(anchors, true, () => stroke),
    ...bezierSegments(clear, c1, c2, root, (t) => ({
      width: lerp(stroke, rootWidth, smoothstep(t)),
      alpha: 0.95,
    })),
  ];
  let restAt = 0;
  let travelled = 0;
  let maxX = -Infinity;
  for (const seg of segments) {
    travelled += segLength(seg);
    if (seg.b.x > maxX) {
      maxX = seg.b.x;
      restAt = travelled;
    }
  }
  return { segments, restAt };
}

/**
 * From the lead dot, up out of the scene, along the top, over the wordmark and down into the
 * orbit's tip, so the line runs on round the orbit the way it left.
 */
function tetherHome(anchors: LogoAnchors, camZ: number, vp: Viewport): Segment[] {
  const zHead = camZ + THREAD_HEAD;
  const head = projectPoint(THREAD.pointAtZ(zHead), camZ, vp);
  const before = projectPoint(THREAD.pointAtZ(zHead - 0.05), camZ, vp);
  const dir = unit({ x: head.x - before.x, y: head.y - before.y });
  const { clear, stroke } = anchors;
  const reach = Math.hypot(head.x - clear.x, head.y - clear.y);
  // Leave along the thread's own direction, so it curves away instead of turning a corner.
  const lead = Math.max(reach * 0.3, 110);
  const c1 = { x: head.x + dir.x * lead, y: head.y + dir.y * lead };
  const c2 = { x: clear.x + reach * 0.55, y: clear.y };
  const headWidth = clamp(1.25 * head.scale, 0.9, 5);
  return [
    ...bezierSegments(head, c1, c2, clear, (t) => ({
      width: lerp(headWidth, stroke, smoothstep(t)),
      alpha: 0.95,
    })),
    ...overWordmark(anchors, false, () => stroke),
  ];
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
    const next = at(i / TETHER_STEPS);
    out.push({ a: prev, b: next, ...style(i / TETHER_STEPS) });
    prev = next;
  }
  return out;
}

/**
 * Strokes the part of the line between two distances along it and returns where it ends (null
 * if nothing was drawn). Runs of near-equal width and alpha go out as one path, so the
 * semi-transparent line has no darker beads where pieces overlap.
 */
function strokeRange(
  ctx: CanvasRenderingContext2D,
  segments: readonly Segment[],
  from: number,
  to: number,
  rgb: string,
): Point | null {
  if (to <= from) return null;
  let travelled = 0;
  let end: Point | null = null;
  let open: { width: number; alpha: number } | null = null;
  const flush = () => {
    if (open) ctx.stroke();
    open = null;
  };
  for (const seg of segments) {
    const len = segLength(seg);
    const start = travelled;
    travelled += len;
    if (travelled <= from) continue;
    if (start >= to) break;
    const a = len > 0 ? mixPoint(seg.a, seg.b, clamp((from - start) / len)) : seg.a;
    const b = len > 0 ? mixPoint(seg.a, seg.b, clamp((to - start) / len)) : seg.b;
    const current: { width: number; alpha: number } | null = open;
    if (
      !current ||
      Math.abs(current.width - seg.width) > 0.12 ||
      Math.abs(current.alpha - seg.alpha) > 0.03
    ) {
      flush();
      ctx.strokeStyle = `rgba(${rgb}, ${seg.alpha})`;
      ctx.lineWidth = seg.width;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      open = { width: seg.width, alpha: seg.alpha };
    }
    ctx.lineTo(b.x, b.y);
    end = b;
  }
  flush();
  return end;
}

const segLength = (s: Segment) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);

const length = (segments: readonly Segment[]) => segments.reduce((sum, s) => sum + segLength(s), 0);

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
