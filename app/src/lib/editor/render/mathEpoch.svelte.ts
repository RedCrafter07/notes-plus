/*
 * Counts the formulas that arrived from the worker. A `$derived` or `$effect`
 * that drew a pending formula reads it, so it runs again when the shape is
 * there (render/math.ts reads it only on a miss, so a ready shape costs nothing).
 */

let epoch = $state(0);

export function bumpMathEpoch(): void {
  epoch++;
}

export function mathEpoch(): number {
  return epoch;
}
