import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Block, Point } from "#lib/tauri/bindings.ts";
import { blockBounds, blockInPolygon, cloneBlock, mirrorBlock, pasteBlock, recolorBlock, scaleBlock, transformBlock, translateBlock } from "./blocks";
import { installFakeMath, SQUARE, uninstallFakeMath, type FakeMathWorker } from "./render/mathFixtures";

const loop = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y, pressure: 0.5 },
  { x: x + w, y, pressure: 0.5 },
  { x: x + w, y: y + h, pressure: 0.5 },
  { x, y: y + h, pressure: 0.5 },
];

const image: Block = { type: "Image", id: "i", asset: "a", x: 0, y: 0, width: 1000, height: 600 };

describe("blockInPolygon for boxes", () => {
  it("touch: a loop across an edge selects it, though no corner is inside", () => {
    expect(blockInPolygon(image, loop(400, -50, 100, 100))).toBe(true);
  });

  it("touch: a small loop drawn inside the box selects it", () => {
    expect(blockInPolygon(image, loop(300, 200, 50, 50))).toBe(true);
  });

  it("touch: a loop beside the box does not", () => {
    expect(blockInPolygon(image, loop(1100, 0, 50, 50))).toBe(false);
  });

  it("contain: only a loop around the whole box", () => {
    expect(blockInPolygon(image, loop(-10, -10, 1020, 620), "contain")).toBe(true);
    expect(blockInPolygon(image, loop(400, -50, 100, 100), "contain")).toBe(false);
  });
});

const thickStroke: Block = {
  type: "Stroke",
  id: "blocks-thick-stroke",
  color: "#000000",
  thickness: 40,
  opacity: 1,
  points: [
    { x: 0, y: 100, pressure: 0.5 },
    { x: 200, y: 100, pressure: 0.5 },
  ],
};

const dotStroke: Block = {
  type: "Stroke",
  id: "blocks-dot-stroke",
  color: "#000000",
  thickness: 40,
  opacity: 1,
  points: [{ x: 100, y: 100, pressure: 0.5 }],
};

describe("blockInPolygon for strokes", () => {
  it("touch: selects when the loop touches the stroke edge without crossing the centreline", () => {
    // Stroke covers y in [80, 120]; loop sits in y in [60, 88] (touches top 8px of stroke, 12px away from centre)
    expect(blockInPolygon(thickStroke, loop(50, 60, 40, 28))).toBe(true);
  });

  it("touch: selects a small loop wholly inside a thick stroke", () => {
    expect(blockInPolygon(thickStroke, loop(80, 105, 10, 10))).toBe(true);
  });

  it("touch: does not select when the loop stays outside the stroke edge", () => {
    // Stroke top edge is at y = 80; loop bottom is at y = 75
    expect(blockInPolygon(thickStroke, loop(50, 40, 40, 35))).toBe(false);
  });

  it("touch: selects a single-point dot stroke by its radius", () => {
    expect(blockInPolygon(dotStroke, loop(115, 95, 20, 10))).toBe(true);
    expect(blockInPolygon(dotStroke, loop(125, 95, 20, 10))).toBe(false);
  });
});

describe("mirrorBlock", () => {
  const stroke: Extract<Block, { type: "Stroke" }> = {
    type: "Stroke",
    id: "blocks-mirror-stroke",
    color: "#000000",
    thickness: 4,
    opacity: 1,
    points: [
      { x: 10, y: 20, pressure: 0.5 },
      { x: 40, y: 80, pressure: 0.7 },
    ],
  };

  it("mirrors stroke points horizontally and vertically around the centre", () => {
    const h = mirrorBlock(stroke, "x", { x: 50, y: 50 });
    expect(h.type).toBe("Stroke");
    if (h.type === "Stroke") {
      expect(h.id).not.toBe(stroke.id);
      expect(h.points.map((p) => [p.x, p.y])).toEqual([
        [90, 20],
        [60, 80],
      ]);
    }

    const v = mirrorBlock(stroke, "y", { x: 50, y: 50 });
    if (v.type === "Stroke") {
      expect(v.points.map((p) => [p.x, p.y])).toEqual([
        [10, 80],
        [40, 20],
      ]);
    }
  });

  it("mirrors image position around the centre and round-trips when applied twice", () => {
    const img: Extract<Block, { type: "Image" }> = {
      type: "Image",
      id: "blocks-mirror-img",
      asset: "a",
      x: 10,
      y: 20,
      width: 30,
      height: 40,
    };
    const h = mirrorBlock(img, "x", { x: 50, y: 50 });
    expect(h.type === "Image" && { x: h.x, y: h.y, width: h.width, height: h.height, flip_x: h.flip_x }).toEqual({
      x: 60,
      y: 20,
      width: 30,
      height: 40,
      flip_x: true,
    });
    const back = mirrorBlock(h, "x", { x: 50, y: 50 });
    expect(back.type === "Image" && { x: back.x, y: back.y, flip_x: back.flip_x }).toEqual({
      x: 10,
      y: 20,
      flip_x: undefined,
    });

    const v = mirrorBlock(img, "y", { x: 50, y: 50 });
    expect(v.type === "Image" && { x: v.x, y: v.y, flip_y: v.flip_y }).toEqual({
      x: 10,
      y: 40,
      flip_y: true,
    });
  });

  it("rotates bounds, lasso hit-testing, and text/image blocks accurately", () => {
    const img: Extract<Block, { type: "Image" }> = {
      type: "Image",
      id: "blocks-rot-img",
      asset: "a",
      x: 0,
      y: 0,
      width: 100,
      height: 20,
      rotation: Math.PI / 2,
    };
    // 100x20 centred at (50, 10) rotated 90° becomes 20x100: x in [40, 60], y in [-40, 60]
    const b = blockBounds(img)!;
    expect(b.min.x).toBeCloseTo(40);
    expect(b.max.x).toBeCloseTo(60);
    expect(b.min.y).toBeCloseTo(-40);
    expect(b.max.y).toBeCloseTo(60);

    // Loop touching the rotated top end (around y = -30) hits; loop at old horizontal end (x = 90, y = 10) misses.
    expect(blockInPolygon(img, loop(45, -35, 10, 10))).toBe(true);
    expect(blockInPolygon(img, loop(85, 5, 10, 10))).toBe(false);

    // Rotating back -90° clears rotation cleanly.
    const unrot = transformBlock(img, { from: { x: 50, y: 10 }, to: { x: 50, y: 10 }, scale: 1, angle: -Math.PI / 2 });
    expect(unrot.type === "Image" && unrot.rotation).toBeUndefined();
  });
});

describe("rich text scaleBlock and recolorBlock", () => {
  const richText: Extract<Block, { type: "Text" }> = {
    type: "Text",
    id: "rt1",
    x: 10,
    y: 20,
    width: 200,
    text: "Hello big red",
    font_size: 20,
    color: "#111111",
    runs: [
      { text: "Hello ", bold: false, italic: false, underline: false, strikethrough: false, math: false },
      { text: "big ", bold: true, italic: false, underline: false, strikethrough: false, math: false, font_size: 32 },
      { text: "red", bold: false, italic: false, underline: false, strikethrough: false, math: false, color: "#ff0000" },
    ],
  };

  it("scaleBlock scales per-run font_size alongside the block's font_size", () => {
    const scaled = scaleBlock(richText, 0.5, { x: 0, y: 0 });
    expect(scaled.type).toBe("Text");
    if (scaled.type === "Text") {
      expect(scaled.font_size).toBeCloseTo(10);
      expect(scaled.runs?.[1].font_size).toBeCloseTo(16);
      // Original runs must not be mutated.
      expect(richText.runs?.[1].font_size).toBe(32);
    }
  });

  it("recolorBlock clears per-run colour overrides, even when re-picking the block's own colour", () => {
    const recoloured = recolorBlock(richText, "#00ff00");
    expect(recoloured.type).toBe("Text");
    if (recoloured.type === "Text") {
      expect(recoloured.color).toBe("#00ff00");
      expect(recoloured.runs?.every((r) => r.color === undefined)).toBe(true);
    }

    // Re-picking the block's current colour resets inline coloured words.
    const reset = recolorBlock(richText, "#111111");
    expect(reset).not.toBe(richText);
    if (reset.type === "Text") {
      expect(reset.color).toBe("#111111");
      expect(reset.runs?.every((r) => r.color === undefined)).toBe(true);
    }

    // Once no inline colour overrides remain, re-picking the same colour is a no-op.
    expect(recolorBlock(reset, "#111111")).toBe(reset);
  });
});

const tape: Block = { type: "Tape", id: "tape", card_id: "card-1", x: 100, y: 50, width: 200, height: 40, color: "#ffee88" };
const formula: Block = {
  type: "Math",
  id: "math",
  x: 100,
  y: 50,
  width: 120,
  height: 60,
  latex: "x^2",
  font_size: 20,
  color: "#000000",
};

describe("tape and formula bounds", () => {
  it("a tape's bounds are its box", () => {
    expect(blockBounds(tape)).toMatchObject({ min: { x: 100, y: 50 }, max: { x: 300, y: 90 } });
  });

  it("a formula's bounds are its typeset box, turned by its rotation", () => {
    const turned = { ...formula, id: "math-turned", rotation: Math.PI / 2 } as Block;
    const b = blockBounds(turned)!;
    // The 120 x 60 box about its centre (160, 80), turned a quarter: 60 wide, 120 tall.
    expect(b.min.x).toBeCloseTo(130);
    expect(b.max.x).toBeCloseTo(190);
    expect(b.min.y).toBeCloseTo(20);
    expect(b.max.y).toBeCloseTo(140);
  });

  it("a lasso over a tape or formula selects it as it does an image", () => {
    expect(blockInPolygon(tape, loop(150, 60, 10, 10))).toBe(true);
    expect(blockInPolygon(formula, loop(-500, -500, 10, 10))).toBe(false);
    expect(blockInPolygon(formula, loop(90, 40, 200, 200), "contain")).toBe(true);
  });
});

describe("tape card identity", () => {
  it("a move keeps the card and gets a new block id", () => {
    const moved = translateBlock(tape, 5, 5) as typeof tape;
    expect(moved.card_id).toBe("card-1");
    expect(moved.id).not.toBe(tape.id);
  });

  it("a copy gets a new card, as a duplicate or paste must", () => {
    const copy = cloneBlock(tape) as typeof tape;
    expect(copy.card_id).not.toBe("card-1");
    expect(copy.id).not.toBe(tape.id);
    expect(copy).toMatchObject({ x: 100, y: 50, width: 200, height: 40, color: "#ffee88" });
  });

  it("scaling, turning and recolouring keep the card", () => {
    expect((scaleBlock(tape, 2, { x: 0, y: 0 }) as typeof tape).card_id).toBe("card-1");
    expect((transformBlock(tape, { from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, scale: 1, angle: 0.3 }) as typeof tape).card_id).toBe("card-1");
    const red = recolorBlock(tape, "#ff0000") as typeof tape;
    expect(red.card_id).toBe("card-1");
    expect(red.color).toBe("#ff0000");
  });

  it("recolouring to the colour it has is a no-op", () => {
    expect(recolorBlock(tape, "#ffee88")).toBe(tape);
  });

  it("mirroring moves a tape without adding flips", () => {
    const m = mirrorBlock(tape, "x", { x: 0, y: 0 }) as typeof tape & { flip_x?: boolean };
    expect(m.x).toBeCloseTo(-300);
    expect(m.card_id).toBe("card-1");
    expect(m).not.toHaveProperty("flip_x");
  });
});

describe("formula scaling", () => {
  const anchor = { x: 0, y: 0 };

  it("an even scale scales the box and the font together", () => {
    const s = scaleBlock(formula, 2, anchor) as typeof formula;
    expect(s).toMatchObject({ width: 240, height: 120, font_size: 40 });
  });

  it("a stretch changes the box and keeps the font", () => {
    const s = scaleBlock(formula, { x: 2, y: 1 }, anchor) as typeof formula;
    expect(s).toMatchObject({ width: 240, height: 60, font_size: 20 });
  });

  it("keepWidths still scales a formula's font", () => {
    const s = scaleBlock(formula, 2, anchor, { keepWidths: true }) as typeof formula;
    expect(s.font_size).toBe(40);
  });

  it("a similarity transform scales the font with the box", () => {
    const t = transformBlock(formula, { from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, scale: 3, angle: 0 }) as typeof formula;
    expect(t).toMatchObject({ width: 360, height: 180, font_size: 60 });
  });
});

describe("pasteBlock", () => {
  const none = new Set<string>();
  const pasted = (b: Block, cut: boolean, cardIdsInNote: ReadonlySet<string> = none) =>
    pasteBlock(b, 0, 0, { cut, cardIdsInNote }) as typeof tape;

  it("a cut tape keeps its card when the note has no tape with it", () => {
    const p = pasted(tape, true);
    expect(p.card_id).toBe("card-1");
    expect(p.id).not.toBe(tape.id);
  });

  it("a cut tape gets a new card when the note still holds its card", () => {
    expect(pasted(tape, true, new Set(["card-1"])).card_id).not.toBe("card-1");
  });

  it("a copy always gets a new card, even where the note has none", () => {
    expect(pasted(tape, false).card_id).not.toBe("card-1");
  });

  it("the offset applies to the copy, and other blocks get a new id and no card", () => {
    const moved = pasteBlock(tape, 16, 16, { cut: true, cardIdsInNote: none }) as typeof tape;
    expect(moved).toMatchObject({ x: 116, y: 66, card_id: "card-1" });
    const img = pasteBlock(image, 16, 16, { cut: true, cardIdsInNote: none });
    expect(img).toMatchObject({ type: "Image", x: 16, y: 16 });
    expect(img.id).not.toBe(image.id);
  });
});

describe("text bounds with a formula", () => {
  let worker: FakeMathWorker;
  beforeEach(() => {
    worker = installFakeMath();
  });
  afterEach(() => uninstallFakeMath());

  // A 5-unit box with one formula wider than it: its bounds follow the formula.
  const text = {
    type: "Text",
    id: "text-with-formula",
    x: 0,
    y: 0,
    width: 5,
    text: "x",
    font_size: 10,
    color: "#000",
    runs: [{ text: "x", bold: false, italic: false, underline: false, strikethrough: false, math: true }],
  } as Block;

  it("does not keep bounds estimated while the formula typesets", () => {
    // Pending: the estimate is 0.6 em (6 units), wider than the box.
    expect(blockBounds(text)).toMatchObject({ max: { x: 6 } });
    worker.answer("x", { shape: SQUARE });
    // Ready: 1 em wide, so the cached bounds from the estimate would be stale.
    expect(blockBounds(text)).toMatchObject({ max: { x: 10 } });
  });
});
