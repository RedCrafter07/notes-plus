import { describe, expect, it } from "vitest";
import { renderFault } from "./renderCheck";

const PAPER: [number, number, number, number] = [253, 246, 227, 255];
const INK: [number, number, number, number] = [30, 30, 46, 255];
const CLEAR: [number, number, number, number] = [0, 0, 0, 0];

/** An RGBA image whose pixel (x, y) is `at(x, y)`. */
function image(width: number, height: number, at: (x: number, y: number) => number[]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(at(x, y), (y * width + x) * 4);
  return data;
}

const uniform = (w: number, h: number, px: number[]) => image(w, h, () => px);

describe("renderFault", () => {
  it("a fully transparent render is a fault, with or without ink expected", () => {
    const data = uniform(64, 80, CLEAR);
    expect(renderFault({ data, width: 64, height: 80, opaque: true, expectInk: true })).toBe("transparent");
    expect(renderFault({ data, width: 64, height: 80, opaque: true, expectInk: false })).toBe("transparent");
  });

  it("a transparent pixel anywhere on the sample grid is a fault", () => {
    // Pixel (0, 0) is on every grid, so a single clear corner is enough.
    const data = image(64, 80, (x, y) => (x === 0 && y === 0 ? CLEAR : PAPER));
    expect(renderFault({ data, width: 64, height: 80, opaque: true, expectInk: false })).toBe("transparent");
  });

  it("uniform paper with no ink expected is fine (an empty page)", () => {
    const data = uniform(64, 80, PAPER);
    expect(renderFault({ data, width: 64, height: 80, opaque: true, expectInk: false })).toBeNull();
  });

  it("uniform paper with ink expected is a missing-ink fault", () => {
    const data = uniform(64, 80, PAPER);
    expect(renderFault({ data, width: 64, height: 80, opaque: true, expectInk: true })).toBe("missing-ink");
  });

  it("ink present is fine", () => {
    const data = image(64, 80, (x, y) => (x >= 10 && x < 20 && y >= 10 && y < 30 ? INK : PAPER));
    expect(renderFault({ data, width: 64, height: 80, opaque: true, expectInk: true })).toBeNull();
  });

  it("a ruling on the paper (not ink) with ink expected is not blank", () => {
    // Lines on paper: the page has no ink, but its ruling shows, so the render is not uniform.
    const data = image(64, 80, (x, y) => (y % 8 === 0 ? [180, 180, 200, 255] : PAPER));
    expect(renderFault({ data, width: 64, height: 80, opaque: true, expectInk: true })).toBeNull();
  });

  it("a small mark the sample grid steps over is still ink", () => {
    // 100 x 100 gives a grid step of 2 (even pixels only): a mark at odd coordinates is missed by the grid.
    const data = image(100, 100, (x, y) => (x === 51 && y === 51 ? INK : PAPER));
    expect(renderFault({ data, width: 100, height: 100, opaque: true, expectInk: true })).toBeNull();
  });

  it("ink expected on a large uniform render is still a fault", () => {
    // 1000 x 1000 gives a grid step of 16; the whole image is confirmed uniform.
    const data = uniform(1000, 1000, PAPER);
    expect(renderFault({ data, width: 1000, height: 1000, opaque: true, expectInk: true })).toBe("missing-ink");
  });

  it("a render without opaque paper is not judged", () => {
    expect(renderFault({ data: uniform(8, 8, CLEAR), width: 8, height: 8, opaque: false, expectInk: true })).toBeNull();
    expect(renderFault({ data: uniform(8, 8, PAPER), width: 8, height: 8, opaque: false, expectInk: true })).toBeNull();
  });

  it("ink outside the drawn area is not expected, so uniform paper is fine", () => {
    // The caller decides expectInk from the drawn area; a page whose only ink lies outside it is expectInk: false.
    const data = uniform(240, 340, PAPER);
    expect(renderFault({ data, width: 240, height: 340, opaque: true, expectInk: false })).toBeNull();
  });

  it("tiny canvases: one pixel", () => {
    expect(renderFault({ data: uniform(1, 1, PAPER), width: 1, height: 1, opaque: true, expectInk: true })).toBe("missing-ink");
    expect(renderFault({ data: uniform(1, 1, PAPER), width: 1, height: 1, opaque: true, expectInk: false })).toBeNull();
    expect(renderFault({ data: uniform(1, 1, CLEAR), width: 1, height: 1, opaque: true, expectInk: false })).toBe("transparent");
  });

  it("tiny canvases: two pixels with different colours are not blank", () => {
    const data = image(2, 1, (x) => (x === 0 ? PAPER : INK));
    expect(renderFault({ data, width: 2, height: 1, opaque: true, expectInk: true })).toBeNull();
  });

  it("an empty canvas is not judged", () => {
    expect(renderFault({ data: new Uint8ClampedArray(0), width: 0, height: 0, opaque: true, expectInk: true })).toBeNull();
  });
});
