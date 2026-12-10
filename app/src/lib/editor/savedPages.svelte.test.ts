import { describe, expect, it } from "vitest";
import type { Block, Layer, NoteData, Page } from "#lib/tauri/bindings.ts";
import { changedPages, pageKeys, type Plain } from "./savedPages";
import { createSaveGuard } from "./saveGuard";

/*
 * The change detector on a real `$state` note, as the app holds it. The keys
 * keep the blocks arrays by identity, and those are Svelte proxies, so this
 * checks that a proxy keeps its identity across reads and that a changed
 * `blocks` array is a different one. The vitest config compiles `.svelte.ts`
 * runes through the Svelte plugin.
 */

const plain: Plain = (v) => $state.snapshot(v);

class Holder {
  note = $state<NoteData>()!;
}

const stroke = (id: string): Block => ({ type: "Stroke", id }) as Block;
const layer = (id: string, blocks: Block[] = []): Layer =>
  ({ id, name: id, blocks, visible: true, locked: false }) as Layer;
const page = (id: string, layers: Layer[] = [layer(`${id}-l`, [stroke(`${id}-s`)])]): Page =>
  ({ id, name: id, width: 100, height: 100, layers }) as unknown as Page;

function liveNote(pages: Page[]): Holder {
  const h = new Holder();
  h.note = { meta: { id: "n", title: "Notes" }, state: { zoom: 1 }, content: { pages } } as unknown as NoteData;
  return h;
}

const pagesOf = (h: Holder) => h.note.content.pages;

describe("change detection on a $state note", () => {
  it("reads the same blocks proxy every time, so a key stays valid", () => {
    const h = liveNote([page("a")]);
    expect(pagesOf(h)[0].layers[0].blocks).toBe(pagesOf(h)[0].layers[0].blocks);
  });

  it("finds no change when nothing was touched", () => {
    const h = liveNote([page("a"), page("b")]);
    const keys = pageKeys(pagesOf(h), plain);
    expect(changedPages(pagesOf(h), keys, plain).dirty).toEqual([]);
  });

  it("finds only the page whose blocks array was replaced", () => {
    const h = liveNote([page("a"), page("b")]);
    const keys = pageKeys(pagesOf(h), plain);
    pagesOf(h)[1].layers[0].blocks = [stroke("b-new")];
    const r = changedPages(pagesOf(h), keys, plain);
    expect(r.dirty.map((p) => p.id)).toEqual(["b"]);
  });

  it("finds a page whose settings changed in place", () => {
    const h = liveNote([page("a"), page("b")]);
    const keys = pageKeys(pagesOf(h), plain);
    pagesOf(h)[0].name = "renamed";
    expect(changedPages(pagesOf(h), keys, plain).dirty.map((p) => p.id)).toEqual(["a"]);
  });

  it("finds a page whose layer visibility changed through a new layer list", () => {
    const h = liveNote([page("a"), page("b")]);
    const keys = pageKeys(pagesOf(h), plain);
    const [layer0] = pagesOf(h)[0].layers;
    pagesOf(h)[0].layers = [{ ...layer0, visible: false }];
    const r = changedPages(pagesOf(h), keys, plain);
    expect(r.dirty.map((p) => p.id)).toEqual(["a"]);
  });

  it("finds no page changed by a reorder, but reports the new order", () => {
    const h = liveNote([page("a"), page("b")]);
    const keys = pageKeys(pagesOf(h), plain);
    h.note.content.pages = [pagesOf(h)[1], pagesOf(h)[0]];
    const r = changedPages(pagesOf(h), keys, plain);
    expect(r.dirty).toEqual([]);
    expect(r.order).toEqual(["b", "a"]);
  });

  it("keeps the keys of the state they were taken from when the note changes later", () => {
    const h = liveNote([page("a")]);
    const keys = pageKeys(pagesOf(h), plain);
    const shapeBefore = keys.get("a")?.shape;
    pagesOf(h)[0].layers[0].blocks = [stroke("a-2")];
    expect(keys.get("a")?.shape).toBe(shapeBefore);
    expect(changedPages(pagesOf(h), keys, plain).dirty.map((p) => p.id)).toEqual(["a"]);
  });

  it("does not see a block pushed in place, which the dev guard reports instead", () => {
    const h = liveNote([page("a"), page("b")]);
    const keys = pageKeys(pagesOf(h), plain);
    const before = (plain(h.note) as NoteData).content.pages;
    const guard = createSaveGuard(before);
    pagesOf(h)[0].layers[0].blocks.push(stroke("a-2"));
    expect(changedPages(pagesOf(h), keys, plain).dirty).toEqual([]);
    expect(guard.check((plain(h.note) as NoteData).content.pages, new Set())).toEqual(["a"]);
  });
});
