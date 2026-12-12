import type { Point2D } from "#lib/util/canvasBounds.ts";
import type { Similarity, StrokeBlock } from "../blocks";
import { median, nearestAxis, percentile, sharpestAngle, theilSen } from "./robust";

/*
 * Finding lines of handwriting in a selection, so each can be levelled and
 * its words moved on to it (`writingTransforms`).
 *
 * The selection is deskewed first by the sharpness of its projection
 * profile (the classic document-deskew method: robust to ascenders and
 * descenders, and it needs no clustering first). Lines are then cut at the
 * valleys of the profile, and each line's baseline is fitted with
 * Theil–Sen through the low points of its letters (a high percentile near
 * each valley of the ink), so descenders and stray ticks are outliers of the
 * fit rather than votes.
 *
 * Everything runs in a frame centred on the strokes: on an infinite page
 * coordinates reach 1e5, and subtracting the centre first keeps the fit
 * precise. Angles are radians, clockwise-positive (y-down).
 */

/** One fitted line of writing. */
export interface WritingLine {
  /** The line's direction now: the fitted baseline's angle, within 20° of `target`. */
  angle: number;
  /** The axis it levels to: 0, or π/2 for writing that runs down the page. */
  target: number;
  /** Point on the fitted baseline under the middle of the line, page coordinates. */
  pivot: Point2D;
  /** The ids of the line's strokes, by word: words[i] = stroke ids of word i. */
  words: string[][];
  /** Each word's offset from the fitted baseline, across the line (+ = below), units. */
  wordOffsets: number[];
  /** Strokes that turn with the line but are never shifted (underline, highlight). */
  riders: string[];
  /** How many body strokes the line was fitted on (Level weighs lines by it). */
  weight: number;
}

export interface WritingPlan {
  lines: WritingLine[];
  /** x-height estimate (units); 0 when the selection holds no writing. */
  xHeight: number;
}

const DEG = Math.PI / 180;

/** Samples per stroke at most, for the analysis. */
const MAX_SAMPLES = 64;
/** The baseline is read from denser samples, so a valley is found to half a unit. */
const FINE_STEP = 0.5;
const MAX_FINE = 512;

type Role = "long" | "satellite" | "body";

/** A stroke as the analysis sees it, in the local frame. */
interface Ink {
  id: string;
  thickness: number;
  /** Arc-length samples (local frame) and the arc each stands for. */
  samples: Point2D[];
  /** Denser samples for the baseline fit (local frame). */
  fine: Point2D[];
  weights: number[];
  length: number;
  chord: number;
  /** Chord over the length of the sampled line: 1 for a straight stroke.
   *  Measured on the samples, so the hand's tremor does not count. */
  straightness: number;
  highlighter: boolean;
}

/** Extent of an ink in the frame turned by `angle` (x′ along the lines). */
interface Extent {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const toFrame = (p: Point2D, c: number, s: number): Point2D => ({ x: p.x * c + p.y * s, y: -p.x * s + p.y * c });

function extentIn(ink: Ink, angle: number): Extent {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const e = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const p of ink.samples) {
    const q = toFrame(p, c, s);
    if (q.x < e.minX) e.minX = q.x;
    if (q.x > e.maxX) e.maxX = q.x;
    if (q.y < e.minY) e.minY = q.y;
    if (q.y > e.maxY) e.maxY = q.y;
  }
  return e;
}

/** Points every `step` along `pts`, both ends included. */
function resample(pts: readonly Point2D[], step: number): Point2D[] {
  const out: Point2D[] = [pts[0]];
  let next = step;
  let walked = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    while (seg > 0 && walked + seg >= next) {
      const t = (next - walked) / seg;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      next += step;
    }
    walked += seg;
  }
  if (walked - (next - step) > 1e-9) out.push(pts[pts.length - 1]);
  return out;
}

/** Arc-length samples of `pts`, at most `MAX_SAMPLES` + 1, each weighted by its arc. */
function sampleInk(s: StrokeBlock, centre: Point2D): Ink {
  const pts = s.points.map((p) => ({ x: p.x - centre.x, y: p.y - centre.y }));
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);
  const base = { id: s.id, thickness: s.thickness, length, chord, highlighter: s.opacity < 1 };
  if (length <= 1e-9) return { ...base, straightness: 0, samples: [first], fine: [first], weights: [Math.max(s.thickness, 1e-3)] };

  const step = Math.max(s.thickness, length / MAX_SAMPLES);
  const samples = resample(pts, step);
  const fine = resample(pts, Math.max(FINE_STEP, length / MAX_FINE));
  const weights = samples.map((_, i) => (i === 0 || i === samples.length - 1 ? step / 2 : step));
  let sampled = 0;
  for (let i = 1; i < samples.length; i++) sampled += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
  return { ...base, straightness: sampled > 0 ? chord / sampled : 0, samples, fine, weights };
}

/**
 * How many times `values` turn back by at least `amp`: a cursive word goes
 * up and down many times, an arrow or a curve a few times at most.
 */
function reversals(values: readonly number[], amp: number): number {
  if (values.length === 0) return 0;
  let count = 0;
  let dir = 0;
  let hi = values[0];
  let lo = values[0];
  let ext = values[0];
  for (const v of values) {
    if (dir === 0) {
      hi = Math.max(hi, v);
      lo = Math.min(lo, v);
      if (hi - lo >= amp) {
        dir = v === hi ? 1 : -1;
        ext = v;
      }
    } else if (dir === 1) {
      if (v > ext) ext = v;
      else if (ext - v >= amp) [count, dir, ext] = [count + 1, -1, v];
    } else {
      if (v < ext) ext = v;
      else if (v - ext >= amp) [count, dir, ext] = [count + 1, 1, v];
    }
  }
  return count;
}

/** The x-height: the median height of the strokes no larger than 3× the median stroke. */
function xHeightIn(inks: readonly Ink[], angle: number, thickness: number): number {
  const sized = inks.filter((k) => k.samples.length > 1).map((k) => extentIn(k, angle));
  const larger = sized.map((e) => Math.max(e.maxX - e.minX, e.maxY - e.minY));
  const cap = 3 * median(larger);
  const h = median(sized.filter((_, i) => larger[i] <= cap).map((e) => e.maxY - e.minY));
  // All dots (or nothing sized): a guess from the pen width.
  return Number.isFinite(h) && h >= 3 * thickness ? h : 8 * thickness;
}

/**
 * What a stroke is to the analysis: `long` (arrows, axes, boxes, brackets,
 * straight rules: never part of a line, may ride one), `satellite` (dots,
 * accents, commas: they join a word) or `body` (letters).
 */
function roleOf(ink: Ink, e: Extent, h: number): Role {
  const w = e.maxX - e.minX;
  const ht = e.maxY - e.minY;
  // Long and straight, whatever `h` is: in a selection that is only a table,
  // `h` comes from the table itself and its edges would pass as letters.
  if (ink.straightness >= 0.95 && ink.chord >= 20 * ink.thickness) return "long";
  if (ht > 3 * h && w > 3 * h) return "long";
  if (ink.length > 12 * h || w > 8 * h) {
    // A long cursive word turns back again and again; a curve or an arrow does not.
    const xs = ink.samples.map((p) => p.x);
    const ys = ink.samples.map((p) => p.y);
    if (Math.max(reversals(xs, h / 2), reversals(ys, h / 2)) < 6) return "long";
  }
  if (Math.max(w, ht) < 0.4 * h) return "satellite";
  return "body";
}

/** 0.5° steps over [−20°, 20°] and [70°, 110°]: writing level or running down the page. */
function deskewCandidates(): number[] {
  const out: number[] = [];
  for (let d = -20; d <= 20; d += 0.5) out.push(d * DEG);
  for (let d = 70; d <= 110; d += 0.5) out.push(d * DEG);
  return out;
}

function around(centre: number, reach: number, step: number): number[] {
  const n = Math.round(reach / step);
  return Array.from({ length: 2 * n + 1 }, (_, i) => centre + (i - n) * step);
}

/** The deskew angle of `inks`: coarse over both ranges, then refined. */
function deskew(inks: readonly Ink[], bin: number, candidates: readonly number[], refine: number): number {
  const points = inks.flatMap((k) => k.samples);
  const weights = inks.flatMap((k) => k.weights);
  const coarse = sharpestAngle(points, weights, candidates, bin);
  return sharpestAngle(points, weights, around(coarse, refine, refine / 10), bin);
}

/** Merged x′ intervals of `items` (sorted by start), split where a gap exceeds `gap`. */
function groupByGaps<T>(items: readonly T[], span: (t: T) => [number, number], gap: number): T[][] {
  const sorted = [...items].sort((a, b) => span(a)[0] - span(b)[0]);
  const groups: T[][] = [];
  let end = -Infinity;
  for (const it of sorted) {
    const [lo, hi] = span(it);
    if (groups.length === 0 || lo - end > gap) groups.push([it]);
    else groups[groups.length - 1].push(it);
    end = Math.max(end, hi);
  }
  return groups;
}

/** The gaps between the merged x′ intervals of `spans`. */
function gapsOf(spans: readonly [number, number][]): number[] {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  const gaps: number[] = [];
  let end = -Infinity;
  for (const [lo, hi] of sorted) {
    if (end > -Infinity && lo > end) gaps.push(lo - end);
    end = Math.max(end, hi);
  }
  return gaps;
}

/** Bands (lines) of a column: y′ ranges around the peaks of its smoothed profile. */
function bandsOf(ys: readonly number[], ws: readonly number[], h: number): [number, number][] {
  if (ys.length === 0) return [];
  const bin = h / 6;
  const sigma = h / 3;
  const lo = Math.min(...ys) - 3 * sigma;
  const hi = Math.max(...ys) + 3 * sigma;
  const n = Math.max(1, Math.ceil((hi - lo) / bin));
  const raw = new Float64Array(n);
  ys.forEach((y, i) => (raw[Math.min(n - 1, Math.floor((y - lo) / bin))] += ws[i]));
  const reach = Math.ceil((3 * sigma) / bin);
  const kernel = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-(((i - reach) * bin) ** 2) / (2 * sigma * sigma)));
  const prof = new Float64Array(n);
  for (let i = 0; i < n; i++)
    for (let k = -reach; k <= reach; k++) {
      const j = i + k;
      if (j >= 0 && j < n) prof[i] += raw[j] * kernel[k + reach];
    }
  const top = Math.max(...prof);
  const y = (i: number) => lo + (i + 0.5) * bin;

  // Peaks: local maxima of at least 20 % of the highest; closer than 0.8h they
  // merge (a body's top and bottom can make two), keeping the higher.
  const peaks: number[] = [];
  for (let i = 0; i < n; i++) {
    const left = i === 0 ? -Infinity : prof[i - 1];
    const right = i === n - 1 ? -Infinity : prof[i + 1];
    if (prof[i] < 0.2 * top || prof[i] < left || prof[i] <= right) continue;
    const last = peaks[peaks.length - 1];
    if (last !== undefined && y(i) - y(last) < 0.8 * h) {
      if (prof[i] > prof[last]) peaks[peaks.length - 1] = i;
    } else peaks.push(i);
  }

  // Boundaries at the minima between neighbouring peaks.
  const bounds: number[] = [y(peaks[0]) - 2 * h];
  for (let p = 1; p < peaks.length; p++) {
    let m = peaks[p - 1];
    for (let i = peaks[p - 1]; i <= peaks[p]; i++) if (prof[i] < prof[m]) m = i;
    bounds.push(y(m));
  }
  bounds.push(y(peaks[peaks.length - 1]) + 2 * h);
  return peaks.map((_, p) => [bounds[p], bounds[p + 1]]);
}

/**
 * The lowest points of a stroke's lower contour, in its frame (y-down, so
 * the largest y′): every place the pen comes down by at least `amp` and goes
 * up again, and an end it comes down to. An o gives its bottom, a stick its
 * foot, a cursive word each of its cusps.
 */
function valleys(q: readonly Point2D[], amp: number): Point2D[] {
  const out: Point2D[] = [];
  if (q.length === 0) return out;
  // dir: +1 going down the page (y′ growing), −1 going up, 0 not yet known.
  let dir = 0;
  let low = q[0];
  let high = q[0];
  for (const p of q) {
    if (dir === 0) {
      if (p.y > low.y) low = p;
      if (p.y < high.y) high = p;
      if (low.y - high.y >= amp) {
        if (p === low) dir = 1;
        else {
          // Down first and now rising: that low was a valley.
          out.push(low);
          dir = -1;
          high = p;
        }
      }
    } else if (dir === 1) {
      if (p.y >= low.y) low = p;
      else if (low.y - p.y >= amp) {
        out.push(low);
        dir = -1;
        high = p;
      }
    } else {
      if (p.y <= high.y) high = p;
      else if (p.y - high.y >= amp) {
        dir = 1;
        low = p;
      }
    }
  }
  if (dir === 1) out.push(low);
  // A dot or a flat stroke never moves by `amp`: its lowest point.
  if (dir === 0) out.push(low);
  return out;
}

/** A line candidate during the analysis, in its column's frame. */
interface Fitted {
  theta: number;
  slope: number;
  intercept: number;
  minX: number;
  maxX: number;
  angle: number;
  target: number;
  words: string[][];
  wordSpans: [number, number][];
  wordOffsets: number[];
  riders: string[];
  weight: number;
}

/** Finds the lines of writing among `strokes`. Never throws; `lines` may be empty. */
export function planWriting(strokes: readonly StrokeBlock[]): WritingPlan {
  const none: WritingPlan = { lines: [], xHeight: 0 };
  // Filled shapes take no part. Highlighters may only ride a line.
  const usable = strokes.filter((s) => s.points.length > 0 && !s.fill);
  if (usable.length === 0) return none;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of usable)
    for (const p of s.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  const centre = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  const all = usable.map((s) => sampleInk(s, centre));
  const inks = all.filter((k) => !k.highlighter);
  if (inks.length === 0) return none;
  const thickness = median(inks.map((k) => k.thickness));

  // A first pass in the page's frame, only to pick the body ink to deskew.
  const h0 = xHeightIn(inks, 0, thickness);
  const body0 = inks.filter((k) => roleOf(k, extentIn(k, 0), h0) === "body");
  if (body0.length === 0) return none;
  const theta0 = deskew(body0, h0 / 3, deskewCandidates(), 0.5 * DEG);

  // Measured again across the lines, which is what an x-height is.
  const h = xHeightIn(inks, theta0, thickness);
  if (h < 2 * thickness || h > 40 * thickness) return none;
  const extents = new Map(inks.map((k) => [k.id, extentIn(k, theta0)]));
  const roles = new Map(inks.map((k) => [k.id, roleOf(k, extents.get(k.id)!, h)]));
  const body = inks.filter((k) => roles.get(k.id) === "body");
  if (body.length === 0) return none;

  const fitted: Fitted[] = [];
  const columns = groupByGaps(body, (k) => [extents.get(k.id)!.minX, extents.get(k.id)!.maxX], 3 * h);
  for (const column of columns) {
    const theta = deskew(column, h / 3, around(theta0, 5 * DEG, 0.5 * DEG), 0.5 * DEG);
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const local = new Map(column.map((k) => [k.id, k.samples.map((p) => toFrame(p, c, s))]));
    const span = (k: Ink): [number, number] => {
      const q = local.get(k.id)!;
      return [Math.min(...q.map((p) => p.x)), Math.max(...q.map((p) => p.x))];
    };

    const bands = bandsOf(
      column.flatMap((k) => local.get(k.id)!.map((p) => p.y)),
      column.flatMap((k) => k.weights),
      h,
    );
    // A stroke goes to the band of its median y′, so a tall b, l or g still
    // lands in its own line.
    const byBand = bands.map(() => [] as Ink[]);
    for (const k of column) {
      const my = median(local.get(k.id)!.map((p) => p.y));
      const b = bands.findIndex(([lo, hi]) => my >= lo && my < hi);
      if (b !== -1) byBand[b].push(k);
    }

    for (const members of byBand)
      for (const line of groupByGaps(members, span, 4 * h)) {
        const f = fitLine(line, span, theta, h);
        if (f) fitted.push(f);
      }
  }

  // Dots, accents and short straight strokes join the word they belong to;
  // underlines and highlights ride their line.
  for (const k of all) {
    const role = k.highlighter ? "rider" : roles.get(k.id);
    if (role === "body") continue;
    const e = k.highlighter ? extentIn(k, theta0) : extents.get(k.id)!;
    const small = Math.max(e.maxX - e.minX, e.maxY - e.minY) <= 3 * h;
    if (role === "satellite" || (role === "long" && small && k.straightness >= 0.95)) attachToWord(k, fitted, h);
    else if (role === "rider" || (role === "long" && e.maxY - e.minY <= 0.8 * h)) attachAsRider(k, fitted, h);
  }

  return {
    // Without a line, `h` was measured from whatever was selected (a table's
    // edges give about 60), which would mislead a size guard that uses it.
    xHeight: fitted.length > 0 ? h : 0,
    lines: fitted.map((f) => {
      const midX = (f.minX + f.maxX) / 2;
      const midY = f.slope * midX + f.intercept;
      const c = Math.cos(f.theta);
      const s = Math.sin(f.theta);
      return {
        angle: f.angle,
        target: f.target,
        pivot: { x: centre.x + midX * c - midY * s, y: centre.y + midX * s + midY * c },
        words: f.words,
        wordOffsets: f.wordOffsets,
        riders: f.riders,
        weight: f.weight,
      };
    }),
  };
}

/** Fits one line candidate; null when it is not writing (the gate) or too steep. */
function fitLine(
  line: readonly Ink[],
  span: (k: Ink) => [number, number],
  theta: number,
  h: number,
): Fitted | null {
  // Baseline samples at the valleys of each stroke's lower contour: an o's
  // bottom, a stick's foot, each cusp of a cursive word. (Fixed bins along
  // x′ beat against the letters' widths and tilted cursive words by ~1°.)
  const xs: number[] = [];
  const ys: number[] = [];
  const owner: number[] = [];
  const c = Math.cos(theta);
  const sn = Math.sin(theta);
  line.forEach((k, ki) => {
    const q = k.fine.map((p) => toFrame(p, c, sn));
    for (const v of valleys(q, h / 4)) {
      // The 85th percentile of the ink near the valley, not its lowest
      // point, so one stray point or the hand's tremor never decides it.
      const near = q.filter((p) => Math.abs(p.x - v.x) <= h / 4 && p.y >= v.y - h / 2).map((p) => p.y);
      xs.push(v.x);
      ys.push(percentile(near, 0.85));
      owner.push(ki);
    }
  });
  const lineMin = Math.min(...line.map((k) => span(k)[0]));
  const lineMax = Math.max(...line.map((k) => span(k)[1]));
  const enough = line.length >= 2 || xs.length >= 8;
  if (xs.length < 6 || lineMax - lineMin < 4 * h || !enough) return null;

  let fit = theilSen(xs, ys);
  if (!fit) return null;
  const residual = (i: number, f: { slope: number; intercept: number }) => ys[i] - (f.slope * xs[i] + f.intercept);
  // Descenders and ticks are outliers: refit on the rest.
  const inliers = xs.map((_, i) => i).filter((i) => Math.abs(residual(i, fit!)) <= 0.35 * h);
  const refit = theilSen(inliers.map((i) => xs[i]), inliers.map((i) => ys[i]));
  if (refit) fit = refit;
  const final = fit;
  const isInlier = xs.map((_, i) => Math.abs(residual(i, final)) <= 0.35 * h);

  // Lines are undirected: keep the angle within 45° of its axis, 0 or π/2.
  let angle = theta + Math.atan(final.slope);
  angle = ((((angle + Math.PI / 4) % Math.PI) + Math.PI) % Math.PI) - Math.PI / 4;
  const target = nearestAxis(angle).axis;
  if (Math.abs(angle - target) > 20 * DEG) return null;
  const sign = Math.cos(target - theta) >= 0 ? 1 : -1;
  // A residual is measured along y′; across the fitted line it is shorter.
  const across = Math.cos(Math.atan(final.slope)) * sign;

  // Words split at gaps wider than a letter gap.
  const spans = line.map(span);
  const gaps = gapsOf(spans);
  const wordGap = Math.max(0.45 * h, 2 * (gaps.length > 0 ? median(gaps) : 0));
  const words = groupByGaps(
    line.map((k, i) => ({ k, i })),
    ({ i }) => spans[i],
    wordGap,
  );
  const wordOf = new Map<number, number>();
  words.forEach((w, wi) => w.forEach(({ i }) => wordOf.set(i, wi)));
  const wordOffsets = words.map((_, wi) => {
    const r = xs.map((_, i) => i).filter((i) => isInlier[i] && wordOf.get(owner[i]) === wi).map((i) => residual(i, final) * across);
    return r.length > 0 ? median(r) : 0;
  });

  return {
    theta,
    slope: final.slope,
    intercept: final.intercept,
    minX: lineMin,
    maxX: lineMax,
    angle,
    target,
    words: words.map((w) => w.map(({ k }) => k.id)),
    wordSpans: words.map((w) => [Math.min(...w.map(({ i }) => spans[i][0])), Math.max(...w.map(({ i }) => spans[i][1]))]),
    wordOffsets,
    riders: [],
    weight: line.length,
  };
}

/** `k`'s centre in line `f`'s frame, and the baseline under it. */
function inLine(k: Ink, f: Fitted): { x: number; y: number; lo: number; hi: number; base: number } {
  const c = Math.cos(f.theta);
  const s = Math.sin(f.theta);
  const q = k.samples.map((p) => toFrame(p, c, s));
  const lo = Math.min(...q.map((p) => p.x));
  const hi = Math.max(...q.map((p) => p.x));
  const x = (lo + hi) / 2;
  const y = (Math.min(...q.map((p) => p.y)) + Math.max(...q.map((p) => p.y))) / 2;
  return { x, y, lo, hi, base: f.slope * x + f.intercept };
}

/** Puts a dot, accent or short straight stroke in the word of the nearest line it sits on. */
function attachToWord(k: Ink, lines: Fitted[], h: number) {
  let best: { f: Fitted; x: number; d: number } | undefined;
  for (const f of lines) {
    const p = inLine(k, f);
    // From an accent over an ascender down to a comma under the line.
    if (p.y < p.base - 2.5 * h || p.y > p.base + 1.5 * h) continue;
    if (p.x < f.minX - h || p.x > f.maxX + h) continue;
    const d = Math.abs(p.y - (p.base - h / 2));
    if (!best || d < best.d) best = { f, x: p.x, d };
  }
  if (!best) return;
  const { f, x } = best;
  let word = 0;
  let gap = Infinity;
  f.wordSpans.forEach(([lo, hi], i) => {
    const g = x < lo ? lo - x : x > hi ? x - hi : 0;
    if (g < gap) [word, gap] = [i, g];
  });
  f.words[word].push(k.id);
}

/** Lets an underline, strike-through or highlight turn with the line it marks. */
function attachAsRider(k: Ink, lines: Fitted[], h: number) {
  let best: { f: Fitted; d: number } | undefined;
  for (const f of lines) {
    const p = inLine(k, f);
    if (p.y < p.base - 2.2 * h || p.y > p.base + 1.2 * h) continue;
    const overlap = Math.min(p.hi, f.maxX) - Math.max(p.lo, f.minX);
    if (overlap < 0.5 * Math.max(p.hi - p.lo, 1e-9)) continue;
    const d = Math.abs(p.y - (p.base - h / 2));
    if (!best || d < best.d) best = { f, d };
  }
  best?.f.riders.push(k.id);
}

/**
 * The rigid transform of every stroke the plan moves, at `strength` (0..1):
 * each line turns about its pivot towards its axis, and with `snap` each
 * word also moves across the line on to the fitted baseline. Words move
 * whole, so letters never change shape and dots stay on their i; riders
 * turn with their line but never shift. Strokes not in the map stay, and
 * at strength 0 the map is empty.
 */
export function writingTransforms(plan: WritingPlan, strength: number, snap: boolean): Map<string, Similarity> {
  const out = new Map<string, Similarity>();
  for (const line of plan.lines) {
    const angle = strength * (line.target - line.angle);
    // Across the line as it lies after the turn (the axis's normal at full strength).
    const after = line.angle + angle;
    const normal = { x: -Math.sin(after), y: Math.cos(after) };
    const put = (id: string, shift: number) => {
      if (Math.abs(angle) < 1e-12 && Math.abs(shift) < 1e-12) return;
      const to = { x: line.pivot.x + shift * normal.x, y: line.pivot.y + shift * normal.y };
      out.set(id, { from: line.pivot, to, scale: 1, angle });
    };
    line.words.forEach((ids, w) => {
      const shift = snap ? -strength * line.wordOffsets[w] : 0;
      for (const id of ids) put(id, shift);
    });
    for (const id of line.riders) put(id, 0);
  }
  return out;
}
