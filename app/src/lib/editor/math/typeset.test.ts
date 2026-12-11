import { describe, expect, it } from "vitest";
import { typesetLatex } from "./typeset";
import { doubleArea, MAX_MATH_SOURCE, type MathShape } from "./mathShape";

// One typesetter per test file: this file is the only one that builds MathJax.

function shapeOf(latex: string, inline = false): MathShape {
  const result = typesetLatex(latex, inline);
  if (!("shape" in result)) throw new Error(`no shape for ${latex}: ${result.error}`);
  return result.shape;
}

type Point = [number, number];

/** The end points of each subpath of path data (curves keep their end point only: enough for the sign of the area). */
function subpaths(d: string): Point[][] {
  const out: Point[][] = [];
  const arity: Record<string, number> = { M: 2, L: 2, C: 6, Q: 4 };
  let cmd = "";
  let current: Point[] = [];
  let nums: number[] = [];
  for (const token of d.match(/[MLCQZ]|-?\d+(?:\.\d+)?/g) ?? []) {
    if (/[A-Z]/.test(token)) {
      cmd = token;
      nums = [];
      if (cmd === "M") {
        current = [];
        out.push(current);
      }
      continue;
    }
    nums.push(Number(token));
    const n = arity[cmd];
    if (n && nums.length === n) {
      current.push([nums[n - 2], nums[n - 1]]);
      nums = [];
    }
  }
  return out;
}

describe("typesetLatex", () => {
  it("typesets a fraction into filled outlines, with no text", () => {
    const shape = shapeOf("\\frac{a}{b}");
    expect(shape.parts.length).toBeGreaterThan(0);
    expect(shape.texts).toEqual([]);
    expect(shape.width).toBeGreaterThan(0);
    expect(shape.bounds.x0).toBeLessThanOrEqual(0);
    expect(shape.bounds.x1).toBeGreaterThanOrEqual(shape.width);
  });

  it("draws blackboard bold from the bundled glyph file, not a text fallback", () => {
    const shape = shapeOf("\\mathbb{R}");
    expect(shape.parts.length).toBeGreaterThan(0);
    expect(shape.texts).toEqual([]);
  });

  it("keeps an umlaut in \\text as an outline", () => {
    const shape = shapeOf("\\text{\u00e4}");
    expect(shape.parts.length).toBeGreaterThan(0);
    expect(shape.texts).toEqual([]);
  });

  it("draws the \\ce arrow as an outline, not a serif fallback", () => {
    const shape = shapeOf("\\ce{A -> B}");
    expect(shape.parts.length).toBeGreaterThan(0);
    expect(shape.texts).toEqual([]);
  });

  it("keeps CJK text that has no glyph as text items, at the font size of its line", () => {
    // MathJax may split the run per character; which way depends on what this realm has loaded
    // already (see editor.md), so only the joined text and the size are fixed here.
    const shape = shapeOf("\\text{\u65e5\u672c}");
    expect(shape.texts.map((t) => t.text).join("")).toBe("\u65e5\u672c");
    for (const t of shape.texts) {
      expect(t.size).toBeCloseTo(884, 6);
      expect(t.color).toBeNull();
    }
  });

  it("lays out x^2 in 1/1000 em, the unit of MathJax's viewBox", () => {
    const shape = shapeOf("x^2");
    expect(shape.width).toBeGreaterThan(900);
    expect(shape.width).toBeLessThan(1100);
    expect(shape.ascent).toBeGreaterThan(600);
    expect(shape.descent).toBeLessThan(300);
  });

  it("returns the error MathJax writes, not a throw, for bad TeX", () => {
    const result = typesetLatex("\\frac{", false);
    expect(result).toEqual({ error: expect.stringMatching(/brace/i) });
  });

  it("fails a glyph set that is not bundled, and typesets the next formula normally", () => {
    // Devanagari is in a glyph file the app does not bundle: MathJax retries the load until the stack overflows.
    expect(typesetLatex("\\mathbf{\u0905}", false)).toEqual({
      error: expect.stringMatching(/glyph set|too deeply nested/),
    });
    expect(shapeOf("\\frac{a}{b}").parts.length).toBeGreaterThan(0);
  });

  it("refuses macro definitions and links, which would make output depend on history", () => {
    expect(typesetLatex("\\newcommand{\\foo}{x}", false)).toEqual({
      error: expect.stringMatching(/Undefined control sequence/),
    });
    expect(typesetLatex("\\href{http://example.com}{y}", false)).toEqual({
      error: expect.stringMatching(/Undefined control sequence/),
    });
  });

  it("gives an inline formula one root SVG, so its layout box is one shape", () => {
    // With the line breaker on, this would come back as several SVG roots and fail.
    const shape = shapeOf("a+b=c+d", true);
    expect(shape.parts.length).toBeGreaterThan(0);
    expect(shape.ascent).toBeGreaterThan(0);
  });

  it("keeps the colour of \\color and leaves the rest as the ink colour", () => {
    // \color is a switch that runs to the end of its group, so the braces end it after x.
    const colors = shapeOf("{\\color{red}x}+y").parts.map((p) => p.color);
    expect(colors).toContain("red");
    expect(colors).toContain(null);
  });

  it("draws a cancel stroke and a box frame as outlines that wind like the glyphs", () => {
    // The glyph's outer contour (its longest one) gives the sign filled rules must share.
    const glyphSign = (d: string) => {
      const outer = subpaths(d)
        .filter((s) => s.length > 4)
        .sort((a, b) => Math.abs(doubleArea(b)) - Math.abs(doubleArea(a)))[0];
      return Math.sign(doubleArea(outer));
    };

    const cancel = shapeOf("\\cancel{x}");
    const sign = glyphSign(cancel.parts[0].d);
    const stroke = subpaths(cancel.parts[0].d).find((s) => s.length === 4);
    expect(stroke).toBeDefined();
    expect(Math.sign(doubleArea(stroke!))).toBe(sign);

    const boxed = shapeOf("\\boxed{x}");
    const quads = subpaths(boxed.parts[0].d).filter((s) => s.length === 4);
    expect(quads).toHaveLength(2);
    const [outer, inner] = quads.map((q) => Math.sign(doubleArea(q)));
    expect(outer).toBe(glyphSign(boxed.parts[0].d));
    expect(inner).toBe(-outer);
  });

  it("writes a fraction bar with the same winding as the glyphs around it", () => {
    const d = shapeOf("\\frac{1}{2}").parts[0].d;
    const bar = subpaths(d).find((s) => s.length === 4);
    expect(bar).toBeDefined();
    const outer = subpaths(d)
      .filter((s) => s.length > 4)
      .sort((a, b) => Math.abs(doubleArea(b)) - Math.abs(doubleArea(a)))[0];
    expect(Math.sign(doubleArea(bar!))).toBe(Math.sign(doubleArea(outer)));
  });

  it("gives the same shape for the same input", () => {
    expect(shapeOf("\\sum_{i=1}^n i")).toEqual(shapeOf("\\sum_{i=1}^n i"));
  });

  it("refuses a source over the limit before typesetting it", () => {
    expect(typesetLatex("x".repeat(MAX_MATH_SOURCE + 1), false)).toEqual({
      error: `Formula is longer than ${MAX_MATH_SOURCE} characters`,
    });
  });
});
