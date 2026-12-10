/*
 * Project rules that svelte-check, clippy and the tests cannot see. Each
 * rule guards a bug class that has slipped through before (see
 * `VERDICT.md`); `lint.ts` runs them over the app. Pure, so they are tested
 * in `lintRules.test.ts`.
 */
import ts from "typescript";

export interface Problem {
  file: string;
  line: number;
  message: string;
}

const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;

/**
 * Index of the `>` that ends the tag whose attributes start at `from`,
 * skipping quoted values and `{...}` expressions (`onclick={() => x}`
 * has a `>` of its own). -1 when the tag never ends.
 */
export function tagEnd(text: string, from: number): number {
  let depth = 0;
  let quote = "";
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (depth === 0 && (c === '"' || c === "'")) quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return i;
  }
  return -1;
}

/**
 * docs/agents/style.md: "`title` and `aria-label` on every icon-only button". A button
 * whose only content is one icon component needs both: `aria-label` for
 * screen readers, `title` for the tooltip mouse users rely on.
 */
export function iconButtonsWithoutTitle(file: string, text: string): Problem[] {
  const out: Problem[] = [];
  for (const m of text.matchAll(/<button\b/g)) {
    const start = m.index + m[0].length;
    const end = tagEnd(text, start);
    if (end === -1) continue;
    const close = text.indexOf("</button>", end);
    if (close === -1) continue;
    const attrs = text.slice(start, end);
    const inner = text.slice(end + 1, close).trim();
    // One self-closing component (`<IconX size={18} />`, `<item.icon />`).
    const iconOnly = /^<[A-Za-z][\w.]*\b[^<]*\/>$/.test(inner);
    if (!iconOnly) continue;
    const has = (name: string) => new RegExp(`(^|\\s)${name}\\s*=`).test(attrs);
    if (has("aria-label") && !has("title"))
      out.push({ file, line: lineAt(text, m.index), message: "icon-only button has aria-label but no title (docs/agents/style.md)" });
    else if (!has("aria-label"))
      out.push({ file, line: lineAt(text, m.index), message: "icon-only button has no aria-label (docs/agents/style.md)" });
  }
  return out;
}

/**
 * `state.current_layer` is per note: on another page it can be out of
 * range or name the Background/PDF layer. Indexing layers with it outside
 * `contentManager` skips the clamping `contentManager.activeLayer` does
 * (the plugin `addBlocks` bug). Setting it is fine; indexing is not.
 */
export function rawLayerIndex(file: string, text: string): Problem[] {
  const out: Problem[] = [];
  for (const m of text.matchAll(/\[[^\]\n]*\bcurrent_layer\s*\]/g))
    out.push({
      file,
      line: lineAt(text, m.index),
      message: "indexes layers with state.current_layer; use contentManager.activeLayer",
    });
  return out;
}

/**
 * The code a file runs, with where each part starts in the whole file. A
 * `.svelte` file runs only inside its `<script>` tags; markup is not code.
 */
function scriptParts(file: string, text: string): Array<{ code: string; offset: number }> {
  if (!file.endsWith(".svelte")) return [{ code: text, offset: 0 }];
  return [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => ({
    code: m[1],
    offset: m.index + m[0].indexOf(">") + 1,
  }));
}

/** Whether an import clause brings in at least one value (not only types). */
function importsValues(clause: ts.ImportClause): boolean {
  if (clause.name) return true;
  const bindings = clause.namedBindings;
  if (!bindings) return false;
  return ts.isNamespaceImport(bindings) || bindings.elements.some((e) => !e.isTypeOnly);
}

/**
 * Runtime Tauri APIs (`@tauri-apps/*`, runtime bindings from `bindings.ts`, and
 * direct imports of `platform/tauri.ts`) belong behind `#lib/platform/index.ts`
 * so `TARGET=web` builds swap the backend at build time without bundling Tauri
 * glue. Pure `import type` from `bindings.ts` is allowed anywhere.
 *
 * Parsed with the TypeScript compiler rather than matched as text, so comments,
 * strings and same-line or side-effect imports are all handled correctly.
 */
export function directTauriImports(file: string, text: string): Problem[] {
  const out: Problem[] = [];
  const isImpl = file.endsWith("platform/impl.ts");
  const isTauriPackage = (spec: string) => spec.startsWith("@tauri-apps/");
  const isBindings = (spec: string) => /tauri\/bindings(\.ts)?$/.test(spec);
  const isPlatformTauri = (spec: string) =>
    !isImpl && (/platform\/tauri(\.ts)?$/.test(spec) || /^\.\.?\/tauri(\.ts)?$/.test(spec));

  for (const { code, offset } of scriptParts(file, text)) {
    const kind = /\.m?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind);
    const push = (node: ts.Node, message: string) =>
      out.push({ file, line: lineAt(text, offset + node.getStart(sf)), message });

    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const spec = node.moduleSpecifier.text;
        const typeOnly = node.importClause?.isTypeOnly ?? false;
        if (isTauriPackage(spec))
          push(node, "imports @tauri-apps/* directly; route through #lib/platform/index.ts");
        else if (isBindings(spec) && !typeOnly && (!node.importClause || importsValues(node.importClause)))
          push(node, "imports runtime bindings from bindings.ts; use #lib/platform/index.ts");
        else if (isPlatformTauri(spec) && !typeOnly)
          push(node, "imports platform/tauri directly; use #lib/platform/index.ts");
      } else if (
        ts.isExportDeclaration(node) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        const spec = node.moduleSpecifier.text;
        const clause = node.exportClause;
        const runtime =
          !clause || !ts.isNamedExports(clause) || clause.elements.some((e) => !e.isTypeOnly);
        if (isTauriPackage(spec))
          push(node, "imports @tauri-apps/* directly; route through #lib/platform/index.ts");
        else if (isBindings(spec) && !node.isTypeOnly && runtime)
          push(node, "imports runtime bindings from bindings.ts; use #lib/platform/index.ts");
        else if (isPlatformTauri(spec) && !node.isTypeOnly)
          push(node, "imports platform/tauri directly; use #lib/platform/index.ts");
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length > 0 &&
        ts.isStringLiteralLike(node.arguments[0])
      ) {
        const spec = node.arguments[0].text;
        if (isTauriPackage(spec))
          push(node, "dynamically imports @tauri-apps/*; route through #lib/platform/index.ts");
        else if (isBindings(spec))
          push(node, "dynamically imports bindings.ts; use #lib/platform/index.ts");
        else if (isPlatformTauri(spec))
          push(node, "imports platform/tauri directly; use #lib/platform/index.ts");
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

/**
 * Packages that are tools rather than imports: they are never named in
 * source, so the usage search cannot find them.
 */
export const TOOL_PACKAGES: Record<string, string> = {
  "@tauri-apps/cli": "the `tauri` command",
  "@types/bun": "types for scripts/",
  typescript: "used by svelte-check",
  "svelte-check": "`bun run check`",
  vitest: "the test runner",
};

/** Dependencies of `pkg` that no source text mentions (removed imports leave these behind). */
export function unusedDependencies(
  pkg: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> },
  sources: string[],
): string[] {
  const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  return names.filter((name) => !(name in TOOL_PACKAGES) && !sources.some((s) => s.includes(name)));
}

/** The property names of every `events` object in a file (the platform backend's wrappers). */
function eventWrapperNames(file: string, text: string): Set<string> {
  const names = new Set<string>();
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "events" &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const p of node.initializer.properties)
        if ((ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)))
          names.add(p.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return names;
}

/**
 * Events Rust sends (`collect_events!` in `util/mod.rs`) reach the webview only
 * through a wrapper in the `events` object of `platform/tauri.ts`, which scopes
 * them to the window. An event without one is never heard, and nothing fails.
 * The wrapper is named as tauri-specta names the event: the Rust type with a
 * lower-case first letter (`PluginsChanged` → `pluginsChanged`).
 */
export function eventsWithoutWrapper(rustFile: string, rust: string, tauriFile: string, tauri: string): Problem[] {
  const block = /collect_events!\s*\[([\s\S]*?)\]/.exec(rust);
  if (!block)
    return [{ file: rustFile, line: 0, message: "no collect_events! list found, so events cannot be checked" }];
  const wrapped = eventWrapperNames(tauriFile, tauri);
  const bodyStart = block.index + block[0].indexOf("[") + 1;
  // Comments are blanked rather than cut, so offsets still point into the file.
  const body = block[1].replace(/\/\/[^\n]*/g, (c) => " ".repeat(c.length));
  const out: Problem[] = [];
  for (const m of body.matchAll(/[A-Za-z_]\w*(?:::\w+)*/g)) {
    const parts = m[0].split("::");
    const name = parts[parts.length - 1];
    const wrapper = name[0].toLowerCase() + name.slice(1);
    if (!wrapped.has(wrapper))
      out.push({
        file: rustFile,
        line: lineAt(rust, bodyStart + m.index),
        message: `event ${name} has no wrapper in ${tauriFile} (expected "${wrapper}" in its events)`,
      });
  }
  return out;
}
