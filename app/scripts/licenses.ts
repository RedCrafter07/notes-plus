// Writes `src/lib/licenses/licenses.json`: every package the app ships, with its
// licence id, authors, repository and the licence files copied unchanged from
// its folder. Run it with `bun run licenses` whenever a dependency changes.
//
// Only this script copies licence text. Nothing is typed or edited by hand.

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { LicenceData, LicencePackage } from "../src/lib/licenses/licenseList.ts";
import { cargoLockHash, classifyLicence, npmClosure } from "./licenseSources.ts";

const appDir = fileURLToPath(new URL("..", import.meta.url));
const repoDir = fileURLToPath(new URL("../..", import.meta.url));
const outFile = join(appDir, "src/lib/licenses/licenses.json");

/** Licence files by name: LICENSE*, LICENCE*, COPYING*, NOTICE*, UNLICENSE*. */
const LICENCE_FILE = /^(LICEN[CS]E|COPYING|NOTICE|UNLICEN[CS]E)/i;

/** Attribution that no file in the package states; copied from the old notices file. */
const NOTES: Record<string, string> = {
  "@mathjax/mathjax-newcm-font":
    "The NewCM glyph outlines in @mathjax/mathjax-newcm-font derive from New Computer Modern, under the GUST Font License.",
};

interface CargoPackage {
  id: string;
  name: string;
  version: string;
  license: string | null;
  license_file: string | null;
  authors: string[];
  repository: string | null;
  manifest_path: string;
  source: string | null;
}

interface CargoMetadata {
  packages: CargoPackage[];
  workspace_members: string[];
  resolve: { nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[] };
}

/** A package before its licence texts are numbered. */
interface Draft {
  pkg: Omit<LicencePackage, "files">;
  files: { name: string; text: string }[];
}

/**
 * Reads a licence file exactly as written, with CRLF turned into LF and nothing
 * else changed. `ignoreBOM` keeps a leading byte-order mark in the text.
 */
function readText(path: string): string {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(path)).replace(/\r\n/g, "\n");
}

/**
 * The licence files at the top of `dir`, plus `extra` (a Cargo `license_file`,
 * which may sit in a subfolder), sorted by name. Only the file name is kept.
 */
function licenceFiles(dir: string, extra?: string): { name: string; text: string }[] {
  const paths = readdirSync(dir)
    .filter((n) => LICENCE_FILE.test(n) && statSync(join(dir, n)).isFile())
    .map((n) => join(dir, n));
  if (extra && !paths.includes(extra)) paths.push(extra);
  return paths
    .map((path) => ({ name: basename(path), text: readText(path) }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** A repository URL as https, or null when it is not one. */
function httpsRepository(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url = raw
    .trim()
    .replace(/^git\+/, "")
    .replace(/^git:\/\//, "https://")
    .replace(/^ssh:\/\/(git@)?/, "https://")
    .replace(/^git@([^:]+):/, "https://$1/")
    .replace(/^github:/, "https://github.com/");
  if (/^[\w.-]+\/[\w.-]+$/.test(url)) url = `https://github.com/${url}`;
  url = url.replace(/\.git$/, "").replace(/\/$/, "");
  return url.startsWith("https://") ? url : null;
}

/** A name from an author string such as `Jane <jane@example.org> (https://…)`. */
function personName(s: string): string {
  return s.replace(/<[^>]*>/g, "").replace(/\([^)]*\)/g, "").trim();
}

function npmLicence(m: { license?: unknown; licenses?: unknown }): string | null {
  if (typeof m.license === "string") return m.license;
  if (m.license && typeof m.license === "object" && "type" in m.license && typeof m.license.type === "string") {
    return m.license.type;
  }
  if (Array.isArray(m.licenses)) {
    const types = m.licenses.map((l) => (l && typeof l.type === "string" ? l.type : "")).filter(Boolean);
    if (types.length) return types.join(" OR ");
  }
  return null;
}

function npmAuthors(m: { author?: unknown; contributors?: unknown }): string[] {
  const people: unknown[] = [m.author, ...(Array.isArray(m.contributors) ? m.contributors : [])];
  const names = people.map((p) => {
    if (typeof p === "string") return personName(p);
    if (p && typeof p === "object" && "name" in p && typeof p.name === "string") return personName(p.name);
    return "";
  });
  return [...new Set(names.filter(Boolean))];
}

function cargoMetadata(): CargoMetadata {
  // The default buffer is far too small for the whole graph.
  const json = execFileSync("cargo", ["metadata", "--format-version", "1", "--locked"], {
    cwd: repoDir,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return JSON.parse(json) as CargoMetadata;
}

/** Cargo crates the app links: normal and build dependencies from the workspace, all platforms. */
function cargoDrafts(): { drafts: Draft[]; warnings: string[] } {
  const meta = cargoMetadata();
  const byId = new Map(meta.packages.map((p) => [p.id, p]));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const members = new Set(meta.workspace_members);
  const reached = new Set<string>();
  const stack = [...members];
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    if (reached.has(id)) continue;
    reached.add(id);
    for (const dep of nodes.get(id)?.deps ?? []) {
      if (dep.dep_kinds.some((k) => k.kind === null || k.kind === "build")) stack.push(dep.pkg);
    }
  }

  const warnings: string[] = [];
  const drafts: Draft[] = [];
  for (const id of reached) {
    if (members.has(id)) continue;
    const p = byId.get(id);
    if (!p) throw new Error(`cargo metadata has no package for ${id}`);
    if (p.source === null) warnings.push(`cargo ${p.name}@${p.version} is a local crate outside the workspace`);
    const dir = dirname(p.manifest_path);
    drafts.push({
      pkg: {
        name: p.name,
        version: p.version,
        ecosystem: "cargo",
        licence: p.license ?? (p.license_file ? "Custom" : null),
        authors: p.authors.map(personName).filter(Boolean),
        repository: httpsRepository(p.repository),
      },
      files: licenceFiles(dir, p.license_file ? join(dir, p.license_file) : undefined),
    });
  }
  return { drafts, warnings };
}

function npmDrafts(): { drafts: Draft[]; warnings: string[] } {
  const { packages, missing } = npmClosure(appDir);
  const drafts = packages.map((p): Draft => {
    const m = p.manifest;
    const repo = typeof m.repository === "string" ? m.repository : (m.repository as { url?: string } | undefined)?.url;
    return {
      pkg: {
        name: p.name,
        version: p.version,
        ecosystem: "npm",
        licence: npmLicence(m),
        authors: npmAuthors(m),
        repository: httpsRepository(repo),
        ...(NOTES[p.name] ? { note: NOTES[p.name] } : {}),
      },
      files: licenceFiles(p.dir),
    };
  });
  return { drafts, warnings: missing.map((m) => `npm not installed: ${m}`) };
}

const rust = cargoDrafts();
const npm = npmDrafts();

// Sorted before any text is numbered, so the indexes follow the file order.
const drafts = [...rust.drafts, ...npm.drafts].sort((a, b) => {
  const x = a.pkg;
  const y = b.pkg;
  if (x.ecosystem !== y.ecosystem) return x.ecosystem < y.ecosystem ? -1 : 1;
  if (x.name !== y.name) return x.name < y.name ? -1 : 1;
  return x.version < y.version ? -1 : x.version > y.version ? 1 : 0;
});

const texts: string[] = [];
const textIndex = new Map<string, number>();
const packages: LicencePackage[] = drafts.map(({ pkg, files }) => ({
  ...pkg,
  files: files.map((f) => {
    let text = textIndex.get(f.text);
    if (text === undefined) {
      text = texts.length;
      texts.push(f.text);
      textIndex.set(f.text, text);
    }
    return { name: f.name, text };
  }),
}));

const data: LicenceData = {
  cargoLockHash: cargoLockHash(readFileSync(join(repoDir, "Cargo.lock"), "utf8")),
  texts,
  packages,
};
const json = JSON.stringify(data, null, 2) + "\n";
writeFileSync(outFile, json);

// The summary is what a reviewer reads: what was counted, and what needs a look.
const label = (p: LicencePackage) => `${p.ecosystem} ${p.name}@${p.version}`;
const noFile = packages.filter((p) => p.files.length === 0);
const byClass = (c: string) => packages.filter((p) => classifyLicence(p.licence) === c);
const warnings = [...rust.warnings, ...npm.warnings];

console.log(`cargo: ${rust.drafts.length} packages`);
console.log(`npm:   ${npm.drafts.length} packages`);
console.log(`licence texts, each stored once: ${texts.length}`);
console.log(`licenses.json: ${json.length.toLocaleString("en-US")} bytes`);

const values = new Map<string, number>();
for (const p of packages) values.set(p.licence ?? "(none)", (values.get(p.licence ?? "(none)") ?? 0) + 1);
console.log(`\ndistinct licence values (${values.size}):`);
for (const [value, count] of [...values].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
  console.log(`  ${String(count).padStart(4)}  ${value}`);
}

console.log(`\nno licence file (${noFile.length}):`);
for (const p of noFile) console.log(`  ${label(p)}${p.note ? " (has a note)" : ""}`);
for (const c of ["dual", "copyleft", "unknown"] as const) {
  const list = byClass(c);
  console.log(`\n${c} (${list.length}):`);
  for (const p of list) console.log(`  ${label(p)}: ${p.licence ?? "(none)"}`);
}
if (warnings.length) {
  console.log(`\nwarnings (${warnings.length}):`);
  for (const w of warnings) console.log(`  ${w}`);
}
