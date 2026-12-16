import type { MessageKey } from "#lib/i18n/en.ts";
import type { CustomTheme, ThemeScheme } from "#lib/tauri/bindings.ts";
import { hexToRgb } from "#lib/util/colors.ts";
import { BUILTIN_THEMES } from "./builtinThemes.ts";

/*
 * Colour themes (Settings > Appearance). A theme is a set of colour tokens
 * over the built-in Catppuccin Mocha ones, which live in `mocha.css` as CSS
 * variables. The other built-in themes are in `builtinThemes.ts`, and users
 * copy them to edit. This module is pure: the token list, the Mocha table, the
 * CSS overrides of a theme, contrast checks and the theme file format. Rust
 * keeps the same token list and sanitises stored themes (`structs/theme.rs`).
 */

/** The id of the built-in theme, which the settings store as `theme`. */
export const MOCHA_THEME_ID = "mocha";

/** The name of the built-in theme. A name, not translated. */
export const MOCHA_NAME = "Catppuccin Mocha";

/**
 * Every built-in theme, Mocha first, in the shape of a custom theme so the
 * editor can show one read-only and copy it. Mocha has no overrides: its
 * colours are `mocha.css`.
 */
export const BUILT_IN_THEMES: readonly CustomTheme[] = [
  { id: MOCHA_THEME_ID, name: MOCHA_NAME, scheme: "dark", colors: {} },
  ...BUILTIN_THEMES,
];

/** Most custom themes kept (`MAX_CUSTOM_THEMES` in Rust). */
export const MAX_CUSTOM_THEMES = 20;

/** Longest theme name, in characters (`MAX_THEME_NAME_CHARS` in Rust). */
export const MAX_THEME_NAME_CHARS = 40;

/** The `format` of a theme file, so a random JSON file is refused. */
export const THEME_FILE_FORMAT = "rednotes-plus-theme";

/** Larger theme files are refused without being read. */
export const MAX_THEME_FILE_CHARS = 64 * 1024;

export type ThemeGroup = "surfaces" | "text" | "accents" | "status" | "covers";

export interface ThemeToken {
  /** The token name, without `--`: the key of `CustomTheme.colors`. */
  readonly name: string;
  readonly group: ThemeGroup;
  readonly label: MessageKey;
}

/** The editable colours, in the order the editor lists them. */
export const THEME_TOKENS: readonly ThemeToken[] = [
  { name: "base-1", group: "surfaces", label: "settings.appearance.token.base-1" },
  { name: "base-2", group: "surfaces", label: "settings.appearance.token.base-2" },
  { name: "base-3", group: "surfaces", label: "settings.appearance.token.base-3" },
  { name: "overlay", group: "surfaces", label: "settings.appearance.token.overlay" },
  { name: "content-1", group: "text", label: "settings.appearance.token.content-1" },
  { name: "content-2", group: "text", label: "settings.appearance.token.content-2" },
  { name: "content-3", group: "text", label: "settings.appearance.token.content-3" },
  { name: "primary", group: "accents", label: "settings.appearance.token.primary" },
  { name: "accent", group: "accents", label: "settings.appearance.token.accent" },
  { name: "cursor", group: "accents", label: "settings.appearance.token.cursor" },
  { name: "selection", group: "accents", label: "settings.appearance.token.selection" },
  { name: "info", group: "status", label: "settings.appearance.token.info" },
  { name: "info-content", group: "status", label: "settings.appearance.token.info-content" },
  { name: "success", group: "status", label: "settings.appearance.token.success" },
  { name: "success-content", group: "status", label: "settings.appearance.token.success-content" },
  { name: "warning", group: "status", label: "settings.appearance.token.warning" },
  { name: "warning-content", group: "status", label: "settings.appearance.token.warning-content" },
  { name: "destructive", group: "status", label: "settings.appearance.token.destructive" },
  { name: "destructive-content", group: "status", label: "settings.appearance.token.destructive-content" },
  { name: "cover-red", group: "covers", label: "settings.appearance.token.cover-red" },
  { name: "cover-peach", group: "covers", label: "settings.appearance.token.cover-peach" },
  { name: "cover-yellow", group: "covers", label: "settings.appearance.token.cover-yellow" },
  { name: "cover-green", group: "covers", label: "settings.appearance.token.cover-green" },
  { name: "cover-teal", group: "covers", label: "settings.appearance.token.cover-teal" },
  { name: "cover-blue", group: "covers", label: "settings.appearance.token.cover-blue" },
  { name: "cover-mauve", group: "covers", label: "settings.appearance.token.cover-mauve" },
  { name: "cover-pink", group: "covers", label: "settings.appearance.token.cover-pink" },
  { name: "cover-content", group: "covers", label: "settings.appearance.token.cover-content" },
];

/** The groups of the editor, in order, with their headings. */
export const THEME_GROUPS: readonly { id: ThemeGroup; label: MessageKey }[] = [
  { id: "surfaces", label: "settings.appearance.group.surfaces" },
  { id: "text", label: "settings.appearance.group.text" },
  { id: "accents", label: "settings.appearance.group.accents" },
  { id: "status", label: "settings.appearance.group.status" },
  { id: "covers", label: "settings.appearance.group.covers" },
];

/**
 * The built-in colours as hex. They are the `hsl()` values of `mocha.css`
 * converted once; a test keeps this table within a unit of `mocha.css`.
 */
export const MOCHA_COLORS: Readonly<Record<string, string>> = {
  "base-1": "#1e1e2e",
  "base-2": "#181825",
  "base-3": "#12121c",
  overlay: "#6b6f85",
  "content-1": "#cdd6f4",
  "content-2": "#bac2de",
  "content-3": "#a6adc9",
  primary: "#caa6f7",
  accent: "#f5dfdb",
  cursor: "#f5dfdb",
  selection: "#949ab3",
  info: "#89b5fa",
  "info-content": "#12121c",
  success: "#a6e3a1",
  "success-content": "#12121c",
  warning: "#f9e1ae",
  "warning-content": "#12121c",
  destructive: "#f38ca9",
  "destructive-content": "#12121c",
  "cover-red": "#f38ca9",
  "cover-peach": "#fab285",
  "cover-yellow": "#f9e1ae",
  "cover-green": "#a6e3a1",
  "cover-teal": "#93e1d4",
  "cover-blue": "#89b5fa",
  "cover-mauve": "#caa6f7",
  "cover-pink": "#f5c2e7",
  "cover-content": "#12121c",
};

/** Token name to colour, as stored in `CustomTheme.colors` (a token may be absent). */
export type ThemeColors = Partial<Record<string, string>>;

const TOKEN_NAMES = new Set(THEME_TOKENS.map((t) => t.name));

/** The label of a token, for the editor's text. An unknown name gets the theme label. */
export function tokenLabel(name: string): MessageKey {
  return THEME_TOKENS.find((t) => t.name === name)?.label ?? "settings.appearance.theme.label";
}

/** `#rrggbb` in lower case, or `null`: the only form a theme stores. */
export function cleanHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const hex = value.trim();
  return /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : null;
}

/** The Mocha colours with a theme's valid overrides on top. */
export function effectiveColors(colors: ThemeColors): Record<string, string> {
  const result: Record<string, string> = { ...MOCHA_COLORS };
  for (const [name, value] of Object.entries(colors)) {
    const hex = cleanHex(value);
    if (TOKEN_NAMES.has(name) && hex) result[name] = hex;
  }
  return result;
}

/**
 * The CSS variables a theme overrides: `--base-1: #101010`, one per valid
 * colour of a known token. A token it leaves out keeps its `mocha.css` value.
 */
export function themeStyle(theme: { colors: ThemeColors }): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [name, value] of Object.entries(theme.colors)) {
    const hex = cleanHex(value);
    if (TOKEN_NAMES.has(name) && hex) vars[`--${name}`] = hex;
  }
  return vars;
}

/** What the document shows: the colour scheme and the variables that differ from Mocha. */
export interface ThemeLook {
  scheme: ThemeScheme;
  vars: Record<string, string>;
}

/**
 * The look of a theme id. A built-in id is looked up first, so no custom theme
 * can shadow one. Mocha, and any id that matches no theme, is the built-in look.
 */
export function lookFor(themeId: string, themes: readonly CustomTheme[]): ThemeLook {
  const theme = BUILT_IN_THEMES.find((t) => t.id === themeId) ?? themes.find((t) => t.id === themeId);
  if (!theme) return { scheme: "dark", vars: {} };
  return { scheme: theme.scheme === "light" ? "light" : "dark", vars: themeStyle(theme) };
}

/** The ids a new theme must avoid: every built-in one and the ids of `themes`. */
export function takenThemeIds(themes: readonly CustomTheme[]): string[] {
  return [...BUILT_IN_THEMES.map((t) => t.id), ...themes.map((t) => t.id)];
}

/** WCAG relative luminance of a `#rrggbb` colour (0 for an invalid one). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex) ?? [0, 0, 0];
  const linear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio between two colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [light, dark] = la > lb ? [la, lb] : [lb, la];
  return (light + 0.05) / (dark + 0.05);
}

/** Text that must stay readable on a background: `min` is the ratio asked for. */
export const CONTRAST_CHECKS: readonly { text: string; background: string; min: number }[] = [
  { text: "content-1", background: "base-1", min: 4.5 },
  { text: "content-2", background: "base-1", min: 4.5 },
  { text: "content-3", background: "base-1", min: 4.5 },
  { text: "content-1", background: "base-2", min: 4.5 },
  { text: "primary", background: "base-1", min: 4.5 },
  { text: "base-1", background: "primary", min: 4.5 },
  { text: "info-content", background: "info", min: 4.5 },
  { text: "success-content", background: "success", min: 4.5 },
  { text: "warning-content", background: "warning", min: 4.5 },
  { text: "destructive-content", background: "destructive", min: 4.5 },
];

export interface ContrastWarning {
  text: string;
  background: string;
  ratio: number;
  min: number;
}

/** The checks of `CONTRAST_CHECKS` that the colours fail, in their order. */
export function contrastWarnings(colors: ThemeColors): ContrastWarning[] {
  const effective = effectiveColors(colors);
  const warnings: ContrastWarning[] = [];
  for (const check of CONTRAST_CHECKS) {
    const ratio = contrastRatio(effective[check.text], effective[check.background]);
    if (ratio < check.min) warnings.push({ ...check, ratio });
  }
  return warnings;
}

/** A name as stored: no control characters, trimmed, at most 40 characters. */
export function cleanThemeName(value: string): string {
  const cleaned = [...value].filter((c) => !/\p{Cc}/u.test(c)).join("");
  const capped = [...cleaned.trim()].slice(0, MAX_THEME_NAME_CHARS).join("").trimEnd();
  return capped || "Custom theme";
}

/**
 * A new id for a theme, not in `taken`. `now` and `random` are injected so the
 * result is testable; they default to the clock and `Math.random`.
 */
export function newThemeId(
  taken: readonly string[],
  now: number = Date.now(),
  random: () => number = Math.random,
): string {
  for (;;) {
    const id = `theme-${now.toString(36)}-${random().toString(36).slice(2, 8)}`;
    if (!taken.includes(id)) return id;
  }
}

/**
 * A copy of a theme under a new id and name. Copying Mocha (`null`) gives a
 * theme with no overrides, which starts as Mocha itself.
 */
export function duplicateTheme(
  source: CustomTheme | null,
  id: string,
  name: string,
): CustomTheme {
  return {
    id,
    name: cleanThemeName(name),
    scheme: source?.scheme ?? "dark",
    colors: { ...(source?.colors ?? {}) },
  };
}

/** Sets one colour of a theme; `null` removes the override (back to the Mocha colour). */
export function withColor(colors: ThemeColors, name: string, hex: string | null): ThemeColors {
  const next = { ...colors };
  if (hex === null) delete next[name];
  else next[name] = hex;
  return next;
}

/** The theme file: the colours the theme changes, with a format marker. */
export function themeToJson(theme: CustomTheme): string {
  const colors: ThemeColors = {};
  for (const token of THEME_TOKENS) {
    const hex = cleanHex(theme.colors[token.name]);
    if (hex) colors[token.name] = hex;
  }
  return JSON.stringify(
    { format: THEME_FILE_FORMAT, version: 1, name: theme.name, scheme: theme.scheme, colors },
    null,
    2,
  );
}

/**
 * Reads a theme file. `null` for anything that is not one: other JSON, a bad
 * scheme, or a file too large. Colours are cleaned as `CustomTheme` stores
 * them; the caller gives the theme its id.
 */
export function themeFromJson(text: string): Omit<CustomTheme, "id"> | null {
  if (text.length > MAX_THEME_FILE_CHARS) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const file = data as Record<string, unknown>;
  if (file.format !== THEME_FILE_FORMAT) return null;
  const scheme: ThemeScheme | null = file.scheme === "light" || file.scheme === "dark" ? file.scheme : null;
  if (!scheme) return null;

  const colors: ThemeColors = {};
  const stored = typeof file.colors === "object" && file.colors !== null ? (file.colors as Record<string, unknown>) : {};
  for (const token of THEME_TOKENS) {
    const hex = cleanHex(stored[token.name]);
    if (hex) colors[token.name] = hex;
  }
  return { name: cleanThemeName(typeof file.name === "string" ? file.name : ""), scheme, colors };
}
