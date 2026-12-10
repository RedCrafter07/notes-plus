import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { isRevealTap, REVEAL_TAP_MOVE, toggleRevealAt } from "#lib/study/reveal.ts";
import type { Point2D } from "#lib/util/canvasBounds.ts";
import { plainPage } from "../plain.svelte";
import type { ToolHandler, ToolHandlers } from "./types";

/*
 * Study mode: nothing draws and nothing in the note changes. A tap reveals or
 * covers the tape under it, and a drag pans the view. The tap is decided on
 * lift, so a drag never reveals a tape.
 */

interface Press {
  /** Where the press landed, in page coordinates: where a tap hits. */
  page: Point2D;
  /** Where it landed, and where it was last seen, in screen px (for panning). */
  downX: number;
  downY: number;
  lastX: number;
  lastY: number;
  /** The furthest it has strayed from where it landed, in screen px. */
  travel: number;
}

let press: Press | undefined;

const down: ToolHandler = (p, e) => {
  if (e.button !== 0) return;
  press = {
    page: { x: p.x, y: p.y },
    downX: e.clientX,
    downY: e.clientY,
    lastX: e.clientX,
    lastY: e.clientY,
    travel: 0,
  };
};

const move: ToolHandler = (_p, e) => {
  if (!press) return;
  canvasManager.panBy(e.clientX - press.lastX, e.clientY - press.lastY);
  press.lastX = e.clientX;
  press.lastY = e.clientY;
  press.travel = Math.max(press.travel, Math.hypot(e.clientX - press.downX, e.clientY - press.downY));
};

const up: ToolHandler = () => {
  const tap = press;
  cancel();
  if (tap && isRevealTap(tap.travel)) {
    toggleRevealAt(
      tabManager.tab,
      plainPage(contentManager.page),
      tap.page,
      REVEAL_TAP_MOVE / contentManager.zoom,
    );
  }
};

const cancel = () => {
  press = undefined;
};

export const study: ToolHandlers = { down, move, up, cancel };
