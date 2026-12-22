import type { Block } from "#lib/tauri/bindings.ts";
import { boundsFromRect, boundsIntersect, type ContentBounds } from "#lib/util/canvasBounds.ts";
import { blockVisibleIn } from "../blocks";
import { drawBlocks, drawCoveredTapes, type Assets, type InkColor } from "./draw";

/*
 * A layer's ink as a bitmap, so panning moves a picture instead of drawing
 * every stroke again. Drawing thousands of outlined strokes is cheap for
 * the script but not for the GPU: on a page of 7000 strokes it took 65 ms
 * and more per frame, which is what made panning lag.
 *
 * The bitmap covers the view plus a margin, at the zoom it was drawn at.
 * Each frame the layer canvas only copies it at the current pan. When the
 * view leaves it but still overlaps it, the part still covered moves into a
 * new bitmap and only the strips the view newly shows are drawn. It is drawn
 * again from scratch when the view jumps away, when the zoom settles at a new
 * value (until then the old one is shown scaled), or when what it shows
 * changes; a stroke added at the end of the layer and the eraser's area
 * are drawn into it in place. With nothing in view there is no bitmap at
 * all (`#empty`): it is not made, and one that existed shrinks to 1x1.
 */

/** Extra room around the view, as a fraction of its size on each side. */
const MARGIN = 0.5;
/** The bitmap never has more pixels than this (about 64 MB). */
const MAX_PIXELS = 16_000_000;
/** The longest side a canvas may have; a larger region is cut to it. */
const MAX_SIDE = 16_384;
/** A pan keeps the bitmap only while this share of the new region is still covered by it. */
const MIN_KEPT = 0.25;

/** Everything besides the blocks and the view that changes what the ink looks like. */
export interface InkLook {
  zoom: number;
  dpr: number;
  /** Ink is clipped to this (the sheet); null for an infinite page. */
  clip: ContentBounds | null;
  /** Blocks drawn elsewhere (the selection, the text being edited). */
  skip: ReadonlySet<string>;
  /** Changes whenever the same ids would draw differently (paper colour, a loaded image or font). */
  style: string;
  /** Whether the paper shown behind this ink is dark (selects screen vs multiply for highlighters). */
  darkPaper?: boolean;
  /** Draw the tape among the blocks covered: the lasso selection does, layers never (`drawBlocks`). */
  coveredTape?: boolean;
}

export interface Placement {
  /** Screen position of content (0, 0), in CSS px, and the zoom. */
  originX: number;
  originY: number;
  zoom: number;
  dpr: number;
}

export class InkCache {
  // Made on first use: editor state is created when its module loads.
  #canvasEl: HTMLCanvasElement | undefined;
  #context: CanvasRenderingContext2D | undefined;
  get canvas(): HTMLCanvasElement {
    return (this.#canvasEl ??= document.createElement("canvas"));
  }
  // Rastered on the CPU: the GPU took 400-600 ms to fill a 7000-stroke
  // page, and stalled every frame meanwhile; the CPU takes 100-200 ms.
  // Copying the finished bitmap to the layer canvas stays as cheap.
  get #ctx(): CanvasRenderingContext2D {
    return (this.#context ??= this.canvas.getContext("2d", { willReadFrequently: true })!);
  }
  /** The content area the bitmap covers, and how it was drawn. */
  #region: ContentBounds | null = null;
  #look: InkLook | undefined;
  #blocks: Block[] = [];
  /**
   * Nothing is visible in the region. Most layers have no ink in view, and
   * the selection is empty most of the time: they keep no bitmap and copy
   * nothing, and keep `#region` and `#look` so the rest works as before.
   */
  #empty = true;

  /**
   * Brings the bitmap up to date for `view` and copies it to `target`
   * (which it clears). `area` is the only part that changed since the last
   * call (the eraser), when known. Returns whether the bitmap was shown
   * scaled, i.e. a sharp redraw is due once the zoom settles.
   */
  paint(
    target: CanvasRenderingContext2D,
    blocks: Block[],
    look: InkLook,
    view: ContentBounds,
    at: Placement,
    assets: Assets,
    ink: InkColor,
    opts: { area?: ContentBounds; sharp: boolean; transform?: (ctx: CanvasRenderingContext2D) => void },
  ): boolean {
    const old = this.#look;
    const sameLook =
      !!old &&
      old.dpr === look.dpr &&
      old.skip === look.skip &&
      old.style === look.style &&
      sameBounds(old.clip, look.clip);
    const visible = look.clip ? intersect(view, look.clip) : view;
    const covered = !visible || (!!this.#region && contains(this.#region, visible));

    let scaled = false;
    if (sameLook && old!.zoom === look.zoom && covered) {
      // Same picture, maybe moved: patch in what changed.
      if (this.#empty) {
        // Nothing to patch into an empty cache: only a new set of blocks needs a look.
        if (!sameIds(this.#blocks, blocks)) this.#render(blocks, look, view, assets, ink);
      } else if (opts.area) {
        this.#redrawArea(blocks, opts.area, assets, ink);
        // The eraser may have taken the last of the ink in view.
        if (!hasInk(blocks, this.#region, look.skip)) this.#free();
      } else if (!sameIds(this.#blocks, blocks)) {
        if (startsWith(blocks, this.#blocks)) this.#drawOver(blocks.slice(this.#blocks.length), assets, ink);
        else this.#render(blocks, look, view, assets, ink);
      }
      this.#blocks = blocks;
    } else if (sameLook && old!.zoom !== look.zoom && !opts.sharp && !opts.area && sameIds(this.#blocks, blocks) && this.#region) {
      // Zooming: show the old picture scaled until the zoom settles.
      scaled = true;
    } else if (sameLook && old!.zoom === look.zoom && !opts.area && !this.#empty && sameIds(this.#blocks, blocks)) {
      // Panned off the bitmap: keep the part still in it, draw the rest.
      this.#shift(blocks, look, view, assets, ink);
    } else {
      this.#render(blocks, look, view, assets, ink);
    }

    this.blit(target, at, opts.transform);
    return scaled;
  }

  /** Draws everything anew for `view`, at `look`. */
  #render(blocks: Block[], look: InkLook, view: ContentBounds, assets: Assets, ink: InkColor) {
    this.#look = look;
    this.#blocks = blocks;
    const scale = look.zoom * look.dpr;
    const region = this.#regionFor(look, view);
    this.#region = region;

    if (!region || !hasInk(blocks, region, look.skip)) {
      this.#free();
      return;
    }
    this.#empty = false;

    const { w, h } = this.#sizeFor(region, scale);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    } else {
      this.#ctx.resetTransform();
      this.#ctx.clearRect(0, 0, w, h);
    }
    this.#drawOver(blocks, assets, ink);
  }

  /**
   * The content area a bitmap for `view` covers: the view plus a margin,
   * cut to the clip and snapped to whole device pixels.
   */
  #regionFor(look: InkLook, view: ContentBounds): ContentBounds | null {
    const scale = look.zoom * look.dpr;
    let mx = view.width * MARGIN;
    let my = view.height * MARGIN;
    // Keep within the pixel budget: shrink the margin first.
    const px = (w: number, h: number) => w * scale * h * scale;
    while (mx + my > 1 && px(view.width + 2 * mx, view.height + 2 * my) > MAX_PIXELS) {
      mx /= 2;
      my /= 2;
    }
    let region: ContentBounds | null = boundsFromRect(
      view.min.x - mx,
      view.min.y - my,
      view.width + 2 * mx,
      view.height + 2 * my,
    );
    if (look.clip) region = intersect(region, look.clip);
    // Whole device pixels, so the picture lines up with the screen.
    if (region) {
      const x0 = Math.floor(region.min.x * scale) / scale;
      const y0 = Math.floor(region.min.y * scale) / scale;
      const x1 = Math.ceil(region.max.x * scale) / scale;
      const y1 = Math.ceil(region.max.y * scale) / scale;
      region = boundsFromRect(x0, y0, x1 - x0, y1 - y0);
    }
    return region;
  }

  /** The bitmap's size in pixels for `region`; `capped` when the side limit cut it. */
  #sizeFor(region: ContentBounds, scale: number) {
    const w = Math.round(region.width * scale);
    const h = Math.round(region.height * scale);
    return {
      w: Math.max(1, Math.min(MAX_SIDE, w)),
      h: Math.max(1, Math.min(MAX_SIDE, h)),
      capped: w > MAX_SIDE || h > MAX_SIDE,
    };
  }

  /**
   * The view moved off the bitmap but still overlaps it (a pan). The part
   * still covered is copied to a new bitmap at its new place, and only the
   * strips the view newly shows are drawn. Falls back to a full render when
   * little is kept, the view jumped, or a side was capped.
   */
  #shift(blocks: Block[], look: InkLook, view: ContentBounds, assets: Assets, ink: InkColor) {
    const old = this.#region;
    const next = this.#regionFor(look, view);
    const overlap = old && next ? intersect(old, next) : null;
    const scale = look.zoom * look.dpr;
    if (
      !old ||
      !next ||
      !overlap ||
      overlap.width * overlap.height < MIN_KEPT * next.width * next.height ||
      this.#sizeFor(old, scale).capped ||
      this.#sizeFor(next, scale).capped
    ) {
      this.#render(blocks, look, view, assets, ink);
      return;
    }

    // The old bitmap's device pixels as they land in the new one, and the part of the new one they cover.
    const { w, h } = this.#sizeFor(next, scale);
    const oldCanvas = this.canvas;
    const dx = Math.round((old.min.x - next.min.x) * scale);
    const dy = Math.round((old.min.y - next.min.y) * scale);
    const x0 = Math.max(0, dx);
    const y0 = Math.max(0, dy);
    const x1 = Math.min(w, dx + oldCanvas.width);
    const y1 = Math.min(h, dy + oldCanvas.height);
    if (x1 <= x0 || y1 <= y0) {
      this.#render(blocks, look, view, assets, ink);
      return;
    }

    this.#look = look;
    this.#blocks = blocks;
    this.#region = next;
    if (!hasInk(blocks, next, look.skip)) {
      this.#free();
      return;
    }

    // A new canvas rather than the old one moved: the sizes differ near the
    // page edges, and changing a canvas's size clears it.
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    // Only the old bitmap's overlap with the new one lands inside it.
    ctx.drawImage(oldCanvas, dx, dy);
    this.#canvasEl = canvas;
    this.#context = ctx;
    oldCanvas.width = 1;
    oldCanvas.height = 1;

    // Each pixel is drawn at most once: a second pass would darken a highlighter.
    // The area is padded by two device pixels, which only widens the culling.
    const pad = 2 / scale;
    for (const [x, y, sw, sh] of exposedStrips(w, h, x0, y0, x1, y1)) {
      ctx.save();
      ctx.resetTransform();
      ctx.beginPath();
      ctx.rect(x, y, sw, sh);
      ctx.clip();
      const area = boundsFromRect(
        next.min.x + x / scale - pad,
        next.min.y + y / scale - pad,
        sw / scale + 2 * pad,
        sh / scale + 2 * pad,
      );
      this.#drawOver(blocks, assets, ink, area);
      ctx.restore();
    }
  }

  /**
   * Drops the bitmap, because nothing is in view. A canvas that exists
   * shrinks to 1x1 to free its memory; one that does not is not made.
   */
  #free() {
    this.#empty = true;
    if (this.#canvasEl && (this.#canvasEl.width !== 1 || this.#canvasEl.height !== 1)) {
      this.#canvasEl.width = 1;
      this.#canvasEl.height = 1;
    }
  }

  /** Draws `blocks` over the bitmap, within its region and the clip. */
  #drawOver(blocks: Block[], assets: Assets, ink: InkColor, area?: ContentBounds) {
    const region = this.#region;
    const look = this.#look;
    if (!region || !look || blocks.length === 0) return;
    const ctx = this.#ctx;
    ctx.save();
    this.#toContent();
    if (look.clip) {
      ctx.beginPath();
      ctx.rect(look.clip.min.x, look.clip.min.y, look.clip.width, look.clip.height);
      ctx.clip();
    }
    drawBlocks(ctx, blocks, assets, area ?? region, look.skip, ink, !!look.darkPaper);
    if (look.coveredTape) drawCoveredTapes(ctx, blocks, area ?? region, look.skip);
    ctx.restore();
  }

  /** Clears `area` and draws it again (the eraser changed only that). */
  #redrawArea(blocks: Block[], area: ContentBounds, assets: Assets, ink: InkColor) {
    const region = this.#region;
    if (!region || !boundsIntersect(region, area)) return;
    const scale = this.#look!.zoom * this.#look!.dpr;
    // In whole pixels with a margin, so no anti-aliased edge is left behind.
    const x = Math.floor((area.min.x - region.min.x) * scale) - 2;
    const y = Math.floor((area.min.y - region.min.y) * scale) - 2;
    const w = Math.ceil((area.max.x - region.min.x) * scale) + 2 - x;
    const h = Math.ceil((area.max.y - region.min.y) * scale) + 2 - y;
    const ctx = this.#ctx;
    ctx.save();
    ctx.resetTransform();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.clearRect(x, y, w, h);
    this.#drawOver(blocks, assets, ink, area);
    ctx.restore();
  }

  #toContent() {
    const region = this.#region!;
    const s = this.#look!.zoom * this.#look!.dpr;
    this.#ctx.setTransform(s, 0, 0, s, -region.min.x * s, -region.min.y * s);
  }

  /** Whether the cached bitmap was drawn from the same blocks (by id). */
  matches(blocks: Block[]): boolean {
    return sameIds(this.#blocks, blocks);
  }

  /** Copies the bitmap onto the layer canvas at the current view, with an optional device-pixel transform. */
  blit(target: CanvasRenderingContext2D, at: Placement, transform?: (ctx: CanvasRenderingContext2D) => void) {
    target.resetTransform();
    target.clearRect(0, 0, target.canvas.width, target.canvas.height);
    const region = this.#region;
    const look = this.#look;
    if (!region || !look || this.#empty) return;
    target.save();
    if (transform) transform(target);
    const s = at.zoom * at.dpr;
    const x = (at.originX * at.dpr) + region.min.x * s;
    const y = (at.originY * at.dpr) + region.min.y * s;
    if (!transform && at.zoom === look.zoom && at.dpr === look.dpr) {
      // Unscaled: on whole pixels, so ink stays crisp while panning.
      target.drawImage(this.canvas, Math.round(x), Math.round(y));
    } else {
      target.imageSmoothingQuality = "medium";
      target.drawImage(this.canvas, x, y, region.width * s, region.height * s);
    }
    target.restore();
  }
}

/**
 * The device-pixel rects of a w x h bitmap outside the kept part (x0, y0)-(x1, y1).
 * At most four, and they tile the rest without overlap.
 */
function exposedStrips(w: number, h: number, x0: number, y0: number, x1: number, y1: number) {
  const strips: [number, number, number, number][] = [];
  if (y0 > 0) strips.push([0, 0, w, y0]);
  if (y1 < h) strips.push([0, y1, w, h - y1]);
  if (x0 > 0) strips.push([0, y0, x0, y1 - y0]);
  if (x1 < w) strips.push([x1, y0, w - x1, y1 - y0]);
  return strips;
}

/** Whether a block not in `skip` shows in `region`: the test `drawBlocks` culls by. */
function hasInk(blocks: Block[], region: ContentBounds | null, skip: ReadonlySet<string>) {
  return !!region && blocks.some((b) => !skip.has(b.id) && blockVisibleIn(b, region));
}

function sameBounds(a: ContentBounds | null, b: ContentBounds | null) {
  if (!a || !b) return a === b;
  return a.min.x === b.min.x && a.min.y === b.min.y && a.max.x === b.max.x && a.max.y === b.max.y;
}

function contains(outer: ContentBounds, inner: ContentBounds) {
  return (
    inner.min.x >= outer.min.x && inner.min.y >= outer.min.y && inner.max.x <= outer.max.x && inner.max.y <= outer.max.y
  );
}

function intersect(a: ContentBounds, b: ContentBounds): ContentBounds | null {
  const x0 = Math.max(a.min.x, b.min.x);
  const y0 = Math.max(a.min.y, b.min.y);
  const x1 = Math.min(a.max.x, b.max.x);
  const y1 = Math.min(a.max.y, b.max.y);
  return x1 > x0 && y1 > y0 ? boundsFromRect(x0, y0, x1 - x0, y1 - y0) : null;
}

/*
 * Blocks are compared by id: an id never changes its content, and the same
 * block can come as different objects (the note's, or the eraser's copy).
 */
function sameIds(a: Block[], b: Block[]) {
  return a === b || (a.length === b.length && startsWith(b, a));
}

/** Whether `list` begins with the blocks of `prefix`. */
function startsWith(list: Block[], prefix: Block[]) {
  if (prefix.length > list.length) return false;
  for (let i = 0; i < prefix.length; i++) if (list[i].id !== prefix[i].id) return false;
  return true;
}
