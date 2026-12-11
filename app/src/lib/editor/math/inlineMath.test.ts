import { describe, expect, test } from "vitest";
import {
  atomGeometry,
  cleanInlineLatex,
  decideInlineApply,
  inlineLatexError,
  inlinePopoverPlacement,
  INLINE_LATEX_MAX,
} from "./inlineMath";

describe("cleanInlineLatex", () => {
  test("a clean source comes back unchanged", () => {
    for (const s of ["\\frac{a}{b}", "x^2 + y_1", "\\text{a  b}", "\\sum_{i=0}^{n}"]) {
      expect(cleanInlineLatex(s)).toBe(s);
      expect(cleanInlineLatex(cleanInlineLatex(s))).toBe(s);
    }
  });

  test("trims, joins lines and drops zero-width spaces", () => {
    expect(cleanInlineLatex("  a +\n  b  ")).toBe("a + b");
    expect(cleanInlineLatex("a\r\nb")).toBe("a b");
    expect(cleanInlineLatex("​x​")).toBe("x");
    expect(cleanInlineLatex("\n\n")).toBe("");
  });

  test("a comment on a line that is followed by another is dropped before the join", () => {
    // The preview and the stored source must agree: `a % note` then `+ b` is `a + b`, not `a % note + b`.
    expect(cleanInlineLatex("a % note\n+ b")).toBe("a + b");
    expect(cleanInlineLatex("a % note\n\n+ b")).toBe("a + b");
    expect(cleanInlineLatex("a\n% only a comment\nb")).toBe("a b");
  });

  test("an escaped \\% is a percent sign, and \\\\% starts a comment", () => {
    expect(cleanInlineLatex("a \\% c\nb")).toBe("a \\% c b");
    expect(cleanInlineLatex("a\\\\% c\nb")).toBe("a\\\\ b");
  });

  test("the last line keeps its comment: nothing follows it", () => {
    expect(cleanInlineLatex("a\n+ b % note")).toBe("a + b % note");
  });

  test("an explicit space at the end of a source is kept", () => {
    // `\ ` is a control space; trimming it would leave a lone `\`, which does not typeset.
    expect(cleanInlineLatex("a\\ ")).toBe("a\\ ");
    expect(cleanInlineLatex("a\\ \n")).toBe("a\\ ");
    // Two backslashes are a line break, not an escape: nothing is added.
    expect(cleanInlineLatex("a\\\\ ")).toBe("a\\\\");
  });

  test("applying it twice gives the same source, for every new rule", () => {
    const samples = [
      "a % c\n+ b",
      "a \\% c\nb",
      "a\\\\% c\nb",
      "a\\ ",
      "a\\\\ ",
      "a\n% c\n",
      "a\n\n",
      "x\\ \ny",
      "  a % note\n  + b  \n",
    ];
    for (const s of samples) {
      const once = cleanInlineLatex(s);
      expect(cleanInlineLatex(once)).toBe(once);
    }
  });
});

describe("inlineLatexError", () => {
  test("accepts up to the limit and refuses one character more", () => {
    expect(inlineLatexError("x".repeat(INLINE_LATEX_MAX))).toBeUndefined();
    expect(inlineLatexError("x".repeat(INLINE_LATEX_MAX + 1))).toMatch(/at most/);
  });
});

describe("atomGeometry", () => {
  test("sizes the layout box in em, with the viewBox in shape units", () => {
    const g = atomGeometry({ width: 500, ascent: 700, descent: 200 }, 1);
    expect(g.viewBox).toBe("0 -700 500 900");
    expect(g.width).toBeCloseTo(0.5);
    expect(g.height).toBeCloseTo(0.9);
    expect(g.descent).toBeCloseTo(0.2);
  });

  test("the scale multiplies every em size", () => {
    const g = atomGeometry({ width: 1000, ascent: 800, descent: 250 }, 1.2);
    expect(g.width).toBeCloseTo(1.2);
    expect(g.height).toBeCloseTo(1.26);
    expect(g.descent).toBeCloseTo(0.3);
  });
});

describe("inlinePopoverPlacement", () => {
  const viewport = { top: 0, height: 800, width: 600 };

  test("sits under the atom with a gap", () => {
    const box = inlinePopoverPlacement({ left: 100, bottom: 200 }, viewport, 352, 200);
    expect(box.top).toBe(208);
    expect(box.left).toBe(100);
    expect(box.width).toBe(352);
    expect(box.maxHeight).toBe(800 - 12 - 208);
  });

  test("stays above the on-screen keyboard", () => {
    const keyboard = { top: 0, height: 400, width: 600 };
    const box = inlinePopoverPlacement({ left: 100, bottom: 380 }, keyboard, 352, 200);
    expect(box.top).toBe(400 - 12 - 200);
    expect(box.top + box.maxHeight).toBe(400 - 12);
  });

  test("keeps its left edge inside the window and fits a narrow window", () => {
    const right = inlinePopoverPlacement({ left: 590, bottom: 100 }, viewport, 352, 200);
    expect(right.left + right.width).toBe(600 - 12);
    const narrow = inlinePopoverPlacement({ left: 0, bottom: 100 }, { top: 0, height: 800, width: 300 }, 352, 200);
    expect(narrow.width).toBe(276);
    expect(narrow.left).toBe(12);
  });
});

describe("decideInlineApply", () => {
  const base = { existing: false, unchanged: false, forced: false };

  test("an empty source inserts nothing, and removes an existing atom", () => {
    expect(decideInlineApply("", base)).toEqual({ kind: "nothing" });
    expect(decideInlineApply("", { ...base, existing: true })).toEqual({ kind: "remove" });
  });

  test("an unchanged atom is left alone", () => {
    expect(decideInlineApply("x", { ...base, existing: true, unchanged: true })).toEqual({ kind: "nothing" });
  });

  test("a new or changed source is inserted or replaces the atom", () => {
    expect(decideInlineApply("x^2", base)).toEqual({ kind: "insert" });
    expect(decideInlineApply("x^2", { ...base, existing: true })).toEqual({ kind: "replace" });
  });

  test("a new formula stored by a tap outside that still holds the text it opened with is cancelled", () => {
    // A selected paragraph opened in the popover is not made into a formula by tapping outside.
    expect(decideInlineApply("a + b", { ...base, forced: true, initial: "a + b" })).toEqual({ kind: "nothing" });
    // Done (not forced) still stores it, and so does a forced store once the text has changed.
    expect(decideInlineApply("a + b", { ...base, initial: "a + b" })).toEqual({ kind: "insert" });
    expect(decideInlineApply("a + c", { ...base, forced: true, initial: "a + b" })).toEqual({ kind: "insert" });
  });

  test("an existing formula is not affected by the opening text", () => {
    expect(decideInlineApply("x^2", { ...base, existing: true, forced: true, initial: "x^2" })).toEqual({
      kind: "replace",
    });
    expect(decideInlineApply("x^3", { ...base, existing: true, forced: true, initial: "x^2" })).toEqual({
      kind: "replace",
    });
  });

  test("a failed or too long source keeps the popover open, unless the box is closing", () => {
    expect(decideInlineApply("\\bad", { ...base, failed: "Undefined control sequence" })).toEqual({
      kind: "keepOpen",
      error: "Undefined control sequence",
    });
    expect(decideInlineApply("\\bad", { ...base, failed: "x", forced: true })).toEqual({ kind: "insert" });
    expect(decideInlineApply("x".repeat(INLINE_LATEX_MAX + 1), base).kind).toBe("keepOpen");
    expect(decideInlineApply("x".repeat(INLINE_LATEX_MAX + 1), { ...base, forced: true }).kind).toBe("insert");
  });
});
