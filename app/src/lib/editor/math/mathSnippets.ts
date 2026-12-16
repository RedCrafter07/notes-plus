/*
 * The formula editor's symbol palette and its caret moves, as pure functions:
 * a tap inserts a symbol or template at the caret, and Tab moves between the
 * empty `{}` slots a template leaves. MathEditor.svelte applies them; the
 * tests check them without the DOM.
 */

import { t } from "#lib/i18n/index.svelte.ts";

/** One palette button: what it shows, what it is called, and the LaTeX it inserts. */
export interface PaletteItem {
  glyph: string;
  name: string;
  /** Inserted at the caret. Each empty `{}` in it is a slot that Tab visits. */
  latex: string;
}

export interface PaletteTab {
  id: string;
  label: string;
  items: PaletteItem[];
}

const sym = (glyph: string, name: string, latex: string): PaletteItem => ({ glyph, name, latex });

export const SYMBOL_TABS: PaletteTab[] = [
  {
    id: "common",
    get label() { return t("editor.math.tab.common"); },
    items: [
      sym("+", "Plus", "+"),
      sym("−", "Minus", "-"),
      sym("=", "Equals", "="),
      sym("×", "Times", String.raw`\times`),
      sym("÷", "Divided by", String.raw`\div`),
      sym("±", "Plus or minus", String.raw`\pm`),
      sym("≠", "Not equal", String.raw`\neq`),
      sym("≤", "Less or equal", String.raw`\leq`),
      sym("≥", "Greater or equal", String.raw`\geq`),
      sym("≈", "Approximately", String.raw`\approx`),
      sym("∞", "Infinity", String.raw`\infty`),
      sym("π", "Pi", String.raw`\pi`),
      sym("∂", "Partial", String.raw`\partial`),
      sym("∫", "Integral", String.raw`\int`),
      sym("∑", "Sum", String.raw`\sum`),
      sym("→", "Arrow", String.raw`\to`),
    ],
  },
  {
    id: "greek",
    get label() { return t("editor.math.tab.greek"); },
    items: [
      sym("α", "alpha", String.raw`\alpha`),
      sym("β", "beta", String.raw`\beta`),
      sym("γ", "gamma", String.raw`\gamma`),
      sym("δ", "delta", String.raw`\delta`),
      sym("ε", "epsilon", String.raw`\varepsilon`),
      sym("ζ", "zeta", String.raw`\zeta`),
      sym("η", "eta", String.raw`\eta`),
      sym("θ", "theta", String.raw`\theta`),
      sym("λ", "lambda", String.raw`\lambda`),
      sym("μ", "mu", String.raw`\mu`),
      sym("ν", "nu", String.raw`\nu`),
      sym("ξ", "xi", String.raw`\xi`),
      sym("π", "pi", String.raw`\pi`),
      sym("ρ", "rho", String.raw`\rho`),
      sym("σ", "sigma", String.raw`\sigma`),
      sym("τ", "tau", String.raw`\tau`),
      sym("φ", "phi", String.raw`\varphi`),
      sym("χ", "chi", String.raw`\chi`),
      sym("ψ", "psi", String.raw`\psi`),
      sym("ω", "omega", String.raw`\omega`),
      sym("Γ", "Gamma", String.raw`\Gamma`),
      sym("Δ", "Delta", String.raw`\Delta`),
      sym("Θ", "Theta", String.raw`\Theta`),
      sym("Λ", "Lambda", String.raw`\Lambda`),
      sym("Ξ", "Xi", String.raw`\Xi`),
      sym("Π", "Pi (capital)", String.raw`\Pi`),
      sym("Σ", "Sigma", String.raw`\Sigma`),
      sym("Φ", "Phi", String.raw`\Phi`),
      sym("Ψ", "Psi", String.raw`\Psi`),
      sym("Ω", "Omega", String.raw`\Omega`),
    ],
  },
  {
    id: "operators",
    get label() { return t("editor.math.tab.operators"); },
    items: [
      sym("⋅", "Dot", String.raw`\cdot`),
      sym("∘", "Composition", String.raw`\circ`),
      sym("∓", "Minus or plus", String.raw`\mp`),
      sym("∏", "Product", String.raw`\prod`),
      sym("∮", "Contour integral", String.raw`\oint`),
      sym("∇", "Nabla", String.raw`\nabla`),
      sym("∪", "Union", String.raw`\cup`),
      sym("∩", "Intersection", String.raw`\cap`),
      sym("∈", "Element of", String.raw`\in`),
      sym("∉", "Not element of", String.raw`\notin`),
      sym("⊂", "Subset", String.raw`\subset`),
      sym("∅", "Empty set", String.raw`\emptyset`),
      sym("∀", "For all", String.raw`\forall`),
      sym("∃", "There exists", String.raw`\exists`),
      sym("¬", "Not", String.raw`\neg`),
      sym("∧", "And", String.raw`\land`),
      sym("∨", "Or", String.raw`\lor`),
      sym("′", "Prime", "'"),
    ],
  },
  {
    id: "relations",
    get label() { return t("editor.math.tab.relations"); },
    items: [
      sym("≡", "Equivalent", String.raw`\equiv`),
      sym("∼", "Similar", String.raw`\sim`),
      sym("≃", "Asymptotically equal", String.raw`\simeq`),
      sym("≅", "Congruent", String.raw`\cong`),
      sym("∝", "Proportional", String.raw`\propto`),
      sym("≪", "Much less", String.raw`\ll`),
      sym("≫", "Much greater", String.raw`\gg`),
      sym("⊥", "Perpendicular", String.raw`\perp`),
      sym("∥", "Parallel", String.raw`\parallel`),
      sym("⊆", "Subset or equal", String.raw`\subseteq`),
      sym("⊇", "Superset or equal", String.raw`\supseteq`),
    ],
  },
  {
    id: "arrows",
    get label() { return t("editor.math.tab.arrows"); },
    items: [
      sym("←", "Left arrow", String.raw`\leftarrow`),
      sym("↔", "Left and right arrow", String.raw`\leftrightarrow`),
      sym("↑", "Up arrow", String.raw`\uparrow`),
      sym("↓", "Down arrow", String.raw`\downarrow`),
      sym("⟶", "Long arrow", String.raw`\longrightarrow`),
      sym("⇒", "Implies", String.raw`\Rightarrow`),
      sym("⇐", "Implied by", String.raw`\Leftarrow`),
      sym("⇔", "If and only if", String.raw`\Leftrightarrow`),
      sym("⟹", "Long implies", String.raw`\Longrightarrow`),
      sym("↦", "Maps to", String.raw`\mapsto`),
    ],
  },
  {
    id: "structures",
    get label() { return t("editor.math.tab.structures"); },
    items: [
      sym("a/b", "Fraction", String.raw`\frac{}{}`),
      sym("xⁿ", "Power", "^{}"),
      sym("xₙ", "Index", "_{}"),
      sym("√", "Square root", String.raw`\sqrt{}`),
      sym("ⁿ√", "n-th root", String.raw`\sqrt[{}]{}`),
      sym("∑", "Sum with limits", String.raw`\sum_{}^{}`),
      sym("∫", "Integral with limits", String.raw`\int_{}^{}`),
      sym("lim", "Limit", String.raw`\lim_{{} \to {}}`),
      sym("( )", "Brackets that grow", String.raw`\left({}\right)`),
      sym("[ ]", "2×2 matrix", String.raw`\begin{pmatrix} {} & {} \\ {} & {} \end{pmatrix}`),
      sym("{ }", "Cases", String.raw`\begin{cases} {} \\ {} \end{cases}`),
      sym("v⃗", "Vector", String.raw`\vec{}`),
      sym("x̂", "Hat", String.raw`\hat{}`),
      sym("x̄", "Bar", String.raw`\bar{}`),
    ],
  },
];

/** Index of the `{` of each empty `{}` slot, in order. An escaped `\{}` is not a slot. */
export function slotsOf(text: string): number[] {
  const starts: number[] = [];
  for (let i = text.indexOf("{}"); i !== -1; i = text.indexOf("{}", i + 1)) {
    if (i > 0 && text[i - 1] === "\\") continue;
    starts.push(i);
  }
  return starts;
}

/**
 * Where the caret goes for Tab (forward) or Shift+Tab: inside the next empty
 * slot after `caret`, wrapping round the text. `undefined` when there is no
 * slot, so the key can move focus as usual.
 */
export function nextSlot(text: string, caret: number, forward: boolean): number | undefined {
  const starts = slotsOf(text);
  if (starts.length === 0) return undefined;
  if (forward) {
    const start = starts.find((i) => i >= caret) ?? starts[0];
    return start + 1;
  }
  // A slot the caret is inside has its `{` just before the caret, so it does not count.
  const earlier = starts.filter((i) => i + 1 < caret);
  const start = earlier.length > 0 ? earlier[earlier.length - 1] : starts[starts.length - 1];
  return start + 1;
}

export interface SnippetEdit {
  text: string;
  /** The caret: inside the first empty slot of the snippet, else after it. */
  caret: number;
}

/**
 * Puts `latex` in place of `text[start..end]`. A command word followed by a
 * letter gets a space, or `\alpha` and `x` would read as one command.
 */
export function insertSnippet(text: string, start: number, end: number, latex: string): SnippetEdit {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const gap = /[a-zA-Z]$/.test(latex) && /^[a-zA-Z]/.test(after) ? " " : "";
  const first = slotsOf(latex)[0];
  return {
    text: before + latex + gap + after,
    caret: before.length + (first === undefined ? latex.length : first + 1),
  };
}
