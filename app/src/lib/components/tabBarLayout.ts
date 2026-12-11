/**
 * Pure layout rules for the tab bar (`Tabs.svelte`), kept apart so they can be
 * tested without a browser.
 */

/**
 * The scroll offset that brings a tab into view in a horizontal strip. Only the
 * strip scrolls: scrollIntoView would also move the title bar's ancestors.
 * `left` is the tab's offset in the strip's scroll space, so it does not change
 * with scrolling.
 */
export function revealOffset(left: number, width: number, scrollLeft: number, clientWidth: number): number {
  // Wider than the strip: show its left edge, which holds the title's start.
  if (width >= clientWidth) return left;
  if (left < scrollLeft) return left;
  if (left + width > scrollLeft + clientWidth) return left + width - clientWidth;
  return scrollLeft;
}
