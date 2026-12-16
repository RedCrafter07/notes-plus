import { describe, expect, it } from "vitest";
import { BUILTIN_THEMES } from "./builtinThemes.ts";
import {
  BUILT_IN_THEMES,
  contrastRatio,
  contrastWarnings,
  effectiveColors,
  lookFor,
  MOCHA_THEME_ID,
  THEME_TOKENS,
} from "./theme.ts";

/** The light built-in themes. Their scheme is `light`; the rest are dark. */
const LIGHT_IDS = ["latte", "gruvbox-light", "solarized-light", "rose-pine-dawn"];

describe("the built-in themes", () => {
  it("are Mocha first, then the eleven others, with unique ids", () => {
    const ids = BUILT_IN_THEMES.map((t) => t.id);
    expect(ids[0]).toBe(MOCHA_THEME_ID);
    expect(ids.slice(1)).toEqual(BUILTIN_THEMES.map((t) => t.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(BUILTIN_THEMES).toHaveLength(11);
  });

  it("have a colour for every token, each a #rrggbb colour", () => {
    const tokens = THEME_TOKENS.map((t) => t.name).sort();
    for (const theme of BUILTIN_THEMES) {
      expect(Object.keys(theme.colors).sort(), theme.id).toEqual(tokens);
      for (const [name, hex] of Object.entries(theme.colors)) {
        expect(hex, `${theme.id} ${name}`).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it("are light exactly where the palette is light", () => {
    for (const theme of BUILTIN_THEMES) {
      expect(theme.scheme, theme.id).toBe(LIGHT_IDS.includes(theme.id) ? "light" : "dark");
    }
  });

  it("pass every contrast check the editor makes", () => {
    for (const theme of BUILT_IN_THEMES) {
      expect(contrastWarnings(theme.colors), theme.id).toEqual([]);
    }
  });

  it("keep the main and secondary text readable on all three surfaces", () => {
    for (const theme of BUILT_IN_THEMES) {
      const colors = effectiveColors(theme.colors);
      for (const text of ["content-1", "content-2"]) {
        for (const surface of ["base-1", "base-2", "base-3"]) {
          const ratio = contrastRatio(colors[text], colors[surface]);
          expect(ratio, `${theme.id}: ${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it("is looked up with its scheme and all of its colours", () => {
    for (const theme of BUILTIN_THEMES) {
      const look = lookFor(theme.id, []);
      expect(look.scheme, theme.id).toBe(theme.scheme);
      expect(Object.keys(look.vars)).toHaveLength(THEME_TOKENS.length);
      expect(look.vars["--base-1"]).toBe(theme.colors["base-1"]);
    }
  });
});
