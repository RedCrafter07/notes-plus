import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { TextRun } from "#lib/tauri/bindings.ts";
import { hitMathRun, layoutRichText, layoutText, normalizeRuns, resolveFontFamily, TEXT_LINE_HEIGHT, textFont } from "./text";
import { getMathShape } from "./render/math";
import { installFakeMath, SQUARE, uninstallFakeMath, type FakeMathWorker } from "./render/mathFixtures";
import type { MathShape } from "./math/mathShape";

// Without a DOM, layoutText estimates every character as 0.55 * fontSize.
// With fontSize 10 that is 5.5 units per character.
describe("layoutText", () => {
  test("keeps short text on one line", () => {
    expect(layoutText("hello", 100, 10).lines).toEqual(["hello"]);
  });

  test("wraps on word boundaries without leading spaces", () => {
    // "aaaa bbbb" = 9 chars = 49.5 > 40
    expect(layoutText("aaaa bbbb", 40, 10).lines).toEqual(["aaaa", "bbbb"]);
  });

  test("keeps explicit newlines and empty lines", () => {
    expect(layoutText("a\n\nb", 100, 10).lines).toEqual(["a", "", "b"]);
  });

  test("breaks words wider than the box", () => {
    // 4 chars = 22 units fit in 25; the fifth does not.
    expect(layoutText("abcdefgh", 25, 10).lines).toEqual(["abcd", "efgh"]);
  });

  test("breaks a long word that follows other text", () => {
    expect(layoutText("x abcdefgh", 25, 10).lines).toEqual([
      "x",
      "abcd",
      "efgh",
    ]);
  });

  test("height follows the line count", () => {
    expect(layoutText("a\nb", 100, 10).height).toBeCloseTo(27);
  });
});

describe("rich text & fonts", () => {
  test("resolves preset font families and builds canvas font strings", () => {
    expect(resolveFontFamily("serif")).toContain("serif");
    expect(resolveFontFamily("mono")).toContain("monospace");
    expect(textFont(16, { bold: true, italic: true, fontFamily: "mono" })).toMatch(
      /^italic 700 16px .*monospace$/,
    );
  });

  test("quotes a family name, so a CSS keyword stays a name, with a generic fallback", () => {
    expect(resolveFontFamily("Inherit")).toBe('"Inherit", sans-serif');
    expect(resolveFontFamily("Segoe UI")).toBe('"Segoe UI", sans-serif');
    expect(textFont(16, { fontFamily: "Unset" })).toBe('16px "Unset", sans-serif');
  });

  test("escapes a quote or a backslash inside the quoted name", () => {
    expect(resolveFontFamily('Say "Hi"')).toBe('"Say \\"Hi\\"", sans-serif');
    expect(resolveFontFamily("Back\\slash")).toBe('"Back\\\\slash", sans-serif');
  });

  test("normalizeRuns merges adjacent identical runs and drops plain-only overrides", () => {
    const plain = normalizeRuns(
      [
        { text: "hello ", bold: false, italic: false, underline: false, strikethrough: false, math: false, color: "#000" },
        { text: "world", bold: false, italic: false, underline: false, strikethrough: false, math: false, font_size: 16 },
      ],
      { color: "#000", fontSize: 16, fontFamily: "sans" },
    );
    expect(plain).toBeUndefined();

    const rich = normalizeRuns(
      [
        { text: "a", bold: true, italic: false, underline: false, strikethrough: false, math: false },
        { text: "b", bold: true, italic: false, underline: false, strikethrough: false, math: false },
        { text: "c", bold: false, italic: true, underline: false, strikethrough: false, math: false, color: "#f00" },
      ],
      { color: "#000", fontSize: 16, fontFamily: "sans" },
    );
    expect(rich).toEqual([
      { text: "ab", bold: true, italic: false, underline: false, strikethrough: false, math: false },
      { text: "c", bold: false, italic: true, underline: false, strikethrough: false, math: false, color: "#f00" },
    ]);
  });

  test("normalizeRuns keeps a formula run apart from plain text with the same style", () => {
    const plain = { bold: false, italic: false, underline: false, strikethrough: false };
    const runs = normalizeRuns(
      [
        { text: "a", ...plain, math: false },
        { text: "x^2", ...plain, math: true },
        { text: "b", ...plain, math: false },
      ],
      { color: "#000", fontSize: 16, fontFamily: "sans" },
    );
    expect(runs).toEqual([
      { text: "a", ...plain, math: false },
      { text: "x^2", ...plain, math: true },
      { text: "b", ...plain, math: false },
    ]);
  });

  test("normalizeRuns does not drop a formula run that has no other style", () => {
    const runs = normalizeRuns(
      [{ text: "x^2", bold: false, italic: false, underline: false, strikethrough: false, math: true }],
      { color: "#000", fontSize: 16, fontFamily: "sans" },
    );
    expect(runs).toEqual([{ text: "x^2", bold: false, italic: false, underline: false, strikethrough: false, math: true }]);
  });

  test("layoutRichText wraps styled runs and applies alignment", () => {
    const layout = layoutRichText({
      text: "aaaa bbbb",
      width: 40,
      font_size: 10,
      color: "#000",
      align: "center",
      runs: [
        { text: "aaaa ", bold: true, italic: false, underline: false, strikethrough: false, math: false },
        { text: "bbbb", bold: false, italic: true, underline: false, strikethrough: false, math: false, color: "#f00" },
      ],
    });
    expect(layout.lines).toHaveLength(2);
    expect(layout.lines[0].segments[0].text).toBe("aaaa");
    expect(layout.lines[0].segments[0].bold).toBe(true);
    expect(layout.lines[0].segments[0].x).toBeCloseTo((40 - 22) / 2);
    expect(layout.lines[1].segments[0].text).toBe("bbbb");
    expect(layout.lines[1].segments[0].italic).toBe(true);
    expect(layout.lines[1].segments[0].color).toBe("#f00");
  });

  test("keeps a mid-word formatting change together instead of breaking at the span boundary", () => {
    // At fontSize 10 each char is 5.5 units:
    // "ab " = 16.5, "cd" = 11, "ef" = 11 -> "ab cd" = 27.5 <= 30, "ab cdef" = 38.5 > 30.
    // "cdef" must move together to line 2 instead of splitting into "cd" + "ef".
    const layout = layoutRichText({
      text: "ab cdef",
      width: 30,
      font_size: 10,
      color: "#000",
      runs: [
        { text: "ab cd", bold: false, italic: false, underline: false, strikethrough: false, math: false },
        { text: "ef", bold: true, italic: false, underline: false, strikethrough: false, math: false },
      ],
    });
    expect(layout.lines).toHaveLength(2);
    expect(layout.lines[0].segments.map((s) => s.text).join("")).toBe("ab");
    expect(layout.lines[1].segments.map((s) => s.text).join("")).toBe("cdef");
    expect(layout.lines[1].segments).toHaveLength(2);
    expect(layout.lines[1].segments[1].bold).toBe(true);
  });
});

describe("text lines without formulas", () => {
  test("keep the text's height (1.35 em) and baseline (0.995 em)", () => {
    const plain = layoutRichText({ text: "abc\ndef", width: 100, font_size: 10, color: "#000" });
    expect(plain.lines.map((l) => l.height)).toEqual([10 * TEXT_LINE_HEIGHT, 10 * TEXT_LINE_HEIGHT]);
    expect(plain.lines[0].baseline).toBeCloseTo(9.95, 10);
    expect(plain.width).toBe(100);
    expect(plain.provisional).toBe(false);

    const rich = layoutRichText({
      text: "abc",
      width: 100,
      font_size: 10,
      color: "#000",
      runs: [{ text: "abc", bold: true, italic: false, underline: false, strikethrough: false, math: false }],
    });
    expect(rich.lines[0].height).toBe(10 * TEXT_LINE_HEIGHT);
    expect(rich.lines[0].baseline).toBeCloseTo(9.95, 10);
  });

  test("a narrow box keeps its width when nothing in it is a formula", () => {
    const layout = layoutRichText({ text: "abcdefgh", width: 5, font_size: 10, color: "#000" });
    expect(layout.width).toBe(5);
  });
});

describe("inline formulas", () => {
  let worker: FakeMathWorker;
  beforeEach(() => {
    worker = installFakeMath();
  });
  afterEach(() => uninstallFakeMath());

  const style = { bold: false, italic: false, underline: false, strikethrough: false };
  const words = (text: string): TextRun => ({ text, ...style, math: false });
  const formula = (text: string, extra: Partial<TextRun> = {}): TextRun => ({ text, ...style, math: true, ...extra });
  const block = (runs: TextRun[], width = 100) => ({
    text: runs.map((r) => r.text).join(""),
    width,
    font_size: 10,
    color: "#000",
    runs,
  });
  /** Typesets `latex` on the fake worker, as the real one does on its first request. */
  function typeset(latex: string, shape: MathShape = SQUARE) {
    getMathShape(latex, true);
    worker.answer(latex, { shape });
  }

  test("a formula is one piece, even when its source has spaces", () => {
    const layout = layoutRichText(block([formula("\\frac{a}{b} + c")]));
    expect(layout.lines).toHaveLength(1);
    expect(layout.lines[0].segments).toHaveLength(1);
    expect(layout.lines[0].segments[0].math?.latex).toBe("\\frac{a}{b} + c");
    expect(layout.provisional).toBe(true);
  });

  test("punctuation after a formula wraps with it", () => {
    // "abcd " = 27.5 units fits in 30; the formula (10) and "()," (11) would need 48.
    typeset("x");
    const layout = layoutRichText(block([words("abcd "), formula("x"), words("),")], 30));
    expect(layout.lines.map((l) => l.segments.map((s) => s.text).join(""))).toEqual(["abcd", "x),"]);
    expect(layout.lines[1].segments[0].math?.latex).toBe("x");
  });

  test("a tall formula makes its line taller and moves the baseline down", () => {
    const tall: MathShape = { ...SQUARE, ascent: 2000, descent: 500 };
    typeset("x", tall);
    const line = layoutRichText(block([formula("x")])).lines[0];
    // Font 10: the formula is 20 above and 5 below; the text needs 9.95 above and 3.55 below.
    expect(line.baseline).toBeCloseTo(20, 10);
    expect(line.height).toBeCloseTo(25, 10);
  });

  test("a formula's width is its shape's advance at the run's size", () => {
    typeset("x");
    const layout = layoutRichText(block([formula("x", { font_size: 20 })]));
    expect(layout.lines[0].segments[0].width).toBeCloseTo(SQUARE.width * (20 / 1000), 10);
  });

  test("a formula wider than the box is placed whole and widens the layout", () => {
    typeset("x");
    const layout = layoutRichText(block([formula("x")], 5));
    expect(layout.lines).toHaveLength(1);
    expect(layout.width).toBeCloseTo(10, 10);
  });

  test("a pending formula gives a provisional layout that is not kept", () => {
    const pending = block([words("a "), formula("\\alpha")]);
    expect(layoutRichText(pending).provisional).toBe(true);
    typeset("\\alpha");
    const settled = layoutRichText(pending);
    expect(settled.provisional).toBe(false);
    expect(settled.lines[0].segments.at(-1)?.math?.shape).toBeDefined();
  });

  test("a failed formula shows its source in the mono font, as one piece that never wraps", () => {
    getMathShape("\\bad {x y}", true);
    worker.answer("\\bad {x y}", { error: "Undefined control sequence" });
    const layout = layoutRichText(block([words("ab "), formula("\\bad {x y}")], 20));
    const last = layout.lines.at(-1)!.segments;
    expect(last).toHaveLength(1);
    expect(last[0].text).toBe("\\bad {x y}");
    expect(last[0].fontFamily).toBe("mono");
    expect(last[0].math).toBeUndefined();
    expect(layout.provisional).toBe(false);
  });

  describe("hitMathRun", () => {
    type Placed = Parameters<typeof hitMathRun>[0];
    const placed = (runs: TextRun[], extra: Partial<Placed> = {}): Placed => ({ ...block(runs), x: 0, y: 0, ...extra });

    /** The canvas point at the middle of the segment whose text is `latex`, on its baseline. */
    function centreOf(b: Placed, latex: string) {
      const layout = layoutRichText(b);
      let top = 0;
      for (const line of layout.lines) {
        const seg = line.segments.find((s) => s.text === latex);
        if (seg) return { x: b.x + seg.x + seg.width / 2, y: b.y + top + line.baseline };
        top += line.height;
      }
      throw new Error(`no segment for ${latex}`);
    }

    test("finds the formula under a point, by its index among the block's formulas", () => {
      typeset("x");
      typeset("y");
      const b = placed([words("ab "), formula("x"), words(" "), formula("y")], { x: 10, y: 20, width: 200 } as Partial<Placed>);
      expect(hitMathRun(b, centreOf(b, "x"))).toBe(0);
      expect(hitMathRun(b, centreOf(b, "y"))).toBe(1);
      // On the text "ab", and outside the block.
      expect(hitMathRun(b, { x: 11, y: 21 })).toBeUndefined();
      expect(hitMathRun(b, { x: 500, y: 20 })).toBeUndefined();
    });

    test("a pending formula is boxed by its estimate around the baseline", () => {
      const b = placed([formula("\\alpha")]);
      expect(hitMathRun(b, centreOf(b, "\\alpha"))).toBe(0);
    });

    test("a failed formula is boxed by its whole line, since its source is shown", () => {
      getMathShape("\\bad {x y}", true);
      worker.answer("\\bad {x y}", { error: "Undefined control sequence" });
      const b = placed([formula("\\bad {x y}")]);
      const { height } = layoutRichText(b);
      expect(hitMathRun(b, { x: 1, y: 0.5 })).toBe(0);
      expect(hitMathRun(b, { x: 1, y: height - 0.5 })).toBe(0);
    });

    test("a formula whose source is empty once cleaned takes no index, as it takes no atom", () => {
      typeset("x");
      const b = placed([formula("​"), formula("x")]);
      expect(hitMathRun(b, centreOf(b, "x"))).toBe(0);
    });

    test("a rotated block is hit in its own frame, turning about its centre", () => {
      typeset("x");
      const b = placed([formula("x")], { rotation: Math.PI / 2 } as Partial<Placed>);
      const unrotated = centreOf({ ...b, rotation: 0 }, "x");
      const { width, height } = layoutRichText(b);
      const c = { x: width / 2, y: height / 2 };
      // A quarter turn about the centre: (dx, dy) becomes (-dy, dx).
      const onCanvas = { x: c.x - (unrotated.y - c.y), y: c.y + (unrotated.x - c.x) };
      expect(hitMathRun(b, onCanvas)).toBe(0);
      expect(hitMathRun(b, unrotated)).toBeUndefined();
    });
  });
});

describe("formula runs", () => {
  const defaults = { color: "#000", fontSize: 16, fontFamily: "sans" };

  test("two adjacent formulas stay two, even with the same source", () => {
    const style = { bold: false, italic: false, underline: false, strikethrough: false };
    const runs = normalizeRuns(
      [
        { text: "\\alpha", ...style, math: true },
        { text: "\\alpha", ...style, math: true },
      ],
      defaults,
    );
    expect(runs?.map((r) => r.text)).toEqual(["\\alpha", "\\alpha"]);
  });

  test("a formula keeps its colour and size, and drops the text styles and family", () => {
    const runs = normalizeRuns(
      [{ text: "x", bold: true, italic: true, underline: true, strikethrough: true, math: true, color: "#f00", font_size: 20, font_family: "serif" }],
      defaults,
    );
    expect(runs).toEqual([{ text: "x", bold: false, italic: false, underline: false, strikethrough: false, math: true, color: "#f00", font_size: 20 }]);
  });
});
