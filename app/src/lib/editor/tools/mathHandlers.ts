import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
import { mathEditor } from "#lib/editor/state/mathEditor.svelte.ts";
import type { ToolHandler, ToolHandlers } from "./types";

/**
 * Tap on a formula to edit it, tap on empty space to start a new one. While a
 * formula is open, a tap anywhere else only closes it, as for text.
 */
const down: ToolHandler = (p, e) => {
  if (e.button !== 0) return;

  if (mathEditor.draft) {
    mathEditor.commit();
    return;
  }

  const hit = mathEditor.hitTest(p);
  if (hit) mathEditor.edit(hit.layerId, hit.block);
  else mathEditor.create(p, canvasManager.sizes.math, canvasManager.color);
};

/** Closes the formula the gesture opened, unchanged. */
const cancel = () => mathEditor.cancel();

export const math: ToolHandlers = { down, cancel };
