import { describe, expect, it } from "vitest";
import type { Block } from "#lib/tauri/bindings.ts";
import { layoutRichText } from "../text";
import type { ImageBlock, StrokeBlock } from "../blocks";
import { gauss, ink, mulberry32, rectangle, writingLine } from "./fixtures";
import { LEVEL_MIN_TURN, levelBlock, levelTurn } from "./level";
import { planWriting } from "./writing";

const deg = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

/** The levelling turn about `c`, as the lasso applies it. */
const about = (c: { x: number; y: number }, angle: number) => ({ from: c, to: c, scale: 1, angle });

/** How far a straight stroke is from the nearest axis, in degrees. */
function offAxis(s: StrokeBlock): number {
  const a = s.points[0];
  const b = s.points[s.points.length - 1];
  const angle = toDeg(Math.atan2(b.y - a.y, b.x - a.x));
  const r = ((angle % 90) + 90) % 90;
  return Math.min(r, 90 - r);
}

describe("levelTurn from the edges of ink", () => {
  it("levels a rectangle tilted 12°", () => {
    const t = levelTurn(rectangle(200, 150, 120, 80, deg(12)), null)!;
    expect(t.basis).toBe("edges");
    expect(Math.abs(toDeg(t.turn) + 12)).toBeLessThanOrEqual(0.2);
  });

  it("turns a rectangle tilted 50° on to 90°, so every edge is on an axis", () => {
    const rect = rectangle(200, 150, 120, 80, deg(50));
    const t = levelTurn(rect, null)!;
    expect(Math.abs(toDeg(t.turn) - 40)).toBeLessThanOrEqual(0.2);
    const levelled = rect.map((s) => levelBlock(s, about({ x: 200, y: 150 }, t.turn)) as StrokeBlock);
    for (const s of levelled) {
      expect(s.smoothed).toBe(true);
      expect(offAxis(s)).toBeLessThanOrEqual(0.2);
    }
  });

  it("finds no direction in a circle, a scribble or dots", () => {
    const circle = ink(Array.from({ length: 200 }, (_, i) => ({ x: 100 + 40 * Math.cos((i / 199) * 2 * Math.PI), y: 100 + 40 * Math.sin((i / 199) * 2 * Math.PI) })));
    expect(levelTurn([circle], null)).toBeNull();

    const rand = mulberry32(7);
    let p = { x: 0, y: 0 };
    const walk = [p];
    for (let i = 0; i < 60; i++) {
      const a = rand() * 2 * Math.PI;
      p = { x: p.x + 8 * Math.cos(a), y: p.y + 8 * Math.sin(a) };
      walk.push(p);
    }
    expect(levelTurn([ink(walk)], null)).toBeNull();

    const dots = [ink([{ x: 10, y: 10 }]), ink([{ x: 30, y: 12 }]), ink([{ x: 50, y: 9 }, { x: 50, y: 9 }])];
    expect(levelTurn(dots, null)).toBeNull();
  });

  it("calls a tilt of 0.01° level", () => {
    const t = levelTurn(rectangle(200, 150, 120, 80, deg(0.01), { grid: 0 }), null)!;
    expect(Math.abs(t.turn)).toBeLessThan(LEVEL_MIN_TURN);
  });

  it("ignores wobble on hand-drawn edges", () => {
    const rand = mulberry32(3);
    const wobbly = rectangle(0, 0, 160, 100, deg(-7)).map((s) =>
      ink(s.points.map((q) => ({ x: q.x + gauss(rand, 0.4), y: q.y + gauss(rand, 0.4) }))),
    );
    const t = levelTurn(wobbly, null)!;
    expect(Math.abs(toDeg(t.turn) - 7)).toBeLessThanOrEqual(0.3);
  });
});

describe("levelTurn and levelBlock for one framed block", () => {
  const image = (rotation: number): ImageBlock => ({ type: "Image", id: "i", asset: "a", x: 100, y: 50, width: 200, height: 120, rotation });

  it("straightens an image at 0.2 rad about its centre", () => {
    const b = image(0.2);
    const t = levelTurn([b], null)!;
    expect(t.basis).toBe("block");
    const out = levelBlock(b, about({ x: 200, y: 110 }, t.turn));
    expect(out.type === "Image" && out.rotation).toBeFalsy();
    expect("rotation" in out).toBe(false);
    if (out.type !== "Image") throw new Error("image expected");
    expect(Math.abs(out.x + out.width / 2 - 200)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs(out.y + out.height / 2 - 110)).toBeLessThanOrEqual(1e-9);
    expect(out.id).not.toBe(b.id);
  });

  it("stores exactly π/2 for an image at 1.5 rad", () => {
    const b = image(1.5);
    const t = levelTurn([b], null)!;
    const out = levelBlock(b, about({ x: 200, y: 110 }, t.turn));
    expect(out.type === "Image" && out.rotation).toBe(Math.PI / 2);
  });

  it("straightens text at -0.05 about its centre", () => {
    const text: Block = { type: "Text", id: "t", x: 10, y: 20, width: 200, text: "Hello", font_size: 16, color: "#000", rotation: -0.05 };
    const h = layoutRichText(text).height;
    const c = { x: 10 + 100, y: 20 + h / 2 };
    const t = levelTurn([text], null)!;
    expect(t.turn).toBeCloseTo(0.05, 12);
    const out = levelBlock(text, about(c, t.turn));
    if (out.type !== "Text") throw new Error("text expected");
    expect("rotation" in out).toBe(false);
    expect(Math.abs(out.x + out.width / 2 - c.x)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs(out.y + layoutRichText(out).height / 2 - c.y)).toBeLessThanOrEqual(1e-9);
  });

  it("levels several images by their shared tilt", () => {
    const a: Block = { ...image(0.05), id: "a" };
    const b: Block = { ...image(0.06), id: "b", x: 400 };
    const t = levelTurn([a, b], null)!;
    expect(t.basis).toBe("blocks");
    expect(t.turn).toBeGreaterThan(-0.06);
    expect(t.turn).toBeLessThan(-0.05);
  });
});

describe("levelTurn from writing", () => {
  it("levels writing tilted 7° by its lines", () => {
    const { strokes } = writingLine({ angle: deg(7), noise: 0.4, dots: 0.2, descenders: 0.2, seed: 8 });
    const t = levelTurn(strokes, planWriting(strokes))!;
    expect(t.basis).toBe("writing");
    expect(Math.abs(toDeg(t.turn) + 7)).toBeLessThanOrEqual(0.3);
  });

  it("turns text with the writing it sits in", () => {
    const { strokes } = writingLine({ angle: deg(4), noise: 0.4, seed: 12 });
    const text: Block = { type: "Text", id: "t", x: 0, y: 20, width: 120, text: "Note", font_size: 16, color: "#000" };
    const t = levelTurn([text, ...strokes], planWriting(strokes))!;
    expect(t.basis).toBe("writing");
    expect(Math.abs(toDeg(t.turn) + 4)).toBeLessThanOrEqual(0.3);
    const out = levelBlock(text, about({ x: 100, y: 0 }, t.turn));
    expect(out.type === "Text" && out.rotation).toBeCloseTo(t.turn, 12);
  });
});
