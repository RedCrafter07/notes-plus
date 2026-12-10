/**
 * Whether a press on a selection was a tap (deselect, or no move) rather than
 * a move. Both distances are screen px. A nudge under 2 px is never a move;
 * up to 8 px counts as a tap only when it was quick, so a slow small drag of
 * a thin stroke still moves the selection.
 */
export function isSelectionTap(movedPx: number, heldMs: number): boolean {
  return movedPx < 2 || (movedPx < 8 && heldMs < 200);
}
