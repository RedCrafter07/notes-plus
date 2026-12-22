import { encodeCanvas } from "#lib/util/encode.ts";
import type { NoteData, Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect, boundsIntersect, padBounds, type ContentBounds } from "#lib/util/canvasBounds.ts";
import { contentBounds, endlessBounds, endlessMinHeight, isEndless, pageRect } from "../pageFormats";
import { hasPatternLayer, hasPdfLayer, isContentLayer, isPatternLayer, isPdfLayer } from "../layers";
import { blockBounds } from "../blocks";
import { renderFault } from "./renderCheck";
import { drawLayer, drawPaperBase, drawPaperPattern, drawPaperPdf, drawTapes, type Assets } from "./draw";
import { adaptInk, isDarkPaper } from "../inkColor";
import { FULL_IMAGES, imagesFor, sizedImages, type ImageSet } from "./images";
import { loadMath, mathSourcesOfPage } from "./math";
import { plainBlocks, plainPage } from "../plain.svelte.ts";
import { pageTapes, type TapeMode } from "../tape";
import { pageDateLabel } from "../pageDate";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { PAPER_BACKGROUND, resolveBackground, TRANSPARENT_BACKGROUND, type ResolvedBackground } from "./background";

/** Margin around the drawing when exporting an infinite page. */
const CONTENT_MARGIN = 24;

/**
 * The area of a page that gets rendered: the sheet for a fixed page, the
 * grown vertical sheet for an endless page, the drawing plus a margin for
 * a 2D infinite one, or `null` for an empty 2D infinite page.
 */
export function pageArea(page: Page): ContentBounds | null {
  if (isEndless(page)) return endlessBounds(page, CONTENT_MARGIN);
  const rect = pageRect(page);
  if (rect) return rect;
  const content = contentBounds(page.layers);
  return content ? padBounds(content, CONTENT_MARGIN) : null;
}

/** Loads every image and formula the page uses, so the render is complete. */
async function preload(page: Page, assets: Assets, images: ImageSet) {
  const loads: Promise<unknown>[] = [loadMath(mathSourcesOfPage(page))];
  if (page.background_asset)
    loads.push(imagesFor(images, !!page.background_crop).load(assets(page.background_asset)));
  for (const l of page.layers)
    for (const b of l.blocks)
      if (b.type === "Image") loads.push(imagesFor(images, !!b.crop).load(assets(b.asset)));
  await Promise.all(loads);
}

export interface RenderOptions {
  /** Output pixels per content unit. */
  scale?: number;
  /** Alternatively: fit the longest edge into this many pixels. */
  maxSize?: number;
  /** Show a PDF background inverted (the editor's "Dark pages"). */
  invertBackground?: boolean;
  /**
   * With `maxSize`: decode images at about the thumbnail's size instead of
   * full size (`sizedImages` in images.ts). Only thumbnails set it; export
   * and the editor keep full-size images.
   */
  smallImages?: boolean;
  /** Tape over the ink (see `TapeMode`). Omitted unless a caller asks; export leaves it out. */
  tapes?: TapeMode;
  /** Draw small ink rough, as polylines (see `ROUGH_BELOW`). Only thumbnails set it. */
  roughInk?: boolean;
}

/**
 * Ink on a render with fewer output pixels per content unit than this is
 * drawn rough (`strokeRough`) when the caller allows it. A thumbnail cannot show the difference, and the smooth
 * outline is what made opening the overview freeze.
 */
const ROUGH_BELOW = 0.75;

export interface AreaOptions {
  /** Output size in pixels; the area is stretched to it (keep the ratio). */
  width: number;
  height: number;
  /** Draw paper colour, ruling and PDF background. Off: transparent. Ignored with `background`. */
  paper?: boolean;
  /** What is drawn behind the ink (export, see `background.ts`); `paper` decides when absent. */
  background?: ResolvedBackground;
  /** Only draw blocks with these ids (e.g. an exported selection). */
  only?: Set<string>;
  /** Show a PDF background inverted (the editor's "Dark pages"). */
  invertBackground?: boolean;
  /** Where the images come from; full size by default. */
  images?: ImageSet;
  /** Tape over the ink; left out by default. */
  tapes?: TapeMode;
  /** Draw small ink rough (see `RenderOptions.roughInk`). */
  roughInk?: boolean;
}

/**
 * Renders an arbitrary rectangle of a page. Ink is clipped to the sheet on a
 * fixed-size page, exactly like the editor shows it.
 */
export async function renderArea(
  page: Page,
  assets: Assets,
  area: ContentBounds,
  {
    width,
    height,
    paper = true,
    background,
    only,
    invertBackground = false,
    images = FULL_IMAGES,
    tapes = "omit",
    roughInk = false,
  }: AreaOptions,
): Promise<HTMLCanvasElement | null> {
  await preload(page, assets, images);

  const bg = background ?? resolveBackground(paper ? PAPER_BACKGROUND : TRANSPARENT_BACKGROUND, page.background_color);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  // A CPU canvas: a GPU one dropped every draw call now and then on the author's
  // machine, so a render came back blank and was cached or saved as such.
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  // A plain colour covers the output; paper paints its own sheet below.
  if (bg.fill && !bg.paper) {
    ctx.fillStyle = bg.fill;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  const kx = canvas.width / area.width;
  const ky = canvas.height / area.height;
  ctx.scale(kx, ky);
  ctx.translate(-area.min.x, -area.min.y);

  // On a fixed or endless page there is no paper beyond the sheet's edge.
  const sheet = isEndless(page)
    ? boundsFromRect(0, 0, page.width, Math.max(area.max.y, endlessMinHeight(page.width)))
    : pageRect(page);
  const paperArea = sheet ? intersect(area, sheet) : area;
  const date = settingsStore.store.page_dates ? pageDateLabel(page) : undefined;
  const zoom = Math.min(kx, ky);
  if (bg.paper && paperArea) {
    drawPaperBase(ctx, page, paperArea, date);
    if (!hasPdfLayer(page.layers)) drawPaperPdf(ctx, page, assets, invertBackground, images);
  }
  if (bg.pattern && paperArea && !hasPatternLayer(page.layers)) drawPaperPattern(ctx, page, paperArea, zoom);

  if (sheet) {
    ctx.beginPath();
    ctx.rect(sheet.min.x, sheet.min.y, sheet.width, sheet.height);
    ctx.clip();
  }

  const ink = (c: string) => adaptInk(c, bg.ink);
  const darkPaper = isDarkPaper(bg.ink);
  const roughPx = roughInk && zoom < ROUGH_BELOW ? 1 / zoom : undefined;
  for (const l of page.layers) {
    if (!l.visible) continue;
    if (isPdfLayer(l)) {
      if (bg.paper && paperArea) drawPaperPdf(ctx, page, assets, invertBackground, images);
      continue;
    }
    if (isPatternLayer(l)) {
      if (bg.pattern && paperArea) drawPaperPattern(ctx, page, paperArea, zoom);
      continue;
    }
    // Plain copies, not the note's proxies: painting walks every point (see plain.svelte.ts).
    const blocks = plainBlocks(l.blocks);
    drawLayer(ctx, only ? blocks.filter((b) => only.has(b.id)) : blocks, assets, ink, darkPaper, images, roughPx);
  }

  // Tape lies above every layer of the page, so it comes last.
  if (tapes !== "omit") {
    const shown = pageTapes(plainPage(page)).filter((t) => !only || only.has(t.id));
    drawTapes(ctx, shown, tapes);
  }

  return canvas;
}

/**
 * The area `renderPage` draws: the page's area, or for a thumbnail/preview
 * (`maxSize`) the top of a very tall endless page instead of a sliver of it.
 */
function drawnArea(page: Page, maxSize?: number): ContentBounds | null {
  let area = pageArea(page);
  if (!area) return null;
  if (maxSize && isEndless(page) && area.height > area.width * 2) {
    area = boundsFromRect(area.min.x, area.min.y, area.width, area.width * 2);
  }
  return area;
}

/** Draws `area` of `page` at `scale`, or at `maxSize` pixels on its longest edge. */
function drawPage(
  page: Page,
  assets: Assets,
  area: ContentBounds,
  { scale, maxSize, invertBackground, smallImages = false, tapes, roughInk }: RenderOptions,
): Promise<HTMLCanvasElement | null> {
  const k = maxSize ? maxSize / Math.max(area.width, area.height) : (scale ?? 1);
  return renderArea(page, assets, area, {
    width: area.width * k,
    height: area.height * k,
    invertBackground,
    images: smallImages && maxSize ? sizedImages(maxSize) : undefined,
    tapes,
    roughInk,
  });
}

/**
 * Renders a whole page (paper, background and all visible layers) onto a new
 * canvas. Used for thumbnails, previews and export, so all of them match the
 * editor exactly.
 */
export async function renderPage(
  page: Page,
  assets: Assets,
  options: RenderOptions = {},
): Promise<HTMLCanvasElement | null> {
  const area = drawnArea(page, options.maxSize);
  return area ? drawPage(page, assets, area, options) : null;
}

/** A render with whether it is still blank after every try (see `renderPageChecked`). */
export interface CheckedRender {
  canvas: HTMLCanvasElement;
  /**
   * Blank even after the retries. Show it if there is nothing better, but do
   * not cache it or store it: the next use draws the page again.
   */
  suspect: boolean;
}

/** Draws a blank thumbnail or preview again, this many times in all (the first draw included). */
const RENDER_TRIES = 3;

/** Whether a visible drawing layer has a block on `area`: ink this render should show. */
function inkInArea(page: Page, area: ContentBounds): boolean {
  return page.layers.some(
    (l) =>
      l.visible &&
      isContentLayer(l) &&
      plainBlocks(l.blocks).some((b) => {
        const bounds = blockBounds(b);
        return !!bounds && boundsIntersect(bounds, area);
      }),
  );
}

/**
 * `renderPage` for a thumbnail or the stored preview (`maxSize`), checked by
 * `renderFault` (renderCheck.ts). A blank draw is drawn again, up to
 * `RENDER_TRIES` times. Ink is expected only where a block lands in the area
 * drawn, so ink outside the sheet does not make a page look blank.
 */
export async function renderPageChecked(
  page: Page,
  assets: Assets,
  options: RenderOptions & { maxSize: number },
): Promise<CheckedRender | null> {
  const area = drawnArea(page, options.maxSize);
  if (!area) return null;
  const expectInk = inkInArea(page, area);

  let canvas: HTMLCanvasElement | null = null;
  for (let attempt = 1; attempt <= RENDER_TRIES; attempt++) {
    canvas = await drawPage(page, assets, area, options);
    if (!canvas) return null;
    if (!blankRender(canvas, expectInk)) return { canvas, suspect: false };
    if (import.meta.env.DEV) console.warn("[thumbnail] blank render, retrying");
  }
  return { canvas: canvas!, suspect: true };
}

/** Whether `canvas` fails `renderFault`. A canvas that cannot be read is not judged. */
function blankRender(canvas: HTMLCanvasElement, expectInk: boolean): boolean {
  try {
    const { width, height } = canvas;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, width, height);
    return renderFault({ data, width, height, opaque: true, expectInk }) !== null;
  } catch {
    return false;
  }
}

/** Longest edge of the preview stored in each file, in pixels. */
const PREVIEW_SIZE = 360;

/**
 * A PNG data URL of the note's first page, stored in the file so the explorer
 * can show it without opening the note. `null` for an empty infinite page,
 * and for a page still blank after retries: a blank one is never stored.
 * Never throws: a missing preview must not stop a save.
 */
export async function notePreview(note: NoteData, assets: Assets): Promise<string | null> {
  try {
    const page = note.content.pages[0];
    // Covered: the preview is stored in the file, and must not show what is under the tape.
    const rendered = page && (await renderPageChecked(page, assets, { maxSize: PREVIEW_SIZE, tapes: "cover" }));
    if (!rendered || rendered.suspect) return null;
    return await encodeCanvas(rendered.canvas);
  } catch {
    return null;
  }
}

function intersect(a: ContentBounds, b: ContentBounds): ContentBounds | null {
  const x0 = Math.max(a.min.x, b.min.x);
  const y0 = Math.max(a.min.y, b.min.y);
  const x1 = Math.min(a.max.x, b.max.x);
  const y1 = Math.min(a.max.y, b.max.y);
  return x1 > x0 && y1 > y0 ? boundsFromRect(x0, y0, x1 - x0, y1 - y0) : null;
}
