import type { Point } from "#lib/tauri/bindings.ts";
import type { StrokeBlock } from "../blocks";

/*
 * Test ink for the straighten tests (not a test file itself). Points sit on
 * the 2/3-unit grid WebView2 records pen input on at 150 %, unless `grid`
 * is 0, and noise is seeded, so every run draws the same ink.
 */

/** A small seeded random generator (0..1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Normal noise with deviation `sigma` from `rand` (Box–Muller). */
export function gauss(rand: () => number, sigma: number): number {
  const u = Math.max(rand(), 1e-12);
  return sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

let counter = 0;

export interface InkOptions {
  thickness?: number;
  opacity?: number;
  /** The input grid; 0 keeps exact coordinates. Default 2/3. */
  grid?: number;
  id?: string;
}

/** A raw stroke through `pts`, snapped to the input grid. */
export function ink(pts: readonly { x: number; y: number }[], o: InkOptions = {}): StrokeBlock {
  const grid = o.grid ?? 2 / 3;
  const snap = (v: number) => (grid > 0 ? Math.round(v / grid) * grid : v);
  const points: Point[] = pts.map((p) => ({ x: snap(p.x), y: snap(p.y), pressure: 0.5 }));
  return {
    type: "Stroke",
    id: o.id ?? `ink${++counter}`,
    points,
    color: "#000",
    thickness: o.thickness ?? 2,
    opacity: o.opacity ?? 1,
  };
}

/** `n + 1` points evenly along the segment from `a` to `b`. */
export function segment(a: { x: number; y: number }, b: { x: number; y: number }, n = 60): { x: number; y: number }[] {
  return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
}

/** `p` turned by `angle` (radians, clockwise on screen) about `c`. */
export function turned(p: { x: number; y: number }, angle: number, c = { x: 0, y: 0 }): { x: number; y: number } {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + cos * dx - sin * dy, y: c.y + sin * dx + cos * dy };
}

/** A rectangle drawn as 4 strokes, one per edge, turned by `angle` about its centre. */
export function rectangle(cx: number, cy: number, w: number, h: number, angle: number, o: InkOptions = {}): StrokeBlock[] {
  const c = { x: cx, y: cy };
  const corners = [
    { x: cx - w / 2, y: cy - h / 2 },
    { x: cx + w / 2, y: cy - h / 2 },
    { x: cx + w / 2, y: cy + h / 2 },
    { x: cx - w / 2, y: cy + h / 2 },
  ].map((p) => turned(p, angle, c));
  return corners.map((p, i) => ink(segment(p, corners[(i + 1) % 4]), o));
}

/** The same strokes moved by (dx, dy), keeping their ids (for "far away" tests). */
export function moved<T extends StrokeBlock>(strokes: readonly T[], dx: number, dy: number): T[] {
  return strokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) }));
}
