import { describe, expect, it } from "bun:test";
import { parseRtf } from "./rtf.ts";

// As GoodNotes writes it (Apple's text system).
const BOX = String.raw`{\rtf1\ansi\ansicpg1252\cocoartf2822
\cocoatextscaling1\cocoaplatform1{\fonttbl\f0\fnil\fcharset0 HelveticaNeue;}
{\colortbl;\red255\green255\blue255;\red200\green10\blue0;}
{\*\expandedcolortbl;;\cssrgb\c0\c0\c0;}
\pard\tx560\tx1120\sl-512\partightenfactor0

\f0\fs44 \cf2 Plicht 2}`;

describe("parseRtf", () => {
  // toMatchObject, not toEqual: the result now also carries font, align and runs (checked below).
  it("reads the text, its size and colour, and skips the tables", () => {
    expect(parseRtf(BOX)).toMatchObject({ text: "Plicht 2", fontSize: 22, color: [200, 10, 0] });
  });

  it("reads the font name from the font table and one run for plain text", () => {
    const r = parseRtf(BOX);
    expect(r.font).toBe("HelveticaNeue");
    expect(r.align).toBe("left");
    expect(r.runs).toEqual([
      {
        text: "Plicht 2",
        bold: false,
        italic: false,
        underline: false,
        strikethrough: false,
        color: [200, 10, 0],
        fontSize: 22,
        font: "HelveticaNeue",
      },
    ]);
  });

  it("keeps the font name when the table has a skipped group after it", () => {
    // {\*\falt ...} is an alternate name Word writes; it must not replace the font's name.
    const src = String.raw`{\rtf1{\fonttbl{\f0\fswiss Arial;{\*\falt Foo Alt;}}}\f0 Hi}`;
    expect(parseRtf(src).font).toBe("Arial");
  });

  it("splits the text into runs at each style change, and the runs join to the text", () => {
    // `{}` ends each control word, so the literal spaces that follow are text.
    const r = parseRtf(String.raw`{\rtf1{\fonttbl{\f0 Helvetica;}{\f1 Georgia;}}\f0 plain \b bold\b0{} \i\ul both\ul0\i0{} \f1\strike gone\strike0{} end}`);
    expect(r.text).toBe("plain bold both gone end");
    expect(r.runs.map((x) => [x.text, x.bold, x.italic, x.underline, x.strikethrough, x.font])).toEqual([
      ["plain ", false, false, false, false, "Helvetica"],
      ["bold", true, false, false, false, "Helvetica"],
      [" ", false, false, false, false, "Helvetica"],
      ["both", false, true, true, false, "Helvetica"],
      [" ", false, false, false, false, "Helvetica"],
      ["gone", false, false, false, true, "Georgia"],
      [" end", false, false, false, false, "Georgia"],
    ]);
    expect(r.runs.map((x) => x.text).join("")).toBe(r.text);
  });

  it("reads paragraph alignment from the first visible text", () => {
    expect(parseRtf(String.raw`{\rtf1\pard\qc Middle\par}`).align).toBe("center");
    expect(parseRtf(String.raw`{\rtf1\pard\qr Right}`).align).toBe("right");
    expect(parseRtf(String.raw`{\rtf1\pard\qj Justified}`).align).toBe("left");
    // A paragraph's alignment ends with the paragraph group that set it.
    expect(parseRtf(String.raw`{\rtf1{\pard\qc\par}\pard Left}`).align).toBe("left");
  });

  it("drops the trailing line breaks from the runs as from the text", () => {
    const r = parseRtf(String.raw`{\rtf1\b Bold\par\par}`);
    expect(r.text).toBe("Bold");
    expect(r.runs).toEqual([expect.objectContaining({ text: "Bold", bold: true })]);
  });

  it("does not read a style word as a prefix of another", () => {
    // `\binfo` is an unknown word, not `\b` followed by text.
    const r = parseRtf(String.raw`{\rtf1\binfo Plain\ulnone }`);
    expect(r.runs).toEqual([expect.objectContaining({ text: "Plain", bold: false, underline: false })]);
  });

  it("turns paragraphs into lines and decodes escapes", () => {
    const r = parseRtf(String.raw`{\rtf1 Ern\'e4hrung\par zweite \u8364?Zeile\line \{x\}\par}`);
    expect(r.text).toBe("Ernährung\nzweite €Zeile\n{x}");
  });

  it("keeps a backslash-newline as a line break", () => {
    expect(parseRtf("{\\rtf1 a\\\nb}").text).toBe("a\nb");
  });
});
