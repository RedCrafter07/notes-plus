import { describe, expect, it } from "vitest";
import type { Block, Layer, Page } from "#lib/tauri/bindings.ts";
import { createSaveGuard } from "./saveGuard";

const stroke = (id: string): Block => ({ type: "Stroke", id }) as Block;
const layer = (id: string, blocks: Block[] = []): Layer =>
  ({ id, name: id, blocks, visible: true, locked: false }) as Layer;
const page = (id: string, layers: Layer[] = [layer(`${id}-l`)]): Page =>
  ({ id, name: id, width: 100, height: 100, layers }) as unknown as Page;

describe("saveGuard", () => {
  it("reports nothing while the pages are as recorded", () => {
    const pages = [page("a", [layer("l", [stroke("s")])])];
    const guard = createSaveGuard(pages);
    expect(guard.check(pages, new Set())).toEqual([]);
  });

  it("reports a page that was not marked dirty but whose settings changed in place", () => {
    const pages = [page("a"), page("b")];
    const guard = createSaveGuard(pages);
    pages[1].name = "renamed";
    expect(guard.check(pages, new Set(["a"]))).toEqual(["b"]);
  });

  it("reports a page that was not marked dirty but whose layer changed in place", () => {
    const pages = [page("a")];
    const guard = createSaveGuard(pages);
    pages[0].layers[0].visible = false;
    expect(guard.check(pages, new Set())).toEqual(["a"]);
  });

  it("reports a block added to a layer in place, which the detector cannot see", () => {
    const pages = [page("a", [layer("l", [stroke("s1")])])];
    const guard = createSaveGuard(pages);
    pages[0].layers[0].blocks.push(stroke("s2"));
    expect(guard.check(pages, new Set())).toEqual(["a"]);
  });

  it("reports a block edited in place, which the detector cannot see", () => {
    const pages = [page("a", [layer("l", [{ type: "Text", id: "t", x: 1 } as Block])])];
    const guard = createSaveGuard(pages);
    (pages[0].layers[0].blocks[0] as { x: number }).x = 2;
    expect(guard.check(pages, new Set())).toEqual(["a"]);
  });

  it("does not report a page the caller marked dirty", () => {
    const pages = [page("a")];
    const guard = createSaveGuard(pages);
    pages[0].name = "renamed";
    expect(guard.check(pages, new Set(["a"]))).toEqual([]);
  });

  it("does not report pages without a baseline", () => {
    const guard = createSaveGuard();
    expect(guard.check([page("a")], new Set())).toEqual([]);
  });

  it("moves the baseline to what was recorded, so later checks compare with it", () => {
    const pages = [page("a")];
    const guard = createSaveGuard(pages);
    pages[0].name = "renamed";
    guard.record(pages);
    expect(guard.check(pages, new Set())).toEqual([]);
    pages[0].name = "again";
    expect(guard.check(pages, new Set())).toEqual(["a"]);
  });

  it("keeps the baseline as a copy: a later in-place write is seen against it", () => {
    const pages = [page("a")];
    const guard = createSaveGuard(pages);
    pages[0].layers[0].locked = true;
    expect(guard.check(pages, new Set())).toEqual(["a"]);
  });

  it("skips a repeated id instead of throwing", () => {
    const pages = [page("a"), page("a")];
    const guard = createSaveGuard([page("a")]);
    pages[0].name = "renamed";
    let out!: string[];
    expect(() => (out = guard.check(pages, new Set()))).not.toThrow();
    expect(out).toEqual([]);
  });

  it("ignores a page that is new since the baseline", () => {
    const guard = createSaveGuard([page("a")]);
    expect(guard.check([page("a"), page("new")], new Set())).toEqual([]);
  });
});
