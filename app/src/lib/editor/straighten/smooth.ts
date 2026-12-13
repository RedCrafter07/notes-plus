import type { Point } from "#lib/tauri/bindings.ts";
import { newId, type StrokeBlock } from "../blocks";
import { centerLine, simplifyLine } from "../svg";

/*
 * Part 2 of straightening (see docs/design §3): wobbly strokes are smoothed
 * between their corners. A piece goes either to its chord (a line) or to a
 * fixed-order cubic fit (a curve). It never uses an error-driven fit, which
 * would follow the wobble. Corners and both ends stay where they are at
 * every strength.
 */

/** What part 2 does to one stroke: source and target centre lines, matched by index. */
export interface SmoothPlan {
  id: string;
  /** `centerLine(points, thickness)`: denoised and resampled, so no staircase. */
  source: Point[];
  /** Same length; corners and ends equal `source`'s exactly. */
  target: Point[];
}

type Vec = { x: number; y: number };

const DEG = Math.PI / 180;
/** A local maximum of the turn this large is a corner. */
const CORNER_TURN = 50 * DEG;
/** A piece turning more than this is a hook or a loop, not a curve. */
const CURVE_MAX_TURN = 200 * DEG;
/** One more Bézier segment per quarter turn. */
const SEGMENT_TURN = 90 * DEG;
/** Handwriting turns this much in total: a word, letter or bracket. */
const HANDWRITING_TURN = 400 * DEG;
const HANDWRITING_CORNERS = 6;
/** Smaller than this many x-heights is writing, not a drawn line. */
const HANDWRITING_X_HEIGHTS = 2.5;
const CHAIN_SAMPLES = 64;
/** A plan moving no point by more than this many pen widths changes nothing. */
const MIN_MOVE = 0.05;

/**
 * Plans the strokes part 2 may change, keyed by id. `xHeight` comes from
 * `planWriting` when the selection holds writing (else undefined: no size
 * guard, and 0 counts as undefined).
 */
export function planSmoothing(strokes: readonly StrokeBlock[], xHeight?: number): Map<string, SmoothPlan> {
  const plans = new Map<string, SmoothPlan>();
  for (const s of strokes) {
    const plan = planStroke(s, xHeight);
    if (plan) plans.set(s.id, plan);
  }
  return plans;
}

/** The stroke at `strength` (0..1). 0 returns `s` itself; otherwise a new
 *  stroke with a new id and `smoothed: true`, its points thinned by `simplifyLine`. */
export function smoothStroke(s: StrokeBlock, plan: SmoothPlan, strength: number): StrokeBlock {
  if (!(strength > 0)) return s;
  const points = simplifyLine(blendPoints(plan, strength), s.thickness, s.thinning ?? 0);
  return { ...s, id: newId(), points, smoothed: true };
}

/** Source and target blended per index, before thinning. Pressure is the source's. */
export function blendPoints(plan: SmoothPlan, strength: number): Point[] {
  const k = Math.min(1, Math.max(0, strength));
  // `s + k·(t − s)` is exact at the ends, where `t === s`.
  return plan.source.map((s, i) => {
    const t = plan.target[i];
    return { x: s.x + k * (t.x - s.x), y: s.y + k * (t.y - s.y), pressure: s.pressure };
  });
}

function planStroke(s: StrokeBlock, xHeight?: number): SmoothPlan | null {
  if (s.opacity < 1 || s.fill) return null;
  if (s.smoothed && s.points.length <= 2) return null;
  const t = s.thickness;
  const source = centerLine(s.points, t);
  const n = source.length;
  if (n < 3) return null;
  const arc = arcLengths(source);
  const L = arc[n - 1];
  if (L < 8 * t) return null;
  // The loose closed test (writing.ts §2.2): a loop is left alone.
  if (dist(source[0], source[n - 1]) <= Math.max(2 * t, 0.1 * L)) return null;

  // The turn is measured over arc length `w`, so the scale of the stroke
  // decides what counts as a corner, not the density of its points.
  const w = Math.max(3 * t, 0.03 * L);
  const turn = windowTurns(source, arc, w);
  const peaks = findPeaks(turn, arc, w);
  if (Math.abs(turningOf(turn, arc, w, 0, n - 1)) > HANDWRITING_TURN) return null;
  // Counted at window w, as the design has it: a word's end cusps are too short for 2w.
  if (peaks.length > HANDWRITING_CORNERS) return null;
  // A corner must also turn over twice the window: a jitter peak does not.
  const sharp = windowTurns(source, arc, 2 * w);
  const corners = cornerTips(source, arc, peaks.filter((i) => Math.abs(sharp[i]) >= CORNER_TURN), w);
  if (xHeight !== undefined && xHeight > 0 && extent(source) < HANDWRITING_X_HEIGHTS * xHeight) return null;

  const target = source.map((p) => ({ ...p }));
  let changed = false;
  const cuts = [0, ...corners, n - 1];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const a = cuts[k];
    const b = cuts[k + 1];
    const piece = pieceTarget(source, arc, turn, w, a, b, t);
    if (!piece) continue;
    for (let i = a; i <= b; i++) target[i] = piece[i - a];
    // An already straight piece moves nothing: not worth a slider or a rewrite.
    if (piece.some((p, i) => dist(p, source[a + i]) > MIN_MOVE * t)) changed = true;
  }
  if (!changed || displaces(source, target, Math.max(3 * t, 0.02 * L))) return null;
  return { id: s.id, source, target };
}

/**
 * True when some moved point of `target` is farther than `cap` from the
 * source polyline. Such a stroke is a wobble or a word the guards missed,
 * and it is left whole rather than cut up.
 */
function displaces(source: readonly Vec[], target: readonly Vec[], cap: number): boolean {
  for (let i = 0; i < target.length; i++) {
    if (target[i].x === source[i].x && target[i].y === source[i].y) continue;
    if (distToPolyline(target[i], source) > cap) return true;
  }
  return false;
}

function distToPolyline(p: Vec, pts: readonly Vec[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const dx = pts[i + 1].x - a.x;
    const dy = pts[i + 1].y - a.y;
    const len2 = dx * dx + dy * dy;
    const f = len2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - f * dx, p.y - a.y - f * dy));
  }
  return best;
}

/**
 * The target for points a..b (inclusive) of a piece between two corners, or
 * null to leave it. The ends are the source's own points.
 */
function pieceTarget(
  src: readonly Point[],
  arc: readonly number[],
  turn: Float64Array,
  w: number,
  a: number,
  b: number,
  t: number,
): Point[] | null {
  const C = dist(src[a], src[b]);
  // A hook at the end of a line stays a hook.
  if (C < 4 * t) return null;
  const span = arc[b] - arc[a];
  const fracs: number[] = [];
  for (let i = a; i <= b; i++) fracs.push((arc[i] - arc[a]) / span);
  const D = maxChordDistance(src, a, b, C);

  let points: Vec[];
  if (D <= 0.1 * C) {
    points = fracs.map((f) => lerp(src[a], src[b], f));
  } else {
    const theta = Math.abs(turningOf(turn, arc, w, a, b));
    if (theta > CURVE_MAX_TURN) return null;
    // Fixed by turning, not by fit error, so the chain cannot follow a wobble.
    const segments = 1 + Math.floor(theta / SEGMENT_TURN + 1e-9);
    const curve = sampleChain(fitCubicChain(src.slice(a, b + 1), segments), CHAIN_SAMPLES);
    points = pointsAtFractions(curve, fracs);
  }
  const out = points.map((p, i) => ({ x: p.x, y: p.y, pressure: src[a + i].pressure }));
  // Corners and ends are exact at every strength, not just to rounding.
  out[0] = { ...src[a] };
  out[out.length - 1] = { ...src[b] };
  return out;
}

/**
 * Least-squares cubic Bézier chain with a fixed number of segments and both
 * ends pinned. Joints and handles are unknowns of one linear fit, and points
 * are parametrised by chord length. Each segment is `[P0, P1, P2, P3]`.
 *
 * The end handles are free, not set along the end tangents from the first
 * 10 % of the points: that tangent is off by half the span's angle, which
 * left a clean semicircle 0.9 off its circle with 3 segments, against 0.04 free.
 */
export function fitCubicChain(pts: readonly Vec[], segments: number): Vec[][] {
  const n = pts.length;
  if (n < 2) return [];
  const k = Math.max(1, Math.floor(segments));
  const cum = arcLengths(pts);
  const total = cum[n - 1];
  const u = (i: number) => (total > 0 ? cum[i] / total : i / (n - 1));

  const first = pts[0];
  const last = pts[n - 1];

  // A control point is `c + Σ g·z[id]`, with z the unknowns of the fit.
  interface Ctl {
    c: Vec;
    terms: { id: number; g: Vec }[];
  }
  let count = 0;
  const freePoint = (): Ctl => {
    const ix = count++;
    const iy = count++;
    return { c: { x: 0, y: 0 }, terms: [{ id: ix, g: { x: 1, y: 0 } }, { id: iy, g: { x: 0, y: 1 } }] };
  };
  const joints: Ctl[] = [{ c: first, terms: [] }];
  for (let j = 1; j < k; j++) joints.push(freePoint());
  joints.push({ c: last, terms: [] });

  const segs: Ctl[][] = [];
  for (let j = 0; j < k; j++) segs.push([joints[j], freePoint(), freePoint(), joints[j + 1]]);

  const m = count;
  const M = Array.from({ length: m }, () => new Float64Array(m));
  const rhs = new Float64Array(m);
  for (let i = 0; i < n; i++) {
    const s = Math.min(k, u(i) * k);
    const j = Math.min(k - 1, Math.floor(s));
    const B = bernstein(s - j);
    let bx = 0;
    let by = 0;
    const row = new Map<number, Vec>();
    for (let q = 0; q < 4; q++) {
      const ctl = segs[j][q];
      bx += B[q] * ctl.c.x;
      by += B[q] * ctl.c.y;
      for (const { id, g } of ctl.terms) {
        const v = row.get(id) ?? { x: 0, y: 0 };
        row.set(id, { x: v.x + B[q] * g.x, y: v.y + B[q] * g.y });
      }
    }
    const rx = pts[i].x - bx;
    const ry = pts[i].y - by;
    const entries = [...row];
    for (const [a, va] of entries) {
      rhs[a] += va.x * rx + va.y * ry;
      for (const [b, vb] of entries) M[a][b] += va.x * vb.x + va.y * vb.y;
    }
  }
  let scale = 1;
  for (let a = 0; a < m; a++) scale = Math.max(scale, M[a][a]);
  for (let a = 0; a < m; a++) M[a][a] += 1e-10 * scale;
  const z = solve(M, rhs);

  return segs.map((seg) =>
    seg.map((ctl) => {
      let x = ctl.c.x;
      let y = ctl.c.y;
      for (const { id, g } of ctl.terms) {
        x += z[id] * g.x;
        y += z[id] * g.y;
      }
      return { x, y };
    }),
  );
}

/**
 * Turn at each point: the signed angle between the chords to the points `w`
 * before and after it, by arc length. Ends and points without a full window
 * on both sides are 0.
 */
function windowTurns(pts: readonly Vec[], arc: readonly number[], w: number): Float64Array {
  const n = pts.length;
  const turn = new Float64Array(n);
  let a = 0;
  let b = 0;
  for (let i = 1; i < n - 1; i++) {
    while (a + 1 < i && arc[i] - arc[a + 1] >= w) a++;
    if (b < i) b = i;
    while (b < n - 1 && arc[b] - arc[i] < w) b++;
    if (arc[i] - arc[a] < w || arc[b] - arc[i] < w) continue;
    const v1 = sub(pts[i], pts[a]);
    const v2 = sub(pts[b], pts[i]);
    turn[i] = Math.atan2(v1.x * v2.y - v1.y * v2.x, v1.x * v2.x + v1.y * v2.y);
  }
  return turn;
}

/**
 * Peaks: local maxima of |turn| of at least 50°. A plateau gives its first
 * point only. Ties within a window go to the earlier point.
 */
function findPeaks(turn: Float64Array, arc: readonly number[], w: number): number[] {
  const n = turn.length;
  const peaks: number[] = [];
  for (let i = 1; i < n - 1; i++) {
    const m = Math.abs(turn[i]);
    if (m < CORNER_TURN) continue;
    let peak = true;
    for (let j = i - 1; j >= 0 && arc[i] - arc[j] <= w && peak; j--) if (Math.abs(turn[j]) >= m) peak = false;
    for (let j = i + 1; j < n && arc[j] - arc[i] <= w && peak; j++) if (Math.abs(turn[j]) > m) peak = false;
    if (peak) peaks.push(i);
  }
  return peaks;
}

/**
 * The corners among `peaks`, each moved to its tip, so the index sits on the
 * vertex and not a little way down one edge.
 */
function cornerTips(src: readonly Vec[], arc: readonly number[], peaks: readonly number[], w: number): number[] {
  const n = src.length;
  const corners: number[] = [];
  for (const i of peaks) {
    const tip = cornerTip(src, arc, i, w);
    // Two peaks can move onto one tip; keep the cuts strictly increasing.
    if (tip > (corners[corners.length - 1] ?? 0) && tip < n - 1) corners.push(tip);
  }
  return corners;
}

/**
 * The point within `w` of corner `i` farthest from the chord between the
 * points `w` before and after it: the vertex of the bend. `i` if there is no
 * full window or the chord is degenerate.
 */
function cornerTip(src: readonly Vec[], arc: readonly number[], i: number, w: number): number {
  const ends = windowEnds(arc, i, w);
  if (!ends) return i;
  const [a, b] = ends;
  const len = dist(src[a], src[b]);
  if (len === 0) return i;
  let best = i;
  let bestD = -1;
  for (let j = a + 1; j < b; j++) {
    if (Math.abs(arc[j] - arc[i]) > w) continue;
    const cross = (src[b].x - src[a].x) * (src[j].y - src[a].y) - (src[b].y - src[a].y) * (src[j].x - src[a].x);
    const d = Math.abs(cross) / len;
    if (d > bestD) {
      best = j;
      bestD = d;
    }
  }
  return best;
}

/** The last point at least `w` of arc length before `i` and the first at least `w` after it, or null. */
function windowEnds(arc: readonly number[], i: number, w: number): [number, number] | null {
  let a = i;
  while (a > 0 && arc[i] - arc[a] < w) a--;
  let b = i;
  while (b < arc.length - 1 && arc[b] - arc[i] < w) b++;
  if (arc[i] - arc[a] < w || arc[b] - arc[i] < w) return null;
  return [a, b];
}

/**
 * Net turning from point a to b: Σ turn·(local spacing)/w, so it does not
 * depend on how densely the stroke was sampled. Signed, so a wobble that
 * swings both ways nets to about zero, while the arches of a word add up.
 */
function turningOf(turn: Float64Array, arc: readonly number[], w: number, a: number, b: number): number {
  let total = 0;
  for (let i = a + 1; i < b; i++) total += (turn[i] * (arc[i + 1] - arc[i - 1])) / 2 / w;
  return total;
}

function maxChordDistance(src: readonly Vec[], a: number, b: number, C: number): number {
  let worst = 0;
  for (let i = a + 1; i < b; i++) {
    const cross = (src[b].x - src[a].x) * (src[i].y - src[a].y) - (src[b].y - src[a].y) * (src[i].x - src[a].x);
    worst = Math.max(worst, Math.abs(cross) / C);
  }
  return worst;
}

/** Dense points along the chain, `perSegment` steps each, joints once. */
function sampleChain(chain: readonly Vec[][], perSegment: number): Vec[] {
  const out: Vec[] = [];
  chain.forEach((seg, j) => {
    for (let s = j === 0 ? 0 : 1; s <= perSegment; s++) {
      const B = bernstein(s / perSegment);
      out.push({
        x: B[0] * seg[0].x + B[1] * seg[1].x + B[2] * seg[2].x + B[3] * seg[3].x,
        y: B[0] * seg[0].y + B[1] * seg[1].y + B[2] * seg[2].y + B[3] * seg[3].y,
      });
    }
  });
  return out;
}

/** Points at the arc-length fractions `fracs` (ascending, 0..1) of a polyline. */
function pointsAtFractions(poly: readonly Vec[], fracs: readonly number[]): Vec[] {
  const cum = arcLengths(poly);
  const total = cum[cum.length - 1];
  let k = 0;
  return fracs.map((f) => {
    const target = f * total;
    while (k < poly.length - 2 && cum[k + 1] < target) k++;
    const seg = cum[k + 1] - cum[k];
    const g = seg > 0 ? Math.min(1, Math.max(0, (target - cum[k]) / seg)) : 0;
    return lerp(poly[k], poly[k + 1], g);
  });
}

function bernstein(t: number): [number, number, number, number] {
  const u = 1 - t;
  return [u * u * u, 3 * t * u * u, 3 * t * t * u, t * t * t];
}

/** Gaussian elimination with partial pivoting. */
function solve(A: Float64Array[], b: Float64Array): Float64Array {
  const n = b.length;
  const M = A.map((row) => Float64Array.from(row));
  const x = Float64Array.from(b);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    [x[c], x[p]] = [x[p], x[c]];
    const d = M[c][c];
    if (d === 0) continue;
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / d;
      if (f === 0) continue;
      for (let q = c; q < n; q++) M[r][q] -= f * M[c][q];
      x[r] -= f * x[c];
    }
  }
  const z = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = x[r];
    for (let q = r + 1; q < n; q++) s -= M[r][q] * z[q];
    z[r] = M[r][r] === 0 ? 0 : s / M[r][r];
  }
  return z;
}

function arcLengths(pts: readonly Vec[]): number[] {
  const out = new Array<number>(pts.length);
  if (pts.length === 0) return out;
  out[0] = 0;
  for (let i = 1; i < pts.length; i++) out[i] = out[i - 1] + dist(pts[i - 1], pts[i]);
  return out;
}

function extent(pts: readonly Vec[]): number {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return Math.max(maxX - minX, maxY - minY);
}

const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a: Vec, b: Vec, f: number): Vec => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
