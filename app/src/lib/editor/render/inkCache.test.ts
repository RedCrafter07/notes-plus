import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Block } from "#lib/tauri/bindings.ts";
import { boundsFromRect, boundsIntersect, type ContentBounds } from "#lib/util/canvasBounds.ts";
import { drawBlocks } from "./draw";
import { InkCache, type InkLook, type Placement } from "./inkCache";

// Drawing is replaced: these tests count what the cache draws and copies.
vi.mock("./draw");

/*
 * An empty cache keeps no bitmap: nothing is made, and one that existed
 * shrinks to 1x1. The fake canvases record the calls made on them.
 */

function makeCanvas() {
  const canvas = { width: 300, height: 150, getContext: vi.fn(() => ctx) };
  const ctx = {
    canvas,
    resetTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    drawImage: vi.fn(),
    imageSmoothingQuality: "low",
  };
  return { canvas, ctx };
}

type Fake = ReturnType<typeof makeCanvas>;
const asCtx = (f: Fake) => f.ctx as unknown as CanvasRenderingContext2D;

let made: Fake[];
let target: Fake;

beforeEach(() => {
  vi.clearAllMocks();
  made = [];
  vi.stubGlobal("document", {
    createElement: vi.fn(() => {
      const f = makeCanvas();
      made.push(f);
      return f.canvas;
    }),
  });
  target = makeCanvas();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const VIEW = boundsFromRect(0, 0, 100, 100);
const LOOK: InkLook = { zoom: 1, dpr: 1, clip: null, skip: new Set(), style: "paper" };
const AT: Placement = { originX: 0, originY: 0, zoom: 1, dpr: 1 };
const ASSETS = () => undefined;
const INK = (c: string) => c;

function paint(
  cache: InkCache,
  blocks: Block[],
  opts: { look?: InkLook; view?: ContentBounds; area?: ContentBounds } = {},
) {
  return cache.paint(asCtx(target), blocks, opts.look ?? LOOK, opts.view ?? VIEW, AT, ASSETS, INK, {
    area: opts.area,
    sharp: false,
  });
}

// Block bounds are cached by id, so every block gets an id of its own.
let ids = 0;
/** A stroke from (x, y) to (x + 10, y + 10). */
function stroke(x: number, y: number): Block {
  return {
    type: "Stroke",
    id: `stroke-${++ids}`,
    points: [
      { x, y, pressure: 1 },
      { x: x + 10, y: y + 10, pressure: 1 },
    ],
    color: "#000",
    thickness: 2,
    opacity: 1,
  } as Block;
}

describe("InkCache with nothing to show", () => {
  test("no blocks: no canvas is made, the target is cleared, nothing is copied", () => {
    paint(new InkCache(), []);

    expect(document.createElement).not.toHaveBeenCalled();
    expect(target.ctx.clearRect).toHaveBeenCalled();
    expect(target.ctx.drawImage).not.toHaveBeenCalled();
    expect(drawBlocks).not.toHaveBeenCalled();
  });

  test("all blocks skipped or outside the region: same", () => {
    const hidden = stroke(10, 10);
    const far = stroke(5000, 5000);

    const skipped = new InkCache();
    paint(skipped, [hidden], { look: { ...LOOK, skip: new Set([hidden.id]) } });
    expect(document.createElement).not.toHaveBeenCalled();
    expect(target.ctx.drawImage).not.toHaveBeenCalled();

    paint(new InkCache(), [far]);
    expect(document.createElement).not.toHaveBeenCalled();
    expect(target.ctx.drawImage).not.toHaveBeenCalled();
    expect(drawBlocks).not.toHaveBeenCalled();
  });

  test("first block added to an empty cache is rendered and copied", () => {
    const cache = new InkCache();
    paint(cache, []);
    const a = stroke(10, 10);
    paint(cache, [a]);

    expect(drawBlocks).toHaveBeenCalledTimes(1);
    expect(vi.mocked(drawBlocks).mock.calls[0][1]).toEqual([a]);
    expect(document.createElement).toHaveBeenCalledTimes(1);
    expect(target.ctx.drawImage).toHaveBeenCalledTimes(1);
    expect(target.ctx.drawImage).toHaveBeenCalledWith(made[0].canvas, expect.any(Number), expect.any(Number));
  });

  test("panning from an empty area to one with ink renders it", () => {
    const cache = new InkCache();
    const far = stroke(500, 10);
    // The view is at the origin: the stroke at x = 500 is well outside its region.
    paint(cache, [far]);
    expect(drawBlocks).not.toHaveBeenCalled();

    // Panned onto the stroke.
    paint(cache, [far], { view: boundsFromRect(480, 0, 100, 100) });
    expect(drawBlocks).toHaveBeenCalledTimes(1);
    expect(target.ctx.drawImage).toHaveBeenCalledTimes(1);
  });

  test("all blocks removed: the canvas shrinks to 1x1 and nothing is copied", () => {
    const cache = new InkCache();
    paint(cache, [stroke(10, 10)]);
    expect(made[0].canvas.width).toBeGreaterThan(1);

    target.ctx.drawImage.mockClear();
    paint(cache, []);

    expect(made[0].canvas.width).toBe(1);
    expect(made[0].canvas.height).toBe(1);
    expect(target.ctx.drawImage).not.toHaveBeenCalled();
  });

  test("the eraser's area on an empty cache does not throw", () => {
    const area = boundsFromRect(0, 0, 10, 10);
    const cache = new InkCache();
    paint(cache, []);

    expect(() => paint(cache, [], { area })).not.toThrow();
    expect(() => paint(cache, [stroke(5000, 5000)], { area })).not.toThrow();
    expect(target.ctx.drawImage).not.toHaveBeenCalled();
  });

  test("appending to a cache with ink draws only the new blocks", () => {
    const cache = new InkCache();
    const a = stroke(10, 10);
    paint(cache, [a]);
    expect(drawBlocks).toHaveBeenCalledTimes(1);

    vi.mocked(drawBlocks).mockClear();
    const b = stroke(20, 20);
    paint(cache, [a, b]);

    expect(drawBlocks).toHaveBeenCalledTimes(1);
    expect(vi.mocked(drawBlocks).mock.calls[0][1]).toEqual([b]);
    expect(target.ctx.drawImage).toHaveBeenCalledTimes(2);
  });
});

describe("InkCache panning", () => {
  /** Ink in the old region (x and y -50..150) and in the new ones a pan reaches. */
  function scene(): Block[] {
    return [stroke(10, 10), stroke(100, 100), stroke(190, 190)];
  }

  /** A cache that has drawn `blocks` at VIEW, with the calls of that first draw cleared. */
  function warmed(blocks: Block[]) {
    const cache = new InkCache();
    paint(cache, blocks);
    vi.mocked(drawBlocks).mockClear();
    target.ctx.drawImage.mockClear();
    return cache;
  }

  /** How many times each device pixel of a w x h bitmap lies inside one of `rects`. */
  function timesCovered(rects: number[][], w: number, h: number) {
    const n = new Array<number>(w * h).fill(0);
    for (const [x, y, rw, rh] of rects) {
      for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) n[j * w + i]++;
    }
    return n;
  }

  // The new region of each pan is 200 x 200 and keeps the old bitmap's
  // device pixels from (dx, dy) on; the stroke at (100, 100) is kept, not drawn again.
  test.each([
    ["right", boundsFromRect(120, 0, 100, 100), -120, 0, 1],
    ["down", boundsFromRect(0, 120, 100, 100), 0, -120, 1],
    ["diagonally", boundsFromRect(60, 60, 100, 100), -60, -60, 2],
  ])("panning %s copies the part still covered once and draws only the new strips", (_name, view, dx, dy, strips) => {
    const blocks = scene();
    const cache = warmed(blocks);

    paint(cache, blocks, { view });

    const [old, next] = made;
    expect(made).toHaveLength(2);
    expect(old.canvas.width).toBe(1);
    expect(next.canvas.width).toBe(200);
    expect(next.canvas.height).toBe(200);
    expect(next.ctx.drawImage).toHaveBeenCalledTimes(1);
    expect(next.ctx.drawImage).toHaveBeenCalledWith(old.canvas, dx, dy);
    expect(target.ctx.drawImage).toHaveBeenCalledWith(next.canvas, expect.any(Number), expect.any(Number));

    // Every pixel outside the copied part is drawn exactly once, the copied part not at all.
    const kept = (i: number) => i % 200 < 200 + dx && Math.floor(i / 200) < 200 + dy;
    const wrong = timesCovered(next.ctx.rect.mock.calls, 200, 200).filter((n, i) => n !== (kept(i) ? 0 : 1));
    expect(wrong).toHaveLength(0);

    // Only the strips are drawn, each culled to its own area, which leaves out the kept stroke.
    const calls = vi.mocked(drawBlocks).mock.calls;
    expect(calls).toHaveLength(strips);
    for (const call of calls) {
      expect(call[0]).toBe(asCtx(next));
      expect(boundsIntersect(call[3]!, boundsFromRect(99, 99, 12, 12))).toBe(false);
    }
  });

  test("panning to where no ink is in view frees the bitmap", () => {
    const blocks = [stroke(-40, 10)];
    const cache = warmed(blocks);

    paint(cache, blocks, { view: boundsFromRect(120, 0, 100, 100) });

    expect(made).toHaveLength(1);
    expect(made[0].canvas.width).toBe(1);
    expect(drawBlocks).not.toHaveBeenCalled();
    expect(target.ctx.drawImage).not.toHaveBeenCalled();
  });

  test("a view that jumps away from the bitmap is drawn anew", () => {
    const blocks = [...scene(), stroke(1050, 1050)];
    const cache = warmed(blocks);

    paint(cache, blocks, { view: boundsFromRect(1000, 1000, 100, 100) });

    expect(made).toHaveLength(1);
    expect(made[0].ctx.drawImage).not.toHaveBeenCalled();
    const calls = vi.mocked(drawBlocks).mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0][3]).toEqual(boundsFromRect(950, 950, 200, 200));
  });

  test("a pan that also changes the blocks is drawn anew", () => {
    const cache = warmed(scene());

    paint(cache, [stroke(100, 100)], { view: boundsFromRect(120, 0, 100, 100) });

    const calls = vi.mocked(drawBlocks).mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0][3]).toEqual(boundsFromRect(70, -50, 200, 200));
    expect(made).toHaveLength(1);
    expect(made[0].ctx.drawImage).not.toHaveBeenCalled();
  });

  test("a zoom change is drawn anew, not moved", () => {
    const blocks = scene();
    const cache = warmed(blocks);

    cache.paint(
      asCtx(target),
      blocks,
      { ...LOOK, zoom: 2 },
      boundsFromRect(120, 0, 100, 100),
      AT,
      ASSETS,
      INK,
      { sharp: true },
    );

    const calls = vi.mocked(drawBlocks).mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0][3]).toEqual(boundsFromRect(70, -50, 200, 200));
    expect(made).toHaveLength(1);
    expect(made[0].ctx.drawImage).not.toHaveBeenCalled();
  });

  test("a pan out of an empty bitmap draws the view anew", () => {
    // Inside the region the pan reaches (x 70..270, y -50..150), outside VIEW's.
    const blocks = [stroke(190, 10)];
    const cache = new InkCache();
    paint(cache, blocks);
    paint(cache, blocks, { view: boundsFromRect(120, 0, 100, 100) });

    const calls = vi.mocked(drawBlocks).mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0][3]).toEqual(boundsFromRect(70, -50, 200, 200));
    expect(made).toHaveLength(1);
    expect(made[0].ctx.drawImage).not.toHaveBeenCalled();
  });

  test("a block added after a pan is drawn into the new bitmap", () => {
    const blocks = scene();
    const cache = warmed(blocks);
    const view = boundsFromRect(120, 0, 100, 100);
    paint(cache, blocks, { view });
    vi.mocked(drawBlocks).mockClear();

    const late = stroke(160, 20);
    paint(cache, [...blocks, late], { view });

    const calls = vi.mocked(drawBlocks).mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe(asCtx(made[1]));
    expect(calls[0][1]).toEqual([late]);
  });
});
