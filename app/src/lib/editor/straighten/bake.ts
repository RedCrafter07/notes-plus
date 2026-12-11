import type { Block } from "#lib/tauri/bindings.ts";
import { newId, type StrokeBlock } from "../blocks";
import { centerLine, simplifyLine } from "../svg";

/*
 * Raw ink is drawn through `denoise`, which measures the input grid
 * (`gridStep`, the smallest coordinate step) to know how much staircase to
 * smooth away. Rotating raw points by a few degrees breaks that grid: the
 * smallest step becomes tiny, the smoothing almost stops and the pixel
 * staircase comes back. So before raw ink is rotated it is stored as the
 * centre line it is drawn with, which looks the same and draws as it is.
 */

/**
 * A raw stroke as the centre line it is drawn with (`smoothed: true`, a new
 * id), thinned as the eraser thins its pieces. A smoothed stroke is returned
 * as it is. The fill stays: the stroke is still whole.
 */
export function bakeStroke(s: StrokeBlock): StrokeBlock {
  if (s.smoothed) return s;
  const points = simplifyLine(centerLine(s.points, s.thickness), s.thickness, s.thinning ?? 0);
  return { ...s, id: newId(), points, smoothed: true };
}

/** `b` ready to be turned by `angle` (radians): raw ink baked, anything else as it is. */
export function bakeForRotation(b: Block, angle: number): Block {
  return b.type === "Stroke" && Math.abs(angle) > 1e-6 ? bakeStroke(b) : b;
}
