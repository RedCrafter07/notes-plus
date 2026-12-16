import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CustomTheme } from "#lib/tauri/bindings.ts";
import {
  CONTRAST_CHECKS,
  cleanHex,
  cleanThemeName,
  contrastRatio,
  contrastWarnings,
  duplicateTheme,
  effectiveColors,
  lookFor,
  MAX_THEME_FILE_CHARS,
  MAX_THEME_NAME_CHARS,
  MOCHA_COLORS,
  newThemeId,
  relativeLuminance,
  takenThemeIds,
  THEME_FILE_FORMAT,
  THEME_GROUPS,
  THEME_TOKENS,
  themeFromJson,
  themeStyle,
  themeToJson,
  withColor,
} from "./theme.ts";

const mochaCss = readFileSync(new URL("../../mocha.css", import.meta.url), "utf8");

/** The `hsl()` variables of mocha.css, by name. */
function cssVariables(): Map<string, string> {
  const vars = new Map<string, string>();
  for (const m of mochaCss.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) vars.set(m[1], m[2].trim());
  return vars;
}

/** hsl(h, s%, l%) to [r, g, b] in 0-255, as CSS converts it. */
function hslToRgb(css: string): [number, number, number] {
  const m = css.match(/hsl\((\d+)deg,\s*(\d+)%,\s*(\d+)%\)/);
  if (!m) throw new Error(`not an hsl colour: ${css}`);
  const h = Number(m[1]);
  const s = Number(m[2]) / 100;
  const l = Number(m[3]) / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((x) => Math.round(x * 255)) as [number, number, number];
}

function hexToRgb(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function theme(colors: Record<string, string>, scheme: "dark" | "light" = "dark"): CustomTheme {
  return { id: "night", name: "Night", scheme, colors };
}

describe("the token table", () => {
  it("lists each token once, in a group the editor shows", () => {
    const names = THEME_TOKENS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    const groups = new Set(THEME_GROUPS.map((g) => g.id));
    for (const token of THEME_TOKENS) expect(groups.has(token.group)).toBe(true);
  });

  it("has exactly the colours of the built-in Mocha table", () => {
    expect(Object.keys(MOCHA_COLORS).sort()).toEqual(THEME_TOKENS.map((t) => t.name).sort());
  });

  it("matches the colour variables of mocha.css, so a new one cannot be left out", () => {
    const declared = [...cssVariables().keys()].filter((name) => THEME_TOKENS.some((t) => t.name === name));
    expect(declared.sort()).toEqual(THEME_TOKENS.map((t) => t.name).sort());
  });

  it("keeps the Mocha table within a unit per channel of mocha.css", () => {
    const vars = cssVariables();
    for (const token of THEME_TOKENS) {
      const css = vars.get(token.name);
      expect(css, token.name).toBeDefined();
      const fromCss = hslToRgb(css!);
      const fromTable = hexToRgb(MOCHA_COLORS[token.name]);
      fromCss.forEach((channel, i) => {
        expect(Math.abs(channel - fromTable[i]), `${token.name} channel ${i}`).toBeLessThanOrEqual(1);
      });
    }
  });
});

describe("cleanHex", () => {
  it("keeps #rrggbb and lower-cases it", () => {
    expect(cleanHex("#AABBCC")).toBe("#aabbcc");
    expect(cleanHex("  #0a0b0c ")).toBe("#0a0b0c");
  });

  it("refuses the other forms a theme does not store", () => {
    for (const bad of ["#abc", "aabbcc", "#aabbc", "#gggggg", "red", "", 42, null]) {
      expect(cleanHex(bad), String(bad)).toBeNull();
    }
  });
});

describe("effectiveColors and themeStyle", () => {
  it("is Mocha when a theme overrides nothing", () => {
    expect(effectiveColors({})).toEqual(MOCHA_COLORS);
    expect(themeStyle(theme({}))).toEqual({});
  });

  it("applies the valid overrides and ignores unknown tokens and bad colours", () => {
    const colors = { "base-1": "#101010", "nav-bar": "#ff0000", "base-2": "blue", primary: "#ABCDEF" };
    const effective = effectiveColors(colors);
    expect(effective["base-1"]).toBe("#101010");
    expect(effective["primary"]).toBe("#abcdef");
    expect(effective["base-2"]).toBe(MOCHA_COLORS["base-2"]);
    expect(effective).not.toHaveProperty("nav-bar");
    expect(themeStyle(theme(colors))).toEqual({ "--base-1": "#101010", "--primary": "#abcdef" });
  });
});

describe("lookFor", () => {
  it("is the built-in dark look for Mocha and for an id no theme has", () => {
    expect(lookFor("mocha", [theme({ "base-1": "#ffffff" })])).toEqual({ scheme: "dark", vars: {} });
    expect(lookFor("gone", [])).toEqual({ scheme: "dark", vars: {} });
  });

  it("gives a custom theme its scheme and overrides", () => {
    const light = theme({ "base-1": "#ffffff" }, "light");
    expect(lookFor("night", [light])).toEqual({ scheme: "light", vars: { "--base-1": "#ffffff" } });
  });

  it("gives a built-in theme its scheme and all of its colours", () => {
    const nord = lookFor("nord", []);
    expect(nord.scheme).toBe("dark");
    expect(nord.vars["--base-1"]).toBe("#3b4252");
    expect(Object.keys(nord.vars).sort()).toEqual(THEME_TOKENS.map((t) => `--${t.name}`).sort());
    expect(lookFor("latte", []).scheme).toBe("light");
  });

  it("does not let a custom theme take a built-in id", () => {
    const shadow = theme({ "base-1": "#ffffff" }, "light");
    shadow.id = "nord";
    expect(lookFor("nord", [shadow])).toEqual(lookFor("nord", []));
  });
});

describe("takenThemeIds", () => {
  it("lists the built-in ids and the custom ones", () => {
    const taken = takenThemeIds([theme({})]);
    expect(taken).toEqual(expect.arrayContaining(["mocha", "nord", "latte", "night"]));
    expect(taken).not.toContain(newThemeId(taken));
  });
});

describe("contrast", () => {
  it("is 21 for black on white, 1 for a colour on itself, and symmetric", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#336699", "#336699")).toBeCloseTo(1, 5);
    expect(contrastRatio("#123456", "#abcdef")).toBeCloseTo(contrastRatio("#abcdef", "#123456"), 10);
  });

  it("is 0 luminance for black", () => {
    expect(relativeLuminance("#000000")).toBe(0);
  });

  it("names only tokens that have a label", () => {
    for (const check of CONTRAST_CHECKS) {
      expect(THEME_TOKENS.some((t) => t.name === check.text)).toBe(true);
      expect(THEME_TOKENS.some((t) => t.name === check.background)).toBe(true);
    }
  });

  it("warns about nothing in Mocha", () => {
    expect(contrastWarnings({})).toEqual([]);
  });

  it("names the pair that is too low", () => {
    const warnings = contrastWarnings({ "content-1": "#f0f0f0", "base-1": "#f5f5f5" });
    const pair = warnings.find((w) => w.text === "content-1" && w.background === "base-1");
    expect(pair).toBeDefined();
    expect(pair!.ratio).toBeLessThan(4.5);
    expect(pair!.min).toBe(4.5);
  });
});

describe("cleanThemeName", () => {
  it("trims, drops control characters and caps the length in characters", () => {
    expect(cleanThemeName("  Night\u0007 sky  ")).toBe("Night sky");
    const long = cleanThemeName("é".repeat(60));
    expect([...long]).toHaveLength(MAX_THEME_NAME_CHARS);
  });

  it("gives an empty name a fallback", () => {
    expect(cleanThemeName("   ")).toBe("Custom theme");
  });
});

describe("theme ids and copies", () => {
  it("makes an id that no theme has", () => {
    const taken = ["theme-abc-x"];
    const picks = [0.5, 0.5, 0.25];
    const random = () => picks.shift() ?? 0.9;
    const id = newThemeId(taken, 1000, random);
    expect(taken).not.toContain(id);
    expect(id.startsWith("theme-")).toBe(true);
  });

  it("copies a custom theme's colours without sharing the object", () => {
    const source = theme({ "base-1": "#101010" }, "light");
    const copy = duplicateTheme(source, "copy", "Night copy");
    expect(copy).toEqual({ id: "copy", name: "Night copy", scheme: "light", colors: { "base-1": "#101010" } });
    expect(copy.colors).not.toBe(source.colors);
  });

  it("copies Mocha as a theme with no overrides", () => {
    expect(duplicateTheme(null, "copy", "Copy")).toEqual({ id: "copy", name: "Copy", scheme: "dark", colors: {} });
  });

  it("sets a colour, or removes the override with null", () => {
    const set = withColor({}, "base-1", "#101010");
    expect(set).toEqual({ "base-1": "#101010" });
    expect(withColor(set, "base-1", null)).toEqual({});
    expect(set).toEqual({ "base-1": "#101010" });
  });
});

describe("the theme file", () => {
  it("reads back what it wrote, with only the colours the theme changes", () => {
    const original = theme({ "base-1": "#101010", "cover-red": "#ff0000" }, "light");
    original.name = "Night";
    const text = themeToJson(original);
    expect(JSON.parse(text).format).toBe(THEME_FILE_FORMAT);
    expect(themeFromJson(text)).toEqual({ name: "Night", scheme: "light", colors: original.colors });
  });

  it("refuses JSON that is not a theme", () => {
    expect(themeFromJson("not json")).toBeNull();
    expect(themeFromJson("[]")).toBeNull();
    expect(themeFromJson('{"name":"x","scheme":"dark","colors":{}}')).toBeNull();
    expect(themeFromJson(JSON.stringify({ format: THEME_FILE_FORMAT, scheme: "blue" }))).toBeNull();
  });

  it("refuses a file that is too large", () => {
    const big = JSON.stringify({ format: THEME_FILE_FORMAT, scheme: "dark", name: "x".repeat(MAX_THEME_FILE_CHARS) });
    expect(themeFromJson(big)).toBeNull();
  });

  it("drops colours it does not know and keeps the rest", () => {
    const text = JSON.stringify({
      format: THEME_FILE_FORMAT,
      scheme: "dark",
      name: "Mixed",
      colors: { "base-1": "#ABCDEF", "base-2": "blue", "nav-bar": "#000000" },
    });
    expect(themeFromJson(text)).toEqual({ name: "Mixed", scheme: "dark", colors: { "base-1": "#abcdef" } });
  });

  it("gives a file without a usable name the fallback", () => {
    const text = JSON.stringify({ format: THEME_FILE_FORMAT, scheme: "dark", name: 7, colors: [] });
    expect(themeFromJson(text)).toEqual({ name: "Custom theme", scheme: "dark", colors: {} });
  });
});
