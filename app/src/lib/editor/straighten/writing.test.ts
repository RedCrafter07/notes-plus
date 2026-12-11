import { describe, expect, it } from "vitest";
import type { StrokeBlock } from "../blocks";
import { cursiveWord, gauss, ink, moved, mulberry32, rectangle, segment, turned, writingLine } from "./fixtures";
import { planWriting, type WritingLine } from "./writing";

const deg = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;
const H = 10;

const idsOf = (line: WritingLine) => new Set([...line.words.flat(), ...line.riders]);

describe("planWriting: one line", () => {
  it("finds a line tilted 3°", () => {
    const { strokes } = writingLine({ angle: deg(3), words: 4, letters: 5, noise: 0.4, seed: 5 });
    const plan = planWriting(strokes);
    expect(plan.lines).toHaveLength(1);
    expect(Math.abs(toDeg(plan.lines[0].angle) - 3)).toBeLessThanOrEqual(0.3);
    expect(plan.lines[0].target).toBe(0);
    expect(plan.xHeight).toBeGreaterThan(0.7 * H);
    expect(plan.xHeight).toBeLessThan(1.3 * H);
  });

  it("is not misled by descenders and dots, and lifts no word", () => {
    const f = writingLine({ angle: deg(3), words: 4, letters: 5, noise: 0.4, descenders: 0.25, dots: 0.25, seed: 9 });
    expect(f.hooks.length).toBeGreaterThan(0);
    expect(f.dots.length).toBeGreaterThan(0);
    const plan = planWriting(f.strokes);
    expect(plan.lines).toHaveLength(1);
    const line = plan.lines[0];
    expect(Math.abs(toDeg(line.angle) - 3)).toBeLessThanOrEqual(0.3);
    for (const o of line.wordOffsets) expect(Math.abs(o)).toBeLessThanOrEqual(0.15 * H);
    // Every stroke, dots and hooks too, belongs to the line.
    expect(idsOf(line)).toEqual(new Set(f.strokes.map((s) => s.id)));
  });

  it("levels writing that runs down the page to vertical, not flat", () => {
    const { strokes } = writingLine({ angle: deg(92), noise: 0.4, seed: 2 });
    const plan = planWriting(strokes);
    expect(plan.lines).toHaveLength(1);
    const line = plan.lines[0];
    expect(line.target).toBe(Math.PI / 2);
    expect(Math.abs(toDeg(line.target - line.angle) + 2)).toBeLessThanOrEqual(0.3);
  });

  it("finds one long cursive word", () => {
    const plan = planWriting([cursiveWord(8, { angle: deg(5), noise: 0.3 })]);
    expect(plan.lines).toHaveLength(1);
    expect(Math.abs(toDeg(plan.lines[0].angle) - 5)).toBeLessThanOrEqual(0.5);
  });

  it("finds no line in a single o", () => {
    const { strokes } = writingLine({ words: 1, letters: 1, ascenders: 0 });
    expect(planWriting(strokes).lines).toHaveLength(0);
  });

  it("leaves writing tilted 30° alone, as deliberate", () => {
    const { strokes } = writingLine({ angle: deg(30), noise: 0.4, seed: 4 });
    expect(planWriting(strokes).lines).toHaveLength(0);
  });

  it("gives the same answer far from the origin", () => {
    const { strokes } = writingLine({ angle: deg(3), words: 4, letters: 5, noise: 0.4, seed: 5 });
    const near = planWriting(strokes).lines[0];
    const far = planWriting(moved(strokes, 1e5, 1e5)).lines[0];
    expect(Math.abs(far.angle - near.angle)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs(far.pivot.x - 1e5 - near.pivot.x)).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(far.pivot.y - 1e5 - near.pivot.y)).toBeLessThanOrEqual(1e-6);
  });
});

describe("planWriting: several lines", () => {
  it("separates three lines at different tilts", () => {
    const tilts = [-2, 1, 4];
    const fixtures = tilts.map((t, i) => writingLine({ y0: i * 3 * H, angle: deg(t), noise: 0.4, dots: 0.15, seed: 20 + i }));
    const plan = planWriting(fixtures.flatMap((f) => f.strokes));
    expect(plan.lines).toHaveLength(3);
    const byY = [...plan.lines].sort((a, b) => a.pivot.y - b.pivot.y);
    byY.forEach((line, i) => {
      expect(Math.abs(toDeg(line.angle) - tilts[i])).toBeLessThanOrEqual(0.3);
      expect(idsOf(line)).toEqual(new Set(fixtures[i].strokes.map((s) => s.id)));
    });
  });

  it("keeps two columns apart", () => {
    const left = [0, 1, 2].map((i) => writingLine({ y0: i * 3 * H, words: 2, letters: 4, noise: 0.4, angle: deg(2), seed: 40 + i }));
    const right = [0, 1, 2].map((i) =>
      writingLine({ x0: 200, y0: (i + 0.5) * 3 * H, words: 2, letters: 4, noise: 0.4, angle: deg(2), seed: 50 + i }),
    );
    const leftIds = new Set(left.flatMap((f) => f.strokes.map((s) => s.id)));
    const plan = planWriting([...left, ...right].flatMap((f) => f.strokes));
    expect(plan.lines).toHaveLength(6);
    for (const line of plan.lines) {
      const ids = [...idsOf(line)];
      const inLeft = ids.filter((id) => leftIds.has(id)).length;
      expect(inLeft === 0 || inLeft === ids.length).toBe(true);
    }
  });
});

describe("planWriting: diagrams", () => {
  const rand = mulberry32(11);
  const wobbly = (pts: { x: number; y: number }[], sigma: number) => pts.map((p) => ({ x: p.x + gauss(rand, sigma), y: p.y + gauss(rand, sigma) }));

  /** A one-stroke arrow: the shaft, then the head's two sides. */
  function arrow(a: { x: number; y: number }, b: { x: number; y: number }): StrokeBlock {
    const dir = Math.atan2(b.y - a.y, b.x - a.x);
    const side = (turn: number) => turned({ x: b.x + 12, y: b.y }, dir + turn, b);
    return ink([...segment(a, b, 40), ...segment(b, side(deg(150)), 6), ...segment(side(deg(150)), b, 6), ...segment(b, side(deg(-150)), 6)]);
  }

  it("finds no line in boxes, arrows and an arc", () => {
    const arc = ink(Array.from({ length: 61 }, (_, i) => ({ x: 300 + 40 * Math.cos(Math.PI + (Math.PI * i) / 60), y: 200 + 40 * Math.sin(Math.PI + (Math.PI * i) / 60) })));
    const strokes = [...rectangle(60, 60, 120, 120, 0), arrow({ x: 140, y: 60 }, { x: 220, y: 60 }), arrow({ x: 60, y: 140 }, { x: 60, y: 220 }), arc];
    expect(planWriting(strokes).lines).toHaveLength(0);
  });

  it("finds no line in a table", () => {
    const strokes: StrokeBlock[] = [];
    for (let i = 0; i < 4; i++) strokes.push(ink(wobbly(segment({ x: 0, y: i * 40 }, { x: 300, y: i * 40 }, 150), 0.5)));
    for (let i = 0; i < 4; i++) strokes.push(ink(wobbly(segment({ x: i * 100, y: 0 }, { x: i * 100, y: 120 }, 60), 0.5)));
    expect(planWriting(strokes).lines).toHaveLength(0);
  });

  it("finds no line in axes with ticks and a curve", () => {
    const strokes: StrokeBlock[] = [ink(segment({ x: 0, y: 200 }, { x: 200, y: 200 }, 100)), ink(segment({ x: 0, y: 0 }, { x: 0, y: 200 }, 100))];
    for (let i = 1; i <= 10; i++) {
      strokes.push(ink(segment({ x: i * 20, y: 198 }, { x: i * 20, y: 202 }, 4)));
      strokes.push(ink(segment({ x: -2, y: 200 - i * 20 }, { x: 2, y: 200 - i * 20 }, 4)));
    }
    strokes.push(ink(Array.from({ length: 101 }, (_, i) => ({ x: i * 1.9, y: 190 - 0.0045 * (i * 1.9) ** 2 }))));
    expect(planWriting(strokes).lines).toHaveLength(0);
  });
});
