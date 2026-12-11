import { describe, expect, test } from "vitest";
import { INLINE_LATEX_MAX } from "./inlineMath";
import { splitDollarMath } from "./dollarMath";
import {
  MATH_CLIPBOARD_TYPE,
  needsMathClipboard,
  parseMathRuns,
  serializeMathRuns,
  type ClipboardRun, clipboardRuns } from "./mathClipboard";

/** The runs as a copy writes them, through the custom type and back, as pasted pieces. */
const roundTrip = (runs: Parameters<typeof serializeMathRuns>[0]) => parseMathRuns(serializeMathRuns(runs));

describe("the clipboard type", () => {
  test("is a custom MIME type", () => {
    expect(MATH_CLIPBOARD_TYPE).toBe("application/x-rednotes-math");
  });

  test("writes text runs as plain objects and formulas with math: true", () => {
    expect(
      JSON.parse(
        serializeMathRuns([{ text: "a " }, { text: "x", math: true }, { text: " b\nc" }]),
      ),
    ).toEqual([{ text: "a " }, { text: "x", math: true }, { text: " b\nc" }]);
  });
});

describe("the three cases that the plain text rule cannot paste back", () => {
  test("a formula followed by a digit: $x$2", () => {
    // Plain text "$x$2" is not converted (the digit rule), so the copy must carry the runs.
    expect(splitDollarMath("$x$2")).toEqual([{ kind: "text", text: "$x$2" }]);
    expect(roundTrip([{ text: "x", math: true }, { text: "2" }])).toEqual([
      { kind: "math", latex: "x" },
      { kind: "text", text: "2" },
    ]);
  });

  test("two formulas side by side: $a$$b$", () => {
    expect(splitDollarMath("$a$$b$")).toEqual([{ kind: "text", text: "$a$$b$" }]);
    expect(roundTrip([{ text: "a", math: true }, { text: "b", math: true }])).toEqual([
      { kind: "math", latex: "a" },
      { kind: "math", latex: "b" },
    ]);
  });

  test("a source with a bare $ in the text: 5$ and $x$", () => {
    const runs: ClipboardRun[] = [{ text: "costs 5$ and " }, { text: "x", math: true }, { text: " here" }];
    expect(roundTrip(runs)).toEqual([
      { kind: "text", text: "costs 5$ and " },
      { kind: "math", latex: "x" },
      { kind: "text", text: " here" },
    ]);
  });

  test("a line break in a text run comes back as text, for the box to make a <br>", () => {
    expect(roundTrip([{ text: "one\ntwo" }])).toEqual([{ kind: "text", text: "one\ntwo" }]);
  });
});

describe("a literal $x$ the author kept as text stays text", () => {
  test("it needs the custom type on copy, so the paste does not convert it", () => {
    const runs = [{ text: "keep $x$ as text" }];
    expect(needsMathClipboard(runs)).toBe(true);
    const pieces = roundTrip(runs);
    expect(pieces).toEqual([{ kind: "text", text: "keep $x$ as text" }]);
    expect(pieces?.some((p) => p.kind === "math")).toBe(false);
  });
});

describe("needsMathClipboard", () => {
  test("a formula run always needs it", () => {
    expect(needsMathClipboard([{ text: "x", math: true }])).toBe(true);
  });

  test("text that the plain paste would convert needs it, across runs", () => {
    expect(needsMathClipboard([{ text: "a $x" }, { text: "$ b" }])).toBe(true);
  });

  test("ordinary text, and prices, do not", () => {
    expect(needsMathClipboard([{ text: "plain text" }])).toBe(false);
    expect(needsMathClipboard([{ text: "$5 and $10" }])).toBe(false);
    expect(needsMathClipboard([{ text: "" }])).toBe(false);
  });
});

describe("parseMathRuns: malformed payloads fall back (undefined)", () => {
  test.each([
    ["an empty string", ""],
    ["not JSON", "{not json"],
    ["an object", '{"text":"x"}'],
    ["an empty array", "[]"],
    ["a null item", "[null]"],
    ["a string item", '["x"]'],
    ["an array item", "[[\"x\"]]"],
    ["text that is not a string", '[{"text":1}]'],
    ["no text", '[{"math":true}]'],
    ["math that is not true", '[{"text":"x","math":"yes"}]'],
    ["math false", '[{"text":"x","math":false}]'],
    ["a formula that cleans to nothing", '[{"text":"  \\n ","math":true}]'],
    ["a formula over the limit", JSON.stringify([{ text: "a".repeat(INLINE_LATEX_MAX + 1), math: true }])],
    ["only empty text", '[{"text":""}]'],
  ])("%s", (_, raw) => {
    expect(parseMathRuns(raw)).toBeUndefined();
  });

  test("a formula at the limit is accepted", () => {
    const latex = "a".repeat(INLINE_LATEX_MAX);
    expect(parseMathRuns(JSON.stringify([{ text: latex, math: true }]))).toEqual([{ kind: "math", latex }]);
  });

  test("a formula's source is cleaned as the box cleans it", () => {
    expect(parseMathRuns(JSON.stringify([{ text: "a % note\n+ b", math: true }]))).toEqual([
      { kind: "math", latex: "a + b" },
    ]);
  });
});

describe("clipboardRuns", () => {
  test("unstyled text, which has no runs, is one run", () => {
    expect(clipboardRuns({ text: "a $x$ b", runs: undefined })).toEqual([{ text: "a $x$ b" }]);
    expect(needsMathClipboard(clipboardRuns({ text: "$x$" }))).toBe(true);
    expect(clipboardRuns({ text: "" })).toEqual([]);
  });

  test("runs keep only their text and whether they are a formula", () => {
    expect(clipboardRuns({ text: "ax", runs: [{ text: "a" }, { text: "x", math: true }] })).toEqual([
      { text: "a" },
      { text: "x", math: true },
    ]);
  });
});
