import { describe, expect, it } from "vitest";
import type { Block, Page } from "#lib/tauri/bindings.ts";
import { applyPatch, makePatch } from "./delta";

const stroke = (id: string): Block =>
  ({ type: "Stroke", id, points: [{ x: 1, y: 2, pressure: 0.5 }] }) as unknown as Block;

function page(id: string, layers: { id: string; blocks: Block[]; visible?: boolean }[], name = "One") {
  return {
    id,
    name,
    width: 100,
    height: 100,
    background_color: "#fff",
    layers: layers.map((l) => ({ visible: true, locked: false, name: l.id, ...l })),
  } as unknown as Page;
}

describe("makePatch", () => {
  it("is null for a different page", () => {
    expect(makePatch(page("a", []), page("b", []))).toBeNull();
  });

  it("names the blocks by id and sends only the new ones", () => {
    const old = stroke("old");
    const sent = page("p", [{ id: "ink", blocks: [old] }]);
    const next = page("p", [{ id: "ink", blocks: [old, stroke("new")] }]);

    const patch = makePatch(sent, next)!;
    expect(patch.pageId).toBe("p");
    expect(patch.layers).toHaveLength(1);
    expect(patch.layers[0].ids).toEqual(["old", "new"]);
    expect(patch.layers[0].added.map((b) => b.id)).toEqual(["new"]);
  });

  it("keeps page and layer fields without their block lists", () => {
    const next = page("p", [{ id: "ink", blocks: [] }], "Renamed");
    const patch = makePatch(page("p", [{ id: "ink", blocks: [] }]), next)!;
    expect(patch.fields).not.toHaveProperty("layers");
    expect(patch.fields.name).toBe("Renamed");
    expect(patch.layers[0].fields).not.toHaveProperty("blocks");
    expect(patch.layers[0].fields.name).toBe("ink");
  });

  it("treats a block that moved to another layer as known", () => {
    const b = stroke("moved");
    const sent = page("p", [
      { id: "a", blocks: [b] },
      { id: "b", blocks: [] },
    ]);
    const next = page("p", [
      { id: "a", blocks: [] },
      { id: "b", blocks: [b] },
    ]);
    const patch = makePatch(sent, next)!;
    expect(patch.layers[1].ids).toEqual(["moved"]);
    expect(patch.layers[1].added).toEqual([]);
  });
});

describe("applyPatch", () => {
  it("rebuilds the next page from the sent one", () => {
    const a = stroke("a");
    const b = stroke("b");
    const sent = page("p", [
      { id: "ink", blocks: [a] },
      { id: "other", blocks: [] },
    ]);
    const next = page(
      "p",
      [
        { id: "ink", blocks: [a, b] },
        { id: "other", blocks: [] },
      ],
      "Renamed",
    );

    const out = applyPatch(sent, makePatch(sent, next)!);
    expect(out).toEqual(next);
  });

  it("drops removed blocks and keeps the order", () => {
    const a = stroke("a");
    const b = stroke("b");
    const c = stroke("c");
    const sent = page("p", [{ id: "ink", blocks: [a, b, c] }]);
    const next = page("p", [{ id: "ink", blocks: [c, a] }]);

    const out = applyPatch(sent, makePatch(sent, next)!)!;
    expect(out.layers[0].blocks.map((x) => x.id)).toEqual(["c", "a"]);
  });

  it("does not change the page it patches", () => {
    const a = stroke("a");
    const sent = page("p", [{ id: "ink", blocks: [a] }]);
    const before = JSON.stringify(sent);
    const next = page("p", [{ id: "ink", blocks: [a, stroke("b")] }]);

    const out = applyPatch(sent, makePatch(sent, next)!);
    expect(out).not.toBe(sent);
    expect(JSON.stringify(sent)).toBe(before);
  });

  it("is null for another page id", () => {
    const sent = page("p", []);
    const patch = makePatch(page("p", []), page("p", []))!;
    expect(applyPatch(page("q", []), patch)).toBeNull();
    expect(applyPatch(sent, { ...patch, pageId: "q" })).toBeNull();
  });

  it("is null when a named block is unknown", () => {
    const sent = page("p", [{ id: "ink", blocks: [stroke("a")] }]);
    const next = page("p", [{ id: "ink", blocks: [stroke("a"), stroke("b")] }]);
    const patch = makePatch(sent, next)!;
    // Applying to an older page that lacks the added block must fail.
    expect(applyPatch(page("p", [{ id: "ink", blocks: [] }]), patch)).toBeNull();
  });
});
