import { afterEach, describe, expect, it, vi } from "vitest";
import { applyLook, cacheLook, LOOK_CACHE_KEY } from "./appearance.svelte.ts";
import { THEME_TOKENS } from "./theme.ts";

/** A stand-in for `document.documentElement` with the style methods applyLook uses. */
function fakeRoot() {
  const props = new Map<string, string>();
  return {
    props,
    style: {
      setProperty: (name: string, value: string) => props.set(name, value),
      removeProperty: (name: string) => {
        props.delete(name);
      },
    },
  };
}

describe("applyLook", () => {
  it("sets the overrides and the colour scheme", () => {
    const root = fakeRoot();
    applyLook({ scheme: "light", vars: { "--base-1": "#ffffff" } }, root as unknown as HTMLElement);
    expect(root.props.get("--base-1")).toBe("#ffffff");
    expect(root.props.get("color-scheme")).toBe("light");
  });

  it("removes the variables of the previous look, so the rest fall back to mocha.css", () => {
    const root = fakeRoot();
    applyLook({ scheme: "light", vars: { "--base-1": "#ffffff", "--primary": "#00ff00" } }, root as unknown as HTMLElement);
    applyLook({ scheme: "dark", vars: { "--primary": "#ff0000" } }, root as unknown as HTMLElement);
    expect(root.props.has("--base-1")).toBe(false);
    expect(root.props.get("--primary")).toBe("#ff0000");
    expect(root.props.get("color-scheme")).toBe("dark");
    for (const token of THEME_TOKENS) {
      if (token.name !== "primary") expect(root.props.has(`--${token.name}`)).toBe(false);
    }
  });
});

describe("cacheLook", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the look under the key app.html reads", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      setItem: (key: string, value: string) => store.set(key, value),
    });
    cacheLook({ scheme: "light", vars: { "--base-1": "#ffffff" } });
    expect(LOOK_CACHE_KEY).toBe("rednotes-plus.look");
    expect(JSON.parse(store.get(LOOK_CACHE_KEY)!)).toEqual({ scheme: "light", vars: { "--base-1": "#ffffff" } });
  });

  it("is not an error when storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(() => cacheLook({ scheme: "dark", vars: {} })).not.toThrow();
  });
});
