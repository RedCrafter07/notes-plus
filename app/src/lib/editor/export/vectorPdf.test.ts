import { describe, expect, it } from "vitest";
import type { Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect } from "#lib/util/canvasBounds.ts";
import { buildVectorPdfPage, parseCssColor, svgPathToPdf } from "./vectorPdf";
import { buildVectorPdf } from "./pdfWriter";
import { moveItem } from "../presets";
import { resolveBackground, TRANSPARENT_BACKGROUND } from "../render/background";

describe("vectorPdf helpers", () => {
  it("parses hex and rgb CSS colors", () => {
    expect(parseCssColor("#ff0080")[0]).toBeCloseTo(1);
    expect(parseCssColor("#ff0080")[1]).toBeCloseTo(0);
    expect(parseCssColor("#ff0080")[2]).toBeCloseTo(128 / 255);
    expect(parseCssColor("#0f0")).toEqual([0, 1, 0]);
    expect(parseCssColor("rgb(51, 102, 153)")[0]).toBeCloseTo(0.2);
  });

  it("converts SVG quadratic curves to PDF cubic operators", () => {
    const ops = svgPathToPdf("M 0 0 Q 3 6 6 0 Z");
    expect(ops).toContain("0 0 m");
    expect(ops).toContain("2 4 4 4 6 0 c");
    expect(ops).toContain("h");
  });

  it("writes a valid PDF 1.4 header, xref, and ExtGState blend mode", () => {
    const pdf = buildVectorPdf([
      {
        width: 200,
        height: 300,
        content: "/GS0 gs 1 1 0 rg 0 0 100 100 re f",
        images: [],
        gStates: [{ name: "GS0", fillAlpha: 0.35, blendMode: "Multiply" }],
        usesFont: true,
      },
    ]);
    const text = new TextDecoder("latin1").decode(pdf);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/BM /Multiply");
    expect(text).toContain("/BaseFont /Helvetica");
    expect(text).toContain("%%EOF");
  });
});

describe("buildVectorPdfPage tape", () => {
  // The tape colour #f9e2af is 249, 226 and 175 of 255, written as 0.976 0.886 0.686.
  const tapePage: Page = {
    id: "p1",
    section: null,
    name: "Page 1",
    width: 794,
    height: 1123,
    pattern: null,
    pattern_scale: 24,
    pattern_color: "#dddddd",
    background_color: "#ffffff",
    background_asset: null,
    regions: [],
    layers: [
      {
        id: "l",
        name: "Layer 1",
        visible: true,
        locked: false,
        blocks: [{ type: "Tape", id: "tp", card_id: "c", x: 10, y: 20, width: 50, height: 30, color: "#f9e2af" }],
      },
    ],
  };
  const build = (opts: { tapes?: boolean; only?: Set<string> } = {}) =>
    buildVectorPdfPage(tapePage, () => undefined, boundsFromRect(0, 0, 100, 200), {
      background: resolveBackground(TRANSPARENT_BACKGROUND, "#ffffff"),
      widthPt: 100,
      heightPt: 200,
      ...opts,
    });

  it("leaves tape out by default", async () => {
    const { content } = await build();
    expect(content).not.toContain("0.976 0.886 0.686 rg");
  });

  it("covers the tape when asked", async () => {
    const { content } = await build({ tapes: true });
    expect(content).toContain("0.976 0.886 0.686 rg 10 20 m 60 20 l 60 50 l 10 50 l h f");
  });

  it("keeps only the selected tape when covering", async () => {
    const { content } = await build({ tapes: true, only: new Set(["other"]) });
    expect(content).not.toContain("0.976 0.886 0.686 rg");
  });
});

describe("moveItem", () => {
  it("reorders items without mutating the input", () => {
    const src = ["a", "b", "c", "d"];
    expect(moveItem(src, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(src, 3, 1)).toEqual(["a", "d", "b", "c"]);
    expect(moveItem(src, 1, 1)).toEqual(["a", "b", "c", "d"]);
    expect(src).toEqual(["a", "b", "c", "d"]);
  });
});
