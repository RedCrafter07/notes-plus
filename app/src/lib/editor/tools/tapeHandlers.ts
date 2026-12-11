import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { REVEAL_TAP_MOVE } from "#lib/study/reveal.ts";
import { tapeView } from "#lib/study/tapeView.svelte.ts";
import type { Point2D } from "#lib/util/canvasBounds.ts";
import { plainPage } from "../plain.svelte";
import { tapeGesture } from "../tape";
import type { ToolHandler, ToolHandlers } from "./types";

/*
 * The tape tool (see tape.ts): drag a strip or a box to cover part of the
 * page, or tap a tape to reveal it. The drag is a preview in the tape overlay
 * until the pointer lifts; only the lift changes the note, so the gesture is
 * one undo step (canvasController's history.begin/commit).
 */

/** Where the press landed, while a gesture is in progress. */
let press: Point2D | undefined;

/*
 * A drag no further than REVEAL_TAP_MOVE screen px is a tap (the same rule as
 * study mode and a finger's tap), and a tap hits a tape that close to it. Both
 * are content units at this zoom.
 */
const tapDistance = () => REVEAL_TAP_MOVE / contentManager.zoom;

const down: ToolHandler = (p, e) => {
  if (e.button !== 0 && !canvasManager.heldTool) return;
  press = { x: p.x, y: p.y };
  canvasManager.tapeDraft = { from: press, to: press };
};

const move: ToolHandler = (p) => {
  if (press) canvasManager.tapeDraft = { from: press, to: { x: p.x, y: p.y } };
};

const up: ToolHandler = (p) => {
  const from = press;
  cancel();
  if (!from) return;

  const gesture = tapeGesture(
    plainPage(contentManager.page),
    from,
    { x: p.x, y: p.y },
    { shape: canvasManager.tapeShape, width: canvasManager.size, color: canvasManager.color },
    tapDistance(),
    tapDistance(),
  );
  if (!gesture) return;

  if (gesture.kind === "toggle") {
    const tab = tabManager.tab;
    if (tab) tapeView.toggle(tab, gesture.tape.card_id);
    return;
  }

  // The same rule as the pen's: a locked or hidden layer takes no new ink.
  const layer = contentManager.layers[contentManager.activeLayer];
  if (!layer) return;
  if (layer.locked || !layer.visible) {
    popupManager.add({
      type: "warning",
      message: `"${layer.name}" is ${layer.locked ? "locked" : "hidden"}.`,
    });
    return;
  }
  layer.blocks = [...layer.blocks, gesture.tape];
};

const cancel = () => {
  press = undefined;
  canvasManager.tapeDraft = undefined;
};

export const tape: ToolHandlers = { down, move, up, cancel };
