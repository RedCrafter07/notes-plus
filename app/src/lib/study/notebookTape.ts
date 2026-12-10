import { plainPage } from "#lib/editor/plain.svelte.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { hideAllTape, revealAllTape } from "./reveal";

/*
 * Study mode's whole-notebook actions, shared by its options bar and the
 * Quick Open commands. They only change view state (see tapeView.svelte.ts).
 */

/** Reveals every tape of the open notebook, on every page. */
export function revealAllNotebookTape() {
  if (!tabManager.tab) return;
  revealAllTape(tabManager.tab, contentManager.pages.map((page) => plainPage(page)));
}

/** Covers every tape of the open notebook again. */
export function hideAllNotebookTape() {
  hideAllTape(tabManager.tab);
}

/** The overlay that reviews the notebook's flashcards (`StudyReview.svelte`). */
export const STUDY_REVIEW = "studyReview";

/** Opens the flashcard review, from study mode's options bar and Quick Open. */
export function openCardReview() {
  overlayManager.push(STUDY_REVIEW);
}
