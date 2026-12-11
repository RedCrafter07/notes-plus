import type { Point } from "#lib/tauri/bindings.ts";
import type { StrokeBlock } from "../blocks";

/*
 * Test ink for the straighten tests (not a test file itself). Points sit on
 * the 2/3-unit grid WebView2 records pen input on at 150 %, unless `grid`
 * is 0, and noise is seeded, so every run draws the same ink.
 */

/** A small seeded random generator (0..1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Normal noise with deviation `sigma` from `rand` (Box–Muller). */
export function gauss(rand: () => number, sigma: number): number {
  const u = Math.max(rand(), 1e-12);
  return sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

let counter = 0;

export interface InkOptions {
  thickness?: number;
  opacity?: number;
  /** The input grid; 0 keeps exact coordinates. Default 2/3. */
  grid?: number;
  id?: string;
}

/** A raw stroke through `pts`, snapped to the input grid. */
export function ink(pts: readonly { x: number; y: number }[], o: InkOptions = {}): StrokeBlock {
  const grid = o.grid ?? 2 / 3;
  const snap = (v: number) => (grid > 0 ? Math.round(v / grid) * grid : v);
  const points: Point[] = pts.map((p) => ({ x: snap(p.x), y: snap(p.y), pressure: 0.5 }));
  return {
    type: "Stroke",
    id: o.id ?? `ink${++counter}`,
    points,
    color: "#000",
    thickness: o.thickness ?? 2,
    opacity: o.opacity ?? 1,
  };
}

/** `n + 1` points evenly along the segment from `a` to `b`. */
export function segment(a: { x: number; y: number }, b: { x: number; y: number }, n = 60): { x: number; y: number }[] {
  return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
}

/** `p` turned by `angle` (radians, clockwise on screen) about `c`. */
export function turned(p: { x: number; y: number }, angle: number, c = { x: 0, y: 0 }): { x: number; y: number } {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + cos * dx - sin * dy, y: c.y + sin * dx + cos * dy };
}

/** A rectangle drawn as 4 strokes, one per edge, turned by `angle` about its centre. */
export function rectangle(cx: number, cy: number, w: number, h: number, angle: number, o: InkOptions = {}): StrokeBlock[] {
  const c = { x: cx, y: cy };
  const corners = [
    { x: cx - w / 2, y: cy - h / 2 },
    { x: cx + w / 2, y: cy - h / 2 },
    { x: cx + w / 2, y: cy + h / 2 },
    { x: cx - w / 2, y: cy + h / 2 },
  ].map((p) => turned(p, angle, c));
  return corners.map((p, i) => ink(segment(p, corners[(i + 1) % 4]), o));
}

/** The same strokes moved by (dx, dy), keeping their ids (for "far away" tests). */
export function moved<T extends StrokeBlock>(strokes: readonly T[], dx: number, dy: number): T[] {
  return strokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) }));
}

export interface WritingOptions {
  x0?: number;
  y0?: number;
  /** Tilt in radians (clockwise on screen: + runs down to the right). */
  angle?: number;
  words?: number;
  /** Letters per word. */
  letters?: number;
  xHeight?: number;
  /** Deviation of the hand's noise per point. */
  noise?: number;
  /** Share of letters with a descender (a loop and a hook to 0.6h below). */
  descenders?: number;
  /** Share of letters that are an i (a stem and a dot 0.6h above the body). */
  dots?: number;
  /** Share of letters that are an ascender stick 2h tall. */
  ascenders?: number;
  /** Moves word `word` by `dy` across the line (− = up). */
  shift?: { word: number; dy: number };
  seed?: number;
  thickness?: number;
}

export interface WritingFixture {
  strokes: StrokeBlock[];
  /** Stroke ids by word. */
  words: string[][];
  /** Each i: its dot and its stem. */
  dots: { dot: string; stem: string }[];
  /** Ids of descender hooks. */
  hooks: string[];
}

/**
 * A line of letter-like strokes: loops left open by 1.5 units, ascender
 * sticks of 2h, descender hooks to 0.6h below, i-dots 0.6h above the body,
 * word gaps of 1.2h and letter gaps of 0.25h, on the 2/3 grid. The baseline
 * runs from (x0, y0) at `angle`.
 */
export function writingLine(o: WritingOptions = {}): WritingFixture {
  const h = o.xHeight ?? 10;
  const rand = mulberry32(o.seed ?? 1);
  const noise = o.noise ?? 0;
  const angle = o.angle ?? 0;
  const thickness = o.thickness ?? 2;
  const place = (p: { x: number; y: number }) => {
    const q = turned({ x: p.x + gauss(rand, noise), y: p.y + gauss(rand, noise) }, angle);
    return { x: q.x + (o.x0 ?? 0), y: q.y + (o.y0 ?? 0) };
  };
  const out: WritingFixture = { strokes: [], words: [], dots: [], hooks: [] };
  const add = (pts: { x: number; y: number }[], word: string[]) => {
    const s = ink(pts.map(place), { thickness });
    out.strokes.push(s);
    word.push(s.id);
    return s.id;
  };
  // An o: an ellipse 0.6h wide, from the top right round to just short of it.
  const loop = (x: number, dy: number) => {
    const rx = 0.3 * h;
    const ry = 0.5 * h;
    const gap = 1.5 / ry; // radians, about 1.5 units of arc at the top
    return Array.from({ length: 33 }, (_, i) => {
      const t = -Math.PI / 2 + gap / 2 + ((2 * Math.PI - gap) * i) / 32;
      return { x: x + rx + rx * Math.cos(t), y: dy - ry + ry * Math.sin(t) };
    });
  };

  let x = 0;
  for (let w = 0; w < (o.words ?? 4); w++) {
    const word: string[] = [];
    const dy = o.shift?.word === w ? o.shift.dy : 0;
    for (let l = 0; l < (o.letters ?? 5); l++) {
      const r = rand();
      const desc = o.descenders ?? 0;
      const dot = o.dots ?? 0;
      const asc = o.ascenders ?? 0.2;
      if (r < desc) {
        add(loop(x, dy), word);
        const hook = Array.from({ length: 21 }, (_, i) => {
          const t = i / 20;
          // Down the right side of the loop, then curling left under the line.
          return t < 0.7
            ? { x: x + 0.6 * h, y: dy - 0.5 * h + (t / 0.7) * 1.1 * h }
            : { x: x + 0.6 * h - ((t - 0.7) / 0.3) * 0.6 * h, y: dy + 0.6 * h - ((t - 0.7) / 0.3) * 0.2 * h };
        });
        out.hooks.push(add(hook, word));
        x += 0.6 * h;
      } else if (r < desc + dot) {
        const stem = add(segment({ x, y: dy - h }, { x, y: dy }, 20), word);
        const d = add([{ x, y: dy - 1.6 * h }, { x: x + 0.3, y: dy - 1.6 * h + 0.3 }], word);
        out.dots.push({ dot: d, stem });
      } else if (r < desc + dot + asc) {
        add(segment({ x, y: dy - 2 * h }, { x, y: dy }, 30), word);
      } else {
        add(loop(x, dy), word);
        x += 0.6 * h;
      }
      x += 0.25 * h;
    }
    out.words.push(word);
    x += 1.2 * h - 0.25 * h;
  }
  return out;
}

/** One cursive stroke of `humps` arches (like "mmmm"), h tall and 0.8h wide each. */
export function cursiveWord(humps: number, o: { angle?: number; xHeight?: number; noise?: number; seed?: number } = {}): StrokeBlock {
  const h = o.xHeight ?? 10;
  const rand = mulberry32(o.seed ?? 1);
  const pts: { x: number; y: number }[] = [];
  const n = humps * 24;
  for (let i = 0; i <= n; i++) {
    const t = i / 24;
    pts.push({ x: t * 0.8 * h, y: -h * Math.abs(Math.sin(Math.PI * t)) });
  }
  return ink(pts.map((p) => turned({ x: p.x + gauss(rand, o.noise ?? 0), y: p.y + gauss(rand, o.noise ?? 0) }, o.angle ?? 0)));
}
