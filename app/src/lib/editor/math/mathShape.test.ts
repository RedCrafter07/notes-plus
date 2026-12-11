import { describe, expect, it } from "vitest";
import {
  applyMatrix,
  counterClockwise,
  doubleArea,
  extend,
  IDENTITY,
  mathPlacement,
  multiply,
  parseTransform,
  rectPoints,
  strokedLinePoints,
  transformPath,
  unionBox,
} from "./mathShape";

const scaleFlip = parseTransform("scale(1,-1)");

describe("parseTransform", () => {
  it("reads translate, scale and matrix", () => {
    expect(parseTransform("translate(267, 0)")).toEqual([1, 0, 0, 1, 267, 0]);
    expect(parseTransform("scale(1,-1)")).toEqual([1, 0, 0, -1, 0, 0]);
    expect(parseTransform("scale(0.707)")).toEqual([0.707, 0, 0, 0.707, 0, 0]);
    expect(parseTransform("matrix(1 0 0 1 5 6)")).toEqual([1, 0, 0, 1, 5, 6]);
  });

  it("composes several functions left to right, the first applied last", () => {
    // translate(10,0) scale(2): scale first, so (1,0) -> (2,0) -> (12,0).
    expect(applyMatrix(parseTransform("translate(10,0) scale(2)"), 1, 0)).toEqual([12, 0]);
    expect(multiply(parseTransform("translate(10,0)"), parseTransform("scale(2)"))).toEqual(
      parseTransform("translate(10,0) scale(2)"),
    );
  });

  it("is the identity for no transform", () => {
    expect(parseTransform(null)).toEqual(IDENTITY);
    expect(parseTransform(undefined)).toEqual(IDENTITY);
    expect(parseTransform("")).toEqual(IDENTITY);
  });

  it("refuses a function it does not know rather than guess", () => {
    expect(() => parseTransform("rotate(30)")).toThrow(/Unsupported transform/);
    expect(() => parseTransform("garbage")).toThrow(/Bad transform/);
  });
});

describe("transformPath", () => {
  it("writes absolute commands unchanged", () => {
    expect(transformPath("M0 0L10 0L10 10Z", IDENTITY).d).toBe("M0 0L10 0L10 10Z");
  });

  it("splits compact numbers such as -82H389 and C218-11", () => {
    expect(transformPath("M0-82H389", IDENTITY).d).toBe("M0 -82L389 -82");
    expect(transformPath("M0 0C218-11 1 2 3 4", IDENTITY).d).toBe("M0 0C218 -11 1 2 3 4");
  });

  it("reads .5.5 as two numbers and drops sub-hundredth noise", () => {
    expect(transformPath("M.5.5L1e-5 2", IDENTITY).d).toBe("M0.5 0.5L0 2");
  });

  it("resolves relative commands against the current point", () => {
    expect(transformPath("m10 10 l5 0 h-5 v5 z", IDENTITY).d).toBe("M10 10L15 10L10 10L10 15Z");
  });

  it("treats pairs after a relative moveto as relative linetos", () => {
    expect(transformPath("m0 0 10 0 0 10", IDENTITY).d).toBe("M0 0L10 0L10 10");
  });

  it("reflects the previous control point for T after Q", () => {
    expect(transformPath("M0 0Q10 10 20 0T40 0", IDENTITY).d).toBe("M0 0Q10 10 20 0Q30 -10 40 0");
  });

  it("reflects the previous control point for S after C", () => {
    expect(transformPath("M0 0C0 10 10 10 10 0S20 -10 20 0", IDENTITY).d).toBe(
      "M0 0C0 10 10 10 10 0C10 -10 20 -10 20 0",
    );
  });

  it("applies the matrix to every point and reports the box", () => {
    const out = transformPath("M1 2L3 4", scaleFlip);
    expect(out.d).toBe("M1 -2L3 -4");
    expect(out.bounds).toEqual({ x0: 1, y0: -4, x1: 3, y1: -2 });
  });

  it("bounds a curve by its control points, which is safe for culling", () => {
    expect(transformPath("M0 0Q50 100 100 0", IDENTITY).bounds).toEqual({ x0: 0, y0: 0, x1: 100, y1: 100 });
  });

  it("is empty for an empty path", () => {
    expect(transformPath("", IDENTITY)).toEqual({ d: "", bounds: undefined });
  });

  it("refuses arcs and unknown commands, which no MathJax glyph uses", () => {
    expect(() => transformPath("M0 0A5 5 0 0 1 10 0", IDENTITY)).toThrow(/Unsupported path command A/);
    expect(() => transformPath("M0 0 foo", IDENTITY)).toThrow("Unsupported path command f");
    expect(() => transformPath("1 1", IDENTITY)).toThrow("Bad path data: numbers before a command");
    expect(() => transformPath("M0", IDENTITY)).toThrow("Bad path data: missing number");
  });
});

describe("rules and strokes", () => {
  it("wind counter-clockwise, the way glyph outlines do", () => {
    expect(doubleArea(rectPoints(0, 0, 10, 5))).toBeGreaterThan(0);
    expect(doubleArea(counterClockwise([...rectPoints(0, 0, 10, 5)].reverse()))).toBeGreaterThan(0);
  });

  it("turns a line into a butt-ended quadrilateral of the stroke width", () => {
    const pts = strokedLinePoints(0, 0, 10, 0, 2);
    expect(pts).toBeDefined();
    const xs = pts!.map((p) => p[0]);
    const ys = pts!.map((p) => p[1]);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, 10]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([-1, 1]);
    expect(doubleArea(pts!)).toBeGreaterThan(0);
  });

  it("draws nothing for a zero-length line or a zero width", () => {
    expect(strokedLinePoints(3, 3, 3, 3, 2)).toBeUndefined();
    expect(strokedLinePoints(0, 0, 10, 0, 0)).toBeUndefined();
  });
});

describe("boxes", () => {
  it("extends a box, starting from a point", () => {
    expect(extend(undefined, 2, 3)).toEqual({ x0: 2, y0: 3, x1: 2, y1: 3 });
    expect(extend({ x0: 0, y0: 0, x1: 1, y1: 1 }, -1, 5)).toEqual({ x0: -1, y0: 0, x1: 1, y1: 5 });
  });

  it("unions two boxes, and keeps one when the other is missing", () => {
    const a = { x0: 0, y0: 0, x1: 1, y1: 1 };
    expect(unionBox(a, undefined)).toBe(a);
    expect(unionBox(a, { x0: -2, y0: 0, x1: 0.5, y1: 4 })).toEqual({ x0: -2, y0: 0, x1: 1, y1: 4 });
  });
});

describe("mathPlacement", () => {
  const shape = { width: 1000, ascent: 700, descent: 200, bounds: { x0: 0, y0: -700, x1: 1000, y1: 200 }, parts: [], texts: [] };
  const close = (m: readonly number[], want: number[]) => want.forEach((v, i) => expect(m[i]).toBeCloseTo(v, 9));

  it("centres the ink on the box at the font's em size", () => {
    // Box 10 x 9 is exactly the ink at font size 10: the centre of the ink (500, -250) lands on the box centre (15, 24.5).
    close(mathPlacement(shape, { x: 10, y: 20, width: 10, height: 9 }, 10), [0.01, 0, 0, 0.01, 10, 27]);
  });

  it("shrinks the ink to fit a box that is narrower than it", () => {
    const m = mathPlacement(shape, { x: 0, y: 0, width: 5, height: 9 }, 10);
    expect(m[0]).toBeCloseTo(0.005, 9);
    expect(m[3]).toBeCloseTo(0.005, 9);
  });

  it("turns clockwise about the box centre", () => {
    const m = mathPlacement(shape, { x: 0, y: 0, width: 10, height: 9, rotation: Math.PI / 2 }, 10);
    // Linear part is rotation times scale: [cos, sin, -sin, cos] * 0.01.
    close(m, [0, 0.01, -0.01, 0]);
  });
});
