import { describe, expect, it } from "vitest";
import type { Page } from "#lib/tauri/bindings.ts";
import type { ImageBlock } from "./blocks";
import type { CropRect } from "#lib/tauri/bindings.ts";
import {
  applyImageCrop,
  applyPagePdfCrop,
  cropRatio,
  type CropHandle,
  isFullCrop,
  isSameCrop,
  largestCenteredCrop,
  MIN_CROP_SPAN,
  normalizeCrop,
  resizeCropKeepingAspect,
  uncroppedRect,
} from "./crop";

const baseImg: ImageBlock = {
  type: "Image",
  id: "crop-img-1",
  asset: "a1",
  x: 100,
  y: 200,
  width: 400,
  height: 200,
};

describe("crop helpers", () => {
  it("normalises crop rects and drops full-frame crops to null", () => {
    expect(isFullCrop(null)).toBe(true);
    expect(isFullCrop({ x: 0, y: 0, width: 1, height: 1 })).toBe(true);
    expect(normalizeCrop({ x: 0, y: 0, width: 1, height: 1 })).toBeNull();
    expect(normalizeCrop({ x: -0.2, y: 0.1, width: 0.5, height: 2 })).toEqual({
      x: 0,
      y: 0.1,
      width: 0.5,
      height: 0.9,
    });
  });

  it("crops an image in place and restores the exact original rect on reset", () => {
    const cropped = applyImageCrop(baseImg, { x: 0.25, y: 0.5, width: 0.5, height: 0.5 });
    expect(cropped.id).not.toBe(baseImg.id);
    expect(cropped.x).toBeCloseTo(200);
    expect(cropped.y).toBeCloseTo(300);
    expect(cropped.width).toBeCloseTo(200);
    expect(cropped.height).toBeCloseTo(100);
    expect(cropped.crop).toEqual({ x: 0.25, y: 0.5, width: 0.5, height: 0.5 });

    // Re-cropping to full restores exact original bounds.
    const full = uncroppedRect(cropped, cropped.crop);
    expect(full.x).toBeCloseTo(100);
    expect(full.y).toBeCloseTo(200);
    expect(full.width).toBeCloseTo(400);
    expect(full.height).toBeCloseTo(200);

    const reset = applyImageCrop(cropped, null);
    expect(reset.crop).toBeUndefined();
    expect(reset.x).toBeCloseTo(100);
    expect(reset.y).toBeCloseTo(200);
    expect(reset.width).toBeCloseTo(400);
    expect(reset.height).toBeCloseTo(200);
  });

  it("crops a PDF page, adjusts page dimensions, and keeps annotations aligned", () => {
    const page: Page = {
      id: "crop-page-1",
      name: "Slide 1",
      width: 1000,
      height: 800,
      pattern: null,
      pattern_scale: 48,
      background_color: "#ffffff",
      pattern_color: "#dddddd",
      background_asset: "pdf-a1",
      regions: [],
      section: null,
      layers: [
        {
          id: "l1",
          name: "Layer 1",
          visible: true,
          locked: false,
          blocks: [
            {
              type: "Stroke",
              id: "crop-s1",
              color: "#000000",
              thickness: 4,
              opacity: 1,
              points: [{ x: 300, y: 250, pressure: 0.5 }],
            },
          ],
        },
      ],
    };

    const cropped = applyPagePdfCrop(page, { x: 0.1, y: 0.2, width: 0.8, height: 0.6 });
    expect(cropped.width).toBeCloseTo(800);
    expect(cropped.height).toBeCloseTo(480);
    expect(cropped.background_crop).toEqual({ x: 0.1, y: 0.2, width: 0.8, height: 0.6 });
    // Stroke shifted by (-100, -160) so it stays on the exact same PDF feature.
    const s = cropped.layers[0].blocks[0];
    expect(s.type === "Stroke" && s.points[0].x).toBeCloseTo(200);
    expect(s.type === "Stroke" && s.points[0].y).toBeCloseTo(90);

    // Resetting restores original dimensions and shifts the stroke back.
    const reset = applyPagePdfCrop(cropped, null);
    expect(reset.background_crop).toBeUndefined();
    expect(reset.width).toBeCloseTo(1000);
    expect(reset.height).toBeCloseTo(800);
    const sBack = reset.layers[0].blocks[0];
    expect(sBack.type === "Stroke" && sBack.points[0].x).toBeCloseTo(300);
    expect(sBack.type === "Stroke" && sBack.points[0].y).toBeCloseTo(250);
  });
});

/** The pixel width/height a normalised crop shows on a `w` x `h` picture. */
function pixelRatio(r: CropRect, w: number, h: number): number {
  return (r.width * w) / (r.height * h);
}

/** Whether `r` lies inside the picture, to float noise. */
function inside(r: CropRect): boolean {
  const e = 1e-9;
  return r.x >= -e && r.y >= -e && r.x + r.width <= 1 + e && r.y + r.height <= 1 + e;
}

describe("aspect-locked crop", () => {
  // 3:4 in picture pixels, as the cover dialog asks for.
  const ASPECT = 0.75;

  it("turns a pixel aspect into the normalised ratio of the picture", () => {
    // On a 1000 x 2000 picture a 3:4 crop is 1.5 times as wide as tall, in normalised units.
    expect(cropRatio(ASPECT, 1000, 2000)).toBeCloseTo(1.5);
    expect(cropRatio(ASPECT, 2000, 1000)).toBeCloseTo(0.375);
    expect(cropRatio(1, 500, 500)).toBeCloseTo(1);
  });

  it("starts with the largest centred crop: full width when wide, full height when tall", () => {
    expect(largestCenteredCrop(2)).toEqual({ x: 0, y: 0.25, width: 1, height: 0.5 });
    expect(largestCenteredCrop(0.5)).toEqual({ x: 0.25, y: 0, width: 0.5, height: 1 });
    expect(largestCenteredCrop(1)).toEqual({ x: 0, y: 0, width: 1, height: 1 });

    // A wide 2000 x 1000 picture: the 3:4 crop is a tall slice in the middle.
    const wide = largestCenteredCrop(cropRatio(ASPECT, 2000, 1000));
    expect(wide.x).toBeCloseTo(0.3125);
    expect(wide.width).toBeCloseTo(0.375);
    expect(wide.height).toBeCloseTo(1);
    expect(pixelRatio(wide, 2000, 1000)).toBeCloseTo(ASPECT);

    // A tall 1000 x 2000 picture: a short slice across the middle.
    const tall = largestCenteredCrop(cropRatio(ASPECT, 1000, 2000));
    expect(tall.x).toBeCloseTo(0);
    expect(tall.width).toBeCloseTo(1);
    expect(tall.height).toBeCloseTo(1 / 1.5);
    expect(pixelRatio(tall, 1000, 2000)).toBeCloseTo(ASPECT);
  });

  it("keeps the ratio, the picture bounds and the minimum span for every handle", () => {
    const handles: Exclude<CropHandle, "move">[] = ["n", "s", "e", "w", "nw", "ne", "sw", "se"];
    const deltas = [-1, -0.3, -0.05, 0, 0.05, 0.3, 1];
    for (const [w, h] of [
      [2000, 1000],
      [1000, 2000],
      [800, 800],
    ]) {
      const k = cropRatio(ASPECT, w, h);
      const big = largestCenteredCrop(k);
      const small = {
        x: big.x + big.width * 0.3,
        y: big.y + big.height * 0.3,
        width: big.width * 0.4,
        height: big.height * 0.4,
      };
      for (const start of [big, small]) {
        for (const handle of handles) {
          for (const dx of deltas) {
            for (const dy of deltas) {
              const r = resizeCropKeepingAspect(start, handle, dx, dy, k);
              expect(inside(r)).toBe(true);
              expect(pixelRatio(r, w, h)).toBeCloseTo(ASPECT, 9);
              expect(r.width).toBeGreaterThanOrEqual(MIN_CROP_SPAN - 1e-9);
              expect(r.height).toBeGreaterThanOrEqual(MIN_CROP_SPAN - 1e-9);
            }
          }
        }
      }
    }
  });

  it("a corner lands on the ratio line nearest the pointer", () => {
    // Ratio 0.75: a 0.3 x 0.4 box at (0.1, 0.1), so the anchor is (0.1, 0.1).
    const start = { x: 0.1, y: 0.1, width: 0.3, height: 0.4 };

    // Not moved: the start box already sits on the ratio line, so it stays.
    const still = resizeCropKeepingAspect(start, "se", 0, 0, 0.75);
    expect(still.width).toBeCloseTo(0.3);
    expect(still.height).toBeCloseTo(0.4);

    // Pointer at (0.5, 0.8) implies a 0.4 x 0.7 corner; its projection onto w = 0.75h is (0.48, 0.64).
    const down = resizeCropKeepingAspect(start, "se", 0.1, 0.3, 0.75);
    expect(down.width).toBeCloseTo(0.48);
    expect(down.height).toBeCloseTo(0.64);
    expect(down.x).toBeCloseTo(0.1);
    expect(down.y).toBeCloseTo(0.1);
  });

  it("pulling a corner inward always shrinks it, even with pen jitter on the other axis", () => {
    const start = { x: 0.1, y: 0.1, width: 0.3, height: 0.4 };
    // Straight left: only the width implied changes.
    expect(resizeCropKeepingAspect(start, "se", -0.1, 0, 0.75).width).toBeLessThan(0.3);
    // Left with a little jitter down: the box still shrinks.
    expect(resizeCropKeepingAspect(start, "se", -0.1, 0.01, 0.75).width).toBeLessThan(0.3);
    expect(resizeCropKeepingAspect(start, "se", -0.15, 0.02, 0.75).width).toBeLessThan(0.3);
  });

  it("a corner keeps the opposite corner fixed", () => {
    const start = { x: 0.1, y: 0.1, width: 0.3, height: 0.4 };
    const r = resizeCropKeepingAspect(start, "nw", -0.05, -0.05, 0.75);
    expect(r.x + r.width).toBeCloseTo(0.4);
    expect(r.y + r.height).toBeCloseTo(0.5);
    expect(r.width).toBeCloseTo(0.342);
    expect(r.height).toBeCloseTo(0.456);
  });

  it("an edge drag past the picture stops at the edge, centred on the other axis", () => {
    // Right edge dragged past the picture: the box reaches the right side at ratio 0.75.
    const e = resizeCropKeepingAspect({ x: 0.2, y: 0.2, width: 0.15, height: 0.2 }, "e", 1, 0, 0.75);
    expect(e.x).toBeCloseTo(0.2);
    expect(e.width).toBeCloseTo(0.75);
    expect(e.height).toBeCloseTo(1);
    expect(e.y).toBeCloseTo(0);

    // Left edge dragged past the picture: the box reaches the left side.
    const w = resizeCropKeepingAspect({ x: 0.5, y: 0.3, width: 0.15, height: 0.2 }, "w", -1, 0, 0.75);
    expect(w.x).toBeCloseTo(0);
    expect(w.width).toBeCloseTo(0.65);
    expect(w.height).toBeCloseTo(0.65 / 0.75);
    expect(w.y).toBeCloseTo(0);

    // Top edge dragged past the picture: the box reaches the top, centred across.
    const n = resizeCropKeepingAspect({ x: 0.3, y: 0.3, width: 0.3, height: 0.4 }, "n", 0, -1, 0.75);
    expect(n.y).toBeCloseTo(0);
    expect(n.height).toBeCloseTo(0.7);
    expect(n.width).toBeCloseTo(0.525);
    expect(n.x).toBeCloseTo(0.1875);
  });

  it("an edge drag cannot shrink past the minimum span", () => {
    const s = resizeCropKeepingAspect({ x: 0.3, y: 0.3, width: 0.3, height: 0.4 }, "s", 0, -1, 0.75);
    expect(s.width).toBeCloseTo(MIN_CROP_SPAN);
    expect(s.height).toBeCloseTo(MIN_CROP_SPAN / 0.75);
    expect(s.y).toBeCloseTo(0.3);
  });

  it("a tall crop cannot widen past the full picture height", () => {
    // A 1000 x 2000 picture: the largest 3:4 crop is full width and two-thirds high.
    // Dragging its right edge further cannot make it wider than the picture, so
    // it stays the same size.
    const start = largestCenteredCrop(cropRatio(ASPECT, 1000, 2000));
    const r = resizeCropKeepingAspect(start, "e", 1, 0, cropRatio(ASPECT, 1000, 2000));
    expect(r.width).toBeCloseTo(start.width);
    expect(r.height).toBeCloseTo(start.height);
  });

  it("isSameCrop compares crops to within the float noise a drag leaves", () => {
    expect(isSameCrop({ x: 0, y: 0.25, width: 1, height: 0.5 }, { x: 0, y: 0.25 + 1e-7, width: 1, height: 0.5 })).toBe(
      true,
    );
    expect(isSameCrop({ x: 0, y: 0.25, width: 1, height: 0.5 }, { x: 0, y: 0, width: 1, height: 1 })).toBe(false);
  });
});
