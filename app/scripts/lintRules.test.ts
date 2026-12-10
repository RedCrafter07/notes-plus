import { describe, expect, it } from "vitest";
import {
  directTauriImports,
  eventsWithoutWrapper,
  iconButtonsWithoutTitle,
  rawLayerIndex,
  tagEnd,
  unusedDependencies,
} from "./lintRules";

describe("tagEnd", () => {
  it("skips a > inside an expression or a quoted value", () => {
    const tag = `<button onclick={() => go()} data-x="a>b">`;
    expect(tagEnd(tag, 7)).toBe(tag.length - 1);
  });
});

describe("iconButtonsWithoutTitle", () => {
  const check = (s: string) => iconButtonsWithoutTitle("x.svelte", s).map((p) => p.message);

  it("flags an icon-only button with aria-label but no title", () => {
    expect(check(`<button aria-label="Close" onclick={() => close()}>\n  <IconX size={18} />\n</button>`)).toHaveLength(1);
  });

  it("flags an icon-only button with no label at all", () => {
    expect(check(`<button><IconX /></button>`)[0]).toContain("no aria-label");
  });

  it("accepts title and aria-label, in any order and as expressions", () => {
    expect(check(`<button title="Close" aria-label="Close"><IconX /></button>`)).toEqual([]);
    expect(check(`<button aria-label={label} title={label}><item.icon /></button>`)).toEqual([]);
  });

  it("leaves buttons with visible text alone", () => {
    expect(check(`<button aria-label="Next line"><IconCornerDownLeft /> Next line</button>`)).toEqual([]);
  });

  it("is not fooled by an attribute that merely contains the word", () => {
    expect(check(`<button aria-label="Close" data-title-x="1"><IconX /></button>`)).toHaveLength(1);
  });

  it("reports the line of the button", () => {
    expect(iconButtonsWithoutTitle("x.svelte", `<div>\n\n<button aria-label="A"><IconX /></button>`)[0].line).toBe(3);
  });
});

describe("rawLayerIndex", () => {
  it("flags layers indexed with state.current_layer", () => {
    expect(rawLayerIndex("a.ts", "const l = contentManager.layers[tab.note.state.current_layer];")).toHaveLength(1);
  });

  it("allows setting it", () => {
    expect(rawLayerIndex("a.ts", "data.state.current_layer = 0;\nstate: { current_layer: 0 }")).toEqual([]);
  });
});

describe("directTauriImports", () => {
  it("flags single-line, multi-line, re-export, side-effect, and dynamic @tauri-apps/* imports", () => {
    expect(directTauriImports("a.ts", `import { emit } from "@tauri-apps/api/event";`)).toHaveLength(1);
    expect(
      directTauriImports("a.ts", `import {\n  getCurrentWindow,\n  PhysicalPosition,\n} from "@tauri-apps/api/window";`),
    ).toHaveLength(1);
    expect(directTauriImports("a.ts", `export { emit } from "@tauri-apps/api/event";`)).toHaveLength(1);
    expect(directTauriImports("a.ts", `import "@tauri-apps/api/core";`)).toHaveLength(1);
    expect(directTauriImports("a.ts", `const m = await import("@tauri-apps/api/core");`)).toHaveLength(1);
  });

  it("flags runtime, multi-line, namespace, re-export, and dynamic bindings.ts imports", () => {
    expect(directTauriImports("a.ts", `import { commands, type Page } from "#lib/tauri/bindings.ts";`)).toHaveLength(1);
    expect(
      directTauriImports("a.ts", `import {\n  type Page,\n  commands as backend,\n} from "#lib/tauri/bindings.ts";`),
    ).toHaveLength(1);
    expect(directTauriImports("a.ts", `import { events } from "#lib/tauri/bindings.ts";`)).toHaveLength(1);
    expect(directTauriImports("a.ts", `import * as bindings from "#lib/tauri/bindings.ts";`)).toHaveLength(1);
    expect(directTauriImports("a.ts", `export { commands } from "#lib/tauri/bindings.ts";`)).toHaveLength(1);
    expect(directTauriImports("a.ts", `const b = await import("#lib/tauri/bindings.ts");`)).toHaveLength(1);
  });

  it("allows type-only imports from bindings.ts", () => {
    expect(directTauriImports("a.ts", `import type { commands, Page } from "#lib/tauri/bindings.ts";`)).toEqual([]);
    expect(directTauriImports("a.ts", `import type * as Bindings from "#lib/tauri/bindings.ts";`)).toEqual([]);
    expect(directTauriImports("a.ts", `import { type commands, type Page } from "#lib/tauri/bindings.ts";`)).toEqual([]);
  });

  it("flags direct platform/tauri imports except inside platform/impl.ts and reports line number", () => {
    const hit = directTauriImports("a.ts", `\n\nimport { platform } from "#lib/platform/tauri.ts";`);
    expect(hit).toHaveLength(1);
    expect(hit[0].line).toBe(3);
    expect(directTauriImports("src/lib/platform/impl.ts", `export { platform } from "./tauri";`)).toEqual([]);
  });

  it("ignores imports that only appear in comments and strings", () => {
    expect(directTauriImports("a.ts", `// import { emit } from "@tauri-apps/api/event";`)).toEqual([]);
    expect(directTauriImports("a.ts", `/* import { commands } from "#lib/tauri/bindings.ts"; */`)).toEqual([]);
    expect(directTauriImports("a.ts", `const s = 'import x from "@tauri-apps/api/core"';`)).toEqual([]);
  });

  it("catches imports on the same line as other code and side-effect bindings imports", () => {
    expect(
      directTauriImports("a.ts", `import { a } from "./a"; import { emit } from "@tauri-apps/api/event";`),
    ).toHaveLength(1);
    expect(directTauriImports("a.ts", `import "#lib/tauri/bindings.ts";`)).toHaveLength(1);
    expect(directTauriImports("a.ts", `export * from "#lib/tauri/bindings.ts";`)).toHaveLength(1);
  });

  it("allows type-only re-exports and lints .js and .mjs files too", () => {
    expect(directTauriImports("a.ts", `export type { Page } from "#lib/tauri/bindings.ts";`)).toEqual([]);
    expect(directTauriImports("a.js", `import { emit } from "@tauri-apps/api/event";`)).toHaveLength(1);
    expect(directTauriImports("a.mjs", `const b = await import("#lib/tauri/bindings.ts");`)).toHaveLength(1);
  });

  it("checks only the script of a .svelte file, with line numbers in the whole file", () => {
    const svelte = `<script lang="ts">\n  import { emit } from "@tauri-apps/api/event";\n</script>\n<p>import { x } from "@tauri-apps/api/core"</p>`;
    const hit = directTauriImports("Page.svelte", svelte);
    expect(hit).toHaveLength(1);
    expect(hit[0].line).toBe(2);
    expect(directTauriImports("Page.svelte", `<p>import { emit } from "@tauri-apps/api/event"</p>`)).toEqual([]);
  });
});

describe("unusedDependencies", () => {
  it("finds packages no source mentions, ignoring tools", () => {
    const pkg = { dependencies: { "perfect-freehand": "1", pdfjs: "1" }, devDependencies: { vitest: "5" } };
    expect(unusedDependencies(pkg, [`import x from "pdfjs";`])).toEqual(["perfect-freehand"]);
  });
});

describe("eventsWithoutWrapper", () => {
  const rust = `collect_events![\n  events::Open,\n  // events::Ghost is only mentioned here\n  crate::plugins::PluginsChanged,\n  crate::plugins::PluginInstalled,\n]`;
  const tauri = `export const platform = { events: { open: (cb) => 1, pluginsChanged: (cb) => 2, pluginInstalled: (cb) => 3 } };`;
  const check = (r: string, t: string) => eventsWithoutWrapper("mod.rs", r, "tauri.ts", t);

  it("accepts every listed event that has a wrapper named with a lower-case first letter", () => {
    expect(check(rust, tauri)).toEqual([]);
  });

  it("flags a listed event with no wrapper, at the line it is listed", () => {
    const hits = check(rust, tauri.replace("pluginInstalled: (cb) => 3", ""));
    expect(hits).toHaveLength(1);
    expect(hits[0].message).toContain('expected "pluginInstalled"');
    expect(hits[0].line).toBe(5);
  });

  it("does not count a wrapper that sits outside the events object", () => {
    const elsewhere = `export const platform = { events: { open: () => 1 }, channel: { pluginsChanged: () => 2, pluginInstalled: () => 3 } };`;
    expect(check(rust, elsewhere).map((p) => p.message.split(" ")[1])).toEqual(["PluginsChanged", "PluginInstalled"]);
  });

  it("ignores events named only in comments", () => {
    expect(check(`collect_events![ // events::Ghost\n events::Open ]`, tauri)).toEqual([]);
  });

  it("reports a missing collect_events! list rather than passing silently", () => {
    expect(check("fn main() {}", tauri)[0].message).toContain("collect_events!");
  });
});
