import type { CropRect, Page } from "#lib/tauri/bindings.ts";
import { newId, translateBlock, type ImageBlock } from "./blocks";

/** The full uncropped source image (`0..1` on both axes). */
export const FULL_CROP: CropRect = { x: 0, y: 0, width: 1, height: 1 };

/** Smallest crop span along either axis, so a crop cannot collapse to nothing. */
export const MIN_CROP_SPAN = 0.02;

const EPS = 1e-4;

/** Whether `c` covers the entire source image (no crop needed). */
export function isFullCrop(c?: CropRect | null): boolean {
  if (!c) return true;
  return (
    Math.abs(c.x) < EPS &&
    Math.abs(c.y) < EPS &&
    Math.abs(c.width - 1) < EPS &&
    Math.abs(c.height - 1) < EPS
  );
}

/**
 * Clamps a crop rectangle into `[0, 1]` with at least `MIN_CROP_SPAN` width
 * and height. Returns `null` if the result covers the whole image.
 */
export function normalizeCrop(c: CropRect): CropRect | null {
  const x = Math.max(0, Math.min(1 - MIN_CROP_SPAN, c.x));
  const y = Math.max(0, Math.min(1 - MIN_CROP_SPAN, c.y));
  const width = Math.max(MIN_CROP_SPAN, Math.min(1 - x, c.width));
  const height = Math.max(MIN_CROP_SPAN, Math.min(1 - y, c.height));
  const out: CropRect = { x, y, width, height };
  return isFullCrop(out) ? null : out;
}

/**
 * Computes the virtual uncropped source rectangle in content space for a
 * cropped destination box `(x, y, width, height)`. Used by SVG rendering and
 * when re-cropping so the visible region stays anchored in place.
 */
export function uncroppedRect(
  rect: { x: number; y: number; width: number; height: number },
  crop?: CropRect | null,
): { x: number; y: number; width: number; height: number } {
  const c = crop ?? FULL_CROP;
  const fullW = rect.width / c.width;
  const fullH = rect.height / c.height;
  return {
    x: rect.x - c.x * fullW,
    y: rect.y - c.y * fullH,
    width: fullW,
    height: fullH,
  };
}

/**
 * Applies `nextCrop` (`null` = uncrop) to an image block, keeping the visible
 * pixels in the same position and scale on the page. Returns a new block with
 * a fresh id.
 */
export function applyImageCrop(b: ImageBlock, nextCrop: CropRect | null): ImageBlock {
  const norm = nextCrop ? normalizeCrop(nextCrop) : null;
  const old = b.crop ?? FULL_CROP;
  const c = norm ?? FULL_CROP;
  const fullW = b.width / old.width;
  const fullH = b.height / old.height;
  const newW = c.width * fullW;
  const newH = c.height * fullH;

  const fx = b.flip_x ? -1 : 1;
  const fy = b.flip_y ? -1 : 1;
  const ddx = (c.x + c.width / 2 - (old.x + old.width / 2)) * fullW * fx;
  const ddy = (c.y + c.height / 2 - (old.y + old.height / 2)) * fullH * fy;
  const r = b.rotation ?? 0;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const ncx = b.x + b.width / 2 + ddx * cos - ddy * sin;
  const ncy = b.y + b.height / 2 + ddx * sin + ddy * cos;

  const out: ImageBlock = {
    ...b,
    id: newId(),
    x: ncx - newW / 2,
    y: ncy - newH / 2,
    width: newW,
    height: newH,
  };
  if (norm) out.crop = norm;
  else delete out.crop;
  return out;
}

/**
 * Applies `nextCrop` (`null` = uncrop) to a page's PDF background. Adjusts
 * the page's width and height to match the cropped region's aspect ratio (so
 * the PDF is never stretched) and shifts existing blocks so annotations stay
 * aligned with the PDF content.
 */
export function applyPagePdfCrop(page: Page, nextCrop: CropRect | null): Page {
  if (!page.background_asset || !(page.width > 0 && page.height > 0)) return page;
  const norm = nextCrop ? normalizeCrop(nextCrop) : null;
  const old = page.background_crop ?? FULL_CROP;
  const next = norm ?? FULL_CROP;
  const fullW = page.width / old.width;
  const fullH = page.height / old.height;
  const dx = (old.x - next.x) * fullW;
  const dy = (old.y - next.y) * fullH;
  const shifted = Math.abs(dx) > EPS || Math.abs(dy) > EPS;

  const layers = shifted
    ? page.layers.map((l) =>
        l.blocks.length ? { ...l, blocks: l.blocks.map((b) => translateBlock(b, dx, dy)) } : l,
      )
    : page.layers;

  const regions = shifted
    ? page.regions.map((r) => ({ ...r, id: newId(), x: r.x + dx, y: r.y + dy }))
    : page.regions;

  const out: Page = {
    ...page,
    width: Math.round(next.width * fullW * 100) / 100,
    height: Math.round(next.height * fullH * 100) / 100,
    layers,
    regions,
  };
  if (norm) out.background_crop = norm;
  else delete out.background_crop;
  return out;
}

/** A part of the crop box a drag can move: the whole box, or one edge or corner. */
export type CropHandle = "move" | "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";

/** Whether two crops are the same rectangle, to within `EPS`. */
export function isSameCrop(a: CropRect, b: CropRect): boolean {
  return (
    Math.abs(a.x - b.x) < EPS &&
    Math.abs(a.y - b.y) < EPS &&
    Math.abs(a.width - b.width) < EPS &&
    Math.abs(a.height - b.height) < EPS
  );
}

/**
 * The normalised width/height a crop needs to show `aspect` (width/height in
 * picture pixels) of a `w` x `h` picture. Normalised units differ per axis, so
 * this is what keeps the pixel ratio right.
 */
export function cropRatio(aspect: number, w: number, h: number): number {
  return (aspect * h) / w;
}

/**
 * The largest crop of ratio `k` (normalised width/height) that fits the
 * picture, centred in it: the full width when `k` is wide, the full height
 * when it is tall.
 */
export function largestCenteredCrop(k: number): CropRect {
  const width = Math.min(1, k);
  const height = Math.min(1, 1 / k);
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
}

/**
 * The smallest width a ratio-`k` crop may have: both its width and height stay
 * at least `MIN_CROP_SPAN`, but it is never more than the largest such crop,
 * so an extreme picture still has a crop.
 */
function minCropWidth(k: number): number {
  return Math.min(largestCenteredCrop(k).width, Math.max(MIN_CROP_SPAN, MIN_CROP_SPAN * k));
}

/**
 * Resizes `start` by dragging `handle` by `(dx, dy)` (normalised), keeping the
 * ratio `k` and the box inside the picture. A corner keeps the opposite corner
 * fixed and lands on the ratio line nearest the pointer. An edge keeps the
 * opposite edge fixed and centres the other axis on `start`, then slides the
 * box inside the picture.
 */
export function resizeCropKeepingAspect(
  start: CropRect,
  handle: Exclude<CropHandle, "move">,
  dx: number,
  dy: number,
  k: number,
): CropRect {
  const right = start.x + start.width;
  const bottom = start.y + start.height;
  const sx = handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0;
  const sy = handle.includes("s") ? 1 : handle.includes("n") ? -1 : 0;
  const minW = minCropWidth(k);
  // The side that stays put, and the room to grow away from it on each axis.
  const ax = sx > 0 ? start.x : right;
  const ay = sy > 0 ? start.y : bottom;
  const roomX = sx > 0 ? 1 - ax : ax;
  const roomY = sy > 0 ? 1 - ay : ay;
  const pointerX = (sx > 0 ? right : start.x) + dx;
  const pointerY = (sy > 0 ? bottom : start.y) + dy;

  if (sx !== 0 && sy !== 0) {
    // The pointer's corner (u, v) projected onto the ratio line w = k * h. This
    // is monotonic in both axes, so pulling either side inward always shrinks it.
    const u = sx * (pointerX - ax);
    const v = sy * (pointerY - ay);
    const wanted = (u * k * k + v * k) / (k * k + 1);
    const w = Math.min(Math.max(wanted, minW), Math.min(roomX, roomY * k));
    const h = w / k;
    return { x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h, width: w, height: h };
  }

  if (sx !== 0) {
    // The height follows the width, so it is capped at the full picture height.
    const w = Math.min(Math.max(sx * (pointerX - ax), minW), Math.min(roomX, k));
    const h = w / k;
    const cy = start.y + start.height / 2;
    return {
      x: sx > 0 ? ax : ax - w,
      y: Math.min(Math.max(cy - h / 2, 0), 1 - h),
      width: w,
      height: h,
    };
  }

  // A top or bottom edge: the width follows the height, capped at the full picture width.
  const h = Math.min(Math.max(sy * (pointerY - ay), minW / k), Math.min(roomY, 1 / k));
  const w = h * k;
  const cx = start.x + start.width / 2;
  return {
    x: Math.min(Math.max(cx - w / 2, 0), 1 - w),
    y: sy > 0 ? ay : ay - h,
    width: w,
    height: h,
  };
}
