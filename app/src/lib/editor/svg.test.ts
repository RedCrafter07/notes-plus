import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Point, Stroke } from "#lib/tauri/bindings.ts";
import {
  centerLine,
  inputToPath,
  inputToPath2D,
  simplifyLine,
  smoothedToPath,
  smoothedToPath2D,
  strokeToPath,
  strokeToPath2D,
} from "./svg";
import { svgPathToPdf } from "./export/vectorPdf";
import { formatSize } from "#lib/util/format.ts";

// A curvy, unevenly sampled stroke, like fast handwriting.
const raw: Point[] = Array.from({ length: 40 }, (_, i) => ({
  x: i * 7 + (i % 3) * 2,
  y: Math.sin(i / 3) * 30,
  pressure: 0.5,
}));

const stroke = (points: Point[], smoothed: boolean): Stroke => ({
  id: "s",
  points,
  color: "#000",
  thickness: 4,
  opacity: 1,
  smoothed,
});

describe("pressure", () => {
  it("leaves a mouse stroke (constant 0.5) exactly as wide as without it", () => {
    expect(inputToPath(raw, 4, false, 0.65)).toBe(inputToPath(raw, 4, false, 0));
  });

  it("changes a pen stroke's outline when the pressure varies", () => {
    const pressed = raw.map((p, i) => ({ ...p, pressure: i < 20 ? 0.15 : 0.95 }));
    expect(inputToPath(pressed, 4, false, 0.65)).not.toBe(inputToPath(pressed, 4, false, 0));
  });
});

describe("formatSize", () => {
  it("shows whole sizes plainly and half sizes with one decimal", () => {
    expect(formatSize(4)).toBe("4");
    expect(formatSize(2.5)).toBe("2.5");
  });
});

describe("smoothed strokes", () => {
  it("draw their centre line exactly like the raw input", () => {
    const line = centerLine(raw, 4);
    expect(strokeToPath(stroke(line, true))).toBe(inputToPath(raw, 4, false));
  });

  it("keep their outline with pressure, too", () => {
    const pressed = raw.map((p, i) => ({ ...p, pressure: 0.2 + 0.6 * Math.sin(i / 8) ** 2 }));
    const line = centerLine(pressed, 4);
    expect(strokeToPath({ ...stroke(line, true), thinning: 0.65 })).toBe(
      inputToPath(pressed, 4, false, 0.65),
    );
  });

  it("are not smoothed again (a piece keeps its points)", () => {
    const line = centerLine(raw, 4);
    // Re-smoothing would move the points; drawing as-is must not.
    expect(centerLine(line, 4)).not.toEqual(line);
    expect(strokeToPath(stroke(line, true))).not.toBe(inputToPath(line, 4, false));
  });
});

describe("simplifyLine", () => {
  // Distance from p to the polyline `line`.
  const distTo = (p: Point, line: Point[]) => {
    let best = Infinity;
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
      best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
    }
    return best;
  };

  it("stores far fewer points than the resampled centre line, within the tolerance", () => {
    const line = centerLine(raw, 4);
    const simple = simplifyLine(line, 4);
    // 281 points down to about 80 on this tight curve (the raw input had 40).
    expect(simple.length).toBeLessThan(line.length / 3);
    expect(simple[0]).toBe(line[0]);
    expect(simple.at(-1)).toBe(line.at(-1));
    for (const p of line) expect(distTo(p, simple)).toBeLessThanOrEqual(4 * 0.04 + 1e-9);
  });

  it("keeps the points where the width changes with pressure", () => {
    const straight: Point[] = Array.from({ length: 50 }, (_, i) => ({
      x: i,
      y: 0,
      pressure: i < 25 ? 0.1 : 0.9,
    }));
    expect(simplifyLine(straight, 4, 0).length).toBe(2);
    expect(simplifyLine(straight, 4, 0.65).length).toBeGreaterThan(2);
  });
});

describe("stroke outline edge cases", () => {
  it("handles empty, single-point, and all-duplicate strokes without NaN or SVG arcs", () => {
    expect(inputToPath([], 4, false)).toBe("");
    for (const pts of [
      [{ x: 10, y: 20, pressure: 0.5 }],
      [
        { x: 10, y: 20, pressure: 0.5 },
        { x: 10, y: 20, pressure: 0.5 },
        { x: 10, y: 20, pressure: 0.5 },
      ],
    ]) {
      const d = inputToPath(pts, 4, false);
      expect(d).not.toBe("");
      expect(d).not.toContain("NaN");
      expect(d).not.toContain(" A ");
      const pdf = svgPathToPdf(d);
      expect(pdf).not.toBe("");
      expect(pdf).not.toContain("NaN");
    }
  });

  it("outlines sharp geometric shapes and hairpins cleanly for SVG and vector PDF", () => {
    const shapes: Point[][] = [
      // Rectangle
      [
        { x: 0, y: 0, pressure: 0.5 },
        { x: 60, y: 0, pressure: 0.5 },
        { x: 60, y: 40, pressure: 0.5 },
        { x: 0, y: 40, pressure: 0.5 },
        { x: 0, y: 0, pressure: 0.5 },
      ],
      // Hairpin V
      [
        { x: 0, y: 0, pressure: 0.5 },
        { x: 10, y: 40, pressure: 0.5 },
        { x: 12, y: 0, pressure: 0.5 },
      ],
      // 2-point line
      [
        { x: 0, y: 0, pressure: 0.5 },
        { x: 50, y: 25, pressure: 0.5 },
      ],
    ];
    for (const pts of shapes) {
      const d = smoothedToPath(pts, 4, 0);
      expect(d).not.toBe("");
      expect(d).not.toContain("NaN");
      const pdf = svgPathToPdf(d);
      expect(pdf).not.toBe("");
      expect(pdf).not.toContain("NaN");
    }
  });
});

/** Stands in for `Path2D` (not in Node) and records the calls it gets. */
class RecordingPath2D {
  commands: [string, ...number[]][] = [];
  moveTo(x: number, y: number) {
    this.commands.push(["M", x, y]);
  }
  lineTo(x: number, y: number) {
    this.commands.push(["L", x, y]);
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    this.commands.push(["Q", cx, cy, x, y]);
  }
  closePath() {
    this.commands.push(["Z"]);
  }
}

/** The commands of SVG path text, with the numbers of a repeated letter split out. */
function parseCommands(d: string): [string, ...number[]][] {
  const tokens = d.match(/[A-Za-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? [];
  const out: [string, ...number[]][] = [];
  let cmd = "";
  let i = 0;
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === "Z") out.push(["Z"]);
      continue;
    }
    // Numbers after a letter repeat that command's arguments.
    const size = cmd === "Q" ? 4 : 2;
    out.push([cmd, ...tokens.slice(i, i + size).map(Number)] as [string, ...number[]]);
    i += size;
  }
  return out;
}

describe("canvas outlines match the SVG text", () => {
  beforeEach(() => vi.stubGlobal("Path2D", RecordingPath2D));
  afterEach(() => vi.unstubAllGlobals());

  const commandsOf = (path: Path2D) => (path as unknown as RecordingPath2D).commands;

  // A dot, a two-point line, a curvy pressure stroke, a sharp corner, a
  // rectangle with long edges (the hybrid path), and empty input.
  const dot: Point[] = [{ x: 10.123, y: 20.456, pressure: 0.5 }];
  const pair: Point[] = [
    { x: 0, y: 0, pressure: 0.5 },
    { x: 50.5, y: 25.25, pressure: 0.5 },
  ];
  const curvy = raw.map((p, i) => ({ ...p, pressure: 0.2 + 0.6 * Math.sin(i / 8) ** 2 }));
  const corner: Point[] = [
    { x: 0, y: 0, pressure: 0.5 },
    { x: 10, y: 40, pressure: 0.5 },
    { x: 12, y: 0, pressure: 0.5 },
  ];
  const rectangle: Point[] = [
    { x: 0, y: 0, pressure: 0.5 },
    { x: 60, y: 0, pressure: 0.5 },
    { x: 60, y: 40, pressure: 0.5 },
    { x: 0, y: 40, pressure: 0.5 },
    { x: 0, y: 0, pressure: 0.5 },
  ];
  const fixtures: [string, Point[]][] = [
    ["a dot", dot],
    ["two points", pair],
    ["a curvy pressure stroke", curvy],
    ["a sharp corner", corner],
    ["a rectangle with long edges", rectangle],
    ["empty input", []],
  ];

  it.each(fixtures)("inputToPath2D draws the commands of the text for %s", (_, points) => {
    const d = inputToPath(points, 4, false, 0.65);
    expect(commandsOf(inputToPath2D(points, 4, 0.65))).toEqual(parseCommands(d));
  });

  it.each(fixtures)("smoothedToPath2D draws the commands of the text for %s", (_, points) => {
    const d = smoothedToPath(points, 4, 0.65);
    expect(commandsOf(smoothedToPath2D(points, 4, 0.65))).toEqual(parseCommands(d));
  });

  it("strokeToPath2D draws what strokeToPath draws, for both kinds of stroke", () => {
    const line = centerLine(curvy, 4);
    for (const s of [
      { ...stroke(curvy, false), thinning: 0.65 },
      { ...stroke(line, true), thinning: 0.65 },
    ]) {
      expect(commandsOf(strokeToPath2D(s))).toEqual(parseCommands(strokeToPath(s)));
    }
  });

  it("writes an empty input as no commands and an empty string", () => {
    expect(inputToPath([], 4, false)).toBe("");
    expect(commandsOf(inputToPath2D([], 4))).toEqual([]);
  });
});

describe("centerLine on unevenly spaced input", () => {
  // The turn of a fast zigzag from a Linux stylus: a run of closely spaced
  // points, then one long jump. A uniform Catmull-Rom spline bulged beside the
  // jump (2.5 units off the path); the centripetal one stays near it.
  const zigzag: Point[] = [
    [618.26, 598.84],
    [631.2, 583.75],
    [640.4, 575.77],
    [650.36, 571.88],
    [655.2, 575.02],
    [656.77, 585.04],
    [656.6, 598.61],
    [655.49, 611.3],
    [655.2, 624.4],
    [659.8, 626.91],
    [678.39, 605.53],
    [681.13, 601.75],
  ].map(([x, y]) => ({ x, y, pressure: 0.5 }));

  const distanceToSegment = (p: Point, a: Point, b: Point) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  };

  it("stays close to the path through its points", () => {
    const line = centerLine(zigzag, 4);
    const worst = Math.max(
      ...line.map((p) => Math.min(...zigzag.slice(1).map((b, i) => distanceToSegment(p, zigzag[i], b)))),
    );
    expect(worst).toBeLessThan(2);
  });

  it("keeps its end points and a pressure that follows the input", () => {
    const line = centerLine(
      zigzag.map((p, i) => ({ ...p, pressure: i / 11 })),
      4,
    );
    expect(line[0]).toMatchObject({ x: zigzag[0].x, y: zigzag[0].y });
    expect(line.at(-1)).toMatchObject({ x: zigzag[11].x, y: zigzag[11].y });
    for (let i = 1; i < line.length; i++) expect(line[i].pressure).toBeGreaterThanOrEqual(line[i - 1].pressure - 1e-9);
  });
});
