/*
 * A copy of a text box's formulas, as a custom clipboard type. Plain text writes
 * each formula as `$latex$`, which the Pandoc scanner does not always read back
 * (`$x$2`, `$a$$b$`, a bare `$` in the text). This type keeps the runs, so a
 * paste rebuilds the same atoms. Pure: the DOM side is in TextEditorOverlay.svelte.
 */
import { splitDollarMath, type DollarPiece } from "./dollarMath";
import { INLINE_LATEX_MAX, cleanInlineLatex } from "./inlineMath";

export const MATH_CLIPBOARD_TYPE = "application/x-rednotes-math";

/** A run of a copied selection: text, or a formula whose text is its source. */
export interface ClipboardRun {
  text: string;
  math?: true;
}

/**
 * The runs of what `domToRichText` read. It gives no runs for text without any
 * styling or formula, so the whole text is then one run.
 */
export function clipboardRuns(rich: {
  text: string;
  runs?: readonly { text: string; math?: boolean | null }[];
}): ClipboardRun[] {
  const runs = rich.runs ?? (rich.text ? [{ text: rich.text, math: false }] : []);
  return runs.map((r) => (r.math ? { text: r.text, math: true } : { text: r.text }));
}

export function serializeMathRuns(runs: readonly ClipboardRun[]): string {
  return JSON.stringify(runs.map((r) => (r.math ? { text: r.text, math: true } : { text: r.text })));
}

/**
 * The pieces of a copied selection, or undefined when the payload is not a
 * valid list of runs (the caller then pastes the plain text). A formula's source
 * is cleaned as the box cleans it, and must be non-empty and within the limit.
 */
export function parseMathRuns(raw: string): DollarPiece[] | undefined {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!Array.isArray(data)) return undefined;
  const pieces: DollarPiece[] = [];
  for (const item of data as unknown[]) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return undefined;
    const { text, math } = item as { text?: unknown; math?: unknown };
    if (typeof text !== "string" || (math !== undefined && math !== true)) return undefined;
    if (math) {
      const latex = cleanInlineLatex(text);
      if (!latex || latex.length > INLINE_LATEX_MAX) return undefined;
      pieces.push({ kind: "math", latex });
    } else if (text) {
      pieces.push({ kind: "text", text });
    }
  }
  return pieces.length > 0 ? pieces : undefined;
}

/**
 * Whether a copy needs the custom type: it holds a formula, or its plain text
 * has a `$…$` that a plain paste would turn into one. Without it, the paste
 * would not keep the author's literal `$x$` as text.
 */
export function needsMathClipboard(runs: readonly ClipboardRun[]): boolean {
  if (runs.some((r) => r.math)) return true;
  return splitDollarMath(runs.map((r) => r.text).join("")).some((p) => p.kind === "math");
}
