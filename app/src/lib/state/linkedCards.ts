import type { CardProgress } from "#lib/study/leitner.ts";
import type { NoteData } from "#lib/tauri/bindings.ts";

/*
 * The owner's study progress, sent to its mirrors (see `linkedNotes`). Only
 * the owner grades cards (`study/grading.ts`), so a mirror's `state.cards`
 * is a copy that the owner keeps current. A mirror promoted to owner then
 * saves the progress the old owner last graded, instead of the copy it
 * opened with.
 */

export interface CardsMessage {
  kind: "cards";
  noteId: string;
  /** The owner's window label. */
  sender: string;
  cards: Partial<Record<string, CardProgress>>;
}

/**
 * Replaces a mirror's progress with the owner's. Only the window that owns
 * the note may do this, and it changes no undo step and no `edited_at`.
 * Returns whether it applied.
 */
export function applyCardsMessage(tab: { note: NoteData; linkedOwner?: string }, msg: CardsMessage): boolean {
  if (!tab.linkedOwner || tab.linkedOwner !== msg.sender) return false;
  tab.note.state.cards = msg.cards;
  return true;
}
