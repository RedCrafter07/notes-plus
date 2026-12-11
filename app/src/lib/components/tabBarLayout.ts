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

/** The narrowest the tab strip may get before a bar action moves into More actions. */
export const MIN_TAB_AREA = 320;

/**
 * Width of the bar's fixed parts, which the tab strip never gets: the padding,
 * Home, Quick open, the drag strip and the window controls, with their gaps.
 * These are constants, not measured: a measurement would depend on which
 * actions are inline, and the plan depends on it. The numbers follow the
 * classes in Tabs.svelte and WindowControls.svelte (`sm:` is 640 px).
 */
export function barChromeWidth({ compact, merged }: { compact: boolean; merged: boolean }): number {
  if (compact) return merged ? 244 : 96;
  return merged ? 328 : 116;
}

export interface BarAction {
  id: string;
  /** False when it does not apply now (no active tab, no capability). Such an action is in neither list. */
  available: boolean;
  /** Stays inline while true: Present while presenting, Collaborate while a session is live. */
  pinned: boolean;
  /**
   * `inline`: always a bar button. `menu`: always in More actions. `auto`: a
   * bar button while there is room, otherwise in More actions.
   */
  always: "inline" | "menu" | "auto";
}

export interface BarPlan {
  inline: string[];
  menu: string[];
}

/**
 * Which actions are bar buttons and which are in More actions. A bar button
 * takes a slot (its width plus the gap after it), and More actions takes one
 * more slot while it has any item. `auto` actions leave in the order given,
 * until the tab strip has MIN_TAB_AREA px or none is left. Pinned ones never
 * leave, even if they keep the strip below the minimum.
 */
export function planBar(width: number, bar: { compact: boolean; fixed: number }, actions: BarAction[]): BarPlan {
  const slot = bar.compact ? 40 : 48;
  const available = actions.filter((a) => a.available);
  const inline = new Set(available.filter((a) => a.always !== "menu").map((a) => a.id));
  const menu = new Set(available.filter((a) => a.always === "menu").map((a) => a.id));
  const tabArea = () => width - bar.fixed - (inline.size + (menu.size > 0 ? 1 : 0)) * slot;

  for (const action of available) {
    if (tabArea() >= MIN_TAB_AREA) break;
    if (action.always !== "auto" || action.pinned) continue;
    inline.delete(action.id);
    menu.add(action.id);
  }
  return { inline: [...inline], menu: [...menu] };
}
