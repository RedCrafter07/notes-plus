import type { Point, Stroke } from "#lib/tauri/bindings.ts";
import { arcLengths, dedupePoints, denoise } from "./denoise";

/**
 * Rounds to 0.01, the precision of the SVG path text. `+ 0` turns -0 into 0,
 * which is what the text reads back.
 */
function round2(v: number): number {
  return Math.round(v * 100) / 100 + 0;
}

function fmt(v: number): string {
  return round2(v).toString();
}

/**
 * Receives an outline as path commands. One tracer feeds both SVG text (export,
 * `svgPathToPdf`) and a `Path2D` (canvas), so the two cannot drift apart.
 */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  closePath(): void;
}

class SvgTextSink implements PathSink {
  private tokens: string[] = [];
  private last = "";

  moveTo(x: number, y: number) {
    this.tokens.push("M", fmt(x), fmt(y));
    this.last = "M";
  }

  lineTo(x: number, y: number) {
    this.tokens.push("L", fmt(x), fmt(y));
    this.last = "L";
  }

  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    // SVG repeats a command's arguments, so a run of curves needs one `Q`.
    if (this.last !== "Q") this.tokens.push("Q");
    this.tokens.push(fmt(cx), fmt(cy), fmt(x), fmt(y));
    this.last = "Q";
  }

  closePath() {
    this.tokens.push("Z");
    this.last = "Z";
  }

  toString(): string {
    return this.tokens.join(" ");
  }
}

/**
 * Feeds a `Path2D` directly. Each number is rounded as the SVG text is, so the
 * canvas draws the outline that the text would have given it.
 */
class Path2DSink implements PathSink {
  private path: Path2D;

  constructor(path: Path2D) {
    this.path = path;
  }

  moveTo(x: number, y: number) {
    this.path.moveTo(round2(x), round2(y));
  }

  lineTo(x: number, y: number) {
    this.path.lineTo(round2(x), round2(y));
  }

  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    this.path.quadraticCurveTo(round2(cx), round2(cy), round2(x), round2(y));
  }

  closePath() {
    this.path.closePath();
  }
}

function asText(trace: (sink: PathSink) => void): string {
  const sink = new SvgTextSink();
  trace(sink);
  return sink.toString();
}

function asPath2D(trace: (sink: PathSink) => void): Path2D {
  const path = new Path2D();
  trace(new Path2DSink(path));
  return path;
}

/**
 * Traces a closed outline polygon using only `M`, `L`, `Q`, `Z`, so Canvas
 * `Path2D`, SVG export, and `svgPathToPdf` all consume it directly.
 * Long straight segments (e.g. geometric shapes) stay straight (`L`), while
 * curved segments are smoothed with midpoint quadratics (`Q`).
 */
function traceOutline(stroke: [number, number][], straightThreshold: number, sink: PathSink): void {
  const n = stroke.length;
  if (!n) return;
  if (n < 3) {
    for (let i = 0; i < n; i++) {
      const [x, y] = stroke[i];
      if (i === 0) sink.moveTo(x, y);
      else sink.lineTo(x, y);
    }
    sink.closePath();
    return;
  }

  // Fast path: all segments curved (classic midpoint-quadratic closed loop).
  if (!Number.isFinite(straightThreshold)) {
    sink.moveTo(stroke[0][0], stroke[0][1]);
    for (let i = 0; i < n; i++) {
      const [x0, y0] = stroke[i];
      const [x1, y1] = stroke[(i + 1) % n];
      sink.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
    }
    sink.closePath();
    return;
  }

  // Hybrid path: keep long straight edges exact while rounding curved runs.
  const threshSq = straightThreshold * straightThreshold;
  const isLong = new Array<boolean>(n);
  let anyLong = false;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = stroke[i];
    const [x1, y1] = stroke[(i + 1) % n];
    const dx = x1 - x0;
    const dy = y1 - y0;
    if (dx * dx + dy * dy > threshSq) {
      isLong[i] = true;
      anyLong = true;
    }
  }
  if (!anyLong) {
    traceOutline(stroke, Infinity, sink);
    return;
  }

  // Start at the midpoint of edge (n-1 -> 0), or at stroke[0] if edge n-1 is long.
  const startX = isLong[n - 1] ? stroke[0][0] : (stroke[n - 1][0] + stroke[0][0]) * 0.5;
  const startY = isLong[n - 1] ? stroke[0][1] : (stroke[n - 1][1] + stroke[0][1]) * 0.5;
  sink.moveTo(startX, startY);

  for (let i = 0; i < n; i++) {
    const prevLong = isLong[(i - 1 + n) % n];
    const currLong = isLong[i];
    const [x0, y0] = stroke[i];
    const [x1, y1] = stroke[(i + 1) % n];
    if (currLong) {
      if (!prevLong) sink.lineTo(x0, y0);
      sink.lineTo(x1, y1);
    } else if (prevLong) {
      sink.lineTo((x0 + x1) * 0.5, (y0 + y1) * 0.5);
    } else {
      sink.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
    }
  }
  sink.closePath();
}

/** SVG path text of a closed outline polygon (see `traceOutline`). */
export function getSvgPathFromStroke(stroke: [number, number][], straightThreshold = Infinity): string {
  return asText((sink) => traceOutline(stroke, straightThreshold, sink));
}

/** Centripetal knot spacing: no cusps or loops however unevenly the input is sampled. */
const KNOT_ALPHA = 0.5;

function knotGap(a: Point, b: Point): number {
  return Math.pow(Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1e-6), KNOT_ALPHA);
}

function mix(a: { x: number; y: number }, b: { x: number; y: number }, u: number) {
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
}

/**
 * The point `u` (0 to 1) of the way from `p1` to `p2` on the centripetal
 * Catmull-Rom spline through `p0..p3` (Barry-Goldman form).
 */
function centripetalPoint(p0: Point, p1: Point, p2: Point, p3: Point, u: number) {
  const t1 = knotGap(p0, p1);
  const t2 = t1 + knotGap(p1, p2);
  const t3 = t2 + knotGap(p2, p3);
  const t = t1 + (t2 - t1) * u;
  const a1 = mix(p0, p1, t / t1);
  const a2 = mix(p1, p2, (t - t1) / (t2 - t1));
  const a3 = mix(p2, p3, (t - t2) / (t3 - t2));
  const b1 = mix(a1, a2, t / t2);
  const b2 = mix(a2, a3, (t - t1) / (t3 - t1));
  return mix(b1, b2, (t - t1) / (t2 - t1));
}

/**
 * Resample a denoised centerline along arc length with a centripetal
 * Catmull-Rom spline, so neither dense pixel-stepped strokes nor sparse fast
 * flicks produce polygonal facets. Centripetal, not uniform: a stylus on
 * Linux delivers tight clusters of points beside long jumps, and the uniform
 * spline's tangents at the join are set by the long chord, which makes the
 * short segment beside it bulge and kink.
 */
function resampleCenterline(points: Point[], step: number): Point[] {
  const n = points.length;
  if (n < 2) return points;
  const s = arcLengths(points);
  const total = s[n - 1];
  if (total <= step * 0.5) return [points[0], points[n - 1]];

  const count = Math.max(2, Math.round(total / step));
  const actualStep = total / count;
  const out: Point[] = [points[0]];
  let seg = 0;

  for (let k = 1; k < count; k++) {
    const target = k * actualStep;
    while (seg < n - 2 && s[seg + 1] < target) seg++;
    const segLen = s[seg + 1] - s[seg];
    const u = segLen > 1e-6 ? (target - s[seg]) / segLen : 0;

    const p1 = points[seg];
    const p2 = points[seg + 1];
    // Past either end, mirror the neighbour so the spline has a tangent there.
    const p0 = seg > 0 ? points[seg - 1] : { ...p1, x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y };
    const p3 = seg + 2 < n ? points[seg + 2] : { ...p2, x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y };

    const { x, y } = centripetalPoint(p0, p1, p2, p3, u);
    const pressure = p1.pressure + (p2.pressure - p1.pressure) * u;
    out.push({ x, y, pressure });
  }
  out.push(points[n - 1]);
  return out;
}

/**
 * Half-width at a point. Matches the historical thinning scale:
 * at nominal pressure 0.5 (mouse or neutral pen), radius is `size * 0.5`
 * regardless of `thinning`.
 */
export function strokeRadius(size: number, thinning: number, pressure: number): number {
  const p = Math.max(0, Math.min(1, pressure));
  return Math.max(0.05, size * (0.5 - thinning * (0.5 - p)));
}

function pushArc(
  arr: [number, number][],
  cx: number,
  cy: number,
  r: number,
  a0: number,
  a1: number,
  ccw: boolean,
) {
  let delta = a1 - a0;
  if (ccw) {
    while (delta < 0) delta += 2 * Math.PI;
    while (delta >= 2 * Math.PI) delta -= 2 * Math.PI;
  } else {
    while (delta > 0) delta -= 2 * Math.PI;
    while (delta <= -2 * Math.PI) delta += 2 * Math.PI;
  }
  const steps = Math.max(2, Math.ceil((Math.abs(delta) / Math.PI) * 6));
  for (let k = 0; k <= steps; k++) {
    const a = a0 + (delta * k) / steps;
    arr.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
}

function capPoints(
  p: Point,
  r: number,
  a0: number,
  a1: number,
  outX: number,
  outY: number,
): [number, number][] {
  let delta = a1 - a0;
  while (delta <= -Math.PI) delta += 2 * Math.PI;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  const mid = a0 + delta * 0.5;
  if (Math.cos(mid) * outX + Math.sin(mid) * outY < 0) {
    delta = delta > 0 ? delta - 2 * Math.PI : delta + 2 * Math.PI;
  }
  const steps = 6;
  const out: [number, number][] = [];
  for (let k = 1; k < steps; k++) {
    const a = a0 + (delta * k) / steps;
    out.push([p.x + Math.cos(a) * r, p.y + Math.sin(a) * r]);
  }
  return out;
}

/**
 * Variable-width ribbon outliner with smooth central normals, round outer
 * joins at sharp bends, clamped inner miters (no bowties or corner thinning),
 * and semicircular end caps.
 */
function buildOutline(rawPts: Point[], size: number, thinning: number, sink: PathSink): void {
  const pts = dedupePoints(rawPts);
  const n = pts.length;
  if (n === 0) return;
  if (n === 1) {
    const r = strokeRadius(size, thinning, pts[0].pressure);
    const { x, y } = pts[0];
    const circle: [number, number][] = [];
    const steps = 12;
    for (let k = 0; k < steps; k++) {
      const a = (k * 2 * Math.PI) / steps;
      circle.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
    }
    traceOutline(circle, Infinity, sink);
    return;
  }

  const ux = new Array<number>(n - 1);
  const uy = new Array<number>(n - 1);
  const segLen = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x;
    const dy = pts[i + 1].y - pts[i].y;
    const len = Math.hypot(dx, dy);
    segLen[i] = len;
    ux[i] = dx / len;
    uy[i] = dy / len;
  }

  const left: [number, number][] = [];
  const right: [number, number][] = [];

  // Start point
  {
    const r = strokeRadius(size, thinning, pts[0].pressure);
    const nx = -uy[0];
    const ny = ux[0];
    left.push([pts[0].x + nx * r, pts[0].y + ny * r]);
    right.push([pts[0].x - nx * r, pts[0].y - ny * r]);
  }

  // Interior points
  for (let i = 1; i < n - 1; i++) {
    const r = strokeRadius(size, thinning, pts[i].pressure);
    const x = pts[i].x;
    const y = pts[i].y;
    const n1x = -uy[i - 1];
    const n1y = ux[i - 1];
    const n2x = -uy[i];
    const n2y = ux[i];
    const dot = ux[i - 1] * ux[i] + uy[i - 1] * uy[i];
    const cross = ux[i - 1] * uy[i] - uy[i - 1] * ux[i];

    if (dot > 0.85) {
      const bx = n1x + n2x;
      const by = n1y + n2y;
      const bl = Math.hypot(bx, by);
      const nx = bx / bl;
      const ny = by / bl;
      left.push([x + nx * r, y + ny * r]);
      right.push([x - nx * r, y - ny * r]);
    } else {
      const bx = n1x + n2x;
      const by = n1y + n2y;
      const bl = Math.hypot(bx, by);
      const minSeg = Math.min(segLen[i - 1], segLen[i]);
      // Exact miter distance along the bisector, clamped so it never overshoots a short segment.
      const innerDist = bl > 1e-3 ? Math.min((2 * r) / bl, minSeg * 0.9, r * 3) : 0;

      if (cross > 0) {
        // Left is inside, right is outside (sweeps CCW).
        pushArc(right, x, y, r, Math.atan2(-n1y, -n1x), Math.atan2(-n2y, -n2x), true);
        if (innerDist > 0) {
          left.push([x + (bx / bl) * innerDist, y + (by / bl) * innerDist]);
        } else {
          left.push([x, y]);
        }
      } else {
        // Right is inside, left is outside (sweeps CW).
        pushArc(left, x, y, r, Math.atan2(n1y, n1x), Math.atan2(n2y, n2x), false);
        if (innerDist > 0) {
          right.push([x - (bx / bl) * innerDist, y - (by / bl) * innerDist]);
        } else {
          right.push([x, y]);
        }
      }
    }
  }

  // End point
  {
    const r = strokeRadius(size, thinning, pts[n - 1].pressure);
    const nx = -uy[n - 2];
    const ny = ux[n - 2];
    left.push([pts[n - 1].x + nx * r, pts[n - 1].y + ny * r]);
    right.push([pts[n - 1].x - nx * r, pts[n - 1].y - ny * r]);
  }

  const startCap = capPoints(
    pts[0],
    strokeRadius(size, thinning, pts[0].pressure),
    Math.atan2(-ux[0], uy[0]),
    Math.atan2(ux[0], -uy[0]),
    -ux[0],
    -uy[0],
  );
  const endCap = capPoints(
    pts[n - 1],
    strokeRadius(size, thinning, pts[n - 1].pressure),
    Math.atan2(ux[n - 2], -uy[n - 2]),
    Math.atan2(-ux[n - 2], uy[n - 2]),
    ux[n - 2],
    uy[n - 2],
  );

  const outline: [number, number][] = [...left, ...endCap, ...right.reverse(), ...startCap];
  traceOutline(outline, Math.max(size * 2, 4), sink);
}

/**
 * The smoothed, resampled centre line drawn for raw input. Erasing cuts this
 * line, and the pieces are drawn from it as they are (`smoothed`), so they
 * stay exactly where the ink was.
 */
export function centerLine(points: Point[], size: number): Point[] {
  const denoised = denoise(points, size);
  const step = Math.max(0.35, Math.min(size * 0.35, 1.5));
  return resampleCenterline(denoised, step);
}

/**
 * Drops the points of a centre line that the line, and the ink width their
 * pressure gives, would follow anyway within `tolerance` (Douglas-Peucker).
 * `centerLine` samples every fraction of a unit for a smooth outline; the
 * eraser stores its pieces, so without this every erase would multiply the
 * points of the strokes it cuts.
 */
export function simplifyLine(
  points: Point[],
  size: number,
  thinning = 0,
  tolerance = Math.max(0.05, Math.min(size * 0.04, 0.3)),
): Point[] {
  const n = points.length;
  if (n < 3) return points;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const pa = points[a];
    const pb = points[b];
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const len2 = dx * dx + dy * dy;
    let worst = 0;
    let index = -1;
    for (let i = a + 1; i < b; i++) {
      const p = points[i];
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - pa.x) * dx + (p.y - pa.y) * dy) / len2)) : 0;
      const dist = Math.hypot(p.x - (pa.x + t * dx), p.y - (pa.y + t * dy));
      // A width change counts like a shift of the edge (see `strokeRadius`).
      const widthErr =
        size * thinning * Math.abs(p.pressure - (pa.pressure + t * (pb.pressure - pa.pressure)));
      const err = Math.max(dist, widthErr);
      if (err > worst) {
        worst = err;
        index = i;
      }
    }
    if (index !== -1 && worst > tolerance) {
      keep[index] = 1;
      stack.push([a, index], [index, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function traceInput(inputPoints: Point[], t: number, thinning: number, sink: PathSink): void {
  buildOutline(centerLine(inputPoints, t), t, thinning, sink);
}

/**
 * Outline of raw input (a stroke as drawn, or the one being drawn), after
 * corner-aware denoising and resampling.
 */
export function inputToPath(
  inputPoints: Point[],
  t: number,
  _drawing: boolean,
  thinning = 0,
): string {
  return asText((sink) => traceInput(inputPoints, t, thinning, sink));
}

/** `inputToPath` as a `Path2D`, built without going through SVG text. */
export function inputToPath2D(inputPoints: Point[], t: number, thinning = 0): Path2D {
  return asPath2D((sink) => traceInput(inputPoints, t, thinning, sink));
}

/**
 * Outline of points that are already the centre line (eraser pieces,
 * shapes), drawn as they are: no denoising or resampling that would
 * round a shape's corners.
 */
export function smoothedToPath(points: Point[], t: number, thinning = 0): string {
  return asText((sink) => buildOutline(points, t, thinning, sink));
}

/** `smoothedToPath` as a `Path2D`, built without going through SVG text. */
export function smoothedToPath2D(points: Point[], t: number, thinning = 0): Path2D {
  return asPath2D((sink) => buildOutline(points, t, thinning, sink));
}

function traceStroke(s: Stroke, sink: PathSink): void {
  const thinning = s.thinning ?? 0;
  if (!s.smoothed) traceInput(s.points, s.thickness, thinning, sink);
  else buildOutline(s.points, s.thickness, thinning, sink);
}

/** SVG path of a committed stroke. */
export function strokeToPath(s: Stroke): string {
  return asText((sink) => traceStroke(s, sink));
}

/** `strokeToPath` as a `Path2D`, built without going through SVG text. */
export function strokeToPath2D(s: Stroke): Path2D {
  return asPath2D((sink) => traceStroke(s, sink));
}
