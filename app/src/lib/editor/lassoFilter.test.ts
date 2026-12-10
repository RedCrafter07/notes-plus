import { describe, expect, it } from "vitest";
import { BLOCK_TYPES, parseTypes, toggleType } from "./lassoFilter";

describe("lasso filter", () => {
  it("lists every block type", () => {
    expect(BLOCK_TYPES).toEqual(["Stroke", "Text", "Image", "Tape", "Math"]);
  });

  it("switches a type off and on again, in a fixed order", () => {
    const off = toggleType(BLOCK_TYPES, "Text");
    expect(off).toEqual(["Stroke", "Image", "Tape", "Math"]);
    expect(toggleType(off, "Text")).toEqual(["Stroke", "Text", "Image", "Tape", "Math"]);
  });

  it("keeps the last type on", () => {
    expect(toggleType(["Image"], "Image")).toEqual(["Image"]);
  });

  it("parses a saved filter", () => {
    expect(parseTypes(["Image", "Stroke"])).toEqual(["Stroke", "Image"]);
    expect(parseTypes(["Stroke", "Audio"])).toEqual(["Stroke"]);
    expect(parseTypes([])).toBeUndefined();
    expect(parseTypes("Stroke")).toBeUndefined();
  });

  it("a saved filter of exactly the old three types means all types", () => {
    expect(parseTypes(["Image", "Stroke", "Text"])).toEqual(["Stroke", "Text", "Image", "Tape", "Math"]);
    expect(parseTypes(["Stroke", "Text", "Image"])).toEqual(["Stroke", "Text", "Image", "Tape", "Math"]);
  });

  it("a saved filter with any other mix is kept as saved", () => {
    expect(parseTypes(["Stroke", "Text"])).toEqual(["Stroke", "Text"]);
    expect(parseTypes(["Stroke", "Text", "Image", "Tape"])).toEqual(["Stroke", "Text", "Image", "Tape"]);
    expect(parseTypes(["Stroke", "Text", "Image", "Stroke"])).toEqual(["Stroke", "Text", "Image"]);
  });
});
