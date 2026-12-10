// @ts-expect-error Svelte's internal runtime ships no types.
import { proxy } from "svelte/internal/client";
import { describe, expect, it } from "vitest";
import type { Block, NoteData } from "#lib/tauri/bindings.ts";
import { plainBlocks, plainPage, seedPlain, snapshotNote } from "./plain.svelte";

const stroke = (id: string): Block =>
  ({ type: "Stroke", id, points: [{ x: 1, y: 2, pressure: 0.5 }] }) as Block;

// The copies are cached by block id across the whole app, so each test uses its own.
function noteWith(...blocks: Block[]): NoteData {
  const layers = [{ id: "l", name: "Ink", visible: true, locked: false, blocks }];
  return {
    meta: { id: "n", title: "Notes" },
    state: { zoom: 1 },
    content: { pages: [{ id: "p", name: "One", width: 100, height: 100, layers }] },
  } as unknown as NoteData;
}

/*
 * The proxy the app's `$state` makes. Tests run Svelte's server build, where
 * `$state` hands back the object itself, so this asks the client runtime.
 */
const live = (data: NoteData): NoteData => proxy(data);

describe("plain copies of a $state note", () => {
  it("are the loaded objects once seeded", () => {
    const block = stroke("seeded");
    const data = noteWith(block);
    seedPlain(data);
    const note = live(data);
    const { blocks } = note.content.pages[0].layers[0];

    expect(blocks[0]).not.toBe(block); // a proxy, so the next line means something
    expect(plainBlocks(blocks)[0]).toBe(block);
    expect(snapshotNote(note).content.pages[0].layers[0].blocks[0]).toBe(block);
  });

  it("still show a replaced block", () => {
    const data = noteWith(stroke("old"));
    seedPlain(data);
    const note = live(data);
    note.content.pages[0].layers[0].blocks = [stroke("new")];

    expect(plainPage(note.content.pages[0]).layers[0].blocks.map((b) => b.id)).toEqual(["new"]);
  });

  it("make a plain page equal to the loaded one", () => {
    const data = noteWith(stroke("same-1"), stroke("same-2"));
    seedPlain(data);
    const page = live(data).content.pages[0];

    const plain = plainPage(page);

    expect(plain).toEqual(data.content.pages[0]);
    expect(structuredClone(plain)).toEqual(plain); // a proxy would throw
  });
});
