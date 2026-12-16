import { describe, expect, it } from "vitest";
import { blockLink } from "#lib/editor/links.ts";
import type { Block, BlockLink, NoteData, Page } from "#lib/tauri/bindings.ts";
import { shareCopy, withoutActiveLayers, withoutPrivate } from "./share";

const page = (id: string, extra: Partial<Page> = {}) =>
  ({ id, name: id, layers: [], regions: [{ id: "r" }], created_at: 5, bookmarked: true, ...extra }) as unknown as Page;

const note = {
  meta: { id: "mine", title: "Physics", folder: "Uni", tags: ["exam"], created_at: "1", edited_at: "2" },
  content: { pages: [page("a"), page("b"), page("c")] },
  state: { zoom: 3, pan_x: 10, pan_y: 20, current_page: 2, current_layer: 0, collapsed_sections: ["s"] },
} as unknown as NoteData;
const fresh = { zoom: 1, pan_x: 0, pan_y: 0, current_page: 0, current_layer: 0, collapsed_sections: [] } as unknown as NoteData["state"];

const none = { folder: false, tags: false, cover: true, timestamps: false, bookmarks: false, regions: false, links: false };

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
    const c = shareCopy(note, { folder: true, tags: true, cover: false, timestamps: true, bookmarks: true, regions: true, links: true }, fresh, "9");
    expect(c.meta.folder).toBeNull();
    expect(c.meta.tags).toEqual([]);
    expect(c.meta.created_at).toBe("9");
    expect(c.meta.edited_at).toBe("9");
    expect("created_at" in c.content.pages[0]).toBe(false);
    expect("bookmarked" in c.content.pages[0]).toBe(false);
    expect(c.content.pages[0].regions).toEqual([]);
  });

  it("keeps the cover, so the receiver recognises the notebook", () => {
    const cover = { color: "teal", image: "cover-1" };
    const covered = { ...note, meta: { ...note.meta, cover } };
    const all = { folder: true, tags: true, cover: true, timestamps: true, bookmarks: true, regions: true, links: true };
    expect(shareCopy(covered, none, fresh, "9").meta.cover).toEqual(cover);
    expect(shareCopy(covered, all, fresh, "9").meta.cover).toEqual(cover);
  });

  it("removes the cover when the switch is off, and leaves the notebook's own", () => {
    const cover = { color: "teal", image: "cover-1" };
    const covered = { ...note, meta: { ...note.meta, cover } };
    expect(shareCopy(covered, { ...none, cover: false }, fresh, "9").meta.cover).toBeNull();
    expect(covered.meta.cover).toEqual(cover);
  });

  it("a notebook without a cover gets none, with the switch on or off", () => {
    expect(shareCopy(note, none, fresh, "9").meta.cover).toBeUndefined();
    expect(shareCopy(note, { ...none, cover: false }, fresh, "9").meta.cover).toBeNull();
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
    withoutPrivate(pages, meta, { timestamps: true, bookmarks: true, regions: true, links: true }, "9");
    expect(pages[0].bookmarked).toBe(true);
    expect(pages[0].regions).toEqual([{ id: "r" }]);
  });
});

describe("links in a copy", () => {
  const stroke = (id: string, link?: BlockLink) =>
    ({ type: "Stroke", id, points: [], color: "#000000", ...(link ? { link } : {}) }) as unknown as Block;
  const pageWith = (id: string, blocks: Block[]) =>
    ({ id, name: id, layers: [{ id: `${id}-l`, blocks, visible: true, locked: false, name: "L" }], regions: [] }) as unknown as Page;

  const other: BlockLink = { id: "g1", note: "chem-note", page: "p9", label: "Chem › Page 2" };
  const own: BlockLink = { id: "g2", note: "mine", label: "Physics" };
  const inside: BlockLink = { id: "g3", label: "Page 4" };
  // Source note is "mine" (meta.id); its own link names it.
  const input = () => [pageWith("a", [stroke("s1", other), stroke("s2", own), stroke("s3", inside), stroke("s4")])];
  const blocks = (pages: Page[]) => pages[0].layers[0].blocks;

  it("with the switch on, removes a link to another note and keeps a link without a note", () => {
    const out = blocks(withoutPrivate(input(), note.meta, { ...none, links: true }, "9").pages);
    expect(blockLink(out[0])).toBeNull();
    expect(out[0]).not.toHaveProperty("link");
    expect(blockLink(out[2])).toEqual(inside);
  });

  it("with the switch off, keeps the link to another note", () => {
    const out = blocks(withoutPrivate(input(), note.meta, none, "9").pages);
    expect(blockLink(out[0])).toEqual(other);
  });

  it("a link naming the source note becomes relative, with the switch on or off", () => {
    for (const links of [true, false]) {
      const out = blocks(withoutPrivate(input(), note.meta, { ...none, links }, "9").pages);
      expect(blockLink(out[1])).toEqual({ id: "g2", label: "Physics" });
      expect(blockLink(out[1])?.note).toBeUndefined();
    }
  });

  it("leaves unchanged blocks as the same objects", () => {
    const original = input();
    const out = blocks(withoutPrivate(original, note.meta, { ...none, links: true }, "9").pages);
    expect(out[2]).toBe(original[0].layers[0].blocks[2]);
    expect(out[3]).toBe(original[0].layers[0].blocks[3]);
  });

  it("does not change the pages it is given", () => {
    const original = input();
    const before = JSON.parse(JSON.stringify(original));
    withoutPrivate(original, note.meta, { ...none, links: true }, "9");
    withoutPrivate(original, note.meta, { ...none, links: false }, "9");
    expect(original).toEqual(before);
  });

  it("a shared copy applies the switch too", () => {
    const linked = { ...note, content: { pages: input() } } as unknown as NoteData;
    const c = shareCopy(linked, { ...none, links: true }, fresh, "9");
    expect(c.meta.id).not.toBe("mine");
    expect(blockLink(blocks(c.content.pages)[0])).toBeNull();
    expect(blockLink(blocks(c.content.pages)[1])).toEqual({ id: "g2", label: "Physics" });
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
