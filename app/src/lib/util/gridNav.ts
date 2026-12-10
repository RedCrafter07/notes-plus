/*
 * Keyboard movement between the cells of a grid or a list. The pure parts
 * are tested (`gridNav.test.ts`); `gridArrowKey` only reads the DOM.
 */

export interface Cell {
  /** Centre of the cell on screen. */
  x: number;
  y: number;
}

/** Cells whose centres differ by less than this count as one row. */
const ROW_EPSILON = 4;

/**
 * The cell an arrow key moves to. Left and Right step through the cells in
 * order; Up and Down go to the row above or below, picking the cell whose x
 * is nearest the current one. Returns `index` when nothing lies that way, so
 * the caller can always focus the result.
 */
export function gridTarget(cells: Cell[], index: number, key: string): number {
  const last = cells.length - 1;
  if (index < 0 || index > last) return index;
  if (key === "ArrowLeft") return Math.max(0, index - 1);
  if (key === "ArrowRight") return Math.min(last, index + 1);
  if (key !== "ArrowUp" && key !== "ArrowDown") return index;

  const dir = key === "ArrowUp" ? -1 : 1;
  const cur = cells[index];
  // The nearest row in that direction ...
  let rowStep = Infinity;
  for (const c of cells) {
    const step = (c.y - cur.y) * dir;
    if (step > ROW_EPSILON && step < rowStep) rowStep = step;
  }
  if (rowStep === Infinity) return index;

  // ... and within it the cell closest in x (the first one wins a tie).
  let best = index;
  let bestDx = Infinity;
  cells.forEach((c, i) => {
    const step = (c.y - cur.y) * dir;
    if (Math.abs(step - rowStep) > ROW_EPSILON) return;
    const dx = Math.abs(c.x - cur.x);
    if (dx < bestDx) {
      best = i;
      bestDx = dx;
    }
  });
  return best;
}

/** Up and Down move through a list of `count` items, stopping at either end. */
export function listTarget(count: number, index: number, key: string): number {
  if (index < 0 || index >= count) return index;
  if (key === "ArrowUp") return Math.max(0, index - 1);
  if (key === "ArrowDown") return Math.min(count - 1, index + 1);
  return index;
}

/**
 * Arrow keys inside a grid whose focusable cells carry `data-cell`: moves
 * focus to the cell the key points at. Attach it to the grid element.
 */
export function gridArrowKey(e: KeyboardEvent) {
  if (!e.key.startsWith("Arrow")) return;
  const cells = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[data-cell]")];
  const i = cells.indexOf(e.target as HTMLElement);
  if (i < 0) return;
  e.preventDefault();
  const centres = cells.map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  cells[gridTarget(centres, i, e.key)]?.focus();
}
