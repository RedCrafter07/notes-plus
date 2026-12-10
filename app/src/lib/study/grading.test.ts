import { beforeEach, describe, expect, test, vi } from "vitest";
import type { NoteData } from "#lib/tauri/bindings.ts";
import { linkedNotes } from "#lib/state/linkedNotes.svelte.ts";
import { addDays, startOfDay } from "./leitner";
import { gradeBlockedBy, gradeCard } from "./grading";

vi.mock("#lib/state/linkedNotes.svelte.ts", () => ({ linkedNotes: { notifyCards: vi.fn() } }));

const NOW = Date.UTC(2026, 0, 1, 12);

/** A tab-like object: the note, and the flags grading reads. */
function tabWith(extra: { linkedOwner?: string; viewOnlyGuest?: boolean } = {}) {
  const tab = {
    note: { meta: { id: "n", edited_at: "100" }, state: { cards: {} } } as unknown as NoteData,
    linkedOwner: undefined as string | undefined,
    viewOnlyGuest: false,
    linkedMirrors: [] as string[],
    markEdited: vi.fn(),
    ...extra,
  };
  return tab;
}

beforeEach(() => vi.mocked(linkedNotes.notifyCards).mockClear());

describe("gradeCard", () => {
  test("writes the progress, marks the tab edited and tells the mirrors", () => {
    const tab = tabWith();
    expect(gradeCard(tab, "a", "got-it", NOW)).toBe(true);
    // A new card is in box 1 after "got it": due tomorrow, at local midnight.
    expect(tab.note.state.cards?.a).toEqual({ level: 1, due: startOfDay(addDays(NOW, 1)) });
    expect(tab.markEdited).toHaveBeenCalledTimes(1);
    expect(linkedNotes.notifyCards).toHaveBeenCalledWith(tab);
  });

  test("grading does not touch the edit date, the library order's key", () => {
    const tab = tabWith();
    gradeCard(tab, "a", "again", NOW);
    gradeCard(tab, "a", "got-it", NOW);
    expect(tab.note.meta.edited_at).toBe("100");
  });

  test("replaces the progress object rather than editing it", () => {
    const tab = tabWith();
    const before = tab.note.state.cards;
    gradeCard(tab, "a", "got-it", NOW);
    expect(tab.note.state.cards).not.toBe(before);
    expect(before).toEqual({});
  });

  test("a linked mirror grades nothing and marks nothing", () => {
    const tab = tabWith({ linkedOwner: "owner" });
    expect(gradeCard(tab, "a", "got-it", NOW)).toBe(false);
    expect(tab.note.state.cards).toEqual({});
    expect(tab.markEdited).not.toHaveBeenCalled();
    expect(linkedNotes.notifyCards).not.toHaveBeenCalled();
  });

  test("a view-only guest grades nothing", () => {
    const tab = tabWith({ viewOnlyGuest: true });
    expect(gradeCard(tab, "a", "again", NOW)).toBe(false);
    expect(tab.markEdited).not.toHaveBeenCalled();
  });
});

describe("gradeBlockedBy", () => {
  test("names the reason in a linked mirror and for a view-only guest", () => {
    expect(gradeBlockedBy(tabWith({ linkedOwner: "owner" }))).toMatch(/owns this notebook/);
    expect(gradeBlockedBy(tabWith({ viewOnlyGuest: true }))).toMatch(/view-only/);
  });

  test("allows grading in an owned, editable notebook", () => {
    expect(gradeBlockedBy(tabWith())).toBeUndefined();
  });
});
