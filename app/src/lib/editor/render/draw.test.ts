import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { Block } from "#lib/tauri/bindings.ts";
import { boundsFromRect } from "#lib/util/canvasBounds.ts";
import type { TapeBlock } from "../tape";
import { drawBlock, drawBlocks, drawCoveredTapes, drawLayer, drawTapes } from "./draw";
import { MATH_ERROR_COLOR } from "./math";
import { installFakeMath, SQUARE, uninstallFakeMath, type FakeMathWorker } from "./mathFixtures";

/*
 * Tape is drawn by its own pass, never with its layer. A recording context
 * shows what each call paints, with the fill and stroke state at the time.
 */

function recorder() {
  const calls: string[] = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    setLineDash(d: number[]) {
      calls.push(`dash:${d.length}`);
    },
    fill(this: { fillStyle: string; globalAlpha: number }) {
      calls.push(`fill:${this.fillStyle}@${this.globalAlpha}`);
    },
    stroke(this: { strokeStyle: string }) {
      calls.push(`stroke:${this.strokeStyle}`);
    },
    save() {},
    restore() {},
    font: "",
    textBaseline: "alphabetic",
    transform(...m: number[]) {
      calls.push(`transform:${m.map((v) => +v.toFixed(4)).join(",")}`);
    },
    translate() {},
    rotate() {},
    rect() {},
    clip() {
      calls.push("clip");
    },
    strokeRect(this: { strokeStyle: string }) {
      calls.push(`rect:${this.strokeStyle}`);
    },
    fillText(this: { fillStyle: string; font: string }, text: string) {
      calls.push(`text:${text}@${this.fillStyle}:${this.font}`);
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const tape = (id: string, over: Partial<TapeBlock> = {}): TapeBlock =>
  ({ type: "Tape", id, card_id: `card-${id}`, x: 0, y: 0, width: 100, height: 10, color: "#f9e2af", ...over }) as TapeBlock;

const assets = () => undefined;

describe("tape drawing", () => {
  test("a layer never draws its tape", () => {
    const { ctx, calls } = recorder();
    drawBlocks(ctx, [tape("t")], assets);
    drawLayer(ctx, [tape("t")], assets);
    expect(calls).toEqual([]);
  });

  test("a covered tape is one opaque fill in its colour", () => {
    const { ctx, calls } = recorder();
    drawBlock(ctx, tape("t", { color: "#a6e3a1" }), assets);
    expect(calls).toEqual(["fill:#a6e3a1@1"]);
  });

  test("drawTapes: omit draws nothing, cover covers, a function chooses", () => {
    const tapes = [tape("a", { card_id: "open" }), tape("b", { card_id: "shut" })];
    const omitted = recorder();
    drawTapes(omitted.ctx, tapes, "omit");
    expect(omitted.calls).toEqual([]);

    const covered = recorder();
    drawTapes(covered.ctx, tapes, "cover");
    expect(covered.calls).toEqual(["fill:#f9e2af@1", "fill:#f9e2af@1"]);

    const mixed = recorder();
    drawTapes(mixed.ctx, tapes, (t) => (t.card_id === "open" ? "revealed" : "none"));
    expect(mixed.calls).toEqual(["fill:#f9e2af@0.15", "dash:2", "stroke:#f9e2af", "dash:0"]);
  });

  test("a revealed tape is a faint fill with a dashed outline", () => {
    const { ctx, calls } = recorder();
    drawTapes(ctx, [tape("t")], () => "revealed");
    expect(calls).toEqual(["fill:#f9e2af@0.15", "dash:2", "stroke:#f9e2af", "dash:0"]);
  });

  test("drawCoveredTapes covers only the visible tape that is not skipped", () => {
    const { ctx, calls } = recorder();
    const blocks: Block[] = [
      tape("in"),
      tape("skipped"),
      tape("far", { x: 1000, y: 1000 }),
    ];
    drawCoveredTapes(ctx, blocks, boundsFromRect(-10, -10, 200, 100), new Set(["skipped"]));
    expect(calls).toEqual(["fill:#f9e2af@1"]);
  });
});

describe("formula drawing", () => {
  // Path2D is a browser type; the fake only has to keep the path data.
  beforeAll(() => vi.stubGlobal("Path2D", class { constructor(readonly d: string) {} }));
  afterAll(() => vi.unstubAllGlobals());

  let fake: FakeMathWorker;
  afterEach(() => uninstallFakeMath());
  const latex = "x";
  // Box 10 x 9 at font size 10 is the square's ink exactly, centred on (15, 24.5).
  const formula = (over: Record<string, unknown> = {}) =>
    ({ type: "Math", id: "m", x: 10, y: 20, width: 10, height: 9, latex, font_size: 10, color: "#112233", ...over }) as Block;
  const ink = (c: string) => `ink(${c})`;

  test("a pending formula draws nothing, and its typesetting starts", () => {
    fake = installFakeMath();
    const { ctx, calls } = recorder();
    drawBlock(ctx, formula(), assets, ink);
    expect(calls).toEqual([]);
    expect(fake.requests.map((r) => r.latex)).toEqual([latex]);
  });

  test("a ready formula is its paths, placed in the box and in the block's colour", () => {
    fake = installFakeMath();
    const { ctx, calls } = recorder();
    drawBlock(ctx, formula(), assets, ink);
    fake.answer(latex, { shape: SQUARE });
    drawBlock(ctx, formula(), assets, ink);
    expect(calls).toEqual(["transform:0.01,0,0,0.01,10,27", "fill:ink(#112233)@1"]);
  });

  test("a part with its own colour takes that colour", () => {
    fake = installFakeMath();
    const { ctx, calls } = recorder();
    drawBlock(ctx, formula({ latex: "red" }), assets, ink);
    fake.answer("red", { shape: { ...SQUARE, parts: [{ color: "#ff0000", d: SQUARE.parts[0].d }] } });
    drawBlock(ctx, formula({ latex: "red" }), assets, ink);
    expect(calls.at(-1)).toBe("fill:ink(#ff0000)@1");
  });

  test("text the TeX font lacks is drawn with a system font, in the shape's units", () => {
    fake = installFakeMath();
    const { ctx, calls } = recorder();
    drawBlock(ctx, formula({ latex: "cjk" }), assets, ink);
    fake.answer("cjk", { shape: { ...SQUARE, texts: [{ x: 1, y: 2, size: 500, text: "日", color: null }] } });
    drawBlock(ctx, formula({ latex: "cjk" }), assets, ink);
    expect(calls.at(-1)).toBe("text:日@ink(#112233):500px sans-serif");
  });

  test("a failed formula shows its source in the error colour, in a dashed box", () => {
    fake = installFakeMath();
    const { ctx, calls } = recorder();
    drawBlock(ctx, formula({ latex: "\\frac{" }), assets, ink);
    fake.answer("\\frac{", { error: "Missing }" });
    drawBlock(ctx, formula({ latex: "\\frac{" }), assets, ink);
    expect(calls).toEqual([
      "dash:2",
      `rect:ink(${MATH_ERROR_COLOR})`,
      "dash:0",
      "clip",
      `text:\\frac{@ink(${MATH_ERROR_COLOR}):6px monospace`,
    ]);
  });
});

describe("stroke drawing", () => {
  // Outlines are built with Path2D, whose calls the fake only has to accept.
  beforeAll(() =>
    vi.stubGlobal(
      "Path2D",
      class {
        constructor(readonly d?: string) {}
        moveTo() {}
        lineTo() {}
        quadraticCurveTo() {}
        closePath() {}
      },
    ),
  );
  afterAll(() => vi.unstubAllGlobals());

  const stroke = (over: Record<string, unknown> = {}) =>
    ({
      type: "Stroke",
      id: "ink",
      points: [
        { x: 0, y: 0, pressure: 0.5 },
        { x: 10, y: 0, pressure: 0.5 },
      ],
      color: "#112233",
      thickness: 2,
      opacity: 1,
      ...over,
    }) as Block;

  test("a stroke is its outline filled, and never stroked", () => {
    const { ctx, calls } = recorder();
    drawBlock(ctx, stroke(), assets);
    expect(calls).toEqual(["fill:#112233@1"]);
  });

  test("drawn rough, a stroke is a stroked polyline in its colour, not filled", () => {
    const { ctx, calls } = recorder();
    drawBlock(ctx, stroke(), assets, undefined, false, false, undefined, 1);
    expect(calls).toEqual(["stroke:#112233"]);
  });

  test("drawn rough, a shape's fill is still filled", () => {
    const { ctx, calls } = recorder();
    drawBlock(ctx, stroke({ fill: "#abcdef", fill_opacity: 0.5 }), assets, undefined, false, false, undefined, 1);
    expect(calls).toEqual(["fill:#abcdef@0.5", "stroke:#112233"]);
  });

  test("drawBlocks and drawLayer pass the rough step on to their strokes", () => {
    const blocks = recorder();
    drawBlocks(blocks.ctx, [stroke()], assets, undefined, undefined, undefined, false, undefined, 1);
    expect(blocks.calls).toEqual(["stroke:#112233"]);

    const layer = recorder();
    drawLayer(layer.ctx, [stroke()], assets, undefined, false, undefined, 1);
    expect(layer.calls).toEqual(["stroke:#112233"]);
  });
});
