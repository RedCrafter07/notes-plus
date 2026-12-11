import { describe, expect, it } from "vitest";
import type { MathBlock } from "#lib/tauri/bindings.ts";
import type { MathState } from "../render/math";
import {
  blockPopoverPlacement,
  decideMathCommit,
  failedMathSize,
  mathBlockAt,
  mathBlockFromEdit,
  mathBlockSize,
  type MathEdit,
} from "./mathEdit";
import type { MathShape } from "./mathShape";

// Ink from x -500 to 1500 (2000 wide) and from y -300 to 700 (1000 tall), in 1/1000 em.
const shape: MathShape = {
  width: 1000,
  ascent: 700,
  descent: 300,
  bounds: { x0: -500, y0: -300, x1: 1500, y1: 700 },
  parts: [],
  texts: [],
};
const ready: MathState = { status: "ready", shape };
const pending: MathState = { status: "pending" };
const failed: MathState = { status: "failed", error: "Undefined control sequence \\foo" };

const edit: MathEdit = { latex: "x^2", inline: false, x: 100, y: 200, fontSize: 40, color: "#000000" };
const stored: MathBlock = {
  id: "m1",
  x: 100,
  y: 200,
  width: 80,
  height: 40,
  latex: "x^2",
  font_size: 40,
  color: "#000000",
};

/** A state lookup that must not run, for the cases that never typeset. */
const never = (): MathState => {
  throw new Error("typeset should not be needed");
};

describe("mathBlockSize", () => {
  it("is the ink extents at the font size", () => {
    // 2000 × 40/1000 = 80 wide, 1000 × 40/1000 = 40 tall.
    expect(mathBlockSize(shape, 40)).toEqual({ width: 80, height: 40 });
  });

  it("scales with the font size", () => {
    expect(mathBlockSize(shape, 80)).toEqual({ width: 160, height: 80 });
  });
});

describe("failedMathSize", () => {
  it("grows with the source, capped, and stays a line tall", () => {
    const short = failedMathSize("a", 40);
    const long = failedMathSize("x".repeat(200), 40);
    expect(long.width).toBeGreaterThan(short.width);
    expect(long.width).toBe(failedMathSize("x".repeat(40), 40).width);
    expect(short.height).toBeCloseTo(56);
  });
});

describe("decideMathCommit", () => {
  it("a new formula with nothing typed creates nothing", () => {
    expect(decideMathCommit({ ...edit, latex: "  \n " }, undefined, never, false)).toEqual({ kind: "none" });
  });

  it("an emptied formula is deleted", () => {
    expect(decideMathCommit({ ...edit, latex: "  " }, stored, never, false)).toEqual({ kind: "delete" });
  });

  it("an unchanged edit writes nothing and never typesets", () => {
    expect(decideMathCommit(edit, stored, never, false)).toEqual({ kind: "none" });
  });

  it("a changed colour, size, style or place is a change", () => {
    const changed = (e: Partial<MathEdit>) => decideMathCommit({ ...edit, ...e }, stored, () => ready, false);
    expect(changed({ color: "#ff0000" }).kind).toBe("write");
    expect(changed({ fontSize: 56 }).kind).toBe("write");
    expect(changed({ inline: true }).kind).toBe("write");
    expect(changed({ x: 101 }).kind).toBe("write");
  });

  it("waits while the shape is still typesetting", () => {
    expect(decideMathCommit(edit, undefined, () => pending, false)).toEqual({ kind: "wait" });
    expect(decideMathCommit(edit, undefined, () => pending, true)).toEqual({ kind: "wait" });
  });

  it("writes the box from the shape once it is ready", () => {
    expect(decideMathCommit(edit, undefined, () => ready, false)).toEqual({ kind: "write", width: 80, height: 40 });
  });

  it("an explicit Done keeps the editor open with the message", () => {
    expect(decideMathCommit(edit, undefined, () => failed, false)).toEqual({
      kind: "keepOpen",
      error: failed.status === "failed" ? failed.error : "",
    });
  });

  it("a leaving route stores a failed new formula with a box for its source", () => {
    const got = decideMathCommit(edit, undefined, () => failed, true);
    expect(got).toEqual({ kind: "write", ...failedMathSize("x^2", 40) });
  });

  it("a leaving route keeps an edited formula's box when its source fails", () => {
    const got = decideMathCommit({ ...edit, latex: "\\foo" }, stored, () => failed, true);
    expect(got).toEqual({ kind: "write", width: 80, height: 40 });
  });
});

describe("mathBlockFromEdit", () => {
  it("makes a new block with its own id, the box given and the trimmed source", () => {
    const a = mathBlockFromEdit(edit, "x^2", { width: 80, height: 40 });
    const b = mathBlockFromEdit(edit, "x^2", { width: 80, height: 40 });
    expect(a.type).toBe("Math");
    expect(a.id).not.toBe(b.id);
    expect(a).toMatchObject({ x: 100, y: 200, width: 80, height: 40, latex: "x^2", font_size: 40, color: "#000000" });
  });

  it("keeps the rotation and leaves the display style absent", () => {
    const a = mathBlockFromEdit({ ...edit, rotation: 0.5 }, "x^2", { width: 80, height: 40 });
    expect(a.rotation).toBe(0.5);
    expect("inline" in a).toBe(false);
  });

  it("stores inline as true only when inline", () => {
    const a = mathBlockFromEdit({ ...edit, inline: true }, "x^2", { width: 80, height: 40 });
    expect(a.inline).toBe(true);
  });
});

describe("mathBlockAt", () => {
  const block: MathBlock = { ...stored, width: 100, height: 40 };

  it("hits inside the box and misses outside it", () => {
    expect(mathBlockAt(block, { x: 150, y: 210 })).toBe(true);
    expect(mathBlockAt(block, { x: 99, y: 210 })).toBe(false);
  });

  it("follows the block's rotation", () => {
    // Quarter turn about the centre (150, 220): a point 40 right of the centre is now below it.
    const turned = { ...block, rotation: Math.PI / 2 };
    expect(mathBlockAt(turned, { x: 150 + 35, y: 220 })).toBe(false);
    expect(mathBlockAt(turned, { x: 150, y: 220 + 35 })).toBe(true);
  });
});

describe("blockPopoverPlacement", () => {
  // A 1200 x 600 window, the canvas 56 px down from its top (below the tab bar).
  const viewport = { top: 0, height: 600, width: 1200 };
  const origin = { left: 0, top: 56 };

  it("places the popover in window pixels: the canvas origin is added", () => {
    // The formula's top is 200 px down the canvas, so 256 px down the window; 40 px tall; 12 px gap.
    const box = blockPopoverPlacement({ x: 100, y: 200 }, origin, 40, viewport, 352, 200);
    expect(box.top).toBe(256 + 40 + 12);
    expect(box.left).toBe(100);
  });

  it("keeps the popover's bottom inside the window when the formula is near the bottom", () => {
    const box = blockPopoverPlacement({ x: 300, y: 500 }, origin, 100, viewport, 352, 200);
    expect(box.top + box.maxHeight).toBe(600 - 12);
    expect(box.top).toBeGreaterThanOrEqual(12);
  });

  it("stays above the on-screen keyboard", () => {
    const keyboard = { top: 0, height: 400, width: 1200 };
    const box = blockPopoverPlacement({ x: 300, y: 200 }, origin, 40, keyboard, 352, 200);
    expect(box.top + box.maxHeight).toBe(400 - 12);
  });

  it("adds the canvas's left edge", () => {
    const box = blockPopoverPlacement({ x: 100, y: 200 }, { left: 40, top: 56 }, 40, viewport, 352, 200);
    expect(box.left).toBe(140);
  });
});
