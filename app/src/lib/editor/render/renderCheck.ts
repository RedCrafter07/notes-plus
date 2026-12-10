/*
 * Whether a whole-page render (a thumbnail or the stored preview) came out
 * blank. A GPU canvas can silently drop every draw call, so the render is
 * transparent, or paper with no ink where ink was expected. Such a render
 * must not be cached or written to the file, so the caller draws it again.
 * Pure, so the checks are tested without a canvas.
 */

/** Grid points looked at first, as a budget for the common case of a good render. */
const SAMPLES = 4096;

export type RenderFault =
  /** Opaque paper was expected, but a pixel has no alpha at all. */
  | "transparent"
  /** Ink was expected, but the whole image is one colour (the paper). */
  | "missing-ink";

export interface RenderCheckInput {
  /** RGBA bytes, row by row, as `ImageData.data` holds them. */
  data: ArrayLike<number>;
  width: number;
  height: number;
  /** The render has opaque paper behind the ink. Only such a render is judged. */
  opaque: boolean;
  /** A visible drawing layer has a block on the drawn area, so ink should show. */
  expectInk: boolean;
}

/**
 * The fault of a render, or `null` if it looks right. The grid is only a fast
 * path: an alpha of 0 on it is certain, but a sampled uniform image is
 * confirmed over every pixel before "missing ink" is reported, because a grid
 * can step over a small mark (a dot in a corner of the page).
 */
export function renderFault({ data, width, height, opaque, expectInk }: RenderCheckInput): RenderFault | null {
  if (!opaque || width < 1 || height < 1) return null;

  const step = Math.max(1, Math.ceil(Math.sqrt((width * height) / SAMPLES)));
  let uniform = true;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      if (data[i + 3] === 0) return "transparent";
      if (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2]) uniform = false;
    }
  }
  if (!expectInk || !uniform) return null;
  return everyPixelIs(data, width * height, data[0], data[1], data[2]) ? "missing-ink" : null;
}

function everyPixelIs(data: ArrayLike<number>, pixels: number, r: number, g: number, b: number): boolean {
  for (let p = 0; p < pixels; p++) {
    const i = p * 4;
    if (data[i] !== r || data[i + 1] !== g || data[i + 2] !== b) return false;
  }
  return true;
}
