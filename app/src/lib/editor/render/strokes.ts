import type { StrokeBlock } from "../blocks";
import { fillPathData } from "../fills";
import { strokeRadius, strokeToPath2D } from "../svg";

/*
 * Outlining a stroke (`svg.ts`) is the expensive part of drawing,
 * so the resulting Path2D is cached by stroke id. Strokes are never mutated in
 * place (an edit mints a new id), so an id's path never goes stale.
 */

const paths = new Map<string, Path2D>();
const fills = new Map<string, Path2D>();

/** The area a filled stroke encloses (its points, closed), cached like the outline. */
export function fillPath(s: StrokeBlock, cache = true): Path2D {
  if (!cache) return new Path2D(fillPathData(s.points));
  let p = fills.get(s.id);
  if (!p) {
    p = new Path2D(fillPathData(s.points));
    fills.set(s.id, p);
  }
  return p;
}

export function strokePath(s: StrokeBlock, cache = true): Path2D {
  if (!cache) return strokeToPath2D(s);
  let p = paths.get(s.id);
  if (!p) {
    p = strokeToPath2D(s);
    paths.set(s.id, p);
  }
  return p;
}

/** `strokeRough` skips points closer than this to the last one drawn, in output pixels. */
const ROUGH_STEP = 0.35;
/**
 * Lines this thin come out about a quarter lighter than the filled outline
 * (measured in WebKitGTK), so they are widened by this share of their width,
 * at most `ROUGH_GAIN_MAX` output pixels: a highlighter keeps its width.
 */
const ROUGH_GAIN = 0.3;
const ROUGH_GAIN_MAX = 0.25;

/**
 * A stroke as a plain polyline: its points joined, at the width its outline
 * has at mean pressure. Much cheaper than the smooth outline, so thumbnails
 * draw ink this way when they are too small to show the difference (page.ts).
 * `px` is the size of an output pixel in content units. Points that add
 * nothing at that size are skipped, except the last. Uses the caller's strokeStyle and restores the line
 * state it changes. Nothing is cached: the path is cheap to build.
 */
export function strokeRough(ctx: CanvasRenderingContext2D, s: StrokeBlock, px: number) {
  const pts = s.points;
  if (pts.length === 0) return;
  let pressure = 0;
  for (const p of pts) pressure += p.pressure;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const width = 2 * strokeRadius(s.thickness, s.thinning ?? 0, pressure / pts.length);
  ctx.lineWidth = width + Math.min(width * ROUGH_GAIN, px * ROUGH_GAIN_MAX);
  ctx.beginPath();
  let kx = pts[0].x;
  let ky = pts[0].y;
  ctx.moveTo(kx, ky);
  // A single point is still a dot: a zero-length line with round caps.
  if (pts.length === 1) ctx.lineTo(kx, ky);
  const last = pts.length - 1;
  const min2 = (ROUGH_STEP * px) ** 2;
  for (let i = 1; i <= last; i++) {
    const { x, y } = pts[i];
    if (i < last && (x - kx) ** 2 + (y - ky) ** 2 < min2) continue;
    ctx.lineTo(x, y);
    kx = x;
    ky = y;
  }
  ctx.stroke();
  ctx.restore();
}

/** Drops cached paths whose id is not in `live`. */
export function prunePaths(live: Set<string>) {
  for (const id of paths.keys()) if (!live.has(id)) paths.delete(id);
  for (const id of fills.keys()) if (!live.has(id)) fills.delete(id);
}
