import { describe, expect, test } from "vitest";
import type { Block, Layer, Page } from "#lib/tauri/bindings.ts";
import { hideAllTape, isRevealTap, revealAllTape, REVEAL_TAP_MOVE, REVEAL_TAP_MS, toggleRevealAt } from "./reveal";
import { tapeView } from "./tapeView.svelte";
import type { TapeBlock } from "#lib/editor/tape.ts";

const tape = (card_id: string, over: Partial<TapeBlock> = {}): TapeBlock =>
  ({ type: "Tape", id: `b-${card_id}`, card_id, x: 0, y: 0, width: 100, height: 10, color: "#f9e2af", ...over }) as TapeBlock;

const layer = (id: string, blocks: Block[], visible = true): Layer =>
  ({ id, name: id, visible, locked: false, blocks }) as Layer;

const pageWith = (...layers: Layer[]): Pick<Page, "layers"> => ({ layers });

describe("isRevealTap", () => {
  test("a press that does not move is a tap, up to the move limit", () => {
    expect(isRevealTap(0)).toBe(true);
    expect(isRevealTap(REVEAL_TAP_MOVE)).toBe(true);
    expect(isRevealTap(REVEAL_TAP_MOVE + 0.5)).toBe(false);
  });

  test("a finger's tap must lift within the time limit", () => {
    expect(isRevealTap(0, REVEAL_TAP_MS - 1)).toBe(true);
    expect(isRevealTap(0, REVEAL_TAP_MS)).toBe(false);
  });

  test("a pen or mouse press has no time limit", () => {
    expect(isRevealTap(0, undefined)).toBe(true);
    expect(isRevealTap(0)).toBe(true);
  });

  test("a drag is never a tap, however quick", () => {
    expect(isRevealTap(REVEAL_TAP_MOVE + 1, 50)).toBe(false);
    expect(isRevealTap(REVEAL_TAP_MOVE + 1)).toBe(false);
  });
});

describe("toggleRevealAt", () => {
  test("a tap on a tape reveals it, and a second tap covers it again", () => {
    const tab = {};
    const page = pageWith(layer("a", [tape("c1")]));
    expect(toggleRevealAt(tab, page, { x: 50, y: 5 }, 0)).toBe(true);
    expect(tapeView.isRevealed(tab, "c1")).toBe(true);
    expect(toggleRevealAt(tab, page, { x: 50, y: 5 }, 0)).toBe(true);
    expect(tapeView.isRevealed(tab, "c1")).toBe(false);
  });

  test("where tapes overlap, the topmost one toggles", () => {
    const tab = {};
    const page = pageWith(layer("a", [tape("bottom"), tape("top")]));
    toggleRevealAt(tab, page, { x: 50, y: 5 }, 0);
    expect(tapeView.revealedIds(tab)).toEqual(["top"]);
  });

  test("a tap within the tolerance of a tape still hits it", () => {
    const tab = {};
    const page = pageWith(layer("a", [tape("c1")]));
    expect(toggleRevealAt(tab, page, { x: 50, y: -4 }, 5)).toBe(true);
    expect(tapeView.isRevealed(tab, "c1")).toBe(true);
  });

  test("a tap beyond the tolerance, or on nothing, changes nothing", () => {
    const tab = {};
    const page = pageWith(layer("a", [tape("c1")]));
    expect(toggleRevealAt(tab, page, { x: 50, y: -6 }, 5)).toBe(false);
    expect(toggleRevealAt(tab, page, { x: 500, y: 5 }, 5)).toBe(false);
    expect(tapeView.revealedIds(tab)).toEqual([]);
  });

  test("a tape on a hidden layer is not hit, as it is not drawn", () => {
    const tab = {};
    const page = pageWith(layer("a", [tape("c1")], false));
    expect(toggleRevealAt(tab, page, { x: 50, y: 5 }, 0)).toBe(false);
    expect(tapeView.revealedIds(tab)).toEqual([]);
  });

  test("with no tab, nothing is revealed", () => {
    const page = pageWith(layer("a", [tape("c1")]));
    expect(toggleRevealAt(undefined, page, { x: 50, y: 5 }, 0)).toBe(false);
  });
});

describe("revealAllTape and hideAllTape", () => {
  test("reveal all opens every tape of every page, hidden layers included", () => {
    const tab = {};
    const pages = [
      pageWith(layer("a", [tape("p1"), { type: "Stroke" } as unknown as Block])),
      pageWith(layer("b", [tape("p2")]), layer("hidden", [tape("p2b")], false)),
    ];
    revealAllTape(tab, pages);
    expect(tapeView.revealedIds(tab).sort()).toEqual(["p1", "p2", "p2b"]);
  });

  test("hide all covers every tape of the tab again", () => {
    const tab = {};
    revealAllTape(tab, [pageWith(layer("a", [tape("c1"), tape("c2")]))]);
    hideAllTape(tab);
    expect(tapeView.revealedIds(tab)).toEqual([]);
  });

  test("reveal and hide with no tab do nothing", () => {
    expect(() => revealAllTape(undefined, [pageWith(layer("a", [tape("c1")]))])).not.toThrow();
    expect(() => hideAllTape(undefined)).not.toThrow();
  });
});
