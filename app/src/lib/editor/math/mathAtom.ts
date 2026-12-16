/*
 * An inline formula as it sits in a text box: a non-editable span whose
 * `data-latex` holds the source, and whose picture is the typeset shape. The
 * picture is built with DOM calls, never innerHTML, and the rules for the
 * source are in inlineMath.ts. Only `data-latex` is read back (richDom.ts), so a
 * damaged picture cannot change a formula.
 */
import { INLINE_MATH_SCALE } from "../text";
import { getMathShape, MATH_TEXT_FONT, type MathState } from "../render/math";
import { atomGeometry } from "./inlineMath";
import { t } from "#lib/i18n/index.svelte.ts";

export const ATOM_SELECTOR = "[data-rn-math]";

const SVG_NS = "http://www.w3.org/2000/svg";

/** The atom's look (STYLE.md, "Formula atom"). `data-[selected]` is set while the selection covers it. */
const ATOM_CLASS = "inline align-baseline rounded-sm cursor-pointer transition-colors data-[selected]:bg-primary/15";
const SOURCE_CLASS = "font-mono";
const PENDING_CLASS = "opacity-50";
const FAILED_CLASS = "text-destructive underline decoration-wavy decoration-destructive";

/** A colour from `\color{…}`, accepted only as a hex or a plain colour name or `rgb()`: never a url() or a longer value. */
const SAFE_COLOR_RE = /^(#[0-9a-f]{3,8}|[a-z]+|rgba?\([\d\s,.%]+\))$/i;

/** The atom with its source only (no picture yet). `renderAtom` draws the picture. */
export function createMathAtom(latex: string): HTMLSpanElement {
  const atom = document.createElement("span");
  atom.dataset.rnMath = "";
  atom.dataset.latex = latex;
  atom.contentEditable = "false";
  atom.setAttribute("role", "img");
  atom.setAttribute("aria-label", t("editor.math.atom.aria", { latex }));
  atom.className = ATOM_CLASS;
  atom.append(hiddenSource(latex));
  return atom;
}

/**
 * Draws the atom's picture for the formula's current state. It rebuilds only
 * when the state changed, so a ready atom costs nothing on each epoch. `inkOf`
 * maps a `\color{…}` colour for the paper (dark paper), as the canvas does.
 */
export function renderAtom(atom: HTMLElement, inkOf: (color: string) => string = (c) => c): void {
  const latex = atom.dataset.latex ?? "";
  const state = getMathShape(latex, true);
  const key = state.status === "failed" ? `failed:${state.error}` : state.status;
  if (atom.dataset.state === key) return;
  atom.dataset.state = key;
  if (state.status === "ready") {
    atom.replaceChildren(hiddenSource(latex), shapePicture(state, inkOf));
    atom.removeAttribute("title");
  } else {
    // The source is visible here, so a plain copy takes it from the picture.
    atom.replaceChildren(sourcePicture(latex, state));
    if (state.status === "failed") atom.title = state.error;
    else atom.removeAttribute("title");
  }
}

/** Renders every atom under `root`. */
export function rehydrateAtoms(root: ParentNode, inkOf?: (color: string) => string): void {
  for (const atom of root.querySelectorAll<HTMLElement>(ATOM_SELECTOR)) renderAtom(atom, inkOf);
}

/**
 * Zero-width spaces either side of an atom that sits at a line's edge. Chromium
 * places the caret beside a non-editable element only when text is there.
 */
export function guardAtom(atom: HTMLElement): void {
  const prev = atom.previousSibling;
  if (!prev || isLineEdge(prev, "before")) atom.before(document.createTextNode("​"));
  const next = atom.nextSibling;
  if (!next || isLineEdge(next, "after")) atom.after(document.createTextNode("​"));
}

/**
 * Moves a range's ends out of atoms, so a copy, cut or format takes whole formulas
 * and never half of one (its SVG text is selectable, so a boundary can sit in it).
 * A start inside an atom goes before it, an end inside one goes after it. A caret
 * inside an atom goes after it, so it never selects the formula.
 */
export function keepAtomsWhole(range: Range): void {
  if (range.collapsed) {
    const atom = atomOf(range.startContainer);
    if (atom) {
      range.setStartAfter(atom);
      range.collapse(true);
    }
    return;
  }
  const start = atomOf(range.startContainer);
  if (start) range.setStartBefore(start);
  const end = atomOf(range.endContainer);
  if (end) range.setEndAfter(end);
}

function atomOf(node: Node): HTMLElement | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return element?.closest<HTMLElement>(ATOM_SELECTOR) ?? null;
}

/** Marks the atoms a non-collapsed selection covers, so they show the selection colour (SVG takes no highlight). */
export function markSelectedAtoms(root: HTMLElement): void {
  const sel = window.getSelection();
  const range =
    sel && sel.rangeCount > 0 && !sel.isCollapsed && root.contains(sel.anchorNode) ? sel.getRangeAt(0) : undefined;
  for (const atom of root.querySelectorAll<HTMLElement>(ATOM_SELECTOR)) {
    atom.toggleAttribute("data-selected", !!range && range.intersectsNode(atom));
  }
}

/** The source as text, hidden from the eye and from screen readers (the atom has an aria-label), copied by a plain copy. */
function hiddenSource(latex: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "sr-only";
  span.textContent = latex;
  return span;
}

/** The source shown in mono, for a formula still typesetting or one that failed. */
function sourcePicture(latex: string, state: MathState): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = `${SOURCE_CLASS} ${state.status === "failed" ? FAILED_CLASS : PENDING_CLASS}`;
  span.textContent = latex;
  return span;
}

function shapePicture(state: Extract<MathState, { status: "ready" }>, inkOf: (color: string) => string): SVGSVGElement {
  const { shape } = state;
  const geometry = atomGeometry(shape, INLINE_MATH_SCALE);
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", geometry.viewBox);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "currentColor");
  svg.style.display = "inline-block";
  svg.style.overflow = "visible";
  svg.style.width = `${geometry.width}em`;
  svg.style.height = `${geometry.height}em`;
  svg.style.verticalAlign = `${-geometry.descent}em`;
  for (const part of shape.parts) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", part.d);
    path.setAttribute("fill", part.color === null ? "currentColor" : safeInk(inkOf(part.color)));
    svg.append(path);
  }
  for (const item of shape.texts) {
    const text = document.createElementNS(SVG_NS, "text");
    text.setAttribute("x", String(item.x));
    text.setAttribute("y", String(item.y));
    text.setAttribute("font-size", String(item.size));
    text.setAttribute("font-family", MATH_TEXT_FONT);
    text.setAttribute("fill", item.color === null ? "currentColor" : safeInk(inkOf(item.color)));
    text.textContent = item.text;
    svg.append(text);
  }
  return svg;
}

function safeInk(color: string): string {
  return SAFE_COLOR_RE.test(color) ? color : "currentColor";
}

function isLineEdge(node: Node, side: "before" | "after"): boolean {
  if (node.nodeName === "BR") return true;
  if (node.nodeType !== Node.TEXT_NODE) return false;
  const text = node.textContent ?? "";
  return side === "before" ? text.endsWith("\n") : text.startsWith("\n");
}

