import { describe, expect, it } from "vitest";
import { isSelectionTap } from "./selectionTap";

describe("isSelectionTap", () => {
  it("counts a nudge under 2 px as a tap, however long it was held", () => {
    expect(isSelectionTap(0, 5000)).toBe(true);
    expect(isSelectionTap(1.9, 5000)).toBe(true);
  });

  it("counts a quick press that moved under 8 px as a tap", () => {
    expect(isSelectionTap(2, 199)).toBe(true);
    expect(isSelectionTap(7.9, 0)).toBe(true);
  });

  it("treats a slow press that moved 2 px or more as a move", () => {
    expect(isSelectionTap(2, 200)).toBe(false);
    expect(isSelectionTap(5, 600)).toBe(false);
  });

  it("treats a move of 8 px or more as a move, however quick", () => {
    expect(isSelectionTap(8, 10)).toBe(false);
    expect(isSelectionTap(30, 50)).toBe(false);
  });
});
