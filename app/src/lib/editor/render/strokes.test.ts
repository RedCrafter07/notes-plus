import { describe, expect, test } from "vitest";
import type { Block } from "#lib/tauri/bindings.ts";
import { strokeRough } from "./strokes";

/*
 * A recording context: each path call is logged, and save/restore keep a
 * real stack of the line state, so a test can see whether a call left it changed.
 */
function fakeCtx() {
  const calls: string[] = [];
  const saved: [number, string, string][] = [];
  const ctx = {
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    strokeStyle: "#000000",
    save() {
      saved.push([ctx.lineWidth, ctx.lineCap, ctx.lineJoin]);
    },
    restore() {
      [ctx.lineWidth, ctx.lineCap, ctx.lineJoin] = saved.pop()!;
    },
    beginPath() {
      calls.push("begin");
    },
    moveTo(x: number, y: number) {
      calls.push(`move ${x},${y}`);
    },
    lineTo(x: number, y: number) {
      calls.push(`line ${x},${y}`);
    },
    stroke() {
      calls.push(`stroke ${ctx.strokeStyle} w${ctx.lineWidth} ${ctx.lineCap} ${ctx.lineJoin}`);
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, state: ctx, calls };
}

const stroke = (points: [number, number, number][], over: Record<string, unknown> = {}) =>
  ({
    type: "Stroke",
    id: "s",
    points: points.map(([x, y, pressure]) => ({ x, y, pressure })),
    color: "#000000",
    thickness: 10,
    opacity: 1,
    ...over,
  }) as Extract<Block, { type: "Stroke" }>;

describe("strokeRough", () => {
  test("keeps the first point, points far enough apart to show, and the last", () => {
    const { ctx, calls } = fakeCtx();
    const s = stroke([
      [0, 0, 0.5],
      [0.1, 0, 0.5],
      [0.2, 0, 0.5],
      [5, 0, 0.5],
      [5.1, 0, 0.5],
      [10, 0, 0.5],
    ]);
    strokeRough(ctx, s, 1);
    expect(calls).toEqual(["begin", "move 0,0", "line 5,0", "line 10,0", "stroke #000000 w10.25 round round"]);
  });

  test("the last point is drawn even when it is too close to the one before to show", () => {
    const { ctx, calls } = fakeCtx();
    strokeRough(ctx, stroke([[0, 0, 0.5], [5, 0, 0.5], [5.2, 0, 0.5]]), 1);
    expect(calls.slice(0, 4)).toEqual(["begin", "move 0,0", "line 5,0", "line 5.2,0"]);
  });

  test("a single point is a dot: a zero-length line to itself, stroked", () => {
    const { ctx, calls } = fakeCtx();
    strokeRough(ctx, stroke([[3, 4, 0.5]]), 1);
    expect(calls).toEqual(["begin", "move 3,4", "line 3,4", "stroke #000000 w10.25 round round"]);
  });

  test("points that all coincide are still a dot", () => {
    const { ctx, calls } = fakeCtx();
    strokeRough(ctx, stroke([[3, 4, 0.5], [3, 4, 0.5], [3, 4, 0.5]]), 1);
    expect(calls).toEqual(["begin", "move 3,4", "line 3,4", "stroke #000000 w10.25 round round"]);
  });

  test("no points: nothing is drawn", () => {
    const { ctx, calls, state } = fakeCtx();
    strokeRough(ctx, stroke([]), 1);
    expect(calls).toEqual([]);
    expect([state.lineWidth, state.lineCap, state.lineJoin]).toEqual([1, "butt", "miter"]);
  });

  test("the width is the outline's width at mean pressure, scaled by thinning", () => {
    const { ctx, calls } = fakeCtx();
    // Mean pressure 0.75 with thinning 0.5: radius 10 * (0.5 - 0.5 * (0.5 - 0.75)) = 6.25.
    strokeRough(ctx, stroke([[0, 0, 0.5], [10, 0, 1]], { thinning: 0.5 }), 0);
    expect(calls.at(-1)).toBe("stroke #000000 w12.5 round round");
  });

  test("without thinning the width is the stroke's thickness", () => {
    const { ctx, calls } = fakeCtx();
    strokeRough(ctx, stroke([[0, 0, 0.1], [10, 0, 0.9]], { thinning: null }), 0);
    expect(calls.at(-1)).toBe("stroke #000000 w10 round round");
  });

  test("thin ink is widened by its share, thick ink by at most a quarter of an output pixel", () => {
    const width = (thickness: number, px: number) => {
      const { ctx, calls } = fakeCtx();
      strokeRough(ctx, stroke([[0, 0, 0.5], [90, 0, 0.5]], { thickness }), px);
      return Number(/ w([\d.]+) /.exec(calls.at(-1)!)![1]);
    };
    expect(width(2, 5)).toBeCloseTo(2.6);
    expect(width(24, 5)).toBeCloseTo(25.25);
  });

  test("uses the caller's stroke style and leaves the line state as it was", () => {
    const { ctx, calls, state } = fakeCtx();
    state.strokeStyle = "#ff0000";
    strokeRough(ctx, stroke([[0, 0, 0.5], [4, 0, 0.5]]), 0);
    expect(calls.at(-1)).toBe("stroke #ff0000 w10 round round");
    expect([state.lineWidth, state.lineCap, state.lineJoin, state.strokeStyle]).toEqual([
      1,
      "butt",
      "miter",
      "#ff0000",
    ]);
  });
});
