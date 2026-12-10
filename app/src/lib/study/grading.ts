import { linkedNotes } from "#lib/state/linkedNotes.svelte.ts";
import type { Tab } from "#lib/state/tab.svelte.ts";
import { gradedCards, type Answer } from "./leitner";

/*
 * Grading a flashcard. It writes the note's progress and nothing else: no
 * undo step, no `meta.edited_at`, no change to the library's order. The tab
 * is marked edited, so autosave writes the file and its `state` (partial
 * saves always write the state, see `partial.rs`).
 */

/**
 * Why this window cannot grade, or undefined if it can. Said in words beside
 * the buttons, so a pen or finger user reads it without a hover title.
 */
export function gradeBlockedBy(tab: Pick<Tab, "linkedOwner" | "viewOnlyGuest"> | undefined): string | undefined {
  if (!tab) return "Open a notebook to review its cards.";
  if (tab.linkedOwner) return "Progress is kept by the window that owns this notebook. Review the cards there.";
  if (tab.viewOnlyGuest) return "You joined this notebook view-only, so progress cannot be saved here.";
  return undefined;
}

/**
 * Grades `cardId` in `tab`. Returns whether it did. The owner's mirrors get
 * the new progress too, so a mirror promoted later saves it.
 */
export function gradeCard(
  tab: Pick<Tab, "note" | "markEdited" | "linkedOwner" | "viewOnlyGuest" | "linkedMirrors">,
  cardId: string,
  answer: Answer,
  now: number,
): boolean {
  if (gradeBlockedBy(tab)) return false;
  tab.note.state.cards = gradedCards(tab.note.state.cards, cardId, answer, now);
  tab.markEdited();
  linkedNotes.notifyCards(tab);
  return true;
}
