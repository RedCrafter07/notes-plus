import { describe, expect, it } from "vitest";
import { centerLine } from "../svg";
import { gauss, ink, mulberry32, segment } from "./fixtures";
import { blendPoints, planSmoothing, smoothStroke } from "./smooth";

const maxAbsY = (pts: readonly { y: number }[]) => Math.max(...pts.map((p) => Math.abs(p.y)));

type Pt = { x: number; y: number };

/** One stroke through `pts` with noise of deviation `sigma`; closed, its last point is its first, the seam. */
function ring(pts: readonly Pt[], rand: () => number, sigma: number, close = true) {
  const noisy = pts.map((p) => ({ x: p.x + gauss(rand, sigma), y: p.y + gauss(rand, sigma) }));
  return ink(close ? [...noisy, noisy[0]] : noisy);
}

/** Points along the closed polygon through `vs` (its last vertex is its first), `n` per edge. */
function closedPath(vs: readonly Pt[], n = 40): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < vs.length; i++) out.push(...segment(vs[i], vs[i + 1], n).slice(0, -1));
  out.push(vs[vs.length - 1]);
  return out;
}

/** Distance from `p` to the nearest edge of the closed polygon `vs`. */
function distToEdges(p: Pt, vs: readonly Pt[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < vs.length; i++) {
    const a = vs[i];
    const dx = vs[i + 1].x - a.x;
    const dy = vs[i + 1].y - a.y;
    const f = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(p.x - a.x - f * dx, p.y - a.y - f * dy));
  }
  return best;
}

describe("smoothStroke", () => {
  it("20: a wobbly line straightens at 1, half way at 0.5, keeps its ends, and is simplified", () => {
    const s = ink(Array.from({ length: 401 }, (_, i) => ({ x: i * 0.5, y: 2 * Math.sin((2 * Math.PI * i * 0.5) / 25) })));
    const plan = planSmoothing([s]).get(s.id);
    expect(plan).toBeDefined();
    expect(maxAbsY(smoothStroke(s, plan!, 1).points)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(maxAbsY(smoothStroke(s, plan!, 0.5).points) - 1)).toBeLessThanOrEqual(0.15);
    for (const k of [0.25, 0.5, 1]) {
      const out = smoothStroke(s, plan!, k).points;
      expect(out[0].x).toBeCloseTo(s.points[0].x, 9);
      expect(out[0].y).toBeCloseTo(s.points[0].y, 9);
      expect(out[out.length - 1].x).toBeCloseTo(s.points[s.points.length - 1].x, 9);
      expect(out[out.length - 1].y).toBeCloseTo(s.points[s.points.length - 1].y, 9);
    }
    expect(smoothStroke(s, plan!, 1).points.length).toBeLessThan(centerLine(s.points, s.thickness).length);
  });

  it("21: a noisy semicircle stays an arc, with the ends fixed and the sagitta kept", () => {
    const rand = mulberry32(21);
    const s = ink(
      Array.from({ length: 157 }, (_, i) => {
        const th = -Math.PI / 2 + (Math.PI * i) / 156;
        return { x: 50 * Math.cos(th) + gauss(rand, 0.8), y: 50 * Math.sin(th) + gauss(rand, 0.8) };
      }),
    );
    const plan = planSmoothing([s]).get(s.id);
    expect(plan).toBeDefined();
    const out = smoothStroke(s, plan!, 1).points;
    expect(out[0].x).toBeCloseTo(s.points[0].x, 9);
    expect(out[0].y).toBeCloseTo(s.points[0].y, 9);
    // The ends are pinned to the noisy input and carry their noise a little way in.
    const inner = out.slice(Math.ceil(out.length * 0.1), Math.floor(out.length * 0.9));
    const radial = Math.max(...inner.map((p) => Math.abs(Math.hypot(p.x, p.y) - 50)));
    expect(radial).toBeLessThanOrEqual(0.6);
    const sagitta = Math.max(...out.map((p) => p.x));
    expect(Math.abs(sagitta - 50) / 50).toBeLessThan(0.02);
  });

  it("22: a hand-drawn L keeps its corner, and each edge is straight", () => {
    const rand = mulberry32(22);
    const edges = [...segment({ x: 0, y: 0 }, { x: 100, y: 0 }, 140), ...segment({ x: 100, y: 0 }, { x: 100, y: 100 }, 140).slice(1)];
    const s = ink(edges.map((p) => ({ x: p.x + gauss(rand, 0.4), y: p.y + gauss(rand, 0.4) })));
    const plan = planSmoothing([s]).get(s.id);
    expect(plan).toBeDefined();
    const out = smoothStroke(s, plan!, 1).points;
    let c = 0;
    for (let i = 1; i < out.length; i++) {
      if (Math.hypot(out[i].x - 100, out[i].y) < Math.hypot(out[c].x - 100, out[c].y)) c = i;
    }
    // The corner stays on the drawn centre line, which itself rounds the vertex by about 0.9.
    // The corner is a point of the drawn centre line, which rounds the vertex: within one pen width.
    expect(Math.hypot(out[c].x - 100, out[c].y)).toBeLessThanOrEqual(1.5);
    const lineDist = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) =>
      Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
    for (let i = 0; i <= c; i++) expect(lineDist(out[i], out[0], out[c])).toBeLessThanOrEqual(0.05);
    for (let i = c; i < out.length; i++) expect(lineDist(out[i], out[c], out[out.length - 1])).toBeLessThanOrEqual(0.05);
  });

  it("23: a drawn arc is planned; writing is kept out by session.ts, not here", () => {
    const arc = ink(Array.from({ length: 157 }, (_, i) => {
      const th = -Math.PI / 2 + (Math.PI * i) / 156;
      return { x: 50 * Math.cos(th), y: 50 * Math.sin(th) };
    }));
    expect(planSmoothing([arc]).has(arc.id)).toBe(true);
  });

  it("24: short and filled strokes are not planned, and a loop is", () => {
    const short = ink(segment({ x: 0, y: 0 }, { x: 12, y: 0 }, 12));
    expect(planSmoothing([short]).size).toBe(0);
    const filled = { ...ink(segment({ x: 0, y: 0 }, { x: 0, y: 100 }, 100)), fill: "#f00" };
    expect(planSmoothing([filled]).size).toBe(0);
    const rand = mulberry32(24);
    const loop = ring(Array.from({ length: 128 }, (_, i) => {
      const th = (2 * Math.PI * i) / 128;
      return { x: 40 * Math.cos(th), y: 40 * Math.sin(th) };
    }), rand, 0.5);
    expect(planSmoothing([loop]).has(loop.id)).toBe(true);
  });

  it("does not plan a raw line that is already straight", () => {
    expect(planSmoothing([ink(segment({ x: 0, y: 0 }, { x: 200, y: 0 }, 200))]).size).toBe(0);
  });

  it("25: a snapped two-point line is not planned", () => {
    const line = { ...ink([{ x: 0, y: 0 }, { x: 100, y: 0 }]), smoothed: true };
    expect(planSmoothing([line]).size).toBe(0);
  });

  it("26: blended points keep the source pressure at each index", () => {
    const base = ink(Array.from({ length: 201 }, (_, i) => ({ x: i * 0.5, y: 2 * Math.sin((2 * Math.PI * i * 0.5) / 25) })));
    const s = { ...base, points: base.points.map((p, i) => ({ ...p, pressure: ((i % 5) + 1) / 6 })) };
    const plan = planSmoothing([s]).get(s.id)!;
    const blended = blendPoints(plan, 0.5);
    expect(blended.length).toBe(plan.source.length);
    blended.forEach((p, i) => expect(p.pressure).toBe(plan.source[i].pressure));
    expect(blended.some((p, i) => Math.abs(p.y - plan.source[i].y) > 0.1)).toBe(true);
  });

  it("returns the stroke itself at strength 0, and a new id once it changes", () => {
    const s = ink(Array.from({ length: 401 }, (_, i) => ({ x: i * 0.5, y: 2 * Math.sin((2 * Math.PI * i * 0.5) / 25) })));
    const plan = planSmoothing([s]).get(s.id)!;
    expect(smoothStroke(s, plan, 0)).toBe(s);
    const out = smoothStroke(s, plan, 1);
    expect(out.id).not.toBe(s.id);
    expect(out.smoothed).toBe(true);
  });
});

describe("closed strokes and long wobbles", () => {
  const shapes: { name: string; path: Pt[]; corners: Pt[]; close?: boolean }[] = [
    {
      name: "a box started at a corner",
      path: closedPath([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }]),
      corners: [{ x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }],
    },
    {
      name: "a box started mid-edge",
      path: closedPath([{ x: 100, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }, { x: 100, y: 0 }]),
      corners: [{ x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }],
    },
    {
      name: "a box that overshoots its start",
      // The tail runs 30 past its start: longer than the corner window (about 3 % of the length). A shorter
      // tail is one corner with the start one, and its corner is rounded by about 3 (see editor.md).
      path: closedPath([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }, { x: 30, y: 0 }]),
      corners: [{ x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }],
      close: false,
    },
    {
      name: "a triangle",
      path: closedPath([{ x: 0, y: 0 }, { x: 180, y: 0 }, { x: 90, y: 150 }, { x: 0, y: 0 }]),
      corners: [{ x: 180, y: 0 }, { x: 90, y: 150 }],
    },
  ];

  for (const { name, path, corners, close } of shapes) {
    it(`${name}: edges stay straight, corners stay, the start stays put`, () => {
      const s = ring(path, mulberry32(31), 0.5, close);
      const plan = planSmoothing([s]).get(s.id);
      expect(plan).toBeDefined();
      const out = smoothStroke(s, plan!, 1).points;
      expect(out[0].x).toBeCloseTo(s.points[0].x, 9);
      expect(out[0].y).toBeCloseTo(s.points[0].y, 9);
      const polygon = path.filter((_, i) => i % 40 === 0 || i === path.length - 1);
      for (const p of out) expect(distToEdges(p, polygon)).toBeLessThanOrEqual(1.5);
      for (const c of corners) {
        expect(Math.min(...out.map((p) => Math.hypot(p.x - c.x, p.y - c.y)))).toBeLessThanOrEqual(2.5);
      }
    });
  }

  it("a wobbly circle (r 80, +3 sin 7a) comes out round, and its start does not move", () => {
    const pts = Array.from({ length: 256 }, (_, i) => {
      const a = (2 * Math.PI * i) / 256;
      const r = 80 + 3 * Math.sin(7 * a);
      return { x: r * Math.cos(a), y: r * Math.sin(a) };
    });
    const s = ring(pts, mulberry32(32), 0.5);
    const plan = planSmoothing([s]).get(s.id);
    expect(plan).toBeDefined();
    const out = smoothStroke(s, plan!, 1).points;
    expect(out[0].x).toBeCloseTo(s.points[0].x, 9);
    expect(out[0].y).toBeCloseTo(s.points[0].y, 9);
    expect(Math.max(...out.map((p) => Math.abs(Math.hypot(p.x, p.y) - 80)))).toBeLessThanOrEqual(1);
  });

  it("a 150-long line with a wobble of 8 (two and a half waves) is planned, and comes out straight", () => {
    const s = ink(Array.from({ length: 301 }, (_, i) => ({ x: i * 0.5, y: 8 * Math.sin((2 * Math.PI * i * 0.5) / 60) })));
    const plan = planSmoothing([s]).get(s.id);
    expect(plan).toBeDefined();
    expect(maxAbsY(smoothStroke(s, plan!, 1).points)).toBeLessThanOrEqual(0.2);
  });
});
