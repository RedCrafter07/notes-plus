import { tapeAt, tapeCardIds } from "#lib/editor/tape.ts";
import type { Page } from "#lib/tauri/bindings.ts";
import type { Point2D } from "#lib/util/canvasBounds.ts";
import { tapeView } from "./tapeView.svelte.ts";

/*
 * Revealing tape by tapping it (study mode, and a quick tap in any tool).
 * These take the tab and the pages as arguments, so they test without the
 * editor's state. The callers pass the current tab and plain page copies.
 */

/** A tap moves no further than this many screen px; more is a drag. */
export const REVEAL_TAP_MOVE = 12;
/** A finger's tap lifts within this many ms; a pen or mouse press has no time limit. */
export const REVEAL_TAP_MS = 300;

/**
 * Whether a press is a tap: it moved at most `REVEAL_TAP_MOVE` screen px and,
 * for a finger, lasted under `REVEAL_TAP_MS` (pass `durationMs` only for a finger).
 */
export function isRevealTap(travel: number, durationMs?: number): boolean {
  if (travel > REVEAL_TAP_MOVE) return false;
  return durationMs === undefined || durationMs < REVEAL_TAP_MS;
}

/**
 * Toggles the reveal of the tape on top at `p`, within `tolerance` content
 * units. Returns whether there was a tape to toggle. Tapes on hidden layers
 * are not hit, as they are not drawn.
 */
export function toggleRevealAt(
  tab: object | undefined,
  page: Pick<Page, "layers">,
  p: Point2D,
  tolerance: number,
): boolean {
  const hit = tapeAt(page, p, tolerance);
  if (!tab || !hit) return false;
  tapeView.toggle(tab, hit.card_id);
  return true;
}

/** Reveals every tape in `pages`, the notebook's pages with hidden layers included. */
export function revealAllTape(tab: object | undefined, pages: readonly Pick<Page, "layers">[]) {
  if (tab) tapeView.revealAll(tab, tapeCardIds(pages));
}

/** Covers every tape of the tab again. */
export function hideAllTape(tab: object | undefined) {
  if (tab) tapeView.hideAll(tab);
}
