import { describe, expect, test } from "vitest";
import { SYMBOL_TABS, insertSnippet, nextSlot, slotsOf } from "./mathSnippets";

function item(name: string) {
  const found = SYMBOL_TABS.flatMap((t) => t.items).find((i) => i.name === name);
  if (!found) throw new Error(`no palette item ${name}`);
  return found.latex;
}

describe("formula palette insertion", () => {
  test("a symbol goes in at the caret, with the caret after it", () => {
    expect(insertSnippet("x+1", 1, 1, String.raw`\cdot`)).toEqual({
      text: String.raw`x\cdot+1`,
      caret: 1 + String.raw`\cdot`.length,
    });
  });

  test("a command word before a letter gets a space, so it stays one command", () => {
    expect(insertSnippet("x", 0, 0, String.raw`\alpha`)).toEqual({
      text: String.raw`\alpha x`,
      caret: String.raw`\alpha`.length,
    });
  });

  test("a template puts the caret inside its first empty slot", () => {
    // \frac{ is six characters, so the caret is after the brace.
    expect(insertSnippet("", 0, 0, String.raw`\frac{}{}`)).toEqual({ text: String.raw`\frac{}{}`, caret: 6 });
  });

  test("the selection is replaced by the snippet", () => {
    expect(insertSnippet("x^2", 1, 2, "^{}")).toEqual({ text: "x^{}2", caret: 3 });
  });

  test("a snippet with no slot leaves the caret after it", () => {
    expect(insertSnippet("a", 1, 1, String.raw`\pi`)).toEqual({ text: String.raw`a\pi`, caret: 4 });
  });

  test("the matrix and cases templates keep their line breaks as \\\\", () => {
    expect(item("2×2 matrix")).toContain(String.raw`\\`);
    expect(item("Cases")).toContain(String.raw`\\`);
  });

  test("every template has balanced braces, so Tab never meets a stray one", () => {
    for (const tab of SYMBOL_TABS)
      for (const it of tab.items) {
        const opens = [...it.latex].filter((c) => c === "{").length;
        const closes = [...it.latex].filter((c) => c === "}").length;
        expect(opens, it.name).toBe(closes);
      }
  });
});

describe("empty slots for Tab", () => {
  test("only an empty {} is a slot, not an escaped \\{}", () => {
    expect(slotsOf(String.raw`\{} x{}`)).toEqual([5]);
  });

  test("the slots of a fraction are found in order", () => {
    expect(slotsOf(String.raw`\frac{}{}`)).toEqual([5, 7]);
  });

  test("Tab moves to the next slot and wraps round", () => {
    const text = String.raw`\frac{}{}`;
    expect(nextSlot(text, 6, true)).toBe(8);
    expect(nextSlot(text, 8, true)).toBe(6);
  });

  test("Shift+Tab moves back and wraps round", () => {
    const text = String.raw`\frac{}{}`;
    expect(nextSlot(text, 8, false)).toBe(6);
    expect(nextSlot(text, 6, false)).toBe(8);
  });

  test("a caret before a slot goes into it on Tab", () => {
    expect(nextSlot("a+{}", 0, true)).toBe(3);
  });

  test("with no slot, there is no move, so focus can leave as usual", () => {
    expect(nextSlot("x^2", 1, true)).toBeUndefined();
    expect(nextSlot("x^2", 1, false)).toBeUndefined();
  });
});
