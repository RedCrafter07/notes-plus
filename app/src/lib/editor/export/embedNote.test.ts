import { describe, expect, it } from "vitest";
import type { NoteData, Page } from "#lib/tauri/bindings.ts";
import { embeddedNote, type EmbedJob } from "./embedNote";

const stroke = (id: string) => ({ type: "Stroke", id, points: [], color: "#000000" });

const page = (id: string, extra: Partial<Page> = {}) =>
  ({
    id,
    name: id,
    layers: [{ id: `${id}-l`, blocks: [stroke(`${id}-1`), stroke(`${id}-2`)], visible: true, locked: false, name: "L" }],
    regions: [{ id: `${id}-r` }],
    created_at: 5,
    bookmarked: true,
    background_asset: `${id}-pdf`,
    background_crop: null,
    ...extra,
  }) as unknown as Page;

const full = {
  meta: { id: "mine", title: "Physics", folder: "Uni", tags: ["exam"], created_at: "1", edited_at: "2" },
  content: { pages: [page("a"), page("b")] },
  state: { zoom: 3, pan_x: 10, pan_y: 20, current_page: 1, current_layer: 0, collapsed_sections: ["s"], active_layers: { p: "l" } },
} as unknown as NoteData;

const keepAll = { timestamps: false, bookmarks: false, regions: false };
const NOW = "9";

describe("embeddedNote", () => {
  it("keeps dates, bookmarks and regions by default, strips folder and tags, resets the view", () => {
    const n = embeddedNote(full, [{ page: full.content.pages[0] }], { includePaper: true, privacy: keepAll }, NOW);
    expect(n.meta.id).not.toBe("mine");
    expect(n.meta.folder).toBeNull();
    expect(n.meta.tags).toEqual([]);
    expect(n.meta.created_at).toBe("1");
    expect(n.content.pages).toHaveLength(1);
    expect(n.content.pages[0]).toMatchObject({ created_at: 5, bookmarked: true, regions: [{ id: "a-r" }] });
    expect(n.state).toMatchObject({ current_page: 0, zoom: 1, collapsed_sections: [], active_layers: {} });
  });

  it("leaves out dates, bookmarks and regions when asked, as the share dialog does", () => {
    const n = embeddedNote(
      full,
      [{ page: full.content.pages[0] }],
      { includePaper: true, privacy: { timestamps: true, bookmarks: true, regions: true } },
      NOW,
    );
    expect(n.meta).toMatchObject({ created_at: NOW, edited_at: NOW });
    expect("created_at" in n.content.pages[0]).toBe(false);
    expect("bookmarked" in n.content.pages[0]).toBe(false);
    expect(n.content.pages[0].regions).toEqual([]);
  });

  it("applies the privacy options to a selection's page too", () => {
    const job: EmbedJob = { page: full.content.pages[0], only: new Set(["a-1"]) };
    const n = embeddedNote(full, [job], { includePaper: true, privacy: { ...keepAll, regions: true } }, NOW);
    expect(n.content.pages[0].layers[0].blocks.map((b) => b.id)).toEqual(["a-1"]);
    expect(n.content.pages[0].regions).toEqual([]);
    expect(n.content.pages[0].bookmarked).toBe(true);
  });

  it("drops a selection's PDF unless the export has paper, and keeps it with paper", () => {
    const job: EmbedJob = { page: full.content.pages[0], only: new Set(["a-1"]) };
    const off = embeddedNote(full, [job], { includePaper: false, privacy: keepAll }, NOW);
    expect(off.content.pages[0].background_asset).toBeNull();
    expect(off.content.pages[0].background_crop).toBeNull();
    const on = embeddedNote(full, [job], { includePaper: true, privacy: keepAll }, NOW);
    expect(on.content.pages[0].background_asset).toBe("a-pdf");
  });

  it("takes each page once, in the order the jobs give", () => {
    const [a, b] = full.content.pages;
    const n = embeddedNote(full, [{ page: b }, { page: a }, { page: b }], { includePaper: true, privacy: keepAll }, NOW);
    expect(n.content.pages.map((p) => p.id)).toEqual(["b", "a"]);
  });

  it("does not change the note it is given", () => {
    embeddedNote(full, [{ page: full.content.pages[0] }], { includePaper: true, privacy: { timestamps: true, bookmarks: true, regions: true } }, NOW);
    expect(full.meta.folder).toBe("Uni");
    expect(full.content.pages[0].bookmarked).toBe(true);
    expect(full.content.pages[0].regions).toEqual([{ id: "a-r" }]);
  });
});

describe("study progress stays with its owner", () => {
  it("an embedded notebook carries no cards", () => {
    const studied = { ...full, state: { ...full.state, cards: { "card-1": { level: 2, due: 5 } } } } as unknown as NoteData;
    const n = embeddedNote(studied, [{ page: studied.content.pages[0] }], { includePaper: true, privacy: keepAll }, NOW);
    expect(n.state.cards).toEqual({});
  });
});
