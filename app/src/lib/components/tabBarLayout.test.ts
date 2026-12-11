import { describe, expect, it } from "vitest";
import { revealOffset } from "./tabBarLayout.ts";

describe("revealOffset", () => {
  // A strip 300 px wide, showing 0–300.
  it("keeps the scroll when the tab is already fully visible", () => {
    expect(revealOffset(100, 150, 0, 300)).toBe(0);
    expect(revealOffset(100, 150, 50, 300)).toBe(50);
  });

  it("scrolls back so a tab left of the view starts at the strip's edge", () => {
    expect(revealOffset(120, 100, 400, 300)).toBe(120);
  });

  it("scrolls forward so a tab right of the view ends at the strip's edge", () => {
    // Tab 400–500 in a view 0–300: scroll to 200, so 500 meets the right edge.
    expect(revealOffset(400, 100, 0, 300)).toBe(200);
  });

  it("treats a tab that exactly meets an edge as visible", () => {
    expect(revealOffset(200, 100, 0, 300)).toBe(0);
    // Its left edge meets the view's left edge: visible, so no scroll.
    expect(revealOffset(100, 100, 100, 300)).toBe(100);
  });

  it("aligns the left edge of a tab wider than the strip", () => {
    expect(revealOffset(500, 400, 0, 300)).toBe(500);
    expect(revealOffset(500, 300, 0, 300)).toBe(500);
  });
});
