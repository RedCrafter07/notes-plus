import type { Point2D } from "#lib/util/canvasBounds.ts";

/*
 * Robust statistics for straightening (see `writing.ts`, `level.ts`).
 * Deterministic on purpose: the same ink always gives the same answer, so
 * the tests can check exact repeatability and nothing depends on a seed.
 */

/** Median of `values` (copies and sorts; NaN-free input). Empty: NaN. */
export function median(values: readonly number[]): number {
  return percentile(values, 0.5);
}

/** Value at fraction `q` (0..1) of the sorted values, linear between ranks. Empty: NaN. */
export function percentile(values: readonly number[], q: number): number {
  const n = values.length;
  if (n === 0) return NaN;
  const sorted = Float64Array.from(values).sort();
  const at = Math.max(0, Math.min(1, q)) * (n - 1);
  const lo = Math.floor(at);
  const hi = Math.min(n - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

/** Above this many points, Theil–Sen fits an evenly spread subsample. */
const THEIL_SEN_MAX = 96;

/**
 * Theil–Sen line fit y = slope·x + intercept: slope is the median of the
 * pairwise slopes (pairs with |dx| < 1e-9 skipped), intercept the median of
 * y − slope·x. Over 96 points, a deterministic stride subsample of 96 is used.
 * It ignores up to about 29 % outliers with no threshold to tune. Fewer than
 * 2 distinct x: null.
 */
export function theilSen(
  xs: readonly number[],
  ys: readonly number[],
): { slope: number; intercept: number } | null {
  const n = Math.min(xs.length, ys.length);
  let idx: number[];
  if (n > THEIL_SEN_MAX) {
    idx = Array.from({ length: THEIL_SEN_MAX }, (_, i) => Math.floor((i * n) / THEIL_SEN_MAX));
  } else {
    idx = Array.from({ length: n }, (_, i) => i);
  }
  const slopes: number[] = [];
  for (let a = 0; a < idx.length; a++) {
    for (let b = a + 1; b < idx.length; b++) {
      const dx = xs[idx[b]] - xs[idx[a]];
      if (Math.abs(dx) < 1e-9) continue;
      slopes.push((ys[idx[b]] - ys[idx[a]]) / dx);
    }
  }
  if (slopes.length === 0) return null;
  const slope = median(slopes);
  const intercept = median(idx.map((i) => ys[i] - slope * xs[i]));
  return { slope, intercept };
}

/**
 * How sharp the projection of `points` (weights `w`) on the normal of
 * `angle` is, binned at `bin`: Σc² / (Σc)², higher for ink that lies on
 * fewer, narrower lines. The bins start at `origin`, so the same ink moved
 * elsewhere scores the same.
 */
function profileSharpness(
  points: readonly Point2D[],
  weights: readonly number[],
  angle: number,
  bin: number,
  origin: number,
  scratch: Float64Array,
): number {
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const k = Math.floor((-points[i].x * s + points[i].y * c - origin) / bin);
    scratch[i] = k;
    if (k < lo) lo = k;
    if (k > hi) hi = k;
  }
  const counts = new Float64Array(hi - lo + 1);
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    counts[scratch[i] - lo] += weights[i];
    total += weights[i];
  }
  if (total <= 0) return 0;
  let sq = 0;
  for (const v of counts) sq += v * v;
  return sq / (total * total);
}

/**
 * Projection-profile deskew: the angle in `candidates` (radians) whose
 * projection of `points` (weights `w`) on the normal `(−sin θ, cos θ)` is
 * sharpest, binned at `bin`. Ties go to the angle nearest an axis. `NaN`
 * when there are no candidates.
 */
export function sharpestAngle(
  points: readonly Point2D[],
  weights: readonly number[],
  candidates: readonly number[],
  bin: number,
): number {
  // Bins are anchored at the first point, not at 0, so a selection far from
  // the origin is binned exactly like the same ink near it.
  const p0 = points[0];
  const scratch = new Float64Array(points.length);
  let best = NaN;
  let bestScore = -Infinity;
  for (const angle of candidates) {
    const origin = p0 ? -p0.x * Math.sin(angle) + p0.y * Math.cos(angle) - bin / 2 : 0;
    const score = profileSharpness(points, weights, angle, bin, origin, scratch);
    const tie = Math.abs(score - bestScore) <= 1e-12 * Math.max(1, Math.abs(score));
    if (tie ? Math.abs(nearestAxis(angle).turn) < Math.abs(nearestAxis(best).turn) : score > bestScore) {
      best = angle;
      bestScore = score;
    }
  }
  return best;
}

/**
 * The multiple of π/2 nearest `angle`, and the turn to it (`axis − angle`,
 * in [−π/4, π/4)). Exactly halfway, it turns back: 45° turns −45° to 0.
 */
export function nearestAxis(angle: number): { axis: number; turn: number } {
  const quarter = Math.PI / 2;
  // `ceil(x − ½)` rounds a tie down (Math.round would round it up); the
  // tiny margin keeps 45° in degrees, which is a hair over π/4, a tie too.
  const k = Math.ceil(angle / quarter - 0.5 - 1e-12);
  const axis = k === 0 ? 0 : k * quarter;
  return { axis, turn: axis - angle };
}
