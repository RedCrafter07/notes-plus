import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Block } from "#lib/tauri/bindings.ts";
import { boundsFromRect, type ContentBounds } from "#lib/util/canvasBounds.ts";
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
