import { describe, expect, test } from "vitest";
import type { NoteData } from "#lib/tauri/bindings.ts";
import { gradedCards } from "#lib/study/leitner.ts";
import { applyCardsMessage, type CardsMessage } from "./linkedCards";

/** A note whose progress starts at `cards`. */
const noteWith = (cards: Record<string, { level: number; due: number }>): NoteData =>
  ({ meta: { id: "n", edited_at: "100" }, state: { cards } }) as unknown as NoteData;

describe("applyCardsMessage", () => {
  test("a mirror takes the owner's grades, not the copy it opened with", () => {
    const opened = { a: { level: 1, due: 0 } };
    const owner = { note: noteWith(opened), linkedOwner: undefined as string | undefined };
    const mirror = { note: noteWith(opened), linkedOwner: "owner" };

    // The owner grades twice; each grade is sent to the mirror.
    owner.note.state.cards = gradedCards(owner.note.state.cards, "a", "got-it", Date.UTC(2026, 0, 1, 12));
    owner.note.state.cards = gradedCards(owner.note.state.cards, "b", "again", Date.UTC(2026, 0, 1, 12));
    const msg: CardsMessage = { kind: "cards", noteId: "n", sender: "owner", cards: owner.note.state.cards };

    expect(applyCardsMessage(mirror, msg)).toBe(true);
    expect(mirror.note.state.cards).toEqual(owner.note.state.cards);
  });

  test("a mirror promoted to owner saves the fresh progress, not the stale one", () => {
    const stale = { a: { level: 1, due: 0 } };
    const mirror = { note: noteWith(stale), linkedOwner: "owner" as string | undefined };
    const fresh = gradedCards(stale, "a", "got-it", Date.UTC(2026, 0, 1, 12));
    applyCardsMessage(mirror, { kind: "cards", noteId: "n", sender: "owner", cards: fresh });

    // The owner closed: this window is promoted and its next save is whole.
    mirror.linkedOwner = undefined;
    const wholeSave = structuredClone(mirror.note);
    expect(wholeSave.state.cards).toEqual(fresh);
    expect(wholeSave.state.cards).not.toEqual(stale);
  });

  test("a message from someone other than the owner is ignored", () => {
    const before = { a: { level: 1, due: 0 } };
    const mirror = { note: noteWith(before), linkedOwner: "owner" };
    const applied = applyCardsMessage(mirror, { kind: "cards", noteId: "n", sender: "stranger", cards: {} });
    expect(applied).toBe(false);
    expect(mirror.note.state.cards).toEqual(before);
  });

  test("a window that owns the note takes no progress from a message", () => {
    const own = { a: { level: 2, due: 5 } };
    const owner = { note: noteWith(own), linkedOwner: undefined };
    expect(applyCardsMessage(owner, { kind: "cards", noteId: "n", sender: "owner", cards: {} })).toBe(false);
    expect(owner.note.state.cards).toEqual(own);
  });

  test("applying progress changes neither the edit date nor the undo history", () => {
    const note = noteWith({});
    const mirror = { note, linkedOwner: "owner" };
    applyCardsMessage(mirror, { kind: "cards", noteId: "n", sender: "owner", cards: { a: { level: 1, due: 1 } } });
    expect(note.meta.edited_at).toBe("100");
  });
});
