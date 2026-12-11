/*
 * `$…$` in typed and pasted text, as inline formulas. Pure: the DOM side
 * (TextEditorOverlay.svelte) turns a match into an atom. Typing and paste share
 * one scanner, so the two never disagree.
 *
 * The rule is Pandoc's. An opening `$` is followed by a non-space. The first
 * unescaped `$` after it decides: it closes the formula when it follows a
 * non-space and is not followed by a digit. Otherwise the opener is plain text,
 * so prices ("$5 and $10") stay prices. As in TeX, a bare `$` always ends maths,
 * so a formula never contains one. A `$` beside another `$` is never a delimiter,
 * `\$` is content, and a formula stays on one line and at most
 * INLINE_LATEX_MAX characters.
 */
import { INLINE_LATEX_MAX } from "./inlineMath";

export interface DollarMath {
  /** Index of the opening `$`. */
  start: number;
  /** Index just after the closing `$`. */
  end: number;
  /** The text between the two `$`. */
  latex: string;
}

export type DollarPiece = { kind: "text"; text: string } | { kind: "math"; latex: string };

/** A `$` preceded by an odd run of backslashes is escaped. */
function isEscaped(text: string, i: number): boolean {
  let n = 0;
  for (let j = i - 1; j >= 0 && text[j] === "\\"; j--) n++;
  return n % 2 === 1;
}

function isOpener(text: string, i: number): boolean {
  if (text[i] !== "$" || isEscaped(text, i)) return false;
  if (text[i - 1] === "$" || text[i + 1] === "$") return false;
  const next = text[i + 1];
  return next !== undefined && !/\s/.test(next);
}

/** The closing `$` at `j`, which the caller has checked is unescaped. */
function isCloser(text: string, j: number): boolean {
  const prev = text[j - 1];
  if (prev === undefined || /\s/.test(prev) || prev === "$") return false;
  if (text[j + 1] === "$") return false;
  return !/[0-9]/.test(text[j + 1] ?? "");
}

/** The formula whose opening `$` is at `start`, or undefined when that `$` opens nothing. */
function matchAt(text: string, start: number): DollarMath | undefined {
  if (!isOpener(text, start)) return undefined;
  for (let j = start + 1; j < text.length && j - start - 1 <= INLINE_LATEX_MAX; j++) {
    const c = text[j];
    // A formula stays on one line; the first unescaped `$` decides, whether or not it closes.
    if (c === "\n" || c === "\r") return undefined;
    if (c === "$" && !isEscaped(text, j)) {
      return isCloser(text, j) ? { start, end: j + 1, latex: text.slice(start + 1, j) } : undefined;
    }
  }
  return undefined;
}

/** Every formula in `text`, left to right, without overlap. */
function scan(text: string): DollarMath[] {
  const found: DollarMath[] = [];
  let i = 0;
  while (i < text.length) {
    const m = matchAt(text, i);
    if (m) {
      found.push(m);
      i = m.end;
    } else {
      i++;
    }
  }
  return found;
}

/**
 * The formula that a just-typed closing `$` completes, or undefined. `before` is
 * the caret's text node up to the caret (it ends in the typed `$`), and `next` is
 * the character after the caret, which the digit rule needs. Only a match that
 * ends at the caret counts, so an earlier pair is never converted by a later `$`.
 */
export function findDollarMath(before: string, next: string): DollarMath | undefined {
  return scan(before + next.charAt(0)).find((m) => m.end === before.length);
}

/** Splits pasted text into plain pieces and formulas. The pieces join back to the text, with each formula as `$latex$`. */
export function splitDollarMath(text: string): DollarPiece[] {
  const pieces: DollarPiece[] = [];
  let last = 0;
  for (const m of scan(text)) {
    if (m.start > last) pieces.push({ kind: "text", text: text.slice(last, m.start) });
    pieces.push({ kind: "math", latex: m.latex });
    last = m.end;
  }
  if (last < text.length) pieces.push({ kind: "text", text: text.slice(last) });
  return pieces;
}

/** Plain text for a note's runs with each formula as `$latex$`, so a copy reads in Markdown and Obsidian. */
export function runsToDollarText(runs: readonly { text: string; math?: boolean }[]): string {
  return runs.map((r) => (r.math ? `$${r.text}$` : r.text)).join("");
}
