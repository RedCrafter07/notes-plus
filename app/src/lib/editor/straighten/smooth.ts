import type { Point } from "#lib/tauri/bindings.ts";
import { newId, type StrokeBlock } from "../blocks";
import { centerLine, simplifyLine } from "../svg";

/*
 * Part 2 of straightening (see docs/design §3): wobbly strokes are smoothed
 * between their corners. A piece goes either to its chord (a line) or to a
 * fixed-order cubic fit (a curve). It never uses an error-driven fit, which
 * would follow the wobble. Corners and both ends stay where they are at
 * every strength. A loop (its ends meet) is read cyclically, so a corner by
 * its seam is found, and the seam is pinned like an end. Letters of writing
 * are kept out by the caller (`session.ts`), not here.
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
const CHAIN_SAMPLES = 64;
/** A plan moving no point by more than this many pen widths changes nothing. */
const MIN_MOVE = 0.05;

/**
 * Plans the strokes part 2 may change, keyed by id. The caller leaves out
 * the letters of writing; nothing here tells writing from a drawn line.
 */
export function planSmoothing(strokes: readonly StrokeBlock[]): Map<string, SmoothPlan> {
  const plans = new Map<string, SmoothPlan>();
  for (const s of strokes) {
    const plan = planStroke(s);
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

function planStroke(s: StrokeBlock): SmoothPlan | null {
  if (s.opacity < 1 || s.fill) return null;
  if (s.smoothed && s.points.length <= 2) return null;
  const t = s.thickness;
  const source = centerLine(s.points, t);
  const n = source.length;
  if (n < 3) return null;
  const arc = arcLengths(source);
  const L = arc[n - 1];
  if (L < 8 * t) return null;
  // A loop: its ends meet, and the seam between them is pinned like an end.
  const closed = dist(source[0], source[n - 1]) <= Math.max(2 * t, 0.1 * L);

  // The turn is measured over arc length `w`, so the scale of the stroke
  // decides what counts as a corner, not the density of its points. A loop is
  // read as three copies of itself, so the points by the seam have full
  // windows both ways; `off` is where the stroke's own points start in them.
  const w = Math.max(3 * t, 0.03 * L);
  const off = closed ? n : 0;
  const ring = closed ? [...source, ...source, ...source] : source;
  const ringArc = arcLengths(ring);
  const turn = windowTurns(ring, ringArc, w);
  // A corner must also turn over twice the window: a jitter peak does not.
  const sharp = windowTurns(ring, ringArc, 2 * w);
  const peaks = findPeaks(turn, ringArc, w).filter((e) => e >= off && e < off + n);
  // Back to the stroke's own indices. The seam (0 and n − 1) is already a cut.
  const tips = peaks
    .filter((e) => Math.abs(sharp[e]) >= CORNER_TURN)
    .map((e) => ((cornerTip(ring, ringArc, e, w) - off) % n + n) % n);
  const corners = [...new Set(tips)].filter((i) => i > 0 && i < n - 1).sort((a, b) => a - b);

  const target = source.map((p) => ({ ...p }));
  let changed = false;
  const own = turn.subarray(off, off + n);
  // A loop with no corner (a circle, an ellipse) is one chain, its order set
  // by its total turn: one segment per quarter turn, so 4 for a circle.
  const loopTurn = closed && corners.length === 0 ? Math.abs(turningOf(turn, ringArc, w, off - 1, off + n)) : 0;
  const cuts = loopTurn > 0 ? [0, n - 1] : [0, ...corners, n - 1];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const a = cuts[k];
    const b = cuts[k + 1];
    const piece = loopTurn > 0
      ? withEnds(source, a, b, chainPoints(source, arc, a, b, Math.max(1, Math.round(loopTurn / SEGMENT_TURN)), true))
      : pieceTarget(source, arc, own, w, a, b, t);
    if (!piece) continue;
    for (let i = a; i <= b; i++) target[i] = piece[i - a];
    // An already straight piece moves nothing: not worth a slider or a rewrite.
    if (piece.some((p, i) => dist(p, source[a + i]) > MIN_MOVE * t)) changed = true;
  }
  if (!changed || displaces(source, target, Math.max(3 * t, 0.1 * L))) return null;
  return { id: s.id, source, target };
}

/**
 * True when some moved point of `target` is farther than `cap` from the
 * source polyline. Such a stroke is a scribble, not a drawn shape, and it is
 * left whole rather than cut up. This is the only size guard left: a line
 * with a wobble of 8 on 150 units moves its points by 8 at most.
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
  if (D <= 0.1 * C) return withEnds(src, a, b, fracs.map((f) => lerp(src[a], src[b], f)));

  const theta = Math.abs(turningOf(turn, arc, w, a, b));
  if (theta > CURVE_MAX_TURN) return null;
  // Fixed by turning, not by fit error, so the chain cannot follow a wobble.
  const segments = 1 + Math.floor(theta / SEGMENT_TURN + 1e-9);
  return withEnds(src, a, b, chainPoints(src, arc, a, b, segments));
}

/** Points a..b of a fixed-segment chain fit to them, at their own arc-length fractions. */
function chainPoints(src: readonly Vec[], arc: readonly number[], a: number, b: number, segments: number, loop = false): Vec[] {
  const span = arc[b] - arc[a];
  const fracs: number[] = [];
  for (let i = a; i <= b; i++) fracs.push((arc[i] - arc[a]) / span);
  const curve = sampleChain(fitCubicChain(src.slice(a, b + 1), segments, loop), CHAIN_SAMPLES);
  return pointsAtFractions(curve, fracs);
}

/** A piece's target with the pressure of its source points, and its two ends exact at every strength. */
function withEnds(src: readonly Point[], a: number, b: number, points: readonly Vec[]): Point[] {
  const out = points.map((p, i) => ({ x: p.x, y: p.y, pressure: src[a + i].pressure }));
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
export function fitCubicChain(pts: readonly Vec[], segments: number, loop = false): Vec[][] {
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

  // A loop is C1 at every joint and at its seam: each first handle mirrors the
  // last handle before it, so the tangent does not turn on the wobble.
  const mirror = (joint: Ctl, handle: Ctl): Ctl => ({
    c: { x: 2 * joint.c.x - handle.c.x, y: 2 * joint.c.y - handle.c.y },
    terms: [
      ...joint.terms.map(({ id, g }) => ({ id, g: { x: 2 * g.x, y: 2 * g.y } })),
      ...handle.terms.map(({ id, g }) => ({ id, g: { x: -g.x, y: -g.y } })),
    ],
  });
  const second = Array.from({ length: k }, () => freePoint());
  const segs: Ctl[][] = [];
  for (let j = 0; j < k; j++) {
    const before = !loop ? null : second[(j + k - 1) % k];
    segs.push([joints[j], before ? mirror(joints[j], before) : freePoint(), second[j], joints[j + 1]]);
  }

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

const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a: Vec, b: Vec, f: number): Vec => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
