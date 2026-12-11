import type { Block, Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect, type ContentBounds } from "#lib/util/canvasBounds.ts";
import { assertNever, rotatedCorners } from "../blocks";
import { uncroppedRect } from "../crop";
import { hasPatternLayer, hasPdfLayer, isPatternLayer, isPdfLayer } from "../layers";
import { PAGE_DATE } from "../pageDate";
import { endlessMinHeight, isEndless, pageRect } from "../pageFormats";
import { dotCopies, lineCopies, paperGuides, paperLabels, paperTile } from "../paper";
import { strokeToPath } from "../svg";
import { layoutRichText, resolveFontFamily, type RichSegment } from "../text";
import { isHighlight, type Assets, type InkColor } from "./draw";
import { adaptInk, isDarkPaper } from "../inkColor";
import { fillPathData, strokeFill } from "../fills";
import { PAPER_BACKGROUND, resolveBackground, TRANSPARENT_BACKGROUND, type ResolvedBackground } from "./background";
import { pageTapes, type TapeBlock } from "../tape";
import { mathPlacement } from "../math/mathShape";
import { getMathShape, MATH_ERROR_COLOR, MATH_SOURCE_FONT, MATH_TEXT_FONT } from "./math";

/*
 * Vector export. Mirrors `drawBlock`/`drawPaper` in draw.ts, but produces an
 * SVG document instead of pixels, so strokes stay sharp at any size and text
 * stays selectable. Images (and imported PDF pages) are embedded as-is.
 */

export interface SvgOptions {
  /** Draw paper colour, ruling and PDF background. Off: transparent. Ignored with `background`. */
  paper?: boolean;
  /** What is drawn behind the ink (export, see `background.ts`); `paper` decides when absent. */
  background?: ResolvedBackground;
  /** Only include blocks with these ids. */
  only?: Set<string>;
  /** Output dimensions in CSS pixels (defaults to `area`'s width/height). */
  size?: { width: number; height: number };
  /** Page date label for the top-right margin, when `page_dates` is enabled. */
  dateLabel?: string;
  /** Draw the tape covered over the ink. Off (the default) leaves it out. */
  tapes?: boolean;
}

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const n = (v: number) => +v.toFixed(2);

function blockSvg(b: Block, assets: Assets, ink: InkColor, darkPaper = false): string {
  switch (b.type) {
    case "Stroke": {
      const opacity = b.opacity < 1 ? ` fill-opacity="${b.opacity}"` : "";
      const blend = b.opacity < 1 ? ` style="mix-blend-mode:${darkPaper ? "screen" : "multiply"}"` : "";
      const f = strokeFill(b);
      const area = f
        ? `<path d="${fillPathData(b.points)}" fill="${esc(ink(f.color))}"${f.opacity < 1 ? ` fill-opacity="${n(f.opacity)}"` : ""}/>`
        : "";
      return `${area}<path d="${strokeToPath(b)}" fill="${esc(ink(b.color))}"${opacity}${blend}/>`;
    }
    case "Text": {
      const { lines, height, width } = layoutRichText(b);
      const baseFamily = resolveFontFamily(b.font_family);
      let lineY = b.y;
      const tspans: string[] = [];
      const formulas: string[] = [];
      for (const line of lines) {
        // Shared alphabetic baseline matching `draw.ts`: the line's baseline, from its top.
        const baselineY = lineY + line.baseline;
        for (const seg of line.segments) {
          if (seg.math) {
            formulas.push(inlineMathSvg(seg, b.x + seg.x, baselineY, ink));
            continue;
          }
          const attrs: string[] = [`x="${n(b.x + seg.x)}"`, `y="${n(baselineY)}"`];
          if (seg.bold) attrs.push('font-weight="700"');
          if (seg.italic) attrs.push('font-style="italic"');
          const dec: string[] = [];
          if (seg.underline) dec.push("underline");
          if (seg.strikethrough) dec.push("line-through");
          if (dec.length) attrs.push(`text-decoration="${dec.join(" ")}"`);
          if (seg.color !== b.color) attrs.push(`fill="${esc(ink(seg.color))}"`);
          if (seg.fontSize !== b.font_size) attrs.push(`font-size="${seg.fontSize}"`);
          const segFam = resolveFontFamily(seg.fontFamily);
          if (segFam !== baseFamily) attrs.push(`font-family="${esc(segFam)}"`);
          tspans.push(`<tspan ${attrs.join(" ")}>${esc(seg.text)}</tspan>`);
        }
        lineY += line.height;
      }
      const text =
        `<text dominant-baseline="alphabetic" xml:space="preserve" fill="${esc(ink(b.color))}" ` +
        `font-size="${b.font_size}" font-family="${esc(baseFamily)}">${tspans.join("")}</text>`;
      // Without formulas the output is the plain <text> it always was.
      const el = formulas.length > 0 ? `<g>${text}${formulas.join("")}</g>` : text;
      if (!b.rotation) return el;
      const cx = b.x + width / 2;
      const cy = b.y + height / 2;
      return `<g transform="rotate(${n((b.rotation * 180) / Math.PI)} ${n(cx)} ${n(cy)})">${el}</g>`;
    }
    case "Image": {
      const src = assets(b.asset);
      if (!src) return "";
      let body: string;
      if (!b.crop) {
        body = `<image href="${esc(src)}" x="${n(b.x)}" y="${n(b.y)}" width="${n(b.width)}" height="${n(b.height)}" preserveAspectRatio="none"/>`;
      } else {
        const clipId = `crop-${esc(b.id)}`;
        const full = uncroppedRect(b, b.crop);
        body =
          `<defs><clipPath id="${clipId}"><rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.width)}" height="${n(b.height)}"/></clipPath></defs>` +
          `<image href="${esc(src)}" x="${n(full.x)}" y="${n(full.y)}" width="${n(full.width)}" height="${n(full.height)}" preserveAspectRatio="none" clip-path="url(#${clipId})"/>`;
      }
      if (!(b.rotation || b.flip_x || b.flip_y)) return body;
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const parts: string[] = [];
      if (b.rotation) parts.push(`rotate(${n((b.rotation * 180) / Math.PI)} ${n(cx)} ${n(cy)})`);
      if (b.flip_x || b.flip_y) {
        const sx = b.flip_x ? -1 : 1;
        const sy = b.flip_y ? -1 : 1;
        parts.push(`translate(${n(cx)} ${n(cy)}) scale(${sx} ${sy}) translate(${n(-cx)} ${n(-cy)})`);
      }
      return `<g transform="${parts.join(" ")}">${body}</g>`;
    }
    case "Math":
      return mathSvg(b, ink);
    // Tape is drawn above the layers (see `tapeSvg`).
    case "Tape":
      return "";
    default:
      return assertNever(b);
  }
}

/**
 * A formula as its shape, in shape units under one matrix, so the paths are
 * the ones the editor fills. Pending draws nothing; export awaits `loadMath`.
 */
function mathSvg(b: Extract<Block, { type: "Math" }>, ink: InkColor): string {
  const state = getMathShape(b.latex, b.inline ?? false);
  if (state.status === "pending") return "";
  if (state.status === "failed") return mathErrorSvg(b, ink);
  const { shape } = state;
  // Not `n`: a placement matrix has small entries that two decimals would round away.
  const m = mathPlacement(shape, b, b.font_size).map((v) => v.toFixed(6));
  const parts = shape.parts.map((p) => `<path d="${p.d}" fill="${esc(ink(p.color ?? b.color))}"/>`);
  const texts = shape.texts.map(
    (t) =>
      `<text x="${t.x}" y="${t.y}" font-size="${t.size}" font-family="${MATH_TEXT_FONT}" fill="${esc(ink(t.color ?? b.color))}">${esc(t.text)}</text>`,
  );
  return `<g transform="matrix(${m.join(" ")})">${parts.join("")}${texts.join("")}</g>`;
}

/**
 * A formula inside a text line, as in `drawInlineMath`: its shape scaled to
 * the segment and set on the line's baseline. Pending draws nothing, as for
 * a Math block; export awaits the shapes first.
 */
function inlineMathSvg(seg: RichSegment, x: number, baseY: number, ink: InkColor): string {
  const m = seg.math;
  if (!m?.shape) return "";
  const matrix = [m.scale, 0, 0, m.scale, x, baseY].map((v) => v.toFixed(6));
  const parts = m.shape.parts.map((p) => `<path d="${p.d}" fill="${esc(ink(p.color ?? seg.color))}"/>`);
  const texts = m.shape.texts.map(
    (t) =>
      `<text x="${t.x}" y="${t.y}" font-size="${t.size}" font-family="${MATH_TEXT_FONT}" fill="${esc(ink(t.color ?? seg.color))}">${esc(t.text)}</text>`,
  );
  return `<g transform="matrix(${matrix.join(" ")})">${parts.join("")}${texts.join("")}</g>`;
}

/** A failed formula: a dashed box with its source in the error colour, clipped to the box (see `drawMathError`). */
function mathErrorSvg(b: Extract<Block, { type: "Math" }>, ink: InkColor): string {
  const colour = esc(ink(MATH_ERROR_COLOR));
  const clipId = `math-${esc(b.id)}`;
  const pad = b.font_size * 0.1;
  const body =
    `<defs><clipPath id="${clipId}"><rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.width)}" height="${n(b.height)}"/></clipPath></defs>` +
    `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.width)}" height="${n(b.height)}" fill="none" stroke="${colour}" ` +
    `stroke-width="${n(Math.max(1, b.font_size * 0.04))}" stroke-dasharray="${n(b.font_size * 0.2)} ${n(b.font_size * 0.15)}"/>` +
    `<text x="${n(b.x + pad)}" y="${n(b.y + pad)}" dominant-baseline="hanging" font-family="${MATH_SOURCE_FONT}" ` +
    `font-size="${n(b.font_size * 0.6)}" fill="${colour}" clip-path="url(#${clipId})">${esc(b.latex)}</text>`;
  if (!b.rotation) return body;
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  return `<g transform="rotate(${n((b.rotation * 180) / Math.PI)} ${n(cx)} ${n(cy)})">${body}</g>`;
}

/** A covered tape: an opaque polygon, rotated corners included, as `drawTape` draws it. */
function tapeSvg(t: TapeBlock): string {
  const points = rotatedCorners(t.x, t.y, t.width, t.height, t.rotation)
    .map((p) => `${n(p.x)},${n(p.y)}`)
    .join(" ");
  return `<polygon points="${points}" fill="${esc(t.color)}"/>`;
}

function intersect(a: ContentBounds, b: ContentBounds): ContentBounds | null {
  const x0 = Math.max(a.min.x, b.min.x);
  const y0 = Math.max(a.min.y, b.min.y);
  const x1 = Math.min(a.max.x, b.max.x);
  const y1 = Math.min(a.max.y, b.max.y);
  return x1 > x0 && y1 > y0 ? boundsFromRect(x0, y0, x1 - x0, y1 - y0) : null;
}

function paperBaseSvg(page: Page, area: ContentBounds, dateLabel?: string): string {
  const parts = [
    `<rect x="${n(area.min.x)}" y="${n(area.min.y)}" width="${n(area.width)}" height="${n(area.height)}" fill="${esc(page.background_color)}"/>`,
  ];
  if (dateLabel && page.width > 0)
    parts.push(
      `<text x="${n(page.width - PAGE_DATE.right)}" y="${n(PAGE_DATE.top)}" text-anchor="end" font-size="${PAGE_DATE.size}" font-family="sans-serif" fill="${esc(PAGE_DATE.color)}">${esc(dateLabel)}</text>`,
    );
  return parts.join("");
}

function paperPdfSvg(page: Page, assets: Assets): string {
  const bg = page.background_asset && assets(page.background_asset);
  if (!(bg && page.width > 0 && page.height > 0)) return "";
  if (!page.background_crop) {
    return `<image href="${esc(bg)}" x="0" y="0" width="${page.width}" height="${page.height}" preserveAspectRatio="none"/>`;
  }
  const full = uncroppedRect({ x: 0, y: 0, width: page.width, height: page.height }, page.background_crop);
  return (
    `<defs><clipPath id="pdf-crop"><rect x="0" y="0" width="${n(page.width)}" height="${n(page.height)}"/></clipPath></defs>` +
    `<image href="${esc(bg)}" x="${n(full.x)}" y="${n(full.y)}" width="${n(full.width)}" height="${n(full.height)}" preserveAspectRatio="none" clip-path="url(#pdf-crop)"/>`
  );
}

function paperPatternSvg(page: Page, area: ContentBounds): string {
  const parts: string[] = [];
  const c = esc(page.pattern_color);
  const t = paperTile(page.pattern, page.pattern_scale);
  if (t) {
    const tile = [
      ...t.rules.map((y) => `<rect y="${n(y)}" width="${n(t.width)}" height="1" fill="${c}"/>`),
      ...t.columns.map((x) => `<rect x="${n(x)}" width="1" height="${n(t.height)}" fill="${c}"/>`),
      ...lineCopies(t).map(
        ([x1, y1, x2, y2]) => `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${c}" stroke-width="1"/>`,
      ),
      ...dotCopies(t).map(([x, y]) => `<circle cx="${n(x)}" cy="${n(y)}" r="1.5" fill="${c}"/>`),
    ].join("");
    parts.push(
      `<defs><pattern id="paper" patternUnits="userSpaceOnUse" width="${n(t.width)}" height="${n(t.height)}">${tile}</pattern></defs>`,
      `<rect x="${n(area.min.x)}" y="${n(area.min.y)}" width="${n(area.width)}" height="${n(area.height)}" fill="url(#paper)"/>`,
    );
  }
  for (const g of paperGuides(page, area.max.y))
    parts.push(
      `<line x1="${g.x1}" y1="${g.y1}" x2="${g.x2}" y2="${g.y2}" stroke="${esc(g.color ?? page.pattern_color)}" stroke-width="${g.weight}"/>`,
    );
  for (const l of paperLabels(page))
    parts.push(
      `<text x="${l.x}" y="${l.y}" font-size="${l.size}"${l.bold ? ' font-weight="600"' : ""} font-family="sans-serif" fill="${esc(l.color ?? page.pattern_color)}">${esc(l.text)}</text>`,
    );

  return parts.join("");
}

/** A standalone SVG document of `area`, `size` CSS pixels big (default: one per content unit). */
export function areaToSvg(
  page: Page,
  assets: Assets,
  area: ContentBounds,
  { paper = true, background, only, size, dateLabel, tapes = false }: SvgOptions = {},
): string {
  const bg = background ?? resolveBackground(paper ? PAPER_BACKGROUND : TRANSPARENT_BACKGROUND, page.background_color);
  const sheet = isEndless(page)
    ? boundsFromRect(0, 0, page.width, Math.max(area.max.y, endlessMinHeight(page.width)))
    : pageRect(page);
  const paperArea = sheet ? intersect(area, sheet) : area;
  const clip = sheet
    ? `<defs><clipPath id="sheet"><rect x="0" y="0" width="${sheet.width}" height="${sheet.height}"/></clipPath></defs>`
    : "";

  // A plain colour covers the output; paper paints its own sheet below.
  const cover =
    bg.fill && !bg.paper
      ? `<rect x="${n(area.min.x)}" y="${n(area.min.y)}" width="${n(area.width)}" height="${n(area.height)}" fill="${esc(bg.fill)}"/>`
      : "";
  const sheetSvg =
    bg.paper && paperArea
      ? paperBaseSvg(page, paperArea, dateLabel) + (!hasPdfLayer(page.layers) ? paperPdfSvg(page, assets) : "")
      : "";
  const ruling = bg.pattern && paperArea && !hasPatternLayer(page.layers) ? paperPatternSvg(page, paperArea) : "";
  const base = cover + sheetSvg + ruling;

  const ink = (c: string) => adaptInk(c, bg.ink);
  const darkPaper = isDarkPaper(bg.ink);
  const layers = page.layers
    .filter((l) => l.visible)
    .map((l) => {
      if (isPdfLayer(l)) return bg.paper && paperArea ? paperPdfSvg(page, assets) : "";
      if (isPatternLayer(l)) return bg.pattern && paperArea ? paperPatternSvg(page, paperArea) : "";
      const blocks = l.blocks.filter((b) => !only || only.has(b.id));
      const body = blocks.map((b) => blockSvg(b, assets, ink, darkPaper)).join("");
      // Highlighters blend only within their layer, as in the editor (`drawLayer`).
      return blocks.some(isHighlight) ? `<g style="isolation:isolate">${body}</g>` : body;
    })
    .join("");

  // Tape lies above every layer of the page, so it comes after them.
  const covers = tapes
    ? pageTapes(page)
        .filter((t) => !only || only.has(t.id))
        .map(tapeSvg)
        .join("")
    : "";

  const outW = size?.width ?? area.width;
  const outH = size?.height ?? area.height;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(outW)}" height="${n(outH)}" ` +
    `viewBox="${n(area.min.x)} ${n(area.min.y)} ${n(area.width)} ${n(area.height)}">` +
    base +
    clip +
    `<g${sheet ? ' clip-path="url(#sheet)"' : ""}>${layers}${covers}</g></svg>`
  );
}
