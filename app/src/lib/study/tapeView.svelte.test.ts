import { describe, expect, test } from "vitest";
import { tapeView } from "./tapeView.svelte";

/*
 * Reveal state is per tab and never saved. Whether a reader re-runs on a
 * reveal is tested in tapeView.reactive.svelte.test.ts, which runs in the
 * client build where effects do run; this file runs the server build.
 */

describe("tapeView", () => {
  test("a tape toggles open and shut", () => {
    const tab = {};
    expect(tapeView.isRevealed(tab, "c1")).toBe(false);
    tapeView.toggle(tab, "c1");
    expect(tapeView.isRevealed(tab, "c1")).toBe(true);
    tapeView.toggle(tab, "c1");
    expect(tapeView.isRevealed(tab, "c1")).toBe(false);
  });

  test("a card read before anything was revealed is revealed by a later toggle", () => {
    const tab = {};
    expect(tapeView.isRevealed(tab, "c1")).toBe(false);
    tapeView.toggle(tab, "c1");
    expect(tapeView.isRevealed(tab, "c1")).toBe(true);
  });

  test("each tab has its own reveals", () => {
    const a = {};
    const b = {};
    tapeView.toggle(a, "c1");
    expect(tapeView.isRevealed(a, "c1")).toBe(true);
    expect(tapeView.isRevealed(b, "c1")).toBe(false);
    expect(tapeView.revealedIds(b)).toEqual([]);
  });

  test("no tab reveals nothing", () => {
    expect(tapeView.isRevealed(undefined, "c1")).toBe(false);
    expect(tapeView.revealedIds(undefined)).toEqual([]);
  });

  test("revealAll opens the given cards and hideAll shuts every one", () => {
    const tab = {};
    tapeView.toggle(tab, "keep");
    tapeView.revealAll(tab, ["x", "y"]);
    expect(tapeView.revealedIds(tab)).toEqual(["keep", "x", "y"]);
    tapeView.hideAll(tab);
    expect(tapeView.revealedIds(tab)).toEqual([]);
  });

  test("forget drops only the named cards, for removed tape", () => {
    const tab = {};
    tapeView.revealAll(tab, ["gone", "kept"]);
    tapeView.forget(tab, ["gone", "never-revealed"]);
    expect(tapeView.revealedIds(tab)).toEqual(["kept"]);
    expect(() => tapeView.forget({}, ["x"])).not.toThrow();
  });

  test("revealedIds lists the cards in the order they were opened", () => {
    const tab = {};
    tapeView.toggle(tab, "second");
    tapeView.toggle(tab, "first");
    expect(tapeView.revealedIds(tab)).toEqual(["second", "first"]);
  });
});
