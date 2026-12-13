/*
 * Placing a popover of the selection menu where it does not hide the
 * selection (screen pixels). A popover that previews its change (Straighten)
 * must leave the ink in sight while its slider is held.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Whether `a` and `b` share any area (touching edges do not count). */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * A spot for a popover of `size` beside `box`, `clear` away from it (room
 * for the handles): to its right, else to its left. Level with the box's
 * top, below `avoid` (the menu bar) where it would cover it, and inside the
 * view (`gap` from its edges, above `floor`). Null when neither side has
 * room.
 */
export function besideBox(
  box: Rect,
  size: { w: number; h: number },
  view: { width: number; floor: number },
  gap: number,
  clear: number,
  avoid?: Rect,
): { x: number; y: number } | null {
  const right = box.x + box.w + clear;
  const left = box.x - clear - size.w;
  const x = right + size.w <= view.width - gap ? right : left >= gap ? left : null;
  if (x === null) return null;
  const fit = (y: number) => Math.max(gap, Math.min(y, view.floor - size.h));
  let y = fit(box.y);
  if (avoid && overlaps({ x, y, w: size.w, h: size.h }, avoid)) y = fit(avoid.y + avoid.h + gap);
  return { x, y };
}
