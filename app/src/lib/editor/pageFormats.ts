import type { Layer, Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect, unionBounds, type ContentBounds } from "#lib/util/canvasBounds.ts";
import { blockBounds } from "./blocks";
import { t } from "#lib/i18n/index.svelte.ts";
import type { MessageKey } from "#lib/i18n/en.ts";

/*
 * Page sizes in content units: `UNITS_PER_INCH` per inch, so paper sizes are
 * mm / 25.4 * UNITS_PER_INCH. That is twice CSS pixels (96 per inch): at
 * the same zoom a page is twice as big, so ink is written finer relative to
 * the paper. Pages from before this change are half the size and show as
 * "Custom"; "Scale page and content" at 200% brings them up.
 *
 * Only width/height are stored in the file; the format is recognised from the
 * dimensions:
 * - width > 0, height > 0: fixed sheet (A4, Letter, 16:9, ...)
 * - width > 0, height < 0: "Endless" vertical page (OneNote style, fixed width, grows downward)
 * - width < 0, height < 0: "Infinite" 2D canvas (grows in every direction)
 */

export interface PageFormat {
  id: string;
  /** The shown label and its short description in the current language; `formatLabel` and `formatHint` read them. */
  labelKey: MessageKey;
  hintKey: MessageKey;
  /** Portrait dimensions; `null` for the 2D infinite canvas. */
  size: { width: number; height: number } | null;
  /** Fixed width (portrait or landscape) that grows endlessly downward (`height = -1`). */
  endless?: boolean;
  /** Orientation picked when the format is chosen. */
  prefers: Orientation;
}

export const UNITS_PER_INCH = 192;
/** CSS pixels (96 per inch) per content unit: export at "1×", SVG size. */
export const CSS_PX_PER_UNIT = 96 / UNITS_PER_INCH;

/** Blank vertical room kept below the lowest content on an endless page. */
export const ENDLESS_GROW_MARGIN = 1400;

const mm = (v: number) => Math.round((v / 25.4) * UNITS_PER_INCH);
const inch = (v: number) => Math.round(v * UNITS_PER_INCH);

export const PAGE_FORMATS: PageFormat[] = [
  { id: "a4", labelKey: "pages.format.a4", hintKey: "pages.format.a4.hint", size: { width: mm(210), height: mm(297) }, prefers: "portrait" },
  { id: "a5", labelKey: "pages.format.a5", hintKey: "pages.format.a5.hint", size: { width: mm(148), height: mm(210) }, prefers: "portrait" },
  { id: "letter", labelKey: "pages.format.letter", hintKey: "pages.format.letter.hint", size: { width: inch(8.5), height: inch(11) }, prefers: "portrait" },
  { id: "16:9", labelKey: "pages.format.16-9", hintKey: "pages.format.slides", size: { width: 2160, height: 3840 }, prefers: "landscape" },
  { id: "4:3", labelKey: "pages.format.4-3", hintKey: "pages.format.slides", size: { width: 2100, height: 2800 }, prefers: "landscape" },
  { id: "square", labelKey: "pages.format.square", hintKey: "pages.format.square.hint", size: { width: 2000, height: 2000 }, prefers: "portrait" },
  {
    id: "endless",
    labelKey: "pages.format.endless",
    hintKey: "pages.format.endless.hint",
    size: { width: mm(210), height: mm(297) },
    endless: true,
    prefers: "portrait",
  },
  { id: "infinite", labelKey: "pages.format.infinite", hintKey: "pages.format.infinite.hint", size: null, prefers: "portrait" },
];

/** The format's name in the current language (the id is what is stored). */
export function formatLabel(format: PageFormat): string {
  return t(format.labelKey);
}

/** The format's short description in the current language. */
export function formatHint(format: PageFormat): string {
  return t(format.hintKey);
}

export type Orientation = "portrait" | "landscape";

/** Fixed-width page that grows endlessly downward (`width > 0, height < 0`). */
export function isEndless(page: Pick<Page, "width" | "height">) {
  return page.width > 0 && page.height < 0;
}

/** 2D infinite canvas with no fixed edges in any direction (`width < 0 && height < 0`). */
export function isFreeInfinite(page: Pick<Page, "width" | "height">) {
  return page.width < 0 && page.height < 0;
}

/** Has no fixed sheet height (either an endless vertical page or a 2D infinite canvas). */
export function isInfinite(page: Pick<Page, "width" | "height">) {
  return page.width < 0 || page.height < 0;
}

/** Minimum height of an endless page before content pushes it further down (A4 ratio). */
export function endlessMinHeight(width: number) {
  return Math.round(width * Math.SQRT2);
}

/** Recognises the format and orientation of a page, or `null` for "Custom". */
export function detectFormat(
  page: Pick<Page, "width" | "height">,
): { format: PageFormat; orientation: Orientation } | null {
  if (isEndless(page)) {
    const format = PAGE_FORMATS.find((f) => f.endless)!;
    const { width, height } = format.size!;
    const orientation: Orientation =
      Math.abs(page.width - height) < Math.abs(page.width - width) ? "landscape" : "portrait";
    return { format, orientation };
  }
  if (isInfinite(page)) {
    return { format: PAGE_FORMATS.find((f) => !f.size)!, orientation: "portrait" };
  }

  for (const format of PAGE_FORMATS) {
    if (!format.size || format.endless) continue;
    const { width, height } = format.size;
    if (near(page.width, width) && near(page.height, height))
      return { format, orientation: "portrait" };
    if (near(page.width, height) && near(page.height, width))
      return { format, orientation: "landscape" };
  }
  return null;
}

/** Dimensions for a format; 2D infinite is `-1 × -1`, endless is `width × -1`. */
export function formatSize(format: PageFormat, orientation: Orientation) {
  if (!format.size) return { width: -1, height: -1 };
  const { width, height } = format.size;
  if (format.endless) {
    return { width: orientation === "portrait" ? width : height, height: -1 };
  }
  return orientation === "portrait"
    ? { width, height }
    : { width: height, height: width };
}

/** The fixed page rectangle in content space, or `null` when endless/infinite. */
export function pageRect(page: Pick<Page, "width" | "height">): ContentBounds | null {
  if (isInfinite(page)) return null;
  return boundsFromRect(0, 0, page.width, page.height);
}

/**
 * The sheet bounds of an endless vertical page (`0..width × 0..height`),
 * growing downward with its content (and optional in-progress stroke bottom)
 * plus `extra` breathing room.
 */
export function endlessBounds(
  page: Page,
  extra = 0,
  includeHidden = false,
  liveBottom = 0,
): ContentBounds {
  const minH = endlessMinHeight(page.width);
  const content = contentBounds(page.layers, includeHidden);
  const lowest = Math.max(content ? content.max.y : 0, liveBottom);
  const height = Math.max(minH, lowest > 0 ? lowest + extra : minH);
  return boundsFromRect(0, 0, page.width, height);
}

/**
 * The drawn sheet bounds: the fixed rect for fixed pages, the grown vertical
 * sheet for endless pages, or `null` for a 2D infinite canvas.
 */
export function sheetBounds(
  page: Page,
  extra = 0,
  includeHidden = false,
  liveBottom = 0,
): ContentBounds | null {
  if (isEndless(page)) return endlessBounds(page, extra, includeHidden, liveBottom);
  return pageRect(page);
}

/** The box around everything drawn on the given layers. */
export function contentBounds(
  layers: Layer[],
  includeHidden = false,
): ContentBounds | null {
  let acc: ContentBounds | null = null;
  for (const l of layers) {
    if (!includeHidden && !l.visible) continue;
    for (const b of l.blocks) {
      const bounds = blockBounds(b);
      if (bounds) acc = acc ? unionBounds(acc, bounds) : bounds;
    }
  }
  return acc;
}

/** What "the page" means for fitting: its fixed rect, endless sheet, or content. */
export function pageExtent(page: Page): ContentBounds | null {
  if (isEndless(page)) return endlessBounds(page, ENDLESS_GROW_MARGIN);
  return pageRect(page) ?? contentBounds(page.layers);
}

function near(a: number, b: number) {
  return Math.abs(a - b) <= 2;
}
