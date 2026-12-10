import { describe, expect, test } from "vitest";
import type { Block } from "#lib/tauri/bindings.ts";
import { boundsFromRect } from "#lib/util/canvasBounds.ts";
import type { TapeBlock } from "../tape";
import { drawBlock, drawBlocks, drawCoveredTapes, drawLayer, drawTapes } from "./draw";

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
