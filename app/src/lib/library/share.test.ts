import { describe, expect, it } from "vitest";
import type { NoteData, Page } from "#lib/tauri/bindings.ts";
import { shareCopy, withoutActiveLayers, withoutPrivate } from "./share";

const page = (id: string, extra: Partial<Page> = {}) =>
  ({ id, name: id, layers: [], regions: [{ id: "r" }], created_at: 5, bookmarked: true, ...extra }) as unknown as Page;

const note = {
  meta: { id: "mine", title: "Physics", folder: "Uni", tags: ["exam"], created_at: "1", edited_at: "2" },
  content: { pages: [page("a"), page("b"), page("c")] },
  state: { zoom: 3, pan_x: 10, pan_y: 20, current_page: 2, current_layer: 0, collapsed_sections: ["s"] },
} as unknown as NoteData;
const fresh = { zoom: 1, pan_x: 0, pan_y: 0, current_page: 0, current_layer: 0, collapsed_sections: [] } as unknown as NoteData["state"];

const none = { folder: false, tags: false, timestamps: false, bookmarks: false, regions: false };

describe("shareCopy", () => {
  it("gets a fresh id and a reset view, nothing else changes by default", () => {
    const c = shareCopy(note, none, fresh, "9");
    expect(c.meta.id).not.toBe("mine");
    expect(c.state.current_page).toBe(0);
    expect(c.state.zoom).toBe(1);
    expect(c.meta.folder).toBe("Uni");
    expect(c.content.pages).toHaveLength(3);
    expect(c.content.pages[0].bookmarked).toBe(true);
  });

  it("leaves out what is asked", () => {
    const c = shareCopy(note, { folder: true, tags: true, timestamps: true, bookmarks: true, regions: true }, fresh, "9");
    expect(c.meta.folder).toBeNull();
    expect(c.meta.tags).toEqual([]);
    expect(c.meta.created_at).toBe("9");
    expect(c.meta.edited_at).toBe("9");
    expect("created_at" in c.content.pages[0]).toBe(false);
    expect("bookmarked" in c.content.pages[0]).toBe(false);
    expect(c.content.pages[0].regions).toEqual([]);
  });

  it("keeps only the picked pages, and does not change the original", () => {
    const c = shareCopy(note, { ...none, bookmarks: true, pages: ["c", "a"] }, fresh, "9");
    expect(c.content.pages.map((p) => p.id)).toEqual(["a", "c"]);
    expect(note.content.pages[0].bookmarked).toBe(true);
  });
});

describe("withoutPrivate", () => {
  const meta = note.meta;

  it("keeps everything when nothing is asked, and returns the same meta", () => {
    const r = withoutPrivate([page("a")], meta, none, "9");
    expect(r.meta).toBe(meta);
    expect(r.pages[0]).toMatchObject({ created_at: 5, bookmarked: true });
    expect(r.pages[0].regions).toEqual([{ id: "r" }]);
  });

  it("strips page dates, bookmarks and regions one by one", () => {
    expect("created_at" in withoutPrivate([page("a")], meta, { ...none, timestamps: true }, "9").pages[0]).toBe(false);
    expect("bookmarked" in withoutPrivate([page("a")], meta, { ...none, bookmarks: true }, "9").pages[0]).toBe(false);
    expect(withoutPrivate([page("a")], meta, { ...none, regions: true }, "9").pages[0].regions).toEqual([]);
  });

  it("sets the note's dates to now only when dates are left out", () => {
    const stamped = withoutPrivate([], meta, { ...none, timestamps: true }, "9").meta;
    expect(stamped).toMatchObject({ created_at: "9", edited_at: "9", title: "Physics" });
    expect(stamped.folder).toBe("Uni");
  });

  it("does not change the pages it is given", () => {
    const pages = [page("a")];
    withoutPrivate(pages, meta, { timestamps: true, bookmarks: true, regions: true }, "9");
    expect(pages[0].bookmarked).toBe(true);
    expect(pages[0].regions).toEqual([{ id: "r" }]);
  });
});

describe("layer choices stay with this window", () => {
  const chosen = {
    ...note,
    state: { ...note.state, active_layers: { a: "layer-1" }, current_layer: 4 },
  } as unknown as NoteData;

  it("withoutActiveLayers drops every page's choice and the legacy index, and keeps the rest", () => {
    const c = withoutActiveLayers(chosen);
    expect(c.state.active_layers).toEqual({});
    expect(c.state.current_layer).toBe(0);
    expect(c.state.current_page).toBe(2);
    expect(chosen.state.active_layers).toEqual({ a: "layer-1" });
  });

  it("a shared copy never carries the choices, whatever the fresh state holds", () => {
    const c = shareCopy(chosen, none, { ...fresh, active_layers: { a: "layer-1" } } as unknown as NoteData["state"], "9");
    expect(c.state.active_layers).toEqual({});
  });
});

describe("study progress stays with its owner", () => {
  const studied = {
    ...note,
    state: { ...note.state, cards: { "card-1": { level: 3, due: 1000 } } },
  } as unknown as NoteData;

  it("a shared copy starts with no cards, whatever the fresh state holds", () => {
    const withCards = { ...fresh, cards: { "card-1": { level: 1, due: 1 } } } as unknown as NoteData["state"];
    expect(shareCopy(studied, none, withCards, "9").state.cards).toEqual({});
    expect(shareCopy(studied, none, fresh, "9").state.cards).toEqual({});
  });

  it("a live share (withoutActiveLayers) drops the cards and leaves the original alone", () => {
    expect(withoutActiveLayers(studied).state.cards).toEqual({});
    expect(studied.state.cards).toEqual({ "card-1": { level: 3, due: 1000 } });
  });
});
