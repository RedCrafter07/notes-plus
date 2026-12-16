/*
 * Inline formulas in a text box, as pure rules: how a source is cleaned, how
 * an atom is sized, where its popover sits and what Done does. The DOM side is
 * math/mathAtom.ts and editor/richDom.ts; the tests check this part without a DOM.
 */
import type { MathShape } from "./mathShape";
import { t } from "#lib/i18n/index.svelte.ts";

/** The longest source an inline formula takes (characters). A longer one is refused, never cut. */
export const INLINE_LATEX_MAX = 2000;

/** A character at `i` preceded by an odd run of backslashes is escaped (`\%`, `\$`). */
export function isEscaped(text: string, i: number): boolean {
  let n = 0;
  for (let j = i - 1; j >= 0 && text[j] === "\\"; j--) n++;
  return n % 2 === 1;
}

/** The line without its comment: from the first `%` that is not escaped. `\\%` is a comment, `\%` is not. */
function withoutComment(line: string): string {
  for (let i = line.indexOf("%"); i !== -1; i = line.indexOf("%", i + 1)) {
    if (!isEscaped(line, i)) return line.slice(0, i);
  }
  return line;
}

/**
 * The source of an inline formula: one line, no zero-width spaces, trimmed. A
 * clean source comes back unchanged, so a round trip through the text box never
 * alters it. Line breaks become spaces, because a run never spans two lines. A
 * comment on a line that is followed by another is dropped first, so the source
 * reads as the preview does; the last line keeps its comment. An explicit space
 * at the end (`\ `) is kept: trimming it would leave a lone `\`.
 */
export function cleanInlineLatex(raw: string): string {
  const lines = raw.replace(/​/g, "").split(/\r\n|\r|\n/);
  const last = lines.length - 1;
  const joined = lines
    .map((line, i) => (i < last ? withoutComment(line) : line))
    .join("\n")
    .replace(/\s*[\r\n]+\s*/g, " ")
    .trim();
  return endsInOddBackslash(joined) ? `${joined} ` : joined;
}

/** A source that ends in an odd run of `\` would escape the next character, so it needs a space after it. */
function endsInOddBackslash(text: string): boolean {
  return isEscaped(`${text} `, text.length);
}

/** Why a source cannot be stored as an inline formula, or `undefined` when it can. */
export function inlineLatexError(latex: string): string | undefined {
  return latex.length > INLINE_LATEX_MAX ? t("editor.math.too-long", { max: INLINE_LATEX_MAX }) : undefined;
}

export interface AtomGeometry {
  /** SVG viewBox in shape units: the layout box, y pointing down from the baseline. */
  viewBox: string;
  /** Box size and the part below the baseline, in em at the text's size. */
  width: number;
  height: number;
  descent: number;
}

/**
 * The atom's picture sized from the layout box (`width`, `ascent`, `descent`),
 * as the canvas lays it out, so a line grows the same in the box and on the
 * page. `scale` is the text's `INLINE_MATH_SCALE`. Ink outside the box is shown
 * too (the SVG has `overflow: visible`); it never changes the line.
 */
export function atomGeometry(shape: Pick<MathShape, "width" | "ascent" | "descent">, scale: number): AtomGeometry {
  const em = scale / 1000;
  return {
    viewBox: `0 ${-shape.ascent} ${shape.width} ${shape.ascent + shape.descent}`,
    width: shape.width * em,
    height: (shape.ascent + shape.descent) * em,
    descent: shape.descent * em,
  };
}

export interface PopoverViewport {
  top: number;
  height: number;
  width: number;
}

export interface PopoverBox {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
}

/**
 * The formula popover under an anchor (window pixels), kept above the on-screen
 * keyboard (`viewport` is the visible part of the window) and inside its left and
 * right edges. Its palette scrolls in the height left (`maxHeight`). `gap` is the
 * space between the anchor's bottom and the popover.
 */
export function inlinePopoverPlacement(
  anchor: { left: number; bottom: number },
  viewport: PopoverViewport,
  popWidth: number,
  minHeight: number,
  gap = 8,
): PopoverBox {
  const bottom = viewport.top + viewport.height - 12;
  const below = anchor.bottom + gap;
  const top = Math.max(viewport.top + 12, Math.min(below, bottom - minHeight));
  const width = Math.min(popWidth, viewport.width - 24);
  const left = Math.max(12, Math.min(anchor.left, viewport.width - width - 12));
  return { left, top, width, maxHeight: Math.max(0, bottom - top) };
}

export interface InlineApplyInput {
  /** The formula being edited is an existing atom (otherwise a new one is inserted). */
  existing: boolean;
  /** The source is the one the atom already has. */
  unchanged: boolean;
  /** The source failed to typeset, with MathJax's message. */
  failed?: string;
  /**
   * The text box is closing (focus left, or a route is leaving). The formula is
   * stored whatever its state, because the typing must not be lost.
   */
  forced: boolean;
  /**
   * For a new formula, the cleaned source the popover opened with (the selected
   * text). A forced store that still holds it is a cancel: tapping outside must
   * not turn a mistakenly selected paragraph into a formula.
   */
  initial?: string;
}

export type InlineApply =
  | { kind: "insert" }
  | { kind: "replace" }
  | { kind: "remove" }
  | { kind: "nothing" }
  | { kind: "keepOpen"; error: string };

/**
 * What Done (or leaving the box) does with a source. An empty source removes an
 * existing atom and inserts nothing. A failed or too long source keeps the
 * popover open, so the author can fix it, unless the box is closing. A new
 * formula that a closing box stores unchanged from the text it opened with is
 * dropped, as Cancel would.
 */
export function decideInlineApply(latex: string, input: InlineApplyInput): InlineApply {
  if (latex === "") return input.existing ? { kind: "remove" } : { kind: "nothing" };
  if (input.existing && input.unchanged) return { kind: "nothing" };
  if (!input.existing && input.forced && input.initial !== undefined && latex === input.initial) {
    return { kind: "nothing" };
  }
  const tooLong = inlineLatexError(latex);
  if (tooLong && !input.forced) return { kind: "keepOpen", error: tooLong };
  if (input.failed && !input.forced) return { kind: "keepOpen", error: input.failed };
  return { kind: input.existing ? "replace" : "insert" };
}
