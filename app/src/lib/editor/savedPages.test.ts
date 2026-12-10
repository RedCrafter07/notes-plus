import { describe, expect, it } from "vitest";
import type { Block, Layer, Page } from "#lib/tauri/bindings.ts";
import { changedPages, pageKey, pageKeys, type Plain, type PageKey } from "./savedPages";

const identity: Plain = (v) => v;
/** A plain copy, as `$state.snapshot` makes one: nothing shared with the input. */
const copy: Plain = (v) => JSON.parse(JSON.stringify(v));

const stroke = (id: string): Block => ({ type: "Stroke", id }) as Block;

const layer = (id: string, blocks: Block[] = [], extra: Partial<Layer> = {}): Layer =>
  ({ id, name: id, blocks, visible: true, locked: false, ...extra }) as Layer;

const page = (id: string, layers: Layer[] = [layer(`${id}-l`)], extra: Partial<Page> = {}): Page =>
  ({ id, name: id, width: 100, height: 100, background_color: "#fff", layers, ...extra }) as unknown as Page;

/** A block array whose elements throw when read, to prove the key never reads them. */
function sealedBlocks(): Block[] {
  const boom = () => {
    throw new Error("block read");
  };
  const sealed = new Proxy({} as object, {
    get: boom,
    has: boom,
    ownKeys: boom,
    getOwnPropertyDescriptor: boom,
  }) as Block;
  return [sealed];
}

describe("pageKey", () => {
  it("is the same for a page that did not change", () => {
    const p = page("a", [layer("l", [stroke("s")])]);
    const a = pageKey(p, identity);
    const b = pageKey(p, identity);
    expect(a.shape).toBe(b.shape);
    expect(a.blocks).toEqual(b.blocks);
  });

  it("leaves the blocks out of the shape", () => {
    const key = pageKey(page("a", [layer("l", [stroke("visible-block-id")])]), identity);
    expect(key.shape).not.toContain("visible-block-id");
  });

  it("hands `plain` a page whose layers have no blocks field", () => {
    const seen: unknown[] = [];
    pageKey(page("a", [layer("l", [stroke("s")])]), (v) => {
      seen.push(v);
      return v;
    });
    const shape = seen[0] as { layers: object[] };
    expect("blocks" in shape.layers[0]).toBe(false);
  });

  it("never reads block contents, even through a proxied list", () => {
    const p = page("a", [layer("l", sealedBlocks())]);
    expect(() => pageKey(p, identity)).not.toThrow();
    expect(() => pageKey(p, copy)).not.toThrow();
  });

  it("keeps each layer's blocks array by identity, in layer order", () => {
    const first = [stroke("1")];
    const second = [stroke("2")];
    const key = pageKey(page("a", [layer("x", first), layer("y", second)]), identity);
    expect(key.blocks[0]).toBe(first);
    expect(key.blocks[1]).toBe(second);
  });
});

describe("changedPages", () => {
  const pages = () => [page("a", [layer("la", [stroke("s1")])]), page("b", [layer("lb", [stroke("s2")])])];

  /** A baseline as a save leaves it: the keys of `pages`. */
  const baselineOf = (ps: Page[]): Map<string, PageKey> => pageKeys(ps, identity);

  it("reports nothing when every page is as the baseline has it", () => {
    const ps = pages();
    const r = changedPages(ps, baselineOf(ps), identity);
    expect(r.dirty).toEqual([]);
    expect(r.order).toEqual(["a", "b"]);
  });

  it("finds a page whose blocks array was replaced", () => {
    const ps = pages();
    const base = baselineOf(ps);
    ps[1].layers[0].blocks = [...ps[1].layers[0].blocks];
    const r = changedPages(ps, base, identity);
    expect(r.dirty.map((p) => p.id)).toEqual(["b"]);
  });

  it("finds a page whose settings were written in place", () => {
    const ps = pages();
    const base = baselineOf(ps);
    ps[0].name = "renamed";
    expect(changedPages(ps, base, identity).dirty.map((p) => p.id)).toEqual(["a"]);
  });

  it("finds a page whose background was written in place", () => {
    const ps = pages();
    const base = baselineOf(ps);
    ps[0].background_color = "#000";
    expect(changedPages(ps, base, identity).dirty.map((p) => p.id)).toEqual(["a"]);
  });

  it("finds a layer whose visible flag was written in place", () => {
    const ps = pages();
    const base = baselineOf(ps);
    ps[1].layers[0].visible = false;
    expect(changedPages(ps, base, identity).dirty.map((p) => p.id)).toEqual(["b"]);
  });

  it("finds a layer whose name or lock was written in place", () => {
    const ps = pages();
    const base = baselineOf(ps);
    ps[0].layers[0].locked = true;
    expect(changedPages(ps, base, identity).dirty.map((p) => p.id)).toEqual(["a"]);
  });

  it("finds a layer added, removed or moved", () => {
    const added = pages();
    const base = baselineOf(added);
    added[0].layers.push(layer("new"));
    expect(changedPages(added, base, identity).dirty.map((p) => p.id)).toEqual(["a"]);

    const moved = [page("a", [layer("x"), layer("y")])];
    const movedBase = baselineOf(moved);
    moved[0].layers.reverse();
    expect(changedPages(moved, movedBase, identity).dirty.map((p) => p.id)).toEqual(["a"]);

    const removed = [page("a", [layer("x"), layer("y")])];
    const removedBase = baselineOf(removed);
    removed[0].layers.pop();
    expect(changedPages(removed, removedBase, identity).dirty.map((p) => p.id)).toEqual(["a"]);
  });

  it("treats a reorder of pages as no change, but reports the new order", () => {
    const ps = pages();
    const base = baselineOf(ps);
    const reordered = [ps[1], ps[0]];
    const r = changedPages(reordered, base, identity);
    expect(r.dirty).toEqual([]);
    expect(r.order).toEqual(["b", "a"]);
  });

  it("finds a new page and leaves the others clean", () => {
    const ps = pages();
    const base = baselineOf(ps);
    const r = changedPages([...ps, page("c")], base, identity);
    expect(r.dirty.map((p) => p.id)).toEqual(["c"]);
    expect(r.order).toEqual(["a", "b", "c"]);
  });

  it("drops a deleted page from order and dirty, and from the keys", () => {
    const ps = pages();
    const base = baselineOf(ps);
    const r = changedPages([ps[0]], base, identity);
    expect(r.order).toEqual(["a"]);
    expect(r.dirty).toEqual([]);
    expect(r.keys.has("b")).toBe(false);
  });

  it("makes every page dirty without a baseline", () => {
    const r = changedPages(pages(), undefined, identity);
    expect(r.dirty.map((p) => p.id)).toEqual(["a", "b"]);
    expect(r.keys.size).toBe(2);
  });

  it("makes every page with a repeated id dirty, without throwing", () => {
    const ps = pages();
    const base = baselineOf(ps);
    const dup = [ps[0], page("b"), page("b")];
    let r!: ReturnType<typeof changedPages>;
    expect(() => (r = changedPages(dup, base, identity))).not.toThrow();
    expect(r.dirty.map((p) => p.id)).toEqual(["b", "b"]);
    expect(r.order).toEqual(["a", "b", "b"]);
    expect(r.keys.has("b")).toBe(false);
  });

  it("does not match a page with a repeated id to the baseline when it returns to one", () => {
    const ps = pages();
    const base = baselineOf(ps);
    const dup = [ps[0], ps[1], page("b")];
    expect(changedPages(dup, base, identity).dirty.map((p) => p.id)).toEqual(["b", "b"]);
    // The next save, with the duplicate gone, has no key for "b" to compare to.
    const after = changedPages([ps[0], ps[1]], changedPages(dup, base, identity).keys, identity);
    expect(after.dirty.map((p) => p.id)).toEqual(["b"]);
  });

  it("keys from one save make the next save clean", () => {
    const ps = pages();
    const first = changedPages(ps, undefined, copy);
    const second = changedPages(ps, first.keys, copy);
    expect(second.dirty).toEqual([]);
  });

  it("compares a copy by content: a new page object with the same content is clean", () => {
    const ps = pages();
    const base = baselineOf(ps);
    const rebuilt = ps.map((p) => ({ ...p }));
    expect(changedPages(rebuilt, base, identity).dirty).toEqual([]);
  });

  it("gives the same result for identity and a deep copy as `plain`", () => {
    const ps = pages();
    const viaCopy = pageKeys(ps, copy);
    const viaIdentity = pageKeys(ps, identity);
    expect(viaCopy.get("a")!.shape).toBe(viaIdentity.get("a")!.shape);
    expect(changedPages(ps, viaCopy, identity).dirty).toEqual([]);
  });
});

describe("pageKeys", () => {
  it("has no key for a repeated id", () => {
    const keys = pageKeys([page("x"), page("x"), page("y")], identity);
    expect([...keys.keys()]).toEqual(["y"]);
  });
});
