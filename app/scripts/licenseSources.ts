// Which installed npm packages the app ships, and a fingerprint of Cargo.lock.
// Shared by the generator (`licenses.ts`) and its staleness test, so both
// agree on what "installed" means.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

/** devDependencies that end up in the bundle. Everything else is build tooling. */
export const BUNDLED_DEV_DEPENDENCIES = [
  "@fontsource-variable/funnel-display",
  "@fontsource-variable/funnel-sans",
  "@sveltejs/kit",
  "@tabler/icons-svelte",
  "svelte",
  "tailwindcss",
];

export interface NpmManifest {
  name?: string;
  version?: string;
  license?: unknown;
  licenses?: unknown;
  author?: unknown;
  contributors?: unknown;
  repository?: unknown;
  dependencies?: Record<string, string>;
}

export interface InstalledPackage {
  name: string;
  version: string;
  /** The real folder, symlinks followed: its files and its own dependencies live here. */
  dir: string;
  manifest: NpmManifest;
}

/** Finds `name` the way Node does from `fromDir`: the nearest `node_modules` up the tree. */
export function resolveInstalled(fromDir: string, name: string): InstalledPackage | undefined {
  let dir = realpathSync(fromDir);
  for (;;) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) {
      const real = realpathSync(candidate);
      const manifest = JSON.parse(readFileSync(join(real, "package.json"), "utf8")) as NpmManifest;
      return { name, version: manifest.version ?? "", dir: real, manifest };
    }
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * Every package the app ships, walked from its `dependencies` and the bundled
 * devDependencies through each package's `dependencies` (not optional or peer
 * ones). `missing` names any dependency that is not installed.
 */
export function npmClosure(appDir: string): { packages: InstalledPackage[]; missing: string[] } {
  const app = JSON.parse(readFileSync(join(appDir, "package.json"), "utf8")) as NpmManifest;
  const roots = [...Object.keys(app.dependencies ?? {}), ...BUNDLED_DEV_DEPENDENCIES];
  const found = new Map<string, InstalledPackage>();
  const missing: string[] = [];
  const queue: InstalledPackage[] = [];

  const visit = (pkg: InstalledPackage) => {
    const key = `${pkg.name}@${pkg.version}`;
    if (found.has(key)) return;
    found.set(key, pkg);
    queue.push(pkg);
  };

  for (const name of new Set(roots)) {
    const pkg = resolveInstalled(appDir, name);
    if (pkg) visit(pkg);
    else missing.push(name);
  }
  for (let next = queue.shift(); next; next = queue.shift()) {
    for (const dep of Object.keys(next.manifest.dependencies ?? {})) {
      const pkg = resolveInstalled(next.dir, dep);
      if (pkg) visit(pkg);
      else missing.push(`${dep} (needed by ${next.name})`);
    }
  }

  const packages = [...found.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.version < b.version ? -1 : a.version > b.version ? 1 : 0));
  return { packages, missing };
}

/**
 * A fingerprint of the third-party packages in Cargo.lock: the sorted
 * `name@version` of every entry with a `source` (workspace members have none).
 * Hashed from the pairs, not the raw file, so CRLF checkouts agree with LF ones.
 */
export function cargoLockHash(lock: string): string {
  const pairs: string[] = [];
  let name = "";
  let version = "";
  let hasSource = false;
  const flush = () => {
    if (hasSource) pairs.push(`${name}@${version}`);
    name = version = "";
    hasSource = false;
  };
  for (const line of lock.split(/\r?\n/)) {
    if (line === "[[package]]") flush();
    else if (line.startsWith("name = ")) name = unquote(line.slice(7));
    else if (line.startsWith("version = ")) version = unquote(line.slice(10));
    else if (line.startsWith("source = ")) hasSource = true;
  }
  flush();
  return createHash("sha256").update(pairs.sort().join("\n")).digest("hex");
}

function unquote(s: string): string {
  return s.replace(/^"|"$/g, "");
}

/** Permissive ids the app accepts without a note. Anything else is reviewed by hand. */
const PERMISSIVE = new Set([
  "0BSD",
  "Apache-2.0",
  "BlueOak-1.0.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSL-1.0",
  "CC0-1.0",
  "ISC",
  "MIT",
  "MIT-0",
  "Unicode-3.0",
  "Unicode-DFS-2016",
  "Unlicense",
  "Zlib",
]);
const COPYLEFT = /^(A|L)?GPL-|^MPL-/;

/**
 * How a licence expression (SPDX, as Cargo and npm state it) reads for the app:
 * `permissive`; `dual` (an OR with a permissive choice and a copyleft one);
 * `copyleft` (only copyleft ids); `unknown` (no id, a syntax this reader does
 * not know, or an id outside both lists).
 */
export function classifyLicence(expr: string | null): "permissive" | "dual" | "copyleft" | "unknown" {
  if (expr === null) return "unknown";
  // Crates often write `MIT/Apache-2.0`, which means OR.
  const tokens = expr.replace(/\s*\/\s*/g, " OR ").match(/\(|\)|[^\s()]+/g) ?? [];
  const ids: string[] = [];
  let pos = 0;

  // A small SPDX reader: OR binds loosest, then AND, then brackets. WITH takes
  // an exception after its id, which does not change the id's class.
  const expression = (): boolean => {
    let value = term();
    while (tokens[pos] === "OR") {
      pos++;
      const right = term();
      value = value || right;
    }
    return value;
  };
  const term = (): boolean => {
    let value = factor();
    while (tokens[pos] === "AND") {
      pos++;
      const right = factor();
      value = value && right;
    }
    return value;
  };
  const factor = (): boolean => {
    if (tokens[pos] === "(") {
      pos++;
      const value = expression();
      if (tokens[pos] !== ")") throw new Error("unclosed bracket");
      pos++;
      return value;
    }
    const id = tokens[pos++];
    if (id === undefined || /^(OR|AND|WITH|\)|\()$/.test(id)) throw new Error("expected a licence id");
    ids.push(id);
    if (tokens[pos] === "WITH") pos += 2;
    return PERMISSIVE.has(id);
  };

  let permissive: boolean;
  try {
    permissive = expression();
    if (pos !== tokens.length) return "unknown";
  } catch {
    return "unknown";
  }
  const copyleft = ids.some((id) => COPYLEFT.test(id));
  if (permissive) return copyleft ? "dual" : "permissive";
  const unfamiliar = ids.some((id) => !PERMISSIVE.has(id) && !COPYLEFT.test(id));
  return copyleft && !unfamiliar ? "copyleft" : "unknown";
}
