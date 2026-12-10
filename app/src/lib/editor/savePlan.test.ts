import { describe, expect, it } from "vitest";
import type { Block, Layer, NoteData, Page, PagesSaveResult, PartialNote } from "#lib/tauri/bindings.ts";
import { openedBaseline, partialInput, planSave, writeNoteFile, type NoteFile, type SavePlan } from "./savePlan";
import { pageKeys, type Plain, type SavedPages } from "./savedPages";

const identity: Plain = (v) => v;
/** A plain copy, as the save's snapshot is: nothing shared with the live pages. */
const copy: Plain = (v) => JSON.parse(JSON.stringify(v));

const stroke = (id: string): Block => ({ type: "Stroke", id }) as Block;
const layer = (id: string, blocks: Block[] = []): Layer =>
  ({ id, name: id, blocks, visible: true, locked: false }) as Layer;
const page = (id: string, layers: Layer[] = [layer(`${id}-l`)]): Page =>
  ({ id, name: id, width: 100, height: 100, layers }) as unknown as Page;

const NEEDS_FULL: PagesSaveResult = { status: "needsFull", reason: "UnknownRevision" };

/** The note a save writes: plain pages, as a snapshot makes them. */
const noteOf = (pages: Page[]): NoteData =>
  ({ meta: { id: "n", title: "Notes" }, state: { zoom: 1 }, content: { pages: copy(pages) } }) as unknown as NoteData;

/** The baseline a save or an open leaves for `path`. */
const baselineOf = (pages: Page[], path = "f"): SavedPages => ({ path, pages: pageKeys(pages, identity) });

/** A plan for a desktop note at `f`, made from the live `pages`. */
const plan = (pages: Page[], saved: SavedPages | undefined, partialSave = true): SavePlan =>
  planSave({ partialSave, path: "f", saved, pages, plain: identity });

/** A file whose partial save answers `pages` and whose whole save answers `whole`. */
function fakeFile(pages: Awaited<ReturnType<NoteFile["savePages"]>>, whole = true) {
  const calls = { pages: [] as PartialNote[], whole: 0 };
  const file: NoteFile = {
    savePages: async (input) => {
      calls.pages.push(input);
      return pages;
    },
    saveWhole: async () => {
      calls.whole++;
      return whole;
    },
  };
  return { file, calls };
}

describe("planSave", () => {
  const pages = [page("a"), page("b"), page("c")];

  it("writes the whole note when there is no baseline", () => {
    const p = plan(pages, undefined);
    expect(p.partial).toBe(false);
    expect([...p.dirty]).toEqual(["a", "b", "c"]);
  });

  it("writes only the page whose blocks changed", () => {
    const edited = [pages[0], page("b", [layer("b-l", [stroke("new")])]), pages[2]];
    const p = plan(edited, baselineOf(pages));
    expect(p.partial).toBe(true);
    expect([...p.dirty]).toEqual(["b"]);
  });

  it("writes a page whose settings changed", () => {
    const renamed = [pages[0], { ...pages[1], name: "renamed" } as Page, pages[2]];
    expect([...plan(renamed, baselineOf(pages)).dirty]).toEqual(["b"]);
  });

  it("writes a page added since the baseline, and no other", () => {
    const more = [...pages, page("new")];
    expect([...plan(more, baselineOf(pages)).dirty]).toEqual(["new"]);
  });

  it("writes no page for a reorder, but puts the new order in the save", () => {
    const reordered = [pages[2], pages[0], pages[1]];
    const p = plan(reordered, baselineOf(pages));
    expect(p.partial).toBe(true);
    expect(p.dirty.size).toBe(0);
    expect(p.order).toEqual(["c", "a", "b"]);
  });

  it("writes no page for a deletion, and drops the page from the order", () => {
    const p = plan([pages[0], pages[2]], baselineOf(pages));
    expect(p.partial).toBe(true);
    expect(p.dirty.size).toBe(0);
    expect(p.order).toEqual(["a", "c"]);
  });

  it("is partial with nothing dirty when only the note's view changed", () => {
    const p = plan(pages, baselineOf(pages));
    expect(p.partial).toBe(true);
    expect(p.dirty.size).toBe(0);
  });

  it("keeps the key of every page, so the next save compares with all of them", () => {
    expect([...plan(pages, undefined).keys.keys()]).toEqual(["a", "b", "c"]);
  });

  it("always writes a repeated id, since a baseline cannot tell its pages apart", () => {
    const twins = [page("a"), page("a")];
    const p = plan(twins, baselineOf([page("a")]));
    expect([...p.dirty]).toEqual(["a"]);
    expect(p.partial).toBe(true);
  });

  it("writes the whole note for a baseline of another file", () => {
    const p = planSave({ partialSave: true, path: "f", saved: baselineOf(pages, "other"), pages, plain: identity });
    expect(p.partial).toBe(false);
  });

  it("writes the whole note for a note with no file", () => {
    const p = planSave({ partialSave: true, path: undefined, saved: baselineOf(pages), pages, plain: identity });
    expect(p.partial).toBe(false);
  });

  it("writes the whole note where the platform has no partial save", () => {
    expect(plan(pages, baselineOf(pages), false).partial).toBe(false);
  });

  it("writes the whole note for a linked mirror, which has no baseline", () => {
    expect(plan(pages, undefined).partial).toBe(false);
  });
});

describe("partialInput", () => {
  it("sends the meta, the state, every page id in order, and only the dirty pages whole", () => {
    const pages = [page("a"), page("b"), page("c")];
    const edited = [pages[0], page("b", [layer("b-l", [stroke("new")])]), pages[2]];
    const note = noteOf(edited);
    const input = partialInput(note, plan(edited, baselineOf(pages)));
    expect(input.page_order).toEqual(["a", "b", "c"]);
    expect(input.changed.map((p) => p.id)).toEqual(["b"]);
    expect(input.changed[0]).toEqual(note.content.pages[1]);
    expect(input.meta).toEqual(note.meta);
    expect(input.state).toEqual(note.state);
  });

  it("sends an empty changed list when no page is dirty", () => {
    const pages = [page("a")];
    const input = partialInput(noteOf(pages), plan(pages, baselineOf(pages)));
    expect(input.changed).toEqual([]);
    expect(input.page_order).toEqual(["a"]);
  });
});

describe("writeNoteFile", () => {
  const pages = [page("a"), page("b")];
  const edited = [pages[0], page("b", [layer("b-l", [stroke("new")])])];
  const partial = () => plan(edited, baselineOf(pages));

  it("writes only the partial save when the backend accepts it", async () => {
    const { file, calls } = fakeFile({ status: "saved" });
    expect(await writeNoteFile(noteOf(edited), partial(), file)).toBe(true);
    expect(calls.pages.map((p) => p.changed.map((c) => c.id))).toEqual([["b"]]);
    expect(calls.whole).toBe(0);
  });

  it("falls back to the whole note in the same operation when the backend asks for it", async () => {
    const { file, calls } = fakeFile(NEEDS_FULL);
    expect(await writeNoteFile(noteOf(edited), partial(), file)).toBe(true);
    expect(calls.pages.length).toBe(1);
    expect(calls.whole).toBe(1);
  });

  it("reports failure when the whole note the fallback writes fails", async () => {
    const { file } = fakeFile(NEEDS_FULL, false);
    expect(await writeNoteFile(noteOf(edited), partial(), file)).toBe(false);
  });

  it("does not retry a failed partial save as a whole one, since the user has been told", async () => {
    const { file, calls } = fakeFile({ status: "failed" });
    expect(await writeNoteFile(noteOf(edited), partial(), file)).toBe(false);
    expect(calls.whole).toBe(0);
  });

  it("never asks for a partial save when the plan is whole", async () => {
    const { file, calls } = fakeFile({ status: "saved" });
    expect(await writeNoteFile(noteOf(edited), plan(edited, undefined), file)).toBe(true);
    expect(calls.pages.length).toBe(0);
    expect(calls.whole).toBe(1);
  });
});

describe("an edit made while the file is written", () => {
  it("is not in the save in flight, so the next save sends it", async () => {
    const live = [page("a"), page("b")];
    const note = noteOf(live); // what the save writes: taken before the await
    const started = plan(live, undefined); // the keys the save leaves are these
    await writeNoteFile(note, started, {
      savePages: async () => ({ status: "saved" }),
      saveWhole: async () => {
        live[0] = page("a", [layer("a-l", [stroke("typed while saving")])]);
        return true;
      },
    });
    const next = plan(live, { path: "f", pages: started.keys });
    expect(next.partial).toBe(true);
    expect([...next.dirty]).toEqual(["a"]);
  });

  it("keeps the change when the save that was in flight fails", async () => {
    const live = [page("a")];
    const saved = baselineOf(live);
    live[0] = page("a", [layer("a-l", [stroke("typed")])]);
    const started = plan(live, saved);
    const ok = await writeNoteFile(noteOf(live), started, {
      savePages: async () => ({ status: "failed" }),
      saveWhole: async () => false,
    });
    expect(ok).toBe(false);
    expect([...plan(live, saved).dirty]).toEqual(["a"]);
  });
});

describe("openedBaseline", () => {
  const pages = [page("a"), page("b")];

  it("holds the pages as read, for a note opened from its file", () => {
    const b = openedBaseline("f", undefined, pages, identity);
    expect(b?.path).toBe("f");
    expect([...(b?.pages.keys() ?? [])]).toEqual(["a", "b"]);
  });

  it("has none for a linked mirror, since its owner saves the file", () => {
    expect(openedBaseline("f", "owner-window", pages, identity)).toBeUndefined();
  });

  it("has none for a note with no file", () => {
    expect(openedBaseline(undefined, undefined, pages, identity)).toBeUndefined();
  });
});

describe("a grade of a flashcard", () => {
  // Grading changes only the note's progress: no page is dirty, but the file must still get the state.
  const pages = [page("a"), page("b")];
  const graded = () => {
    const note = noteOf(pages);
    note.state = { ...note.state, cards: { c1: { level: 2, due: 5 } } } as NoteData["state"];
    return note;
  };

  it("is a partial save with no page, and the input carries the new progress", () => {
    const p = plan(pages, baselineOf(pages));
    expect(p.partial).toBe(true);
    expect(p.dirty.size).toBe(0);
    const input = partialInput(graded(), p);
    expect(input.changed).toEqual([]);
    expect(input.state.cards).toEqual({ c1: { level: 2, due: 5 } });
  });

  it("is written through the partial save, not the whole note", async () => {
    const { file, calls } = fakeFile({ status: "saved" });
    expect(await writeNoteFile(graded(), plan(pages, baselineOf(pages)), file)).toBe(true);
    expect(calls.pages.length).toBe(1);
    expect(calls.pages[0].state.cards).toEqual({ c1: { level: 2, due: 5 } });
    expect(calls.whole).toBe(0);
  });
});
