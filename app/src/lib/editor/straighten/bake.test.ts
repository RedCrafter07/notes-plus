import { describe, expect, it } from "vitest";
import type { Block, Point } from "#lib/tauri/bindings.ts";
import { mapPoint, transformBlock, type StrokeBlock } from "../blocks";
import { gridStep } from "../denoise";
import { centerLine } from "../svg";
import { bakeForRotation, bakeStroke } from "./bake";

const GRID = 2 / 3;
const snap = (v: number) => Math.round(v / GRID) * GRID;

/** A shallow arc as WebView2 records it: every point on the 2/3 px grid. */
function rawArc(): StrokeBlock {
  const points: Point[] = [];
  for (let i = 0; i <= 240; i++) {
    const t = i / 240;
    points.push({ x: snap(10 + 120 * t), y: snap(20 + 18 * Math.sin(Math.PI * t)), pressure: 0.5 });
  }
  return { type: "Stroke", id: "s", points, color: "#000", thickness: 1.2, opacity: 1, link: { id: "g", page: "p", label: "Page 2" } };
}

const turn = { from: { x: 70, y: 30 }, to: { x: 70, y: 30 }, scale: 1, angle: (3 * Math.PI) / 180 };

/** Distance from `p` to the polyline `line`. */
function toPolyline(p: Point, line: Point[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return best;
}

describe("bakeStroke", () => {
  it("documents the staircase: a small rotation breaks the input grid", () => {
    const s = rawArc();
    expect(gridStep(s.points)).toBeCloseTo(GRID, 3);
    const rotated = transformBlock(s, turn) as StrokeBlock;
    // `denoise` would smooth about 20 times less, and the steps would show.
    expect(gridStep(rotated.points)).toBeLessThan(0.05);
  });

  it("stores the drawn centre line, so a rotation keeps its look", () => {
    const s = rawArc();
    const baked = bakeStroke(s);
    expect(baked.smoothed).toBe(true);
    expect(baked.id).not.toBe(s.id);
    expect(baked.link).toEqual(s.link);
    expect(baked.points.length).toBeLessThan(centerLine(s.points, s.thickness).length);

    const rotated = (transformBlock(baked, turn) as StrokeBlock).points;
    const expected = centerLine(s.points, s.thickness).map((p) => ({ ...p, ...mapPoint(turn, p) }));
    // Both ways: every stored point is on the drawn line, and the drawn line
    // never strays from the stored one.
    for (const p of rotated) expect(toPolyline(p, expected)).toBeLessThanOrEqual(0.05);
    for (const p of expected) expect(toPolyline(p, rotated)).toBeLessThanOrEqual(0.05);
  });

  it("returns a smoothed stroke as it is", () => {
    const s: StrokeBlock = { ...rawArc(), smoothed: true };
    expect(bakeStroke(s)).toBe(s);
  });
});

describe("bakeForRotation", () => {
  it("bakes only ink that really turns", () => {
    const s = rawArc();
    expect(bakeForRotation(s, 0)).toBe(s);
    expect(bakeForRotation(s, 1e-9)).toBe(s);
    expect((bakeForRotation(s, 0.1) as StrokeBlock).smoothed).toBe(true);
    const image: Block = { type: "Image", id: "i", asset: "a", x: 0, y: 0, width: 10, height: 10 };
    expect(bakeForRotation(image, 0.1)).toBe(image);
  });
});
