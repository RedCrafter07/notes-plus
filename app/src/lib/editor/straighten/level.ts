import type { Block } from "#lib/tauri/bindings.ts";
import { blockBounds, normalizeRotation, transformBlock, type Similarity, type StrokeBlock } from "../blocks";
import { centerLine, simplifyLine } from "../svg";
import { bakeForRotation } from "./bake";
import { nearestAxis } from "./robust";

/*
 * Level: one tap turns the whole selection so its main direction lines up
 * with the nearest page axis (never 45°: writing that runs sideways ends up
 * vertical, not flat). The direction comes from the first of: a single block
 * with its own frame, lines of writing, the edges of the ink, the frames of
 * several blocks.
 */

export type LevelBasis = "block" | "writing" | "edges" | "blocks";

/** The lines of writing Level reads (see `writing.ts`): direction, axis, how much ink. */
export interface LevelWriting {
  lines: readonly { angle: number; target: number; weight: number }[];
}

/** Below this turn the selection counts as level (the menu says "Already level"). */
export const LEVEL_MIN_TURN = (0.05 * Math.PI) / 180;

const DEG = Math.PI / 180;
const QUARTER = Math.PI / 2;

/** `angle` folded into [−45°, 45°): its direction modulo 90°. */
function fold(angle: number): number {
  const a = (((angle + QUARTER / 2) % QUARTER) + QUARTER) % QUARTER;
  return a - QUARTER / 2;
}

/** The value below which half the weight lies (weights > 0). */
function weightedMedian(values: readonly number[], weights: readonly number[]): number {
  const order = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
  const total = weights.reduce((s, w) => s + w, 0);
  let acc = 0;
  for (const i of order) {
    acc += weights[i];
    if (acc >= total / 2) return values[i];
  }
  return NaN;
}

const hasFrame = (b: Block) => b.type !== "Stroke";

/**
 * The main direction of ink with no writing in it (a tilted table, a graph,
 * a lone line), folded into [−45°, 45°): each stroke is simplified into
 * segments, and their angles, weighted by length, vote in 1° bins. Null when
 * no direction holds 35 % of the ink (a circle, a scribble, dots).
 */
export function edgeDirection(strokes: readonly StrokeBlock[]): number | null {
  const bins = new Float64Array(90);
  const folded: number[] = [];
  const lengths: number[] = [];
  for (const s of strokes) {
    const b = blockBounds(s);
    if (!b || s.points.length < 2) continue;
    // The drawn centre line: raw points' pixel steps would vote for the axes.
    const line = s.smoothed ? s.points : centerLine(s.points, s.thickness);
    const tol = Math.max(0.05, 0.02 * Math.max(b.width, b.height));
    const pts = simplifyLine(line, s.thickness, 0, tol);
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      const f = fold(Math.atan2(dy, dx));
      folded.push(f);
      lengths.push(len);
      bins[Math.min(89, Math.floor(f / DEG + 45))] += len;
    }
  }
  const total = lengths.reduce((s, l) => s + l, 0);
  if (total <= 1e-9) return null;

  // The peak of the histogram smoothed over ±2° (90° wraps round to 0°).
  let peak = 0;
  let peakWeight = -1;
  for (let i = 0; i < 90; i++) {
    let w = 0;
    for (let d = -2; d <= 2; d++) w += bins[(i + d + 90) % 90];
    if (w > peakWeight) [peak, peakWeight] = [i, w];
  }
  const centre = (peak + 0.5 - 45) * DEG;

  // The weighted mean within ±5° of it.
  let sum = 0;
  let weight = 0;
  for (let i = 0; i < folded.length; i++) {
    const d = fold(folded[i] - centre);
    if (Math.abs(d) <= 5 * DEG) {
      sum += d * lengths[i];
      weight += lengths[i];
    }
  }
  if (weight < 0.35 * total) return null;
  return fold(centre + sum / weight);
}

/** Area of a framed block, for weighting. */
function area(b: Block): number {
  const r = blockBounds(b);
  return r ? r.width * r.height : 0;
}

/** Several framed blocks: their shared tilt if they agree within 2°, else the largest one's. */
function framesDirection(blocks: readonly Block[]): number | null {
  if (blocks.length === 0) return null;
  const rot = (b: Block) => (b.type === "Stroke" ? 0 : (b.rotation ?? 0));
  const ref = fold(rot(blocks[0]));
  // Measured from the first, so tilts either side of ±45° still agree.
  const offsets = blocks.map((b) => fold(rot(b) - ref));
  const spread = Math.max(...offsets) - Math.min(...offsets);
  if (spread <= 2 * DEG) {
    let sum = 0;
    let weight = 0;
    blocks.forEach((b, i) => {
      const w = Math.max(area(b), 1e-9);
      sum += offsets[i] * w;
      weight += w;
    });
    return fold(ref + sum / weight);
  }
  let largest = blocks[0];
  for (const b of blocks) if (area(b) > area(largest)) largest = b;
  return fold(rot(largest));
}

/**
 * The turn (radians, about the selection centre) that levels `blocks`,
 * snapped to the nearest axis, and what it was measured from. Null when
 * nothing gives a clear direction (a lone circle, a scribble, dots).
 */
export function levelTurn(
  blocks: readonly Block[],
  writing: LevelWriting | null,
): { turn: number; basis: LevelBasis } | null {
  if (blocks.length === 1 && hasFrame(blocks[0])) {
    const b = blocks[0];
    return { turn: nearestAxis(b.rotation ?? 0).turn, basis: "block" };
  }
  if (writing && writing.lines.length > 0) {
    const tilt = weightedMedian(
      writing.lines.map((l) => l.angle - l.target),
      writing.lines.map((l) => Math.max(l.weight, 1e-9)),
    );
    return { turn: -tilt, basis: "writing" };
  }
  const strokes = blocks.filter((b): b is StrokeBlock => b.type === "Stroke");
  const edges = strokes.length > 0 ? edgeDirection(strokes) : null;
  if (edges !== null) return { turn: nearestAxis(edges).turn, basis: "edges" };
  const frames = framesDirection(blocks.filter(hasFrame));
  if (frames !== null) return { turn: nearestAxis(frames).turn, basis: "blocks" };
  return null;
}

/**
 * `b` turned by `sim` for Level: raw ink is baked first (`bake.ts`), widths
 * stay, and a frame that lands within 1e-6 of an axis is stored exactly on
 * it (π/2, not π/2 + 1e-16). Always a new id.
 */
export function levelBlock(b: Block, sim: Similarity): Block {
  const out = transformBlock(bakeForRotation(b, sim.angle), sim, { keepWidths: true });
  if (out.type === "Stroke" || out.rotation === undefined || out.rotation === null) return out;
  const { axis, turn } = nearestAxis(out.rotation);
  if (Math.abs(turn) > 1e-6) return out;
  const rotation = normalizeRotation(axis);
  // `normalizeRotation` does modulo arithmetic, which can move π/2 by an ulp.
  const exact = rotation === undefined ? undefined : nearestAxis(rotation).axis;
  const snapped = { ...out };
  if (exact === undefined) delete snapped.rotation;
  else snapped.rotation = exact <= -Math.PI ? Math.PI : exact;
  return snapped;
}
