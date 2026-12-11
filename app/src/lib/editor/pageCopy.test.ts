import { describe, expect, it } from "vitest";
import type { Page } from "#lib/tauri/bindings.ts";
import { absolutizePage, freshCopy, isPasteBack, keptPageIds, pageAssets, relativizePage } from "./pageCopy";
import { blockLink } from "./links";

const page: Page = {
  id: "p",
  section: null,
  name: "Lecture",
  width: 794,
  height: 1123,
  pattern: null,
  pattern_scale: 24,
  pattern_color: "#ddd",
  background_color: "#fff",
  background_asset: "scan",
  regions: [{ id: "r", format: "free", x: 0, y: 0, width: 10, height: 10 } as Page["regions"][number]],
  layers: [
    {
      id: "l",
      name: "Layer 1",
      visible: true,
      locked: false,
      blocks: [
        { type: "Image", id: "i", asset: "photo", x: 0, y: 0, width: 1, height: 1 },
        { type: "Image", id: "j", asset: "scan", x: 0, y: 0, width: 1, height: 1 },
        { type: "Text", id: "t", x: 0, y: 0, width: 10, text: "hi", font_size: 16, color: "#000" },
      ],
    },
  ],
};

describe("page copies", () => {
  it("lists each attachment a page uses once", () => {
    expect(pageAssets([page, page]).sort()).toEqual(["photo", "scan"]);
  });

  it("gives layers, blocks and regions fresh ids, keeping their content", () => {
    const c = freshCopy(page);
    expect(c.layers[0].id).not.toBe("l");
    expect(c.layers[0].blocks.map((b) => b.id)).not.toContain("i");
    expect(c.regions[0].id).not.toBe("r");
    expect(c.layers[0].blocks.map((b) => b.type)).toEqual(["Image", "Image", "Text"]);
    expect(c.background_asset).toBe("scan");
  });
});

describe("copying a page with tape", () => {
  const tapePage: Page = {
    ...page,
    layers: [
      {
        ...page.layers[0],
        blocks: [{ type: "Tape", id: "k", card_id: "card-1", x: 1, y: 2, width: 30, height: 40, color: "#ffee88" }],
      },
    ],
  };

  it("gives each tape a new card, so its progress is not shared with the original", () => {
    const c = freshCopy(tapePage);
    const [tape] = c.layers[0].blocks;
    expect(tape).toMatchObject({ type: "Tape", x: 1, y: 2, width: 30, height: 40 });
    expect(tape).not.toMatchObject({ card_id: "card-1" });
    expect(tape.id).not.toBe("k");
  });

  it("leaves the original page's tape with its card", () => {
    freshCopy(tapePage);
    expect(tapePage.layers[0].blocks[0]).toMatchObject({ id: "k", card_id: "card-1" });
  });

  it("keeps a cut tape's card when the note has no tape with it", () => {
    const c = freshCopy(tapePage, new Map(), new Set());
    expect(c.layers[0].blocks[0]).toMatchObject({ card_id: "card-1" });
    expect(c.layers[0].blocks[0].id).not.toBe("k");
  });

  it("gives a new card when the note still holds the cut tape's card", () => {
    const c = freshCopy(tapePage, new Map(), new Set(["card-1"]));
    expect(c.layers[0].blocks[0]).not.toMatchObject({ card_id: "card-1" });
  });
});

const linked = (id: string, group: string, note?: string) =>
  ({
    type: "Text",
    id,
    x: 0,
    y: 0,
    width: 10,
    text: "link",
    font_size: 16,
    color: "#000",
    link: { id: group, label: "Target", ...(note ? { note } : {}) },
  }) as const;

const linkedPage = (id: string, blocks: Page["layers"][number]["blocks"]): Page => ({
  ...page,
  id,
  layers: [{ ...page.layers[0], blocks }],
});

describe("links on copied pages", () => {
  const source = linkedPage("p1", [linked("a", "g"), linked("b", "g", "other"), linked("c", "h")]);

  it("name the source note for links to this note, and keep other links", () => {
    const got = absolutizePage(source, "src").layers[0].blocks;
    expect(got.map((b) => blockLink(b)?.note)).toEqual(["src", "other", "src"]);
    expect(got[0].id).toBe("a");
  });

  it("point links back at this note when pasted into it", () => {
    const absolute = absolutizePage(source, "src");
    const got = relativizePage(absolute, "src").layers[0].blocks;
    expect(got.map((b) => blockLink(b)?.note)).toEqual([undefined, "other", undefined]);
  });

  it("give a copy's link groups fresh ids, one per old group, across pages", () => {
    const fresh = new Map<string, string>();
    const one = freshCopy(source, fresh).layers[0].blocks.map((b) => blockLink(b)?.id);
    const two = freshCopy(linkedPage("p2", [linked("d", "g")]), fresh).layers[0].blocks.map((b) => blockLink(b)?.id);
    expect(one[0]).toBe(one[1]);
    expect(one[0]).not.toBe("g");
    expect(two[0]).toBe(one[0]);
    expect(one[2]).not.toBe(one[0]);
  });

  it("keeps the links of a copy", () => {
    const got = freshCopy(source).layers[0].blocks.map((b) => blockLink(b)?.id);
    expect(got[2]).toBeDefined();
    expect(got.every((id) => id !== undefined)).toBe(true);
  });
});

describe("the paste back of a cut", () => {
  it("is a paste into the note the pages were cut from only", () => {
    expect(isPasteBack("n1", "n1")).toBe(true);
    expect(isPasteBack("n1", "n2")).toBe(false);
  });

  it("is never a paste of a copy", () => {
    expect(isPasteBack(null, "n1")).toBe(false);
  });
});

describe("keeping page ids on paste", () => {
  const pages = [linkedPage("p1", []), linkedPage("p2", [])];

  it("keeps a cut page's id when the note has no page with it", () => {
    expect([...keptPageIds(pages, { cut: true, idsInNote: new Set(["p9"]) })]).toEqual(["p1", "p2"]);
  });

  it("keeps only the ids the note lacks", () => {
    expect([...keptPageIds(pages, { cut: true, idsInNote: new Set(["p2"]) })]).toEqual(["p1"]);
  });

  it("gives a copy, not a cut, new ids", () => {
    expect(keptPageIds(pages, { cut: false, idsInNote: new Set() }).size).toBe(0);
  });
});
