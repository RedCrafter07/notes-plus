import { describe, expect, it } from "vitest";
import type { Backlink, BlockLink, Meta, Page } from "#lib/tauri/bindings.ts";
import { backlinkAim, backlinkKey, backlinkRef, backlinkRow, openTabBacklinks, outgoingRows } from "./linksPanel";
import type { LinkCtx } from "./links";

const link = (id: string, extra: Partial<BlockLink> = {}): BlockLink => ({ id, label: "Target", ...extra });

const row = (extra: Partial<Backlink> = {}): Backlink => ({
  path: "C:\\notes\\b.rnpf",
  note_id: "B",
  title: "Biology",
  folder: null,
  page_id: "b1",
  page_index: 2,
  page_name: "Cells",
  target_page: "p1",
  ...extra,
});

describe("outgoingRows", () => {
  const ctx: LinkCtx = {
    noteId: "me",
    tabs: [{ index: 0, noteId: "me", title: "Chem" }],
    files: [{ id: "lib", path: "C:\\notes\\lib.rnpf", edited_at: "2026-11-01T10:00:00Z", title: "Physics" }],
  };

  it("keeps the order of the groups and adds what each shows now", () => {
    const groups = [
      { id: "g1", link: link("g1", { note: "lib", label: "Old" }), bounds: 1, blocks: [] },
      { id: "g2", link: link("g2", { page: "p3", label: "Chem · Page 3" }), bounds: 2, blocks: [] },
    ];
    const rows = outgoingRows(groups, ctx);
    expect(rows.map((r) => r.id)).toEqual(["g1", "g2"]);
    expect(rows.map((r) => r.text)).toEqual(["Physics", "Chem · Page 3"]);
    expect(rows.every((r) => !r.missing)).toBe(true);
    expect(rows[0].bounds).toBe(1);
  });

  it("writes Missing: with the stored label for a gone target", () => {
    const rows = outgoingRows([{ id: "g", link: link("g", { note: "gone", label: "Lost notes" }) }], ctx);
    expect(rows[0]).toMatchObject({ text: "Missing: Lost notes", missing: true });
  });
});

describe("backlinkKey", () => {
  it("is the same for a row that is listed again, and different for each linking page and target page", () => {
    expect(backlinkKey(row())).toBe(backlinkKey(row()));
    expect(backlinkKey(row({ page_id: "b2" }))).not.toBe(backlinkKey(row()));
    expect(backlinkKey(row({ target_page: "p2" }))).not.toBe(backlinkKey(row()));
    expect(backlinkKey(row({ target_page: null }))).not.toBe(backlinkKey(row())); // a whole-notebook link
  });
});

describe("backlinkAim", () => {
  it("is the notebook for a link with no page, this page for the open page, else another page", () => {
    expect(backlinkAim(row({ target_page: null }), "p1")).toBe("notebook");
    expect(backlinkAim(row({ target_page: "p1" }), "p1")).toBe("this-page");
    expect(backlinkAim(row({ target_page: "p2" }), "p1")).toBe("other-page");
    expect(backlinkAim(row({ target_page: "p1" }), null)).toBe("other-page");
  });
});

describe("backlinkRow", () => {
  it("gives the notebook title and the linking page, with where it points", () => {
    expect(backlinkRow(row(), "p1")).toEqual({
      title: "Biology",
      meta: "Cells · Links to this page",
      aim: "this-page",
    });
  });

  it("uses the page number for an unnamed page, and Untitled for a notebook with no title", () => {
    const got = backlinkRow(row({ page_name: "  ", title: " ", target_page: null }), "p1");
    expect(got).toEqual({ title: "Untitled", meta: "Page 3 · Links to the whole notebook", aim: "notebook" });
  });
});

describe("backlinkRef", () => {
  it("names the row's file, note and page, with the page number counted from 1", () => {
    expect(backlinkRef(row())).toEqual({
      path: "C:\\notes\\b.rnpf",
      note_id: "B",
      note_title: "Biology",
      page_id: "b1",
      page_number: 3,
    });
  });
});

describe("openTabBacklinks", () => {
  // A page with one stroke that links to `to` (a note, and optionally a page of it).
  const page = (id: string, to?: { note?: string; page?: string }): Page =>
    ({
      id,
      name: id,
      layers: [
        {
          id: `l-${id}`,
          visible: true,
          locked: false,
          name: "Ink",
          blocks: to ? [{ type: "Stroke", id: `s-${id}`, link: { id: `k-${id}`, label: "x", ...to } }] : [],
        },
      ],
    }) as unknown as Page;
  const meta = (id: string): Meta =>
    ({ id, title: id, created_at: "", edited_at: "", folder: null, tags: [] }) as Meta;

  it("counts each open tab's links to the note, with the path it was saved to (\"\" when unsaved)", () => {
    const tabs = [
      { meta: meta("B"), pages: [page("b1", { note: "A", page: "pa" })], path: "C:\\notes\\b.rnpf" },
      { meta: meta("C"), pages: [page("c1", { note: "A" })], path: undefined },
      { meta: meta("D"), pages: [page("d1", { note: "E" })] },
    ];
    const got = openTabBacklinks(tabs, "A");
    expect(got.map((g) => g.noteId)).toEqual(["B", "C", "D"]);
    expect(got[0].rows).toEqual([
      expect.objectContaining({ note_id: "B", path: "C:\\notes\\b.rnpf", page_id: "b1", target_page: "pa" }),
    ]);
    expect(got[1].rows).toEqual([expect.objectContaining({ note_id: "C", path: "", target_page: null })]);
    expect(got[2].rows).toEqual([]);
  });
});
