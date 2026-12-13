import { describe, expect, it } from "vitest";
import { besideBox, overlaps } from "./popoverPlace";

const view = { width: 1000, floor: 700 };
const size = { w: 288, h: 240 };

describe("overlaps", () => {
  it("needs shared area, not a shared edge", () => {
    expect(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 })).toBe(true);
    expect(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 })).toBe(false);
  });
});

describe("besideBox", () => {
  it("prefers the right of the selection, level with its top", () => {
    const box = { x: 100, y: 200, w: 300, h: 300 };
    const at = besideBox(box, size, view, 8, 24)!;
    expect(at).toEqual({ x: 424, y: 200 });
    expect(overlaps({ ...at, ...size }, box)).toBe(false);
  });

  it("goes left when the right has no room", () => {
    const box = { x: 500, y: 200, w: 400, h: 300 };
    expect(besideBox(box, size, view, 8, 24)).toEqual({ x: 500 - 24 - 288, y: 200 });
  });

  it("gives up when neither side has room", () => {
    expect(besideBox({ x: 100, y: 100, w: 800, h: 400 }, size, view, 8, 24)).toBeNull();
  });

  it("stays inside the view and below the menu bar", () => {
    const box = { x: 100, y: 600, w: 200, h: 300 };
    expect(besideBox(box, size, view, 8, 24)!.y).toBe(700 - 240);
    const bar = { x: 50, y: 40, w: 800, h: 48 };
    const high = { x: 100, y: 60, w: 200, h: 300 };
    expect(besideBox(high, size, view, 8, 24, bar)!.y).toBe(40 + 48 + 8);
  });
});
