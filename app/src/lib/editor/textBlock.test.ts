import { describe, expect, test } from "vitest";
import type { TextBlock } from "./blocks";
import { textBlockFromEdit } from "./textBlock";

const edit = { x: 10, y: 20, width: 100, text: "new words", fontSize: 16, color: "#000" };

const original: TextBlock = {
  type: "Text",
  id: "old",
  x: 10,
  y: 20,
  width: 100,
  text: "old words",
  font_size: 16,
  color: "#000",
  link: { id: "L1", note: "other", page: "p2", label: "Chapter 2" },
};

describe("textBlockFromEdit", () => {
  test("a new box is plain text with a fresh id", () => {
    const b = textBlockFromEdit(edit);
    expect(b).toEqual({ type: "Text", id: expect.any(String), x: 10, y: 20, width: 100, text: "new words", font_size: 16, color: "#000" });
    expect(b.link).toBeUndefined();
  });

  test("an edit keeps the link of the box it replaces, with a new id", () => {
    const b = textBlockFromEdit(edit, original);
    expect(b.id).not.toBe("old");
    expect(b.text).toBe("new words");
    expect(b.link).toEqual(original.link);
  });

  test("an edit of an unlinked box stays unlinked", () => {
    const plain = { ...original, link: undefined };
    expect(textBlockFromEdit(edit, plain).link).toBeUndefined();
  });

  test("keeps the optional styling of the draft", () => {
    const b = textBlockFromEdit({ ...edit, rotation: 0.5, fontFamily: "serif", align: "center" });
    expect(b).toMatchObject({ rotation: 0.5, font_family: "serif", align: "center" });
  });
});
