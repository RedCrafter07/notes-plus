/*
 * A typeset formula as vector data: pure types and geometry, no MathJax and
 * no DOM, so the main thread and the tests can use it too.
 *
 * Coordinates are 1/1000 em, the unit of MathJax's SVG output, and they are
 * exactly that output's viewBox frame: the origin is the left end of the
 * baseline and y points down. `width` is the layout advance, `ascent` and
 * `descent` the layout box above and below the baseline. Ink that overhangs
 * that box is only in `bounds`, so an inline formula never moves its line.
 */

/** The longest LaTeX source that is typeset (characters). */
export const MAX_MATH_SOURCE = 10_000;

/** A filled outline. `color` null is the block's ink colour. */
export interface MathPart {
  color: string | null;
  /** Absolute M/L/Q/C/Z path data, nonzero fill. */
  d: string;
}

/** Text MathJax has no glyph for (CJK, Arabic), drawn with a system font. */
export interface MathText {
  x: number;
  y: number;
  /** Font size in the same units. */
  size: number;
  text: string;
  color: string | null;
}

export interface MathBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface MathShape {
  width: number;
  ascent: number;
  descent: number;
  /** Everything drawn, layout box included: the box to cull and hit-test with. */
  bounds: MathBox;
  parts: MathPart[];
  texts: MathText[];
}

/**
 * A failed typeset is either MathJax's message (English, it names the TeX that
 * is wrong) or a code, which the main thread words in the current language
 * (`failureText` in render/math.ts). The worker has no language to speak.
 */
export type MathErrorCode = "too-long" | "too-deep";

export type MathResult = { shape: MathShape } | { error: string } | { code: MathErrorCode };

export interface MathRequest {
  id: number;
  latex: string;
  inline: boolean;
}

/** What the worker posts: once it is ready, then one result per request. */
export type MathWorkerMessage = { ready: true } | { id: number; result: MathResult };

/* Affine matrix [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = readonly [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `m · n`: applies `n` first, then `m`. */
export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function applyMatrix(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;

function numbersIn(text: string): number[] {
  return (text.match(NUMBER) ?? []).map(Number);
}

/**
 * The matrix of an SVG `transform` attribute: the functions in order, each
 * applied after the ones before it in the text. Only the functions MathJax
 * writes are accepted; anything else is an error, not a guess.
 */
export function parseTransform(attr: string | null | undefined): Matrix {
  let m: Matrix = IDENTITY;
  if (!attr) return m;
  const fn = /\s*([a-zA-Z]+)\s*\(([^()]*)\)\s*,?/y;
  let pos = 0;
  while (pos < attr.length) {
    if (!attr.slice(pos).trim()) break;
    fn.lastIndex = pos;
    const found = fn.exec(attr);
    if (!found) throw new Error(`Bad transform: ${attr}`);
    m = multiply(m, transformFunction(found[1], numbersIn(found[2])));
    pos = fn.lastIndex;
  }
  return m;
}

function transformFunction(name: string, a: number[]): Matrix {
  if (name === "translate" && (a.length === 1 || a.length === 2)) return [1, 0, 0, 1, a[0], a[1] ?? 0];
  if (name === "scale" && (a.length === 1 || a.length === 2)) return [a[0], 0, 0, a[1] ?? a[0], 0, 0];
  if (name === "matrix" && a.length === 6) return [a[0], a[1], a[2], a[3], a[4], a[5]];
  throw new Error(`Unsupported transform: ${name}(${a.length} values)`);
}

type Token = { cmd: string } | { num: number };

/** Path data as commands and numbers. Compact forms such as `C218-11` and `.5.5` split correctly. */
function tokenize(d: string): Token[] {
  const tokens: Token[] = [];
  const token = /[\s,]*(?:([A-Za-z])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?))/y;
  let pos = 0;
  while (pos < d.length) {
    token.lastIndex = pos;
    const found = token.exec(d);
    if (!found) {
      if (!d.slice(pos).trim()) break;
      throw new Error(`Bad path data at ${pos}`);
    }
    tokens.push(found[1] !== undefined ? { cmd: found[1] } : { num: Number(found[2]) });
    pos = token.lastIndex;
  }
  return tokens;
}

/** Number of arguments per segment of each command; absent means unsupported. */
const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2 };

export interface PathOut {
  d: string;
  /** Box of every point written, control points included (a safe bound). */
  bounds: MathBox | undefined;
}

/**
 * Path data with `m` applied, as absolute M/L/Q/C/Z. Relative commands,
 * H/V and smooth S/T are resolved to the same absolute form, so the drawing
 * and export code only ever sees four segment kinds. Arcs are refused: no
 * MathJax font or rule writes them.
 */
export function transformPath(d: string, m: Matrix): PathOut {
  const tokens = tokenize(d);
  const out: string[] = [];
  let bounds: MathBox | undefined;
  let i = 0;
  let cmd = "";
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  // The last control point and its segment kind, for reflecting in S and T.
  let ctrl: [number, number] | undefined;
  let ctrlKind: "C" | "Q" | undefined;

  const emit = (letter: string, pts: number[]) => {
    let s = letter;
    for (let k = 0; k < pts.length; k += 2) {
      const [x, y] = applyMatrix(m, pts[k], pts[k + 1]);
      bounds = extend(bounds, x, y);
      s += (k ? " " : "") + fmt(x) + " " + fmt(y);
    }
    out.push(s);
  };

  while (i < tokens.length) {
    const t = tokens[i];
    if ("cmd" in t) {
      cmd = t.cmd;
      i++;
    } else if (!cmd) {
      throw new Error("Bad path data: numbers before a command");
    }
    const upper = cmd.toUpperCase();
    if (upper === "Z") {
      emit("Z", []);
      cx = sx;
      cy = sy;
      ctrl = undefined;
      ctrlKind = undefined;
      cmd = "";
      continue;
    }
    const arity = ARITY[upper];
    if (arity === undefined) throw new Error(`Unsupported path command ${cmd}`);
    const a: number[] = [];
    for (let k = 0; k < arity; k++) {
      const n = tokens[i];
      if (!n || !("num" in n)) throw new Error("Bad path data: missing number");
      a.push(n.num);
      i++;
    }
    const rel = cmd !== upper;
    const ox = rel ? cx : 0;
    const oy = rel ? cy : 0;

    switch (upper) {
      case "M": {
        cx = a[0] + ox;
        cy = a[1] + oy;
        sx = cx;
        sy = cy;
        emit("M", [cx, cy]);
        ctrl = undefined;
        // Pairs after a moveto are linetos (SVG spec), with the same relativity.
        cmd = rel ? "l" : "L";
        break;
      }
      case "L":
        cx = a[0] + ox;
        cy = a[1] + oy;
        emit("L", [cx, cy]);
        break;
      case "H":
        cx = a[0] + ox;
        emit("L", [cx, cy]);
        break;
      case "V":
        cy = a[0] + oy;
        emit("L", [cx, cy]);
        break;
      case "C": {
        const x2 = a[2] + ox;
        const y2 = a[3] + oy;
        const x = a[4] + ox;
        const y = a[5] + oy;
        emit("C", [a[0] + ox, a[1] + oy, x2, y2, x, y]);
        ctrl = [x2, y2];
        ctrlKind = "C";
        cx = x;
        cy = y;
        break;
      }
      case "S": {
        const x1 = ctrlKind === "C" && ctrl ? 2 * cx - ctrl[0] : cx;
        const y1 = ctrlKind === "C" && ctrl ? 2 * cy - ctrl[1] : cy;
        const x2 = a[0] + ox;
        const y2 = a[1] + oy;
        const x = a[2] + ox;
        const y = a[3] + oy;
        emit("C", [x1, y1, x2, y2, x, y]);
        ctrl = [x2, y2];
        ctrlKind = "C";
        cx = x;
        cy = y;
        break;
      }
      case "Q": {
        const x1 = a[0] + ox;
        const y1 = a[1] + oy;
        const x = a[2] + ox;
        const y = a[3] + oy;
        emit("Q", [x1, y1, x, y]);
        ctrl = [x1, y1];
        ctrlKind = "Q";
        cx = x;
        cy = y;
        break;
      }
      case "T": {
        const x1 = ctrlKind === "Q" && ctrl ? 2 * cx - ctrl[0] : cx;
        const y1 = ctrlKind === "Q" && ctrl ? 2 * cy - ctrl[1] : cy;
        const x = a[0] + ox;
        const y = a[1] + oy;
        emit("Q", [x1, y1, x, y]);
        ctrl = [x1, y1];
        ctrlKind = "Q";
        cx = x;
        cy = y;
        break;
      }
    }
    // Only a curve's control point can be reflected by the next S or T.
    if (!"CSQT".includes(upper)) ctrlKind = undefined;
  }
  return { d: out.join(""), bounds };
}

/** Rounded to 0.01 of a unit: enough for 1/1000 em, and keeps the strings short. */
function fmt(v: number): string {
  const r = Math.round(v * 100) / 100;
  return String(r === 0 ? 0 : r);
}

/** A point in the local frame. */
export type Point = readonly [number, number];

/** A closed polygon as path data with `m` applied. */
export function polygonPath(points: readonly Point[], m: Matrix): PathOut {
  let bounds: MathBox | undefined;
  let d = "";
  points.forEach(([x, y], k) => {
    const [tx, ty] = applyMatrix(m, x, y);
    bounds = extend(bounds, tx, ty);
    d += (k === 0 ? "M" : "L") + fmt(tx) + " " + fmt(ty);
  });
  return { d: points.length ? d + "Z" : "", bounds };
}

/** Twice the signed area: positive when counter-clockwise in a y-up frame. */
export function doubleArea(points: readonly (readonly [number, number])[]): number {
  let sum = 0;
  for (let k = 0; k < points.length; k++) {
    const [x0, y0] = points[k];
    const [x1, y1] = points[(k + 1) % points.length];
    sum += x0 * y1 - x1 * y0;
  }
  return sum;
}

/*
 * Glyph outlines are counter-clockwise in MathJax's own frame (checked on the
 * `+` outline: positive double area). Rules and strokes are wound the same
 * way, so that nonzero fill unions an overlapping rule with a glyph instead
 * of cancelling it out.
 */
export function counterClockwise(points: readonly (readonly [number, number])[]): (readonly [number, number])[] {
  return doubleArea(points) < 0 ? [...points].reverse() : [...points];
}

/** A filled rectangle, counter-clockwise in the local frame. */
export function rectPoints(x: number, y: number, w: number, h: number): [number, number][] {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

/** A line of width `w` with butt ends (SVG's default cap), as a closed quadrilateral. */
export function strokedLinePoints(x1: number, y1: number, x2: number, y2: number, w: number): Point[] | undefined {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len === 0 || w <= 0) return undefined;
  const nx = (-dy / len) * (w / 2);
  const ny = (dx / len) * (w / 2);
  return counterClockwise([
    [x1 + nx, y1 + ny],
    [x2 + nx, y2 + ny],
    [x2 - nx, y2 - ny],
    [x1 - nx, y1 - ny],
  ]);
}

export function extend(box: MathBox | undefined, x: number, y: number): MathBox {
  if (!box) return { x0: x, y0: y, x1: x, y1: y };
  return {
    x0: Math.min(box.x0, x),
    y0: Math.min(box.y0, y),
    x1: Math.max(box.x1, x),
    y1: Math.max(box.y1, y),
  };
}

export function unionBox(a: MathBox, b: MathBox | undefined): MathBox {
  if (!b) return a;
  return {
    x0: Math.min(a.x0, b.x0),
    y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1),
    y1: Math.max(a.y1, b.y1),
  };
}

/** A block's box, the part of a Math block that placement needs. */
export interface MathPlacementBox {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number | null;
}

/**
 * The matrix that places `shape` in its block: from shape units to content
 * units. The ink is centred on the box and set at `fontSize` per em, shrunk
 * when the box is smaller than the ink (a stretched block, or a shape that
 * drifted since the last edit), then turned clockwise about the box centre
 * like every other block.
 */
export function mathPlacement(shape: MathShape, box: MathPlacementBox, fontSize: number): Matrix {
  const { x0, y0, x1, y1 } = shape.bounds;
  const em = fontSize / 1000;
  const fit = x1 > x0 && y1 > y0 ? Math.min(box.width / ((x1 - x0) * em), box.height / ((y1 - y0) * em)) : 1;
  const s = em * fit;
  const angle = box.rotation ?? 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const centre: Matrix = [1, 0, 0, 1, -(x0 + x1) / 2, -(y0 + y1) / 2];
  const scale: Matrix = [s, 0, 0, s, 0, 0];
  const turn: Matrix = [cos, sin, -sin, cos, 0, 0];
  const move: Matrix = [1, 0, 0, 1, box.x + box.width / 2, box.y + box.height / 2];
  return multiply(move, multiply(turn, multiply(scale, centre)));
}
