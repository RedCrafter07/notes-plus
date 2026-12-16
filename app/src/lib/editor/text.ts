/*
 * Text layout shared by the canvas renderer, hit-testing, SVG/PDF export, and
 * the rich-text editor overlay. All of them go through `layoutRichText` (or
 * `layoutText` for plain text) so line breaks and bounds always agree.
 */

import type { TextAlign, TextRun } from "#lib/tauri/bindings.ts";
import type { MathShape } from "./math/mathShape";
import { cleanInlineLatex } from "./math/inlineMath";
import { getMathShape } from "./render/math";
import { t } from "#lib/i18n/index.svelte.ts";

export interface FontOption {
  id: string;
  label: string;
  css: string;
}

export const TEXT_FONTS: readonly FontOption[] = [
  // The labels are getters, so they are read when shown and follow the language.
  { id: "sans", get label() { return t("editor.font.sans"); }, css: '"Funnel Sans Variable", sans-serif' },
  { id: "display", get label() { return t("editor.font.display"); }, css: '"Funnel Display Variable", sans-serif' },
  { id: "serif", get label() { return t("editor.font.serif"); }, css: 'Georgia, "Liberation Serif", "Times New Roman", serif' },
  {
    id: "mono",
    get label() { return t("editor.font.mono"); },
    css: '"Cascadia Code", "JetBrains Mono", "Fira Code", Consolas, "Liberation Mono", monospace',
  },
  { id: "handwriting", get label() { return t("editor.font.script"); }, css: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive' },
] as const;

export const TEXT_FONT_FAMILY = TEXT_FONTS[0].css;
export const TEXT_LINE_HEIGHT = 1.35;

/**
 * The CSS font-family for a block: a preset's stack, or a family name as one
 * quoted name with a generic fallback. The quotes keep a name such as
 * "Inherit" or "Unset" from being read as a CSS keyword, which would make the
 * whole font string invalid.
 */
export function resolveFontFamily(family?: string | null): string {
  if (!family) return TEXT_FONT_FAMILY;
  const preset = TEXT_FONTS.find((f) => f.id === family);
  return preset ? preset.css : `${quoteFamily(family)}, sans-serif`;
}

/** A family name as a CSS string: `"` and `\` are escaped inside the quotes. */
function quoteFamily(name: string): string {
  return `"${name.replace(/["\\]/g, "\\$&")}"`;
}

export function fontLabel(family?: string | null): string {
  if (!family) return TEXT_FONTS[0].label;
  const preset = TEXT_FONTS.find((f) => f.id === family);
  return preset ? preset.label : family;
}

export interface TextFontOptions {
  bold?: boolean;
  italic?: boolean;
  fontFamily?: string | null;
}

export function textFont(fontSize: number, opts?: TextFontOptions): string {
  const style = opts?.italic ? "italic " : "";
  const weight = opts?.bold ? "700 " : "";
  return `${style}${weight}${fontSize}px ${resolveFontFamily(opts?.fontFamily)}`;
}

export interface TextLayout {
  lines: string[];
  height: number;
}

/** Baseline of a line's text, as a share of the font size from the top of the tallest glyphs (`draw.ts`, `svg.ts`, `vectorPdf.ts`). */
export const TEXT_BASELINE = 0.82;
/** Scale of an inline formula against the text around it. 1 for now; tune by eye. */
export const INLINE_MATH_SCALE = 1;

/** A formula run laid out as one atom. `shape` is absent while it is still typesetting. */
export interface MathSegment {
  latex: string;
  shape: MathShape | undefined;
  /** Shape units (1/1000 em) to the block's units: the font size, times `INLINE_MATH_SCALE`. */
  scale: number;
  /** Layout box above and below the baseline, in the block's units. */
  ascent: number;
  descent: number;
}

export interface RichSegment {
  text: string;
  /** X offset from the block's left edge (alignment already applied). */
  x: number;
  width: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  color: string;
  fontSize: number;
  fontFamily: string;
  /** A formula (`math`), or a formula that failed and is shown as its source. Never split or merged. */
  atomic?: true;
  /** Index of the formula among the block's formulas (`hitMathRun`). Set for a failed one too. */
  ordinal?: number;
  math?: MathSegment;
}

export interface RichLine {
  segments: RichSegment[];
  width: number;
  height: number;
  maxFontSize: number;
  /** From the top of the line to the shared baseline. */
  baseline: number;
}

export interface RichTextLayout {
  lines: RichLine[];
  height: number;
  /** The block's width, or wider when a line with a formula is. */
  width: number;
  /** A formula is still typesetting, so the sizes are estimates. Not cached. */
  provisional: boolean;
}

export interface RichTextSource {
  text: string;
  width: number;
  font_size: number;
  color: string;
  font_family?: string | null;
  align?: TextAlign | null;
  runs?: TextRun[] | null;
}

/** Drops cached layouts; call when fonts finish loading. */
export function clearTextLayouts() {
  cache.clear();
  richCache.clear();
}

let measureCtx: CanvasRenderingContext2D | null | undefined;
const cache = new Map<string, TextLayout>();
const richCache = new Map<string, RichTextLayout>();
const CACHE_LIMIT = 500;

function measurer() {
  if (measureCtx === undefined) {
    measureCtx =
      typeof document === "undefined"
        ? null
        : document.createElement("canvas").getContext("2d");
  }
  return measureCtx;
}

function measureRun(
  s: string,
  fontSize: number,
  bold: boolean,
  italic: boolean,
  fontFamily: string,
): number {
  const ctx = measurer();
  if (!ctx) return s.length * fontSize * 0.55;
  ctx.font = textFont(fontSize, { bold, italic, fontFamily });
  return ctx.measureText(s).width;
}

/** Concatenates runs into plain text (kept in `TextBlock.text` for search). */
export function runsToPlainText(runs: readonly TextRun[]): string {
  return runs.map((r) => r.text).join("");
}

function sameRunStyle(a: TextRun, b: TextRun): boolean {
  // Two formulas side by side stay two: merging `\alpha` and `b` would read `\alphab`.
  if (a.math || b.math) return false;
  return (
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    !!a.underline === !!b.underline &&
    !!a.strikethrough === !!b.strikethrough &&
    (a.color ?? null) === (b.color ?? null) &&
    (a.font_size ?? null) === (b.font_size ?? null) &&
    (a.font_family ?? null) === (b.font_family ?? null)
  );
}

/**
 * Cleans up runs before saving: drops empty runs, strips overrides that match
 * the block's defaults, merges adjacent runs with identical style, and returns
 * `undefined` when no run has any inline formatting.
 */
export function normalizeRuns(
  runs: readonly TextRun[] | null | undefined,
  defaults: { color: string; fontSize: number; fontFamily?: string | null },
): TextRun[] | undefined {
  if (!runs || runs.length === 0) return undefined;
  const defFamily = defaults.fontFamily || "sans";
  const merged: TextRun[] = [];

  for (const raw of runs) {
    if (!raw.text) continue;
    // A formula keeps only its colour and size: the text styles and the family do not apply to it.
    const cleaned: TextRun = raw.math
      ? { text: raw.text, bold: false, italic: false, underline: false, strikethrough: false, math: true }
      : {
          text: raw.text,
          bold: !!raw.bold,
          italic: !!raw.italic,
          underline: !!raw.underline,
          strikethrough: !!raw.strikethrough,
          math: false,
        };
    if (raw.color && raw.color !== defaults.color) cleaned.color = raw.color;
    if (raw.font_size && Math.abs(raw.font_size - defaults.fontSize) > 0.01)
      cleaned.font_size = raw.font_size;
    if (!raw.math && raw.font_family && raw.font_family !== defFamily)
      cleaned.font_family = raw.font_family;

    const prev = merged[merged.length - 1];
    if (prev && sameRunStyle(prev, cleaned)) {
      prev.text += cleaned.text;
    } else {
      merged.push(cleaned);
    }
  }

  const hasAnyStyle = merged.some(
    (r) =>
      r.bold ||
      r.italic ||
      r.underline ||
      r.strikethrough ||
      r.color !== undefined ||
      r.font_size !== undefined ||
      r.font_family !== undefined ||
      r.math,
  );
  return hasAnyStyle ? merged : undefined;
}

/**
 * Greedy word wrap for plain text. Explicit newlines are kept; a single word
 * wider than the box is broken by characters.
 */
export function layoutText(
  text: string,
  width: number,
  fontSize: number,
  fontFamily?: string | null,
): TextLayout {
  const fam = fontFamily ?? "sans";
  const key = `${fam}|${fontSize}|${width}|${text}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const ctx = measurer();
  const measure = ctx
    ? (s: string) => ctx.measureText(s).width
    : (s: string) => s.length * fontSize * 0.55; // no DOM (tests): estimate

  if (ctx) ctx.font = textFont(fontSize, { fontFamily: fam });

  const lines: string[] = [];
  const isSpace = (s: string) => /^\s+$/.test(s);

  for (const paragraph of text.split("\n")) {
    let line = "";
    let wrapped = false;

    const breakLine = () => {
      lines.push(line.trimEnd());
      line = "";
      wrapped = true;
    };

    for (const word of paragraph.split(/(\s+)/)) {
      if (word === "") continue;
      // Whitespace that caused a wrap is not carried to the next line.
      if (line === "" && wrapped && isSpace(word)) continue;
      if (measure(line + word) <= width) {
        line += word;
        continue;
      }
      if (isSpace(word)) {
        breakLine();
        continue;
      }
      if (line !== "") breakLine();
      if (measure(word) <= width) {
        line = word;
        continue;
      }
      // A single word wider than the box: break it by characters.
      for (const ch of word) {
        if (line !== "" && measure(line + ch) > width) breakLine();
        line += ch;
      }
    }
    lines.push(line.trimEnd());
  }

  const layout = {
    lines,
    height: Math.max(1, lines.length) * fontSize * TEXT_LINE_HEIGHT,
  };

  if (cache.size > CACHE_LIMIT) cache.clear();
  cache.set(key, layout);
  return layout;
}

interface ResolvedSpan {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  color: string;
  fontSize: number;
  fontFamily: string;
  /** Not split on spaces and never wrapped inside: a formula, or a failed one's source. */
  atomic?: true;
  /** Index of the formula among the block's formulas, on an atomic span from a formula run. */
  ordinal?: number;
  /** Width of an atomic span; text spans are measured as they are split. */
  atomWidth?: number;
  math?: MathSegment;
}

/** Baseline of a line with no formula, from its top: the text's own baseline in a line of `height`. */
function baselineOf(height: number, maxFs: number): number {
  return (height - maxFs) / 2 + maxFs * TEXT_BASELINE;
}

/**
 * A formula run as one atomic span. Typeset: its shape's metrics. Still
 * typesetting: estimates, so the line does not jump much when it arrives.
 * Failed: its source in the mono font, as plain text that never wraps.
 */
function mathSpan(run: TextRun, block: RichTextSource, family: string, ordinal: number): ResolvedSpan {
  const fontSize = run.font_size || block.font_size;
  const span: ResolvedSpan = {
    text: run.text,
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    color: run.color || block.color,
    fontSize,
    fontFamily: family,
    atomic: true,
    ordinal,
  };
  const state = getMathShape(run.text, true);
  if (state.status === "failed") {
    span.fontFamily = "mono";
    span.atomWidth = measureRun(run.text, fontSize, false, false, "mono");
  } else {
    const scale = (fontSize / 1000) * INLINE_MATH_SCALE;
    if (state.status === "ready") {
      const { shape } = state;
      span.atomWidth = shape.width * scale;
      span.math = { latex: run.text, shape, scale, ascent: shape.ascent * scale, descent: shape.descent * scale };
    } else {
      span.atomWidth = estimateMathEm(run.text) * fontSize;
      span.math = { latex: run.text, shape: undefined, scale, ascent: 0.8 * fontSize, descent: 0.25 * fontSize };
    }
  }
  return span;
}

/**
 * Rich-text word wrap with per-run font/style measurement and horizontal
 * alignment. Plain blocks without `runs` take the fast path through `layoutText`.
 */
export function layoutRichText(block: RichTextSource): RichTextLayout {
  const family = block.font_family || "sans";
  const align: TextAlign = block.align ?? "left";
  const runs = block.runs;

  // Fast path: no inline runs.
  if (!runs || runs.length === 0) {
    const plain = layoutText(block.text, block.width, block.font_size, family);
    const lh = block.font_size * TEXT_LINE_HEIGHT;
    const baseline = baselineOf(lh, block.font_size);
    const lines: RichLine[] = plain.lines.map((line) => {
      const w = line ? measureRun(line, block.font_size, false, false, family) : 0;
      const offset =
        align === "center"
          ? Math.max(0, (block.width - w) / 2)
          : align === "right"
            ? Math.max(0, block.width - w)
            : 0;
      return {
        segments: line
          ? [
              {
                text: line,
                x: offset,
                width: w,
                bold: false,
                italic: false,
                underline: false,
                strikethrough: false,
                color: block.color,
                fontSize: block.font_size,
                fontFamily: family,
              },
            ]
          : [],
        width: w,
        height: lh,
        maxFontSize: block.font_size,
        baseline,
      };
    });
    return { lines, height: plain.height, width: block.width, provisional: false };
  }

  const key = `${family}|${align}|${block.font_size}|${block.width}|${block.color}|${JSON.stringify(runs)}`;
  const hit = richCache.get(key);
  if (hit) return hit;

  // Split runs into paragraphs on explicit newlines. A formula is never split.
  const paragraphs: ResolvedSpan[][] = [[]];
  let formulas = 0;
  for (const r of runs) {
    if (r.math) {
      // Skipped exactly when the box skips it (richDom.ts), so the ordinals match its atoms.
      const latex = cleanInlineLatex(r.text);
      if (latex) paragraphs[paragraphs.length - 1].push(mathSpan({ ...r, text: latex }, block, family, formulas++));
      continue;
    }
    const base = {
      bold: !!r.bold,
      italic: !!r.italic,
      underline: !!r.underline,
      strikethrough: !!r.strikethrough,
      color: r.color || block.color,
      fontSize: r.font_size || block.font_size,
      fontFamily: r.font_family || family,
    };
    const parts = r.text.split("\n");
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) paragraphs.push([]);
      if (parts[i]) paragraphs[paragraphs.length - 1].push({ text: parts[i], ...base });
    }
  }

  const isSpace = (s: string) => /^\s+$/.test(s);
  const lines: RichLine[] = [];

  for (const para of paragraphs) {
    let segs: RichSegment[] = [];
    let curX = 0;
    let wrapped = false;

    const flushLine = () => {
      // Trim trailing whitespace on wrapped/finished lines. An atom is never trimmed.
      while (segs.length > 0) {
        const last = segs[segs.length - 1];
        if (last.atomic) break;
        const trimmed = last.text.trimEnd();
        if (trimmed === last.text) break;
        if (trimmed === "") {
          curX -= last.width;
          segs.pop();
        } else {
          const nw = measureRun(
            trimmed,
            last.fontSize,
            last.bold,
            last.italic,
            last.fontFamily,
          );
          curX -= last.width - nw;
          last.text = trimmed;
          last.width = nw;
          break;
        }
      }
      const lineW = Math.max(0, curX);
      const maxFs = segs.reduce((m, s) => Math.max(m, s.fontSize), block.font_size);
      // Without a formula the line is exactly the text's line: height 1.35 em,
      // baseline where the text is drawn. A formula can only make it taller.
      let height = maxFs * TEXT_LINE_HEIGHT;
      let baseline = baselineOf(height, maxFs);
      const atoms = segs.filter((s) => s.math);
      if (atoms.length > 0) {
        const above = Math.max(baseline, ...atoms.map((s) => s.math!.ascent));
        const below = Math.max(height - baseline, ...atoms.map((s) => s.math!.descent));
        baseline = above;
        height = above + below;
      }
      const offset =
        align === "center"
          ? Math.max(0, (block.width - lineW) / 2)
          : align === "right"
            ? Math.max(0, block.width - lineW)
            : 0;
      if (offset > 0) {
        for (const s of segs) s.x += offset;
      }
      lines.push({
        segments: segs,
        width: lineW,
        height,
        maxFontSize: maxFs,
        baseline,
      });
      segs = [];
      curX = 0;
      wrapped = true;
    };

    const appendSeg = (text: string, span: ResolvedSpan, w: number) => {
      const prev = segs[segs.length - 1];
      if (
        prev &&
        !prev.atomic &&
        !span.atomic &&
        prev.bold === span.bold &&
        prev.italic === span.italic &&
        prev.underline === span.underline &&
        prev.strikethrough === span.strikethrough &&
        prev.color === span.color &&
        prev.fontSize === span.fontSize &&
        prev.fontFamily === span.fontFamily
      ) {
        prev.text += text;
        prev.width += w;
      } else {
        segs.push({
          text,
          x: curX,
          width: w,
          bold: span.bold,
          italic: span.italic,
          underline: span.underline,
          strikethrough: span.strikethrough,
          color: span.color,
          fontSize: span.fontSize,
          fontFamily: span.fontFamily,
          ...(span.atomic ? { atomic: true as const } : {}),
          ...(span.ordinal !== undefined ? { ordinal: span.ordinal } : {}),
          ...(span.math ? { math: span.math } : {}),
        });
      }
      curX += w;
    };

    // Group contiguous non-whitespace pieces across spans into whole word tokens
    // so an inline style change inside a word never becomes a wrap break point.
    interface TokenPiece {
      text: string;
      span: ResolvedSpan;
      width: number;
    }
    interface Token {
      space: boolean;
      pieces: TokenPiece[];
      width: number;
    }
    const tokens: Token[] = [];
    for (const span of para) {
      // An atom is one piece that counts as non-space, so "(", "$x$" and ")," wrap together.
      const parts = span.atomic ? [span.text] : span.text.split(/(\s+)/);
      for (const part of parts) {
        if (!part) continue;
        const space = !span.atomic && isSpace(part);
        const pw = span.atomic
          ? (span.atomWidth ?? 0)
          : measureRun(part, span.fontSize, span.bold, span.italic, span.fontFamily);
        const last = tokens[tokens.length - 1];
        if (last && last.space === space) {
          last.pieces.push({ text: part, span, width: pw });
          last.width += pw;
        } else {
          tokens.push({ space, pieces: [{ text: part, span, width: pw }], width: pw });
        }
      }
    }

    for (const token of tokens) {
      if (segs.length === 0 && wrapped && token.space) continue;
      if (curX + token.width <= block.width) {
        for (const p of token.pieces) appendSeg(p.text, p.span, p.width);
        continue;
      }
      if (token.space) {
        flushLine();
        continue;
      }
      if (segs.length > 0) flushLine();
      if (token.width <= block.width) {
        for (const p of token.pieces) appendSeg(p.text, p.span, p.width);
        continue;
      }
      // Single word wider than the box: break by characters across its styled pieces.
      // An atom is never broken: it starts a line if it does not fit the current one.
      for (const p of token.pieces) {
        if (p.span.atomic) {
          if (curX + p.width > block.width && segs.length > 0) flushLine();
          appendSeg(p.text, p.span, p.width);
          continue;
        }
        let chunk = "";
        let chunkW = 0;
        for (const ch of p.text) {
          const cw = measureRun(ch, p.span.fontSize, p.span.bold, p.span.italic, p.span.fontFamily);
          if (curX + chunkW + cw > block.width && (segs.length > 0 || chunk)) {
            if (chunk) {
              appendSeg(chunk, p.span, chunkW);
              chunk = "";
              chunkW = 0;
            }
            flushLine();
          }
          chunk += ch;
          chunkW += cw;
        }
        if (chunk) appendSeg(chunk, p.span, chunkW);
      }
    }
    flushLine();
  }

  const height =
    lines.length > 0
      ? lines.reduce((sum, l) => sum + l.height, 0)
      : block.font_size * TEXT_LINE_HEIGHT;
  // A line wider than the box (a formula that does not fit) widens the block's bounds.
  // Plain lines are left alone, so a narrow box keeps its width as before.
  let width = block.width;
  for (const l of lines) if (l.segments.some((s) => s.math)) width = Math.max(width, l.width);
  const provisional = lines.some((l) => l.segments.some((s) => s.math && !s.math.shape));

  const layout: RichTextLayout = { lines, height, width, provisional };
  // A provisional layout is estimated until its formulas arrive, so it is not kept.
  if (provisional) return layout;
  if (richCache.size > CACHE_LIMIT) richCache.clear();
  richCache.set(key, layout);
  return layout;
}

/**
 * A canvas point in a text block's own frame, relative to its top-left corner.
 * A rotated block turns about its centre, which `width` and `height` locate.
 */
export function blockLocalPoint(
  b: { x: number; y: number; rotation?: number | null },
  p: { x: number; y: number },
  width: number,
  height: number,
): { x: number; y: number } {
  if (!b.rotation) return { x: p.x - b.x, y: p.y - b.y };
  const cx = b.x + width / 2;
  const cy = b.y + height / 2;
  const c = Math.cos(-b.rotation);
  const s = Math.sin(-b.rotation);
  const dx = p.x - cx;
  const dy = p.y - cy;
  return { x: cx + dx * c - dy * s - b.x, y: cy + dx * s + dy * c - b.y };
}

/**
 * The formula under `p`, as its index among the block's formulas, or undefined.
 * A typeset or pending formula is boxed by its shape or estimate around the
 * baseline; a failed one, which has no shape, by its whole line.
 */
export function hitMathRun(
  block: RichTextSource & { x: number; y: number; rotation?: number | null },
  p: { x: number; y: number },
): number | undefined {
  const layout = layoutRichText(block);
  const local = blockLocalPoint(block, p, layout.width, layout.height);
  let top = 0;
  for (const line of layout.lines) {
    const baseY = top + line.baseline;
    for (const seg of line.segments) {
      if (seg.ordinal === undefined) continue;
      const [y0, y1] = seg.math
        ? [baseY - seg.math.ascent, baseY + seg.math.descent]
        : [top, top + line.height];
      if (local.x >= seg.x && local.x <= seg.x + seg.width && local.y >= y0 && local.y <= y1) return seg.ordinal;
    }
    top += line.height;
  }
  return undefined;
}

/**
 * Width of a formula that is still typesetting, in em: about 0.55 em per
 * token, each command counted once, braces and scripts ignored.
 */
export function estimateMathEm(latex: string): number {
  const commands = latex.match(/\\[a-zA-Z]+/g)?.length ?? 0;
  const rest = latex.replace(/\\[a-zA-Z]+/g, " ").replace(/[\s{}^_]/g, "").length;
  return Math.min(24, Math.max(0.6, (commands + rest) * 0.55));
}
