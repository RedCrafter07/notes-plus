import { describe, expect, it } from "vitest";
import { COVER_BG, COVER_COLORS, COVER_H, COVER_TEXT, COVER_W, coverColor, coverGeometry, hasCover } from "./cover";

describe("coverColor", () => {
  it("knows the palette's keys and nothing else", () => {
    expect(coverColor("mauve")).toBe("mauve");
    expect(coverColor("rosewater")).toBeNull();
    expect(coverColor("#ff0000")).toBeNull();
    expect(coverColor(null)).toBeNull();
    expect(coverColor(undefined)).toBeNull();
  });

  it("has a fill and a text class for every colour", () => {
    for (const { key } of COVER_COLORS) {
      expect(COVER_BG[key]).toBe(`bg-cover-${key}`);
      expect(COVER_TEXT[key]).toBe(`text-cover-${key}`);
    }
  });
});

describe("hasCover", () => {
  it("is drawn for a picture or a known colour, not for an unknown key alone", () => {
    expect(hasCover("teal", null)).toBe(true);
    expect(hasCover(null, "data:image/jpeg;base64,AA==")).toBe(true);
    expect(hasCover("rosewater", "data:image/jpeg;base64,AA==")).toBe(true);
    expect(hasCover("rosewater", null)).toBe(false);
    expect(hasCover(null, null)).toBe(false);
  });
});

describe("coverGeometry", () => {
  const ratio = (g: { sw: number; sh: number }) => g.sw / g.sh;

  it("takes the middle of a wide picture", () => {
    const g = coverGeometry(4000, 3000, null);
    expect(ratio(g)).toBeCloseTo(3 / 4);
    expect(g).toMatchObject({ sy: 0, sh: 3000, dw: COVER_W, dh: COVER_H });
    expect(g.sx).toBeCloseTo((4000 - 2250) / 2);
  });

  it("takes the middle of a tall picture", () => {
    const g = coverGeometry(1000, 3000, null);
    expect(g).toMatchObject({ sx: 0, sw: 1000, dw: COVER_W, dh: COVER_H });
    expect(g.sh).toBeCloseTo(4000 / 3);
    expect(g.sy).toBeCloseTo((3000 - 4000 / 3) / 2);
  });

  it("keeps an exact 3:4 picture whole", () => {
    expect(coverGeometry(1200, 1600, null)).toEqual({ sx: 0, sy: 0, sw: 1200, sh: 1600, dw: 600, dh: 800 });
  });

  it("never scales a small picture up", () => {
    const g = coverGeometry(300, 400, null);
    expect(g).toMatchObject({ dw: 300, dh: 400 });
  });

  it("cuts the 3:4 area out of the crop", () => {
    // The crop is the right half of a 2000 x 2000 picture: 1000 x 2000 px.
    const g = coverGeometry(2000, 2000, { x: 0.5, y: 0, width: 0.5, height: 1 });
    expect(g.sx).toBe(1000);
    expect(g.sw).toBe(1000);
    expect(g.sh).toBeCloseTo(4000 / 3);
    expect(g.sy).toBeCloseTo((2000 - 4000 / 3) / 2);
    expect(g.sx + g.sw).toBeLessThanOrEqual(2000);
  });

  it("draws at least one pixel", () => {
    const g = coverGeometry(1, 1, { x: 0, y: 0, width: 0.02, height: 0.02 });
    expect(g.dw).toBeGreaterThanOrEqual(1);
    expect(g.dh).toBeGreaterThanOrEqual(1);
  });
});
