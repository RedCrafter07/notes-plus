import type { ContentBounds, Point2D } from "#lib/util/canvasBounds.ts";
import { badgeAnchor } from "./links";

/*
 * The geometry and the choices behind the link buttons (LinkBadges.svelte),
 * kept pure so they can be tested. A button keeps a constant size on screen
 * at any zoom; only where it sits follows the page.
 */

/** Hit area of a link button, in screen pixels. */
export const BADGE_SIZE = 36;

/** After a canvas gesture, the buttons stay inert this long (as PageRail's cooldown). */
export const INK_COOLDOWN_MS = 1200;

/** A box in screen pixels: the viewport's coordinates. */
export interface ScreenBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Maps a content point to a screen point (`canvasManager.translateToAbsolute`). */
export type ToScreen = (p: Point2D) => Point2D;

/**
 * The button for a group: its bottom-right corner sits at the group's
 * top-left badge anchor (`badgeAnchor`, which is in content units, so the
 * gap to the ink grows with the zoom).
 */
export function badgeBox(bounds: ContentBounds, toScreen: ToScreen, size = BADGE_SIZE): ScreenBox {
  const corner = toScreen(badgeAnchor(bounds));
  return { left: corner.x - size, top: corner.y - size, width: size, height: size };
}

/** The dashed outline of a group: its bounds on screen. */
export function outlineBox(bounds: ContentBounds, toScreen: ToScreen): ScreenBox {
  const a = toScreen(bounds.min);
  const b = toScreen(bounds.max);
  return { left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y };
}

/** Whether a box is at least partly in a viewport of `width` × `height`. Off-screen buttons are not mounted. */
export function onView(box: ScreenBox, width: number, height: number): boolean {
  return box.left < width && box.top < height && box.left + box.width > 0 && box.top + box.height > 0;
}

/**
 * "hidden": no buttons (a text or formula editor is open). "inert": drawn
 * faded and taking no input, during a canvas gesture and its cooldown.
 * "active": they follow links.
 */
export type BadgeMode = "hidden" | "inert" | "active";

export function badgeMode(s: { editing: boolean; gesture: boolean; cooling: boolean }): BadgeMode {
  if (s.editing) return "hidden";
  return s.gesture || s.cooling ? "inert" : "active";
}

/**
 * What a button's menu offers. "open" is always there; the rest need an
 * editable tab and a group with ink on an unlocked layer (`editable`).
 */
export type BadgeAction = "open" | "change" | "select" | "remove";

export function badgeMenu(viewOnly: boolean, editable: boolean): BadgeAction[] {
  return viewOnly || !editable ? ["open"] : ["open", "change", "select", "remove"];
}

/**
 * The Links panel's ⋯ menu for a row. A tap on the row already follows the
 * link, so "open" is left out; a view-only tab has nothing to change, so no
 * menu at all. A group with only locked ink offers just "open".
 */
export function panelMenu(viewOnly: boolean, editable: boolean): BadgeAction[] {
  if (viewOnly) return [];
  return editable ? ["select", "change", "remove"] : ["open"];
}
