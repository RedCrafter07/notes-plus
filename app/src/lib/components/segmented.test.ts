import { describe, expect, it } from "vitest";
import { highlightStyle, keyTarget, tabStop } from "./segmented";

const none = [false, false, false];

describe("highlightStyle", () => {
  it("gives each option an equal share of a single row", () => {
    const h = highlightStyle(1, 3);
    expect(h.left).toBeCloseTo(100 / 3);
    expect(h.width).toBeCloseTo(100 / 3);
    expect(h).toMatchObject({ top: 0, height: 100 });
    expect(highlightStyle(4, 5).left).toBeCloseTo(80);
    expect(highlightStyle(0, 2)).toEqual({ left: 0, top: 0, width: 50, height: 100 });
  });

  it("places options in a grid row by row", () => {
    // Four options in two columns: the third one starts the second row.
    expect(highlightStyle(2, 4, 2)).toEqual({ left: 0, top: 50, width: 50, height: 50 });
    expect(highlightStyle(3, 4, 2)).toEqual({ left: 50, top: 50, width: 50, height: 50 });
  });
});

describe("keyTarget", () => {
  it("steps left and right and stops at the ends", () => {
    expect(keyTarget(0, "ArrowRight", none)).toBe(1);
    expect(keyTarget(2, "ArrowRight", none)).toBe(2);
    expect(keyTarget(0, "ArrowLeft", none)).toBe(0);
  });

  it("skips disabled options", () => {
    expect(keyTarget(0, "ArrowRight", [false, true, false])).toBe(2);
    expect(keyTarget(2, "ArrowLeft", [false, true, false])).toBe(0);
    expect(keyTarget(0, "ArrowRight", [false, true, true])).toBe(0);
  });

  it("moves a whole row up and down in a grid, and one step in a single row", () => {
    const four = [false, false, false, false];
    expect(keyTarget(0, "ArrowDown", four, 2)).toBe(2);
    expect(keyTarget(3, "ArrowUp", four, 2)).toBe(1);
    expect(keyTarget(0, "ArrowUp", four, 2)).toBe(0);
    expect(keyTarget(0, "ArrowDown", none)).toBe(1);
  });

  it("jumps to the first and last enabled option with Home and End", () => {
    expect(keyTarget(1, "Home", [true, false, false])).toBe(1);
    expect(keyTarget(0, "End", [false, false, true])).toBe(1);
  });

  it("ignores other keys and a focus that is not on an option", () => {
    expect(keyTarget(1, "a", none)).toBe(1);
    expect(keyTarget(-1, "ArrowRight", none)).toBe(-1);
  });
});

describe("tabStop", () => {
  it("is the chosen option, else the first enabled one, else none", () => {
    expect(tabStop(2, none)).toBe(2);
    expect(tabStop(-1, [true, false, false])).toBe(1);
    expect(tabStop(0, [true, false, false])).toBe(1);
    expect(tabStop(-1, [true, true])).toBe(-1);
  });
});
