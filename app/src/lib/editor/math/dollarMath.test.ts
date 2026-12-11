import { describe, expect, test } from "vitest";
import { INLINE_LATEX_MAX } from "./inlineMath";
import { findDollarMath, runsToDollarText, splitDollarMath } from "./dollarMath";

/** Only the formulas of `text`, in order. */
const formulas = (text: string) =>
  splitDollarMath(text)
    .filter((p) => p.kind === "math")
    .map((p) => p.latex);

describe("splitDollarMath: prices and ordinary text stay text", () => {
  test.each(["$5 and $10", "5$ and 6$", "$5,$6", "$5-$10", "1$ and 2$ and 3"])("%j has no formula", (text) => {
    expect(formulas(text)).toEqual([]);
    expect(splitDollarMath(text)).toEqual([{ kind: "text", text }]);
  });

  test("$5 and 6$ is a formula, as Pandoc reads it: the first $ after a non-space closes it", () => {
    // Pinned so the rule's edge is visible: a price-like pair with no closing digit rule to stop it.
    expect(formulas("$5 and 6$")).toEqual(["5 and 6"]);
  });

  test("a price before a formula is kept, and the formula after it is found", () => {
    expect(splitDollarMath("$5 and $10 and $x$")).toEqual([
      { kind: "text", text: "$5 and $10 and " },
      { kind: "math", latex: "x" },
    ]);
  });

  test("the first unescaped $ decides: an opener whose closer is a price is literal", () => {
    // Stop at the first `$`, not the next valid one: "$a" stays text and "5 b" is the formula.
    expect(splitDollarMath("$a$5 b$")).toEqual([
      { kind: "text", text: "$a" },
      { kind: "math", latex: "5 b" },
    ]);
  });

  test("a $ followed by a digit does not close a formula", () => {
    expect(formulas("$x$5")).toEqual([]);
    expect(formulas("$x$,")).toEqual(["x"]);
    expect(formulas("$x$.")).toEqual(["x"]);
  });
});

describe("splitDollarMath: delimiters", () => {
  test("a formula between words", () => {
    expect(splitDollarMath("a $x$ b $y$")).toEqual([
      { kind: "text", text: "a " },
      { kind: "math", latex: "x" },
      { kind: "text", text: " b " },
      { kind: "math", latex: "y" },
    ]);
  });

  test("an opener followed by a space, or a closer preceded by one, is text", () => {
    expect(formulas("$ x$")).toEqual([]);
    expect(formulas("$x $")).toEqual([]);
  });

  test("escaped \\$ is content, not a delimiter", () => {
    expect(formulas("\\$x$")).toEqual([]);
    expect(splitDollarMath("\\$x$")).toEqual([{ kind: "text", text: "\\$x$" }]);
    expect(formulas("$a\\$b$")).toEqual(["a\\$b"]);
  });

  test("an even run of backslashes does not escape the $", () => {
    expect(formulas("$a\\\\$")).toEqual(["a\\\\"]);
  });

  test("$$ is never a delimiter", () => {
    expect(formulas("$$x$$")).toEqual([]);
    expect(formulas("$x$$")).toEqual([]);
    expect(formulas("$$")).toEqual([]);
  });

  test("an unclosed $ is text", () => {
    expect(splitDollarMath("cost $x")).toEqual([{ kind: "text", text: "cost $x" }]);
  });

  test("a formula never spans a line break", () => {
    expect(formulas("$a\nb$")).toEqual([]);
    expect(formulas("$a\r\nb$")).toEqual([]);
    // The opener on the next line still works.
    expect(formulas("$a\n$b$")).toEqual(["b"]);
  });

  test("the newlines around a formula stay in the text pieces", () => {
    expect(splitDollarMath("line1\n$x$\nline2")).toEqual([
      { kind: "text", text: "line1\n" },
      { kind: "math", latex: "x" },
      { kind: "text", text: "\nline2" },
    ]);
  });
});

describe("splitDollarMath: length", () => {
  test("a source of INLINE_LATEX_MAX characters is a formula", () => {
    const latex = "a".repeat(INLINE_LATEX_MAX);
    expect(formulas(`$${latex}$`)).toEqual([latex]);
  });

  test("a source one character longer is not", () => {
    expect(formulas(`$${"a".repeat(INLINE_LATEX_MAX + 1)}$`)).toEqual([]);
  });
});

describe("splitDollarMath: pieces", () => {
  test("empty text has no pieces", () => {
    expect(splitDollarMath("")).toEqual([]);
  });

  test("the pieces join back to the text, with each formula as $latex$", () => {
    const text = "a $\\frac{1}{2}$ and \\$5, $x_1$ end";
    const joined = splitDollarMath(text)
      .map((p) => (p.kind === "math" ? `$${p.latex}$` : p.text))
      .join("");
    expect(joined).toBe(text);
  });
});

describe("findDollarMath (typed closing $)", () => {
  test("a closing $ at the caret converts the pair before it", () => {
    expect(findDollarMath("$a$", "")).toEqual({ start: 0, end: 3, latex: "a" });
    expect(findDollarMath("see $x^2$", " ")).toEqual({ start: 4, end: 9, latex: "x^2" });
  });

  test("a closing $ followed by a digit does not convert", () => {
    expect(findDollarMath("$x$", "5")).toBeUndefined();
  });

  test("a $ that closes nothing does not convert", () => {
    expect(findDollarMath("$5 and $", "1")).toBeUndefined();
    expect(findDollarMath("$5 and $", "")).toBeUndefined();
    expect(findDollarMath("5$ and 6$", "")).toBeUndefined();
  });

  test("a match that ends before the caret is not converted by a later $", () => {
    // "$a$b$": the pair "$a$" is found; the typed $ after "b" closes nothing.
    expect(findDollarMath("$a$b$", "")).toBeUndefined();
  });

  test("a $ with an opener on another line does not convert", () => {
    expect(findDollarMath("$a\nb$", "")).toBeUndefined();
  });

  test("a $ beside another $ does not convert", () => {
    expect(findDollarMath("$a$$", "")).toBeUndefined();
  });

  test("the last formula before the caret is found, after a price", () => {
    expect(findDollarMath("$5 and $10 and $x$", "")).toEqual({ start: 15, end: 18, latex: "x" });
  });
});

describe("runsToDollarText", () => {
  test("writes each formula as $latex$ and keeps the text as it is", () => {
    expect(
      runsToDollarText([
        { text: "Area " },
        { text: "\\frac{a}{b}", math: true },
        { text: " here" },
      ]),
    ).toBe("Area $\\frac{a}{b}$ here");
  });

  test("round-trips through splitDollarMath when no digit follows a formula", () => {
    const runs = [
      { text: "so " },
      { text: "\\alpha + \\beta", math: true },
      { text: " holds, $ is kept" },
    ];
    const pieces = splitDollarMath(runsToDollarText(runs));
    expect(pieces).toEqual([
      { kind: "text", text: "so " },
      { kind: "math", latex: "\\alpha + \\beta" },
      { kind: "text", text: " holds, $ is kept" },
    ]);
  });
});
