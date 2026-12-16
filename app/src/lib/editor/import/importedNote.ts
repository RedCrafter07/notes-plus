import type { Block, Page, TextRun } from "#lib/tauri/bindings.ts";
import type { ImportedBlock, ImportedMedia, ImportedPage, ImportedTextRun } from "#lib/plugins/importTypes.ts";
import { makeContentLayer, makePatternLayer, makePdfLayer } from "../layers";
import { shapePoints } from "../shapes";
import { normalizeRuns } from "../text";
import { t } from "#lib/i18n/index.svelte.ts";

/*
 * Turns what an importer returned (`plugins/importTypes.ts`) into pages
 * and blocks. Pure: attachments are stored before this runs, and `asset`
 * gives the id each one got.
 */

const HEX = /^#[0-9a-f]{6}$/i;
const finite = (...v: number[]) => v.every(Number.isFinite);
const color = (c: string, fallback = "#000000") => (HEX.test(c) ? c : fallback);

/**
 * A font the importer named, kept only when the app can draw it: a preset
 * key, or words of letters, digits and dashes that each start with a letter
 * (a CSS family name the canvas and SVG accept unquoted). Anything else
 * would make a canvas font string invalid, so the block gets the default font.
 */
const FAMILY = /^[A-Za-z][A-Za-z0-9-]*( [A-Za-z][A-Za-z0-9-]*)*$/;
export const importedFont = (f: string | undefined): string | undefined =>
  f && f.length <= 64 && FAMILY.test(f) ? f : undefined;

/** The sizes a text draws at. An importer's size outside them is clamped into them. */
const FONT_SIZE_MIN = 1;
const FONT_SIZE_MAX = 1000;
export const clampFontSize = (n: number): number => Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, n));

/**
 * The importer's runs as the app stores them, or undefined when they do
 * not join to `text` exactly (then the block is plain text).
 */
function runsOf(
  runs: ImportedTextRun[],
  text: string,
  defaults: { color: string; fontSize: number; fontFamily?: string },
): TextRun[] | undefined {
  const clean: TextRun[] = runs.map((r) => ({
    text: typeof r.text === "string" ? r.text : "",
    bold: !!r.bold,
    italic: !!r.italic,
    underline: !!r.underline,
    strikethrough: !!r.strikethrough,
    math: false,
    color: typeof r.color === "string" && HEX.test(r.color) ? r.color : undefined,
    font_size:
      typeof r.font_size === "number" && Number.isFinite(r.font_size) && r.font_size > 0
        ? clampFontSize(r.font_size)
        : undefined,
    font_family: importedFont(r.font_family),
  }));
  if (clean.map((r) => r.text).join("") !== text) return undefined;
  return normalizeRuns(clean, defaults);
}

/** The block, or null for one that cannot be drawn (no points, a number that is not one). */
export function toBlock(b: ImportedBlock, asset: (m: ImportedMedia) => string): Block | null {
  const id = crypto.randomUUID();
  switch (b.type) {
    case "Stroke":
    case "Shape": {
      const points = b.type === "Stroke" ? b.points : shapePoints(b.shape);
      if (points.length === 0 || !points.every((p) => finite(p.x, p.y, p.pressure))) return null;
      if (!finite(b.thickness) || b.thickness <= 0) return null;
      const block: Block = {
        type: "Stroke",
        id,
        points,
        color: color(b.color),
        thickness: b.thickness,
        opacity: Math.min(1, Math.max(0.05, b.opacity ?? 1)),
      };
      // Shapes are sampled exactly; denoising would round their corners.
      if (b.type === "Shape" || b.smoothed) block.smoothed = true;
      if (b.type === "Stroke" && b.thinning) block.thinning = Math.min(1, Math.max(0, b.thinning));
      if (b.fill && HEX.test(b.fill)) {
        block.fill = b.fill;
        if (b.fill_opacity !== undefined) block.fill_opacity = Math.min(1, Math.max(0, b.fill_opacity));
      }
      return block;
    }
    case "Text": {
      if (!b.text || !finite(b.x, b.y, b.width, b.font_size) || b.font_size <= 0) return null;
      const family = importedFont(b.font_family);
      const fontSize = clampFontSize(b.font_size);
      // Left is the default, so only the other two are stored.
      const align = b.align === "center" || b.align === "right" ? b.align : undefined;
      const runs = Array.isArray(b.runs)
        ? runsOf(b.runs, b.text, { color: color(b.color), fontSize, fontFamily: family })
        : undefined;
      return {
        type: "Text",
        id,
        x: b.x,
        y: b.y,
        width: b.width,
        text: b.text,
        font_size: fontSize,
        color: color(b.color),
        ...(b.rotation && finite(b.rotation) ? { rotation: b.rotation } : {}),
        ...(family ? { font_family: family } : {}),
        ...(align ? { align } : {}),
        ...(runs ? { runs } : {}),
      };
    }
    case "Image":
      if (!finite(b.x, b.y, b.width, b.height) || b.width <= 0 || b.height <= 0) return null;
      return {
        type: "Image",
        id,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        asset: asset(b.media),
        ...(b.rotation && finite(b.rotation) ? { rotation: b.rotation } : {}),
      };
  }
}

/**
 * The page, made from the app's default page (`template`) with the
 * importer's size, background and blocks on one layer.
 */
export function toPage(
  p: ImportedPage,
  template: Page,
  asset: (m: ImportedMedia) => string,
  background?: { asset: string; text: string },
): Page {
  const content = makeContentLayer(t("pages.default.layer-name", { n: 1 }));
  content.blocks = p.blocks.map((b) => toBlock(b, asset)).filter((b) => b !== null);
  return {
    ...template,
    id: crypto.randomUUID(),
    name: p.name ?? "",
    width: Math.max(1, Math.round(p.width)),
    height: Math.max(1, Math.round(p.height)),
    // The importer's background stands in for the app's paper patterns.
    pattern: null,
    background_color: color(p.background_color ?? "", "#ffffff"),
    background_asset: background?.asset ?? null,
    background_text: background?.text || null,
    background_crop: null,
    regions: [],
    section: null,
    created_at: p.created_at ?? Date.now(),
    layers: background
      ? [makePdfLayer(), makePatternLayer(), content]
      : [makePatternLayer(), content],
  };
}
