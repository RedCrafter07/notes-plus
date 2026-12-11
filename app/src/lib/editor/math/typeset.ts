/*
 * TeX to MathShape, in the worker (math.worker.ts) or under vitest. There is
 * no DOM: MathJax runs on its lite adaptor, and the SVG it writes is read
 * through that adaptor's tree. One typesetter per realm: a second MathJax
 * instance overflows the stack on `\mathbb` once the glyph files are bundled.
 *
 * Import order matters: the font setup has to register before the glyph
 * files (mathFonts.ts, then glyphFiles.ts).
 */
import { mathjax } from "@mathjax/src/mjs/mathjax.js";
import type { LiteElement } from "@mathjax/src/mjs/adaptors/lite/Element.js";
import type { LiteText } from "@mathjax/src/mjs/adaptors/lite/Text.js";
import "#lib/editor/math/mathFonts.ts";
import "#lib/editor/math/glyphFiles.ts";
import { TeX } from "@mathjax/src/mjs/input/tex.js";
import { SVG } from "@mathjax/src/mjs/output/svg.js";
import { liteAdaptor } from "@mathjax/src/mjs/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "@mathjax/src/mjs/handlers/html.js";
// One import per package: AllPackages would pull in every package, and
// autoload would fetch them over the network.
import "@mathjax/src/mjs/input/tex/base/BaseConfiguration.js";
import "@mathjax/src/mjs/input/tex/ams/AmsConfiguration.js";
import "@mathjax/src/mjs/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import "@mathjax/src/mjs/input/tex/cancel/CancelConfiguration.js";
import "@mathjax/src/mjs/input/tex/color/ColorConfiguration.js";
import "@mathjax/src/mjs/input/tex/mathtools/MathtoolsConfiguration.js";
import "@mathjax/src/mjs/input/tex/braket/BraketConfiguration.js";
import "@mathjax/src/mjs/input/tex/upgreek/UpgreekConfiguration.js";
import "@mathjax/src/mjs/input/tex/mhchem/MhchemConfiguration.js";
import {
  applyMatrix,
  extend,
  IDENTITY,
  MAX_MATH_SOURCE,
  multiply,
  parseTransform,
  polygonPath,
  rectPoints,
  strokedLinePoints,
  transformPath,
  unionBox,
  type Matrix,
  type MathBox,
  type MathPart,
  type MathResult,
  type MathShape,
  type MathText,
} from "#lib/editor/math/mathShape.ts";

// The glyph files are bundled, so MathJax must not wait for any: its loader
// becomes a no-op.
mathjax.asyncIsSynchronous = true;
mathjax.asyncLoad = () => undefined;

const PACKAGES = ["base", "ams", "boldsymbol", "cancel", "color", "mathtools", "braket", "upgreek", "mhchem"];

function createEngine() {
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const tex = new TeX({ packages: PACKAGES });
  // `fontCache: none` writes each glyph inline, so no ids can collide between
  // formulas. Inline formulas stay one <svg>: with the line breaker on,
  // MathJax would split them at relations and return several roots.
  const svg = new SVG({ fontCache: "none", linebreaks: { inline: false } });
  const doc = mathjax.document("", { InputJax: tex, OutputJax: svg });
  return { adaptor, doc };
}

let engine: ReturnType<typeof createEngine> | undefined;

/** The one typesetter of this realm, made on first use. */
function getEngine(): ReturnType<typeof createEngine> {
  engine ??= createEngine();
  return engine;
}

/** TeX to a shape, or the MathJax message. Never throws. */
export function typesetLatex(latex: string, inline: boolean): MathResult {
  if (latex.length > MAX_MATH_SOURCE) {
    return { error: `Formula is longer than ${MAX_MATH_SOURCE} characters` };
  }
  try {
    const { adaptor, doc } = getEngine();
    // MathJax types `convert` as `any` for this output: the lite tree is an element.
    const container: LiteElement = doc.convert(latex, { display: !inline, em: 16, ex: 8, containerWidth: 80 * 16 });
    return { shape: shapeOf(adaptor, container) };
  } catch (err) {
    // A glyph file that is not bundled is retried by MathJax without end, which
    // overflows the stack (the typesetter itself is fine afterwards).
    if (err instanceof RangeError) {
      return { error: "Formula is too deeply nested, or needs a glyph set the app does not include" };
    }
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

type Adaptor = ReturnType<typeof createEngine>["adaptor"];
/** A node of the lite tree: an element, or a text node (its kind is `#text`). */
type Child = LiteElement | LiteText;

function isElement(adaptor: Adaptor, node: Child): node is LiteElement {
  return adaptor.kind(node) !== "#text";
}

/** How a group or an element paints: `fill`/`stroke` are SVG paints, stroke width in units. */
interface Style {
  fill: string;
  stroke: string;
  strokeWidth: number;
}

const ROOT_STYLE: Style = { fill: "currentColor", stroke: "none", strokeWidth: 0 };

interface Collector {
  parts: Map<string | null, string[]>;
  texts: MathText[];
  bounds: MathBox | undefined;
}

function shapeOf(adaptor: Adaptor, container: LiteElement): MathShape {
  const svgs = adaptor.childNodes(container).filter(
    (n): n is LiteElement => isElement(adaptor, n) && adaptor.kind(n) === "svg",
  );
  if (svgs.length !== 1) throw new Error(`Expected one SVG for a formula, got ${svgs.length}`);
  const svgNode = svgs[0];

  // The viewBox is the frame the paths are written in (1000 units per em),
  // so its origin and size are the layout box: no need to convert from the
  // `ex` sizes on the element.
  const [vx, vy, width, height] = (attr(adaptor, svgNode, "viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  if (![vx, vy, width, height].every(Number.isFinite)) throw new Error("Formula SVG has no viewBox");
  const ascent = -vy;
  const descent = vy + height;

  const collector: Collector = { parts: new Map(), texts: [], bounds: undefined };
  for (const child of adaptor.childNodes(svgNode)) collect(adaptor, child, ROOT_STYLE, IDENTITY, collector);

  const parts: MathPart[] = [...collector.parts].map(([color, ds]) => ({ color, d: ds.join("") }));
  return {
    width,
    ascent,
    descent,
    bounds: unionBox({ x0: 0, y0: -ascent, x1: width, y1: descent }, collector.bounds),
    parts,
    texts: collector.texts,
  };
}

function attr(adaptor: Adaptor, node: LiteElement, name: string): string | undefined {
  // The lite adaptor returns the raw attribute value, which is a string here.
  const value = adaptor.getAttribute(node, name);
  return value == null ? undefined : String(value);
}

/** The paint an SVG `fill` or `stroke` value means: undefined for none, null for the ink colour. */
function paintOf(value: string): string | null | undefined {
  if (value === "none") return undefined;
  if (value === "currentColor") return null;
  return /^[#\w(),.% ]{1,40}$/.test(value) ? value : null;
}

function strokeVisible(style: Style): boolean {
  return style.stroke !== "none" && style.strokeWidth > 0;
}

function add(c: Collector, color: string | null | undefined, path: { d: string; bounds: MathBox | undefined }) {
  if (color === undefined || !path.d) return;
  const list = c.parts.get(color) ?? [];
  list.push(path.d);
  c.parts.set(color, list);
  if (path.bounds) c.bounds = c.bounds ? unionBox(c.bounds, path.bounds) : path.bounds;
}

/** Walks one SVG node, writing its outlines, rules and text into `c`. */
function collect(adaptor: Adaptor, node: Child, inherited: Style, m: Matrix, c: Collector): void {
  if (!isElement(adaptor, node)) return;
  const kind = adaptor.kind(node);

  // MathJax marks an error where it stopped, with the message in the node.
  const error = attr(adaptor, node, "data-mjx-error");
  if (error !== undefined) throw new Error(error.slice(0, 200));

  const style: Style = {
    fill: attr(adaptor, node, "fill") ?? inherited.fill,
    stroke: attr(adaptor, node, "stroke") ?? inherited.stroke,
    strokeWidth: Number(attr(adaptor, node, "stroke-width") ?? inherited.strokeWidth),
  };
  const local = multiply(m, parseTransform(attr(adaptor, node, "transform")));
  const num = (name: string) => Number(attr(adaptor, node, name) ?? 0);

  switch (kind) {
    case "g":
      for (const child of adaptor.childNodes(node)) collect(adaptor, child, style, local, c);
      return;

    case "path": {
      if (strokeVisible(style)) throw new Error("Stroked paths are not supported in a formula");
      add(c, paintOf(style.fill), transformPath(attr(adaptor, node, "d") ?? "", local));
      return;
    }

    case "rect": {
      // A filled rule, and a stroked frame (\boxed) as the ring between the
      // outer edge and the inner one.
      const x = num("x");
      const y = num("y");
      const w = num("width");
      const h = num("height");
      if (w > 0 && h > 0) add(c, paintOf(style.fill), polygonPath(rectPoints(x, y, w, h), local));
      if (strokeVisible(style)) {
        const sw = style.strokeWidth;
        const paint = paintOf(style.stroke);
        add(c, paint, polygonPath(rectPoints(x - sw / 2, y - sw / 2, w + sw, h + sw), local));
        if (w - sw > 0 && h - sw > 0) {
          // The inner edge runs the other way, so the nonzero fill leaves a hole.
          const inner = rectPoints(x + sw / 2, y + sw / 2, w - sw, h - sw).reverse();
          add(c, paint, polygonPath(inner, local));
        }
      }
      return;
    }

    case "line": {
      if (!strokeVisible(style)) return;
      const pts = strokedLinePoints(num("x1"), num("y1"), num("x2"), num("y2"), style.strokeWidth);
      if (pts) add(c, paintOf(style.stroke), polygonPath(pts, local));
      return;
    }

    case "text": {
      // Text MathJax has no glyph for. Its own scale(1,-1) turns the glyphs
      // upright again, so the size is the font size scaled by the matrix.
      const color = paintOf(style.fill);
      if (color === undefined) return;
      const size = Number.parseFloat(attr(adaptor, node, "font-size") ?? "") * Math.sqrt(Math.abs(local[0] * local[3] - local[1] * local[2]));
      if (!Number.isFinite(size)) throw new Error("Formula text has no font size");
      const text = adaptor.textContent(node);
      if (!text) return;
      const [x, y] = applyMatrix(local, num("x"), num("y"));
      c.texts.push({ x, y, size, text, color });
      // Conservative: one em per character, the widest a CJK glyph gets.
      c.bounds = extend(c.bounds, x, y - size);
      c.bounds = extend(c.bounds, x + size * [...text].length, y + size * 0.3);
      return;
    }

    default:
      throw new Error(`Unsupported element in a formula: ${kind}`);
  }
}

