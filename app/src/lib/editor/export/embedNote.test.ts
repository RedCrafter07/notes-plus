import { describe, expect, it } from "vitest";
import type { Block, NoteData, Page } from "#lib/tauri/bindings.ts";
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

const keepAll = { timestamps: false, bookmarks: false, regions: false, links: false };
const NOW = "9";

describe("embeddedNote", () => {
  it("keeps dates, bookmarks and regions by default, strips folder and tags, resets the view", () => {
    const n = embeddedNote(full, [{ page: full.content.pages[0] }], { includePaper: true, privacy: keepAll, cover: false }, NOW);
    expect(n.meta.id).not.toBe("mine");
    expect(n.meta.folder).toBeNull();
    expect(n.meta.tags).toEqual([]);
    expect(n.meta.created_at).toBe("1");
    expect(n.content.pages).toHaveLength(1);
    expect(n.content.pages[0]).toMatchObject({ created_at: 5, bookmarked: true, regions: [{ id: "a-r" }] });
    expect(n.state).toMatchObject({ current_page: 0, zoom: 1, collapsed_sections: [], active_layers: {} });
  });

  it("drops the notebook's cover unless asked, and keeps it when asked", () => {
    const cover = { color: "teal", image: "pic" };
    const covered = { ...full, meta: { ...full.meta, cover } };
    const off = embeddedNote(covered, [{ page: full.content.pages[0] }], { includePaper: true, privacy: keepAll, cover: false }, NOW);
    expect(off.meta.cover).toBeNull();
    const on = embeddedNote(covered, [{ page: full.content.pages[0] }], { includePaper: true, privacy: keepAll, cover: true }, NOW);
    expect(on.meta.cover).toEqual(cover);
    expect(covered.meta.cover).toEqual(cover);
  });

  it("a notebook without a cover embeds none, with the switch on", () => {
    const n = embeddedNote(full, [{ page: full.content.pages[0] }], { includePaper: true, privacy: keepAll, cover: true }, NOW);
    expect(n.meta.cover).toBeNull();
  });

  it("leaves out dates, bookmarks and regions when asked, as the share dialog does", () => {
    const n = embeddedNote(
      full,
      [{ page: full.content.pages[0] }],
      { includePaper: true, privacy: { timestamps: true, bookmarks: true, regions: true, links: false }, cover: false },
      NOW,
    );
    expect(n.meta).toMatchObject({ created_at: NOW, edited_at: NOW });
    expect("created_at" in n.content.pages[0]).toBe(false);
    expect("bookmarked" in n.content.pages[0]).toBe(false);
    expect(n.content.pages[0].regions).toEqual([]);
  });

  it("applies the privacy options to a selection's page too", () => {
    const job: EmbedJob = { page: full.content.pages[0], only: new Set(["a-1"]) };
    const n = embeddedNote(full, [job], { includePaper: true, privacy: { ...keepAll, regions: true }, cover: false }, NOW);
    expect(n.content.pages[0].layers[0].blocks.map((b) => b.id)).toEqual(["a-1"]);
    expect(n.content.pages[0].regions).toEqual([]);
    expect(n.content.pages[0].bookmarked).toBe(true);
  });

  it("drops a selection's PDF unless the export has paper, and keeps it with paper", () => {
    const job: EmbedJob = { page: full.content.pages[0], only: new Set(["a-1"]) };
    const off = embeddedNote(full, [job], { includePaper: false, privacy: keepAll, cover: false }, NOW);
    expect(off.content.pages[0].background_asset).toBeNull();
    expect(off.content.pages[0].background_crop).toBeNull();
    const on = embeddedNote(full, [job], { includePaper: true, privacy: keepAll, cover: false }, NOW);
    expect(on.content.pages[0].background_asset).toBe("a-pdf");
  });

  it("takes each page once, in the order the jobs give", () => {
    const [a, b] = full.content.pages;
    const n = embeddedNote(full, [{ page: b }, { page: a }, { page: b }], { includePaper: true, privacy: keepAll, cover: false }, NOW);
    expect(n.content.pages.map((p) => p.id)).toEqual(["b", "a"]);
  });

  it("does not change the note it is given", () => {
    embeddedNote(full, [{ page: full.content.pages[0] }], { includePaper: true, privacy: { timestamps: true, bookmarks: true, regions: true, links: true }, cover: false }, NOW);
    expect(full.meta.folder).toBe("Uni");
    expect(full.content.pages[0].bookmarked).toBe(true);
    expect(full.content.pages[0].regions).toEqual([{ id: "a-r" }]);
  });
});

describe("links to other notebooks", () => {
  const other = { id: "g1", note: "chem-note", label: "Chem" };
  const linked = {
    type: "Stroke",
    id: "a-3",
    points: [],
    color: "#000000",
    link: other,
  } as unknown as Block;
  const withLink = {
    ...full,
    content: {
      pages: [
        page("a", {
          layers: [{ id: "a-l", blocks: [stroke("a-1"), linked] as unknown as Block[], visible: true, locked: false, name: "L" }],
        }),
      ],
    },
  } as unknown as NoteData;
  const blocksOf = (n: NoteData) => n.content.pages[0].layers[0].blocks;

  it("a whole page's copy leaves the links out when the option is on, and keeps them when off", () => {
    const on = embeddedNote(withLink, [{ page: withLink.content.pages[0] }], { includePaper: true, privacy: { ...keepAll, links: true }, cover: false }, NOW);
    expect(blocksOf(on).map((b) => b.id)).toEqual(["a-1", expect.any(String)]);
    expect(blocksOf(on)[1]).not.toHaveProperty("link");

    const off = embeddedNote(withLink, [{ page: withLink.content.pages[0] }], { includePaper: true, privacy: keepAll, cover: false }, NOW);
    expect(blocksOf(off)[1]).toMatchObject({ id: "a-3", link: other });
  });

  it("a selection's copy applies the option to its selected blocks", () => {
    const job: EmbedJob = { page: withLink.content.pages[0], only: new Set(["a-1", "a-3"]) };
    const on = embeddedNote(withLink, [job], { includePaper: true, privacy: { ...keepAll, links: true }, cover: false }, NOW);
    expect(blocksOf(on)).toHaveLength(2);
    expect(blocksOf(on)[1]).not.toHaveProperty("link");

    const off = embeddedNote(withLink, [job], { includePaper: true, privacy: keepAll, cover: false }, NOW);
    expect(blocksOf(off)[1]).toMatchObject({ id: "a-3", link: other });
  });
});

describe("study progress stays with its owner", () => {
  it("an embedded notebook carries no cards", () => {
    const studied = { ...full, state: { ...full.state, cards: { "card-1": { level: 2, due: 5 } } } } as unknown as NoteData;
    const n = embeddedNote(studied, [{ page: studied.content.pages[0] }], { includePaper: true, privacy: keepAll, cover: false }, NOW);
    expect(n.state.cards).toEqual({});
  });
});
