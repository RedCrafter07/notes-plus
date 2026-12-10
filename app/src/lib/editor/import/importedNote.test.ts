import { describe, expect, it } from "vitest";
import type { Page } from "#lib/tauri/bindings.ts";
import type { ImportedBlock, ImportedMedia, ImportedPage } from "#lib/plugins/importTypes.ts";
import { toBlock, toPage } from "./importedNote";

const asset = (m: ImportedMedia) => (m.kind === "pdf" ? `pdf-${m.page}` : "img");
const template = { id: "t", name: "x", pattern: "Lined", layers: [] } as unknown as Page;

describe("toBlock", () => {
  it("keeps a stroke's ink and clamps what is out of range", () => {
    const b = toBlock(
      {
        type: "Stroke",
        points: [{ x: 0, y: 0, pressure: 0.5 }, { x: 10, y: 0, pressure: 0.7 }],
        color: "#112233",
        thickness: 2,
        opacity: 0.5,
        smoothed: true,
        thinning: 3,
      },
      asset,
    );
    expect(b).toMatchObject({ type: "Stroke", color: "#112233", thickness: 2, opacity: 0.5, smoothed: true, thinning: 1 });
  });

  it("samples a shape into a smoothed stroke with its fill", () => {
    const b = toBlock(
      {
        type: "Shape",
        shape: { kind: "polygon", corners: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] },
        color: "#000000",
        thickness: 3,
        fill: "#ff0000",
        fill_opacity: 0.1,
      },
      asset,
    );
    if (b?.type !== "Stroke") throw new Error("expected a stroke");
    expect(b.smoothed).toBe(true);
    expect(b.fill).toBe("#ff0000");
    expect(b.points[0]).toEqual(b.points[b.points.length - 1]);
  });

  it("drops blocks that cannot be drawn", () => {
    const nan = { x: Number.NaN, y: 0, pressure: 0.5 };
    expect(toBlock({ type: "Stroke", points: [nan], color: "#000000", thickness: 1 }, asset)).toBeNull();
    expect(toBlock({ type: "Stroke", points: [], color: "#000000", thickness: 1 }, asset)).toBeNull();
    expect(toBlock({ type: "Text", x: 0, y: 0, width: 10, text: "", font_size: 12, color: "#000000" }, asset)).toBeNull();
  });

  it("replaces a colour that is not #rrggbb", () => {
    const b = toBlock({ type: "Text", x: 0, y: 0, width: 10, text: "hi", font_size: 12, color: "red" }, asset);
    expect(b).toMatchObject({ color: "#000000" });
  });

  describe("text's font, alignment and runs", () => {
    const text = (extra: Partial<Extract<ImportedBlock, { type: "Text" }>>) =>
      toBlock({ type: "Text", x: 0, y: 0, width: 100, text: "Hello world", font_size: 20, color: "#000000", ...extra }, asset);

    it("keeps a preset key or a plain CSS family name, and drops any other name", () => {
      expect(text({ font_family: "serif" })).toMatchObject({ font_family: "serif" });
      expect(text({ font_family: "Segoe UI" })).toMatchObject({ font_family: "Segoe UI" });
      expect(text({ font_family: "Font 2" })).not.toHaveProperty("font_family");
      expect(text({ font_family: "2Font" })).not.toHaveProperty("font_family");
      expect(text({ font_family: "Evil;}body{" })).not.toHaveProperty("font_family");
      expect(text({ font_family: "x".repeat(65) })).not.toHaveProperty("font_family");
    });

    it("clamps a font size into 1 to 1000, for the text and for its runs", () => {
      expect(text({ font_size: 5000 })).toMatchObject({ font_size: 1000 });
      expect(text({ font_size: 0.2 })).toMatchObject({ font_size: 1 });
      expect(text({ font_size: 20 })).toMatchObject({ font_size: 20 });
      const b = text({
        runs: [
          { text: "Hello", font_size: 9999 },
          { text: " world", font_size: 0.5 },
        ],
      });
      expect(b).toHaveProperty("runs", [
        { text: "Hello", font_size: 1000, bold: false, italic: false, underline: false, strikethrough: false, math: false },
        { text: " world", font_size: 1, bold: false, italic: false, underline: false, strikethrough: false, math: false },
      ]);
    });

    it("stores only centre and right alignment; anything else is left, the default", () => {
      expect(text({ align: "center" })).toMatchObject({ align: "center" });
      expect(text({ align: "right" })).toMatchObject({ align: "right" });
      expect(text({ align: "left" })).not.toHaveProperty("align");
      expect(text({ align: "justify" as "left" })).not.toHaveProperty("align");
    });

    it("keeps runs that join to the text, with their styles and overrides", () => {
      const b = text({
        runs: [
          { text: "Hello", bold: true },
          { text: " ", color: "#ff0000", font_size: 30 },
          { text: "world", italic: true, underline: true, strikethrough: true, font_family: "mono" },
        ],
      });
      expect(b).toMatchObject({ type: "Text", text: "Hello world" });
      expect(b).toHaveProperty("runs", [
        { text: "Hello", bold: true, italic: false, underline: false, strikethrough: false, math: false },
        { text: " ", bold: false, italic: false, underline: false, strikethrough: false, math: false, color: "#ff0000", font_size: 30 },
        { text: "world", bold: false, italic: true, underline: true, strikethrough: true, math: false, font_family: "mono" },
      ]);
    });

    it("drops runs that do not join to the text, leaving the plain text", () => {
      // Styled, so only the join check (not the "no style, no runs" rule) can drop them.
      expect(text({ runs: [{ text: "Hello", bold: true }, { text: "there", italic: true }] })).not.toHaveProperty("runs");
    });

    it("drops empty runs and overrides that repeat the block's own style", () => {
      const b = text({
        color: "#112233",
        font_size: 20,
        runs: [
          { text: "Hello", bold: true, color: "#112233", font_size: 20 },
          { text: "", italic: true },
          { text: " world", bold: true, font_family: "sans" },
        ],
      });
      // Both runs are bold and plain otherwise, so they merge into one.
      expect(b).toHaveProperty("runs", [{ text: "Hello world", bold: true, italic: false, underline: false, strikethrough: false, math: false }]);
    });

    it("drops a run colour that is not #rrggbb or a size that is not positive", () => {
      const b = text({
        runs: [
          { text: "Hello", color: "red", font_size: 0, bold: true },
          { text: " world", font_size: Number.NaN, italic: true },
        ],
      });
      expect(b).toHaveProperty("runs", [
        { text: "Hello", bold: true, italic: false, underline: false, strikethrough: false, math: false },
        { text: " world", bold: false, italic: true, underline: false, strikethrough: false, math: false },
      ]);
    });

    it("has no runs when none of them is styled", () => {
      expect(text({ runs: [{ text: "Hello " }, { text: "world" }] })).not.toHaveProperty("runs");
    });
  });

  it("gives an image its stored attachment", () => {
    const media: ImportedMedia = { kind: "pdf", data: new Blob(), page: 2 };
    const b = toBlock({ type: "Image", x: 1, y: 2, width: 3, height: 4, media }, asset);
    expect(b).toMatchObject({ type: "Image", asset: "pdf-2", width: 3 });
  });
});

describe("toPage", () => {
  const page: ImportedPage = { width: 1587.4, height: 2245.04, blocks: [] };

  it("rounds the size and puts the background on a PDF layer below the ink", () => {
    const p = toPage(page, template, asset, { asset: "bg", text: "" });
    expect([p.width, p.height]).toEqual([1587, 2245]);
    expect(p.background_asset).toBe("bg");
    expect(p.pattern).toBeNull();
    expect(p.layers.map((l) => l.kind ?? "content")).toEqual(["pdf", "pattern", "content"]);
    expect(p.id).not.toBe("t");
  });

  it("has no PDF layer without a background", () => {
    const p = toPage(page, template, asset);
    expect(p.layers.map((l) => l.kind ?? "content")).toEqual(["pattern", "content"]);
    expect(p.background_asset).toBeNull();
  });
});
