/*
 * The formula editor's decisions as pure functions: what a commit writes,
 * how a block's box follows its typeset shape, and where a tap lands on a
 * formula. state/mathEditor.svelte.ts applies them; the tests check them
 * without a note, a worker or the DOM.
 */
import type { Block, MathBlock } from "#lib/tauri/bindings.ts";
import { newId } from "../blocks";
import { inlinePopoverPlacement, type PopoverBox, type PopoverViewport } from "./inlineMath";
import type { MathShape } from "./mathShape";
import type { MathState } from "../render/math";

/** What the editor holds for one formula, in the fields a Math block stores. */
export interface MathEdit {
  latex: string;
  inline: boolean;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  rotation?: number;
}

/** What a commit does: nothing, drop the original, wait for the shape, keep the editor open, or store the block. */
export type MathCommit =
  | { kind: "none" }
  | { kind: "delete" }
  | { kind: "wait" }
  | { kind: "keepOpen"; error: string }
  | { kind: "write"; width: number; height: number };

export interface MathBox {
  width: number;
  height: number;
}

/**
 * The box a formula is stored with: its ink extents at `fontSize`. The same
 * box makes `mathPlacement` fit at exactly one, so the ink is drawn at the
 * size it was typeset.
 */
export function mathBlockSize(shape: MathShape, fontSize: number): MathBox {
  const { x0, y0, x1, y1 } = shape.bounds;
  const em = fontSize / 1000;
  return { width: (x1 - x0) * em, height: (y1 - y0) * em };
}

/**
 * Where a block formula's popover sits, in window pixels (the popover is `fixed`).
 * `pos` is the formula's top left in canvas pixels, `origin` the canvas's top
 * left in the window, `heightPx` the formula's height on screen. The popover goes
 * 12 px under the formula and is clamped to the visible window like the inline one.
 */
export function blockPopoverPlacement(
  pos: { x: number; y: number },
  origin: { left: number; top: number },
  heightPx: number,
  viewport: PopoverViewport,
  popWidth: number,
  minHeight: number,
): PopoverBox {
  const anchor = { left: origin.left + pos.x, bottom: origin.top + pos.y + heightPx };
  return inlinePopoverPlacement(anchor, viewport, popWidth, minHeight, 12);
}

/**
 * A box for a formula that did not typeset, when a leaving route still has to
 * store it: its source in monospace, about 0.6 em a character (capped), so
 * `drawMathError` shows it whole.
 */
export function failedMathSize(source: string, fontSize: number): MathBox {
  const columns = Math.min(source.length, 40);
  return { width: (columns * 0.6 + 0.6) * fontSize, height: fontSize * 1.4 };
}

/**
 * The commit for an edit. `stateOf` is only called when the source has to be
 * typeset, so an unchanged edit never waits on the engine. `leaving` is set
 * by a route that must not keep the editor open (tab, page, save, quit): a
 * source that fails is then stored, not kept, so nothing typed is lost.
 */
export function decideMathCommit(
  edit: MathEdit,
  original: MathBlock | undefined,
  stateOf: () => MathState,
  leaving: boolean,
): MathCommit {
  const source = edit.latex.trim();
  if (source === "") return original ? { kind: "delete" } : { kind: "none" };
  if (original && sameAsStored(edit, source, original)) return { kind: "none" };

  const state = stateOf();
  if (state.status === "pending") return { kind: "wait" };
  if (state.status === "ready") return { kind: "write", ...mathBlockSize(state.shape, edit.fontSize) };

  if (!leaving) return { kind: "keepOpen", error: state.error };
  if (original) return { kind: "write", width: original.width, height: original.height };
  return { kind: "write", ...failedMathSize(source, edit.fontSize) };
}

function sameAsStored(edit: MathEdit, source: string, original: MathBlock): boolean {
  return (
    original.latex === source &&
    !!original.inline === edit.inline &&
    original.font_size === edit.fontSize &&
    original.color === edit.color &&
    (original.rotation ?? undefined) === edit.rotation &&
    original.x === edit.x &&
    original.y === edit.y
  );
}

/**
 * The Math block an edit stores: a new id (blocks never change in place), the
 * original's place, colour and rotation, and the display style absent unless
 * inline. `latex` is the trimmed source.
 */
export function mathBlockFromEdit(
  edit: MathEdit,
  latex: string,
  box: MathBox,
): Extract<Block, { type: "Math" }> {
  return {
    type: "Math",
    id: newId(),
    x: edit.x,
    y: edit.y,
    width: box.width,
    height: box.height,
    latex,
    font_size: edit.fontSize,
    color: edit.color,
    ...(edit.rotation ? { rotation: edit.rotation } : {}),
    ...(edit.inline ? { inline: true } : {}),
  };
}

/** Whether `p` lies on a formula's box, turned as the block is (clockwise about its centre). */
export function mathBlockAt(b: MathBlock, p: { x: number; y: number }): boolean {
  let px = p.x;
  let py = p.y;
  if (b.rotation) {
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    const c = Math.cos(-b.rotation);
    const s = Math.sin(-b.rotation);
    const dx = p.x - cx;
    const dy = p.y - cy;
    px = cx + dx * c - dy * s;
    py = cy + dx * s + dy * c;
  }
  return px >= b.x && px <= b.x + b.width && py >= b.y && py <= b.y + b.height;
}
