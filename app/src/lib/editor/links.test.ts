import { describe, expect, it } from "vitest";
import type { Backlink, Block, BlockLink, Layer, Meta, Page } from "#lib/tauri/bindings.ts";
import {
  blockBounds,
  cloneBlock,
  mirrorBlock,
  pasteBlock,
  recolorBlock,
  scaleBlock,
  transformBlock,
  translateBlock,
} from "./blocks";
import {
  absolutizeLinks,
  badgeAnchor,
  blockLink,
  canCarryLink,
  deletedPageNotice,
  editableBlockIds,
  linkGroups,
  linkLabel,
  linkMenuOffer,
  linkTitle,
  linkTargetFor,
  mergeBacklinks,
  newBlockLink,
  noteBacklinks,
  relativizeLinks,
  relinkCopies,
  resolveLink,
  sameTabPage,
  sharedLink,
  unlinkGroup,
  withLink,
  withoutLink,
  type LinkCtx,
} from "./links";

const link = (id: string, extra: Partial<BlockLink> = {}): BlockLink => ({ id, label: "Target", ...extra });

const stroke = (id: string, x: number, extra: { link?: BlockLink } = {}): Block => ({
  type: "Stroke",
  id,
  color: "#000000",
  thickness: 4,
  opacity: 1,
  points: [
    { x, y: 0, pressure: 0.5 },
    { x: x + 100, y: 40, pressure: 0.6 },
  ],
  ...extra,
});

const text = (id: string, x: number, extra: { link?: BlockLink } = {}): Block => ({
  type: "Text",
  id,
  x,
  y: 20,
  width: 200,
  text: "Hello",
  font_size: 20,
  color: "#111111",
  ...extra,
});

const image = (id: string, x: number, extra: { link?: BlockLink } = {}): Block => ({
  type: "Image",
  id,
  x,
  y: 30,
  width: 120,
  height: 80,
  asset: "photo",
  ...extra,
});

const tape = (id: string): Block => ({
  type: "Tape",
  id,
  card_id: "card",
  x: 0,
  y: 0,
  width: 30,
  height: 40,
  color: "#ffee88",
});

const layer = (id: string, blocks: Block[], extra: Partial<Layer> = {}): Layer => ({
  id,
  name: id,
  visible: true,
  locked: false,
  blocks,
  ...extra,
});

describe("blockLink", () => {
  it("reads the link of ink, text and images, and none otherwise", () => {
    const l = link("g");
    expect(blockLink(stroke("s", 0, { link: l }))).toEqual(l);
    expect(blockLink(text("t", 0, { link: l }))).toEqual(l);
    expect(blockLink(image("i", 0, { link: l }))).toEqual(l);
    expect(blockLink(stroke("s", 0))).toBeNull();
    expect(blockLink(tape("k"))).toBeNull();
  });
});

describe("withLink and withoutLink", () => {
  it("link a block with a new id and keep its other fields", () => {
    const b = text("t", 5);
    const out = withLink(b, link("g"));
    expect(out.id).not.toBe("t");
    expect(out).toMatchObject({ type: "Text", x: 5, text: "Hello", link: { id: "g" } });
    expect(blockLink(b)).toBeNull();
  });

  it("remove the link, with a new id, and leave no key behind", () => {
    const b = stroke("s", 0, { link: link("g") });
    const out = withoutLink(b);
    expect(out.id).not.toBe("s");
    expect("link" in out).toBe(false);
    expect(blockLink(b)).toEqual(link("g"));
  });

  it("return other blocks as they are", () => {
    const k = tape("k");
    expect(withLink(k, link("g"))).toBe(k);
    expect(withoutLink(k)).toBe(k);
  });
});

describe("linkGroups", () => {
  it("groups the linked blocks of one link id over layers, with the union of their bounds", () => {
    const layers = [
      layer("a", [stroke("s1", 0, { link: link("g") }), stroke("plain", 500)]),
      layer("b", [image("i1", 300, { link: link("g") })]),
    ];
    const [group, ...rest] = linkGroups(layers);
    expect(rest).toEqual([]);
    expect(group.id).toBe("g");
    expect(group.link).toEqual(link("g"));
    expect(group.blocks).toEqual([
      { layerId: "a", blockId: "s1", locked: false },
      { layerId: "b", blockId: "i1", locked: false },
    ]);
    const s = blockBounds(stroke("s1", 0))!;
    const i = blockBounds(image("i1", 300))!;
    expect(group.bounds.min).toEqual({ x: Math.min(s.min.x, i.min.x), y: Math.min(s.min.y, i.min.y) });
    expect(group.bounds.max).toEqual({ x: Math.max(s.max.x, i.max.x), y: Math.max(s.max.y, i.max.y) });
  });

  it("ignores hidden layers and layers that are not content", () => {
    const layers = [
      layer("hidden", [stroke("s1", 0, { link: link("hidden-g") })], { visible: false }),
      layer("pdf", [], { kind: "pdf" }),
      layer("shown", [stroke("s2", 0, { link: link("g") })]),
    ];
    expect(linkGroups(layers).map((g) => g.id)).toEqual(["g"]);
  });

  it("keeps the blocks of a locked layer in the group, marked locked, which menus leave alone", () => {
    const layers = [
      layer("open", [stroke("s1", 0, { link: link("g") })]),
      layer("locked", [image("i1", 300, { link: link("g") })], { locked: true }),
    ];
    const [group] = linkGroups(layers);
    expect(group.blocks).toEqual([
      { layerId: "open", blockId: "s1", locked: false },
      { layerId: "locked", blockId: "i1", locked: true },
    ]);
    expect(editableBlockIds(group)).toEqual(["s1"]);
  });

  it("has no editable blocks when every layer of the group is locked", () => {
    const layers = [layer("locked", [stroke("s1", 0, { link: link("g") })], { locked: true })];
    expect(editableBlockIds(linkGroups(layers)[0])).toEqual([]);
  });

  it("keeps the same answer for the same layers", () => {
    const layers = [layer("a", [text("t", 0, { link: link("g") })])];
    expect(linkGroups(layers)).toEqual(linkGroups(layers));
  });
});

describe("badgeAnchor", () => {
  it("is just outside the top-left corner of the bounds", () => {
    const bounds = blockBounds(image("i", 100, { link: link("g") }))!;
    const p = badgeAnchor(bounds);
    expect(p.x).toBeLessThan(bounds.min.x);
    expect(p.y).toBeLessThan(bounds.min.y);
    expect(bounds.min.x - p.x).toBeLessThan(24);
  });
});

describe("relinkCopies", () => {
  it("gives each old group one new id, and the blocks of a group stay together", () => {
    const copies = [
      stroke("c1", 0, { link: link("g") }),
      stroke("c2", 0, { link: link("g") }),
      stroke("c3", 0, { link: link("h") }),
      stroke("c4", 0),
    ];
    const out = relinkCopies(copies);
    const ids = out.map((b) => blockLink(b)?.id);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[0]).not.toBe("g");
    expect(ids[2]).not.toBe(ids[0]);
    expect(out[3]).toBe(copies[3]);
  });

  it("keeps block ids, and a second call gives new group ids", () => {
    const copies = [stroke("c1", 0, { link: link("g") })];
    const once = relinkCopies(copies);
    const twice = relinkCopies(copies);
    expect(once[0].id).toBe("c1");
    expect(blockLink(once[0])!.id).not.toBe(blockLink(twice[0])!.id);
  });

  it("uses one shared map across calls, so a group split over calls stays one", () => {
    const fresh = new Map<string, string>();
    const a = relinkCopies([stroke("c1", 0, { link: link("g") })], fresh);
    const b = relinkCopies([image("c2", 0, { link: link("g") })], fresh);
    expect(blockLink(a[0])!.id).toBe(blockLink(b[0])!.id);
  });
});

describe("absolutizeLinks and relativizeLinks", () => {
  const here = stroke("h", 0, { link: link("g") });
  const other = stroke("o", 0, { link: link("g", { note: "other" }) });
  const plain = stroke("p", 0);

  it("name the source note for a link to this note, and keep other links", () => {
    const [a, b, c] = absolutizeLinks([here, other, plain], "src");
    expect(blockLink(a)).toEqual(link("g", { note: "src" }));
    expect(blockLink(b)).toEqual(link("g", { note: "other" }));
    expect(c).toBe(plain);
    expect(a.id).toBe("h");
  });

  it("leave links as they are for an empty source id", () => {
    const out = absolutizeLinks([here], "");
    expect(blockLink(out[0])).toEqual(link("g"));
  });

  it("drop the note name when pasted back into that note", () => {
    const absolute = absolutizeLinks([here], "src");
    const [back] = relativizeLinks(absolute, "src");
    expect(blockLink(back)).toEqual(link("g"));
    expect("note" in blockLink(back)!).toBe(false);
    expect(back.id).toBe("h");
  });

  it("keep a link to another note, and the blocks without links", () => {
    const [kept, same] = relativizeLinks([other, plain], "src");
    expect(blockLink(kept)).toEqual(link("g", { note: "other" }));
    expect(same).toBe(plain);
  });

  it("change nothing for an empty target id", () => {
    const blocks = [here];
    expect(relativizeLinks(blocks, "")).toBe(blocks);
  });
});

describe("resolveLink", () => {
  const ctx: LinkCtx = {
    noteId: "me",
    tabs: [
      { index: 0, noteId: "me" },
      { index: 2, noteId: "open", path: "C:\\notes\\open.rnpf" },
    ],
    files: [
      { id: "lib", path: "C:\\notes\\copy.rnpf", edited_at: "2026-12-01T10:00:00Z" },
      { id: "lib", path: "C:\\notes\\lib.rnpf", edited_at: "2026-11-01T10:00:00Z" },
      { id: "dup", path: "C:\\old\\dup (1).rnpf", edited_at: "2026-12-05T10:00:00Z" },
      { id: "dup", path: "C:\\new\\dup-2.rnpf", edited_at: "2026-12-06T10:00:00Z" },
      { id: "dup", path: "C:\\new\\dup-3.rnpf", edited_at: "2026-01-01T10:00:00Z" },
    ],
  };

  it("is here for no note, or this note's id, with the page", () => {
    expect(resolveLink(link("x"), ctx)).toEqual({ kind: "here" });
    expect(resolveLink(link("x", { note: "me", page: "p3" }), ctx)).toEqual({ kind: "here", pageId: "p3" });
    expect(resolveLink(link("x", { page: null }), ctx)).toEqual({ kind: "here", pageId: undefined });
  });

  it("finds a note open in a tab of this window before the library", () => {
    expect(resolveLink(link("x", { note: "open", page: "p" }), ctx)).toEqual({ kind: "tab", tab: 2, pageId: "p" });
  });

  it("finds a library file by id, preferring the one named <id>.rnpf", () => {
    expect(resolveLink(link("x", { note: "lib" }), ctx)).toEqual({ kind: "file", path: "C:\\notes\\lib.rnpf" });
  });

  it("falls back to the most recently edited file of the id", () => {
    const got = resolveLink(link("x", { note: "dup", page: "p" }), ctx);
    expect(got).toEqual({ kind: "file", path: "C:\\new\\dup-2.rnpf", pageId: "p" });
  });

  it("is missing when no tab or file has the id", () => {
    expect(resolveLink(link("x", { note: "gone" }), ctx)).toEqual({ kind: "missing" });
  });
});

describe("linkLabel", () => {
  it("joins the title and the page", () => {
    expect(linkLabel("Biology", "Page 3")).toBe("Biology · Page 3");
    expect(linkLabel("Biology")).toBe("Biology");
  });

  it("keeps at most 200 characters, counting a character as a code point", () => {
    const long = linkLabel("🙂".repeat(300));
    expect(Array.from(long)).toHaveLength(200);
    expect(long.endsWith("…")).toBe(true);
    expect(linkLabel("a".repeat(200))).toBe("a".repeat(200));
  });
});

describe("linkTitle", () => {
  const ctx: LinkCtx = {
    noteId: "me",
    tabs: [
      { index: 0, noteId: "me", title: "Chem" },
      { index: 2, noteId: "open", path: "C:\\notes\\open.rnpf", title: "  " },
    ],
    files: [{ id: "lib", path: "C:\\notes\\lib.rnpf", edited_at: "2026-11-01T10:00:00Z", title: "Physics" }],
  };

  it("is the current title of the note it leads to", () => {
    expect(linkTitle(link("a", { label: "Old name" }), ctx)).toBe("Chem");
    expect(linkTitle(link("b", { note: "lib", label: "Old name" }), ctx)).toBe("Physics");
  });

  it("keeps the page part of the label when the link names a page", () => {
    expect(linkTitle(link("a", { page: "p3", label: "Old name · Page 3" }), ctx)).toBe("Chem · Page 3");
    expect(linkTitle(link("a", { label: "Old name · Page 3" }), ctx)).toBe("Chem");
  });

  it("says Untitled for a note with no title now", () => {
    expect(linkTitle(link("c", { note: "open", label: "Was" }), ctx)).toBe("Untitled");
  });

  it("falls back to the stored label when the target is missing", () => {
    expect(linkTitle(link("d", { note: "gone", page: "p1", label: "Lost · Page 2" }), ctx)).toBe("Lost · Page 2");
  });

  it("falls back to the stored label when the context gives no title", () => {
    const bare: LinkCtx = { noteId: "me", tabs: [{ index: 0, noteId: "me" }], files: [] };
    expect(linkTitle(link("e", { label: "Kept" }), bare)).toBe("Kept");
  });
});

describe("noteBacklinks", () => {
  const meta = (id: string, title: string): Meta =>
    ({ id, title, folder: "Biology", created_at: "0", edited_at: "0", tags: [] }) as Meta;
  const pageWith = (id: string, blocks: Block[], extra: Partial<Layer> = {}): Page =>
    ({
      id,
      name: `Page ${id}`,
      section: null,
      layers: [layer("l", blocks, extra)],
    }) as Page;

  const note = {
    meta: meta("A", "Lecture"),
    pages: [
      pageWith("a1", [text("t1", 0, { link: link("x", { page: "a2" }) })]),
      pageWith("a2", [
        text("t2", 0, { link: link("x") }),
        text("t3", 0, { link: link("x") }),
        text("t4", 0, { link: link("B", { note: "B" }) }),
      ], { visible: false }),
    ],
  };

  it("lists each link to the note on its page, with the page it goes to", () => {
    const rows = noteBacklinks(note, "a.rnpf", "A");
    expect(rows).toEqual([
      {
        path: "a.rnpf",
        note_id: "A",
        title: "Lecture",
        folder: "Biology",
        page_id: "a1",
        page_index: 0,
        page_name: "Page a1",
        target_page: "a2",
      },
      {
        path: "a.rnpf",
        note_id: "A",
        title: "Lecture",
        folder: "Biology",
        page_id: "a2",
        page_index: 1,
        page_name: "Page a2",
        target_page: null,
      },
    ]);
  });

  it("counts a link with no note as a link to its own note, on a hidden layer too", () => {
    const rows = noteBacklinks(
      { meta: meta("B", "Summary"), pages: [pageWith("b1", [stroke("s", 0, { link: link("B") })], { visible: false })] },
      "b.rnpf",
      "B",
    );
    expect(rows.map((r) => [r.page_id, r.target_page])).toEqual([["b1", null]]);
  });

  it("lists a target once per page, as the index does", () => {
    const rows = noteBacklinks(note, "a.rnpf", "A");
    expect(rows.filter((r) => r.page_id === "a2")).toHaveLength(1);
  });

  it("lists one row per target page of a page, whether the link names the note or not", () => {
    // "No note" and "this note's id" are one link to p on this page: one row, then the other target q.
    const same = {
      meta: meta("A", "Lecture"),
      pages: [
        pageWith("c1", [
          text("t1", 0, { link: link("x", { note: "A", page: "p" }) }),
          text("t2", 0, { link: link("y", { page: "p" }) }),
          text("t3", 0, { link: link("z", { page: "q" }) }),
        ]),
      ],
    };
    const rows = noteBacklinks(same, "c.rnpf", "A");
    expect(rows.map((r) => [r.page_id, r.target_page])).toEqual([
      ["c1", "p"],
      ["c1", "q"],
    ]);
  });

  it("lists a link that names the target note, from another note", () => {
    const named = pageWith("n1", [text("t", 0, { link: link("x", { note: "A" }) })]);
    const rows = noteBacklinks({ meta: meta("B", "Summary"), pages: [named] }, "b.rnpf", "A");
    expect(rows.map((r) => r.note_id)).toEqual(["B"]);
  });

  it("is empty for no target id", () => {
    expect(noteBacklinks(note, "a.rnpf", "")).toEqual([]);
  });
});

describe("mergeBacklinks", () => {
  const row = (note_id: string, page_id: string, target_page: string | null): Backlink => ({
    path: `${note_id}.rnpf`,
    note_id,
    title: note_id,
    folder: null,
    page_id,
    page_index: 0,
    page_name: page_id,
    target_page,
  });

  it("replaces the indexed rows of the notes open here, and puts the current page's rows first", () => {
    const indexed = [row("B", "b1", "p1"), row("C", "c1", "p1"), row("B", "b2", null)];
    const local = [{ noteId: "B", rows: [row("B", "bl", "p2"), row("B", "bm", "p1")] }];
    const got = mergeBacklinks(indexed, local, "p1").map((r) => r.page_id);
    expect(got).toEqual(["c1", "bm", "bl"]);
    expect(mergeBacklinks(indexed, local, "p9").map((r) => r.page_id)).toEqual(["c1", "bl", "bm"]);
  });

  it("keeps the first rows of a note listed twice in one window", () => {
    const local = [
      { noteId: "B", rows: [row("B", "first", null)] },
      { noteId: "B", rows: [row("B", "second", null)] },
    ];
    expect(mergeBacklinks([], local).map((r) => r.page_id)).toEqual(["first"]);
  });

  it("drops the indexed rows of a copy that shares the open note's id, even with nothing open in it", () => {
    const copy: Backlink = { ...row("A", "copyPage", null), path: "C:\\notes\\copy of A.rnpf" };
    expect(mergeBacklinks([copy], [{ noteId: "A", rows: [] }], null)).toEqual([]);
  });

  it("keeps the order of the rows when no page is current", () => {
    const indexed = [row("B", "b1", "p1"), row("C", "c1", null)];
    expect(mergeBacklinks(indexed, [], null)).toEqual(indexed);
  });
});

describe("block transforms keep the link", () => {
  const l = link("g", { note: "other", page: "p" });
  const from = { x: 0, y: 0 };
  const sources: Block[] = [
    stroke("s", 10, { link: l }),
    text("t", 10, { link: l }),
    image("i", 10, { link: l }),
  ];
  const transforms: [string, (b: Block) => Block][] = [
    ["translate", (b) => translateBlock(b, 5, 7)],
    ["clone", cloneBlock],
    ["paste, not cut", (b) => pasteBlock(b, 16, 16, { cut: false, cardIdsInNote: new Set() })],
    ["paste, cut", (b) => pasteBlock(b, 16, 16, { cut: true, cardIdsInNote: new Set() })],
    ["scale", (b) => scaleBlock(b, 2, from)],
    ["scale per axis", (b) => scaleBlock(b, { x: 2, y: 1 }, from)],
    ["scale keeping widths", (b) => scaleBlock(b, 2, from, { keepWidths: true })],
    [
      "transform",
      (b) => transformBlock(b, { from, to: { x: 40, y: 10 }, scale: 1.5, angle: 0.3 }),
    ],
    ["transform keeping widths", (b) => transformBlock(b, { from, to: from, scale: 0.5, angle: 0 }, { keepWidths: true })],
    ["mirror x", (b) => mirrorBlock(b, "x", { x: 50, y: 50 })],
    ["mirror y", (b) => mirrorBlock(b, "y", { x: 50, y: 50 })],
    ["recolour", (b) => recolorBlock(b, "#ff0000")],
  ];

  for (const [name, run] of transforms)
    it(`${name} keeps the link of ink, text and images`, () => {
      for (const b of sources) expect(blockLink(run(b))).toEqual(l);
    });
});

describe("newBlockLink", () => {
  it("keeps the id and label, and leaves out the fields a target does not name", () => {
    expect(newBlockLink({ label: "Notes · Page 2", note: "n1", page: "p2" }, "g")).toEqual({
      id: "g",
      label: "Notes · Page 2",
      note: "n1",
      page: "p2",
    });
    const whole = newBlockLink({ label: "Notes" }, "g");
    expect(whole).toEqual({ id: "g", label: "Notes" });
    expect("note" in whole).toBe(false);
    expect("page" in whole).toBe(false);
  });
});

describe("linkTargetFor", () => {
  it("names no note for the open note, so the link stays with its copies", () => {
    expect(linkTargetFor({ noteId: "me", title: "Maths", pageId: "p1", pageNumber: 3 }, "me")).toEqual({
      note: undefined,
      page: "p1",
      label: "Maths · Page 3",
    });
  });

  it("names another note, and its page, and leaves the page out for a whole notebook", () => {
    expect(linkTargetFor({ noteId: "other", title: "Physics", pageId: "p9", pageNumber: 1 }, "me")).toEqual({
      note: "other",
      page: "p9",
      label: "Physics · Page 1",
    });
    expect(linkTargetFor({ noteId: "other", title: "Physics" }, "me")).toEqual({
      note: "other",
      page: undefined,
      label: "Physics",
    });
  });

  it("labels an untitled note \"Untitled\", and trims the title", () => {
    expect(linkTargetFor({ noteId: "x", title: "  " }, "me").label).toBe("Untitled");
    expect(linkTargetFor({ noteId: "x", title: " Ideas " }, "me").label).toBe("Ideas");
  });
});

describe("sharedLink", () => {
  it("is the link when every linkable block has the same group", () => {
    const l = link("g1");
    expect(sharedLink([stroke("a", 0, { link: l }), text("b", 50, { link: l })])).toEqual(l);
  });

  it("is null when a linkable block has no link, or two groups are selected", () => {
    expect(sharedLink([stroke("a", 0, { link: link("g1") }), stroke("b", 50)])).toBeNull();
    expect(sharedLink([stroke("a", 0, { link: link("g1") }), stroke("b", 50, { link: link("g2") })])).toBeNull();
  });

  it("ignores tape, and is null when nothing selected can carry a link", () => {
    expect(sharedLink([tape("t"), stroke("a", 0, { link: link("g1") })])).toEqual(link("g1"));
    expect(sharedLink([tape("t")])).toBeNull();
    expect(sharedLink([])).toBeNull();
  });
});

describe("canCarryLink", () => {
  it("is true for ink, text and images only", () => {
    expect(canCarryLink(stroke("a", 0))).toBe(true);
    expect(canCarryLink(text("b", 0))).toBe(true);
    expect(canCarryLink(image("c", 0))).toBe(true);
    expect(canCarryLink(tape("t"))).toBe(false);
  });
});

describe("linkMenuOffer", () => {
  it("offers Link… only for something that can carry a link, in an editable tab", () => {
    expect(linkMenuOffer({ canLink: true, link: null, viewOnly: false })).toEqual({ link: true, open: false, remove: false });
    expect(linkMenuOffer({ canLink: false, link: null, viewOnly: false }).link).toBe(false);
    expect(linkMenuOffer({ canLink: true, link: null, viewOnly: true }).link).toBe(false);
  });

  it("offers Open link for a shared link, also in a view-only tab, but Remove link only when editable", () => {
    expect(linkMenuOffer({ canLink: true, link: link("g"), viewOnly: false })).toEqual({ link: true, open: true, remove: true });
    expect(linkMenuOffer({ canLink: true, link: link("g"), viewOnly: true })).toEqual({ link: false, open: true, remove: false });
  });
});

describe("unlinkGroup", () => {
  it("removes the link of one group, with new ids, and leaves the other blocks", () => {
    const blocks = [stroke("a", 0, { link: link("g1") }), stroke("b", 50, { link: link("g2") }), tape("t")];
    const out = unlinkGroup(blocks, "g1");
    expect(out[0].id).not.toBe("a");
    expect(blockLink(out[0])).toBeNull();
    expect(out[1]).toBe(blocks[1]);
    expect(out[2]).toBe(blocks[2]);
  });

  it("returns the same array when no block has the group", () => {
    const blocks = [stroke("a", 0)];
    expect(unlinkGroup(blocks, "g1")).toBe(blocks);
  });
});

describe("sameTabPage", () => {
  it("is true for the same tab at the same page", () => {
    expect(sameTabPage({ tab: "t1", page: 2 }, { tab: "t1", page: 2 })).toBe(true);
  });

  it("is false once the tab or the page has changed", () => {
    expect(sameTabPage({ tab: "t1", page: 2 }, { tab: "t2", page: 2 })).toBe(false);
    expect(sameTabPage({ tab: "t1", page: 2 }, { tab: "t1", page: 3 })).toBe(false);
    expect(sameTabPage({ tab: undefined, page: 0 }, { tab: "t1", page: 0 })).toBe(false);
  });
});

describe("deletedPageNotice", () => {
  it("says nothing when no page was named or the page is there", () => {
    expect(deletedPageNotice("tab", undefined, false)).toBeNull();
    expect(deletedPageNotice("tab", "p1", true)).toBeNull();
  });

  it("says the page was deleted, and where the notebook is", () => {
    expect(deletedPageNotice("here", "p1", false)).toBe("The linked page was deleted, so the notebook stays where it is.");
    expect(deletedPageNotice("file", "p1", false)).toBe("The linked page was deleted, so the notebook opened where it was left.");
  });
});
