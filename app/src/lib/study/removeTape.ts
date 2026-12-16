import { t } from "#lib/i18n/index.svelte.ts";
import { removalMessage, removeTapesFromLayers, removeTapesFromPages, type TapeRemoval } from "#lib/editor/tape.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { tapeView } from "./tapeView.svelte.ts";

/*
 * Removing tape for good, as opposed to covering or revealing it. Each
 * command is one undo step. The counts and the new layers come from the pure
 * functions in `editor/tape.ts`; a lock keeps its tape (see there).
 */

/** The overlay that confirms removing every tape of the notebook (`RemoveNotebookTape.svelte`). */
export const REMOVE_NOTEBOOK_TAPE = "removeNotebookTape";

/** A removed tape's reveal is dropped, so a later tape with the same card cannot open revealed. */
function forgetRemoved(removal: TapeRemoval) {
  if (tabManager.tab) tapeView.forget(tabManager.tab, removal.cardIds);
}

/** Removes the tape from the current page (one undo step). */
export function removePageTape() {
  const i = contentManager.currentPage;
  const page = contentManager.pages[i];
  if (!page) return;

  const r = removeTapesFromLayers(page.layers);
  if (r.cardIds.length === 0) {
    popupManager.add({ type: "info", message: removalMessage(0, r.kept, "page") });
    return;
  }

  contentManager.restructure(t("common.history.remove-tape"), (pages) =>
    pages.map((p, j) => (j === i ? { ...p, layers: r.layers } : p)),
  );
  forgetRemoved(r);
  popupManager.add({ type: "success", message: removalMessage(r.cardIds.length, r.kept, "page") });
}

/**
 * Asks before removing every tape of the notebook. With no tape to remove
 * it says so and opens nothing. The dialog counts the same tapes live.
 */
export function removeNotebookTape() {
  const r = removeTapesFromPages(contentManager.pages);
  if (r.cardIds.length === 0) {
    popupManager.add({ type: "info", message: removalMessage(0, r.kept, "notebook") });
    return;
  }
  overlayManager.push(REMOVE_NOTEBOOK_TAPE);
}

/** Removes every tape of the notebook, on every page, as one undo step. Run by the confirm dialog. */
export function confirmRemoveNotebookTape() {
  overlayManager.close();
  const r = removeTapesFromPages(contentManager.pages);
  if (r.cardIds.length === 0) {
    popupManager.add({ type: "info", message: removalMessage(0, r.kept, "notebook") });
    return;
  }

  contentManager.restructure(t("common.history.remove-notebook-tape"), () => r.pages);
  forgetRemoved(r);
  popupManager.add({ type: "success", message: removalMessage(r.cardIds.length, r.kept, "notebook") });
}
