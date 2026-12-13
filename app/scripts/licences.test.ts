// Fails when `licenses.json` no longer matches what is installed. It runs the
// same package walk as the generator, without cargo.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { LicenceData } from "../src/lib/licenses/licenseList.ts";
import { cargoLockHash, classifyLicence, npmClosure } from "./licenseSources.ts";

const appDir = fileURLToPath(new URL("..", import.meta.url));
const data = JSON.parse(readFileSync(join(appDir, "src/lib/licenses/licenses.json"), "utf8")) as LicenceData;
const npmPackageJson = JSON.parse(readFileSync(join(appDir, "package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
};
const STALE = "licenses.json is out of date: run `bun run licenses` in app/ and commit the result";

describe("licenses.json", () => {
  it("matches the Cargo.lock third-party packages", () => {
    const lock = readFileSync(join(appDir, "..", "Cargo.lock"), "utf8");
    expect(cargoLockHash(lock), STALE).toBe(data.cargoLockHash);
  });

  it("lists every installed npm package at its installed version", () => {
    const { packages, missing } = npmClosure(appDir);
    expect(missing, "a dependency is not installed: run `bun install` in app/").toEqual([]);

    // Keyed by name@version: one name can be installed at two versions.
    const listed = new Set(data.packages.filter((p) => p.ecosystem === "npm").map((p) => `${p.name}@${p.version}`));
    for (const p of packages) {
      expect(listed.has(`${p.name}@${p.version}`), `${p.name}@${p.version} is not listed. ${STALE}`).toBe(true);
    }
    expect(listed.size, STALE).toBe(packages.length);
  });

  it("lists every package.json dependency", () => {
    const listed = new Set(data.packages.filter((p) => p.ecosystem === "npm").map((p) => p.name));
    for (const name of Object.keys(npmPackageJson.dependencies ?? {})) {
      expect(listed.has(name), `${name} is not listed. ${STALE}`).toBe(true);
    }
  });

  it("points every licence file at a stored text", () => {
    for (const p of data.packages) {
      for (const f of p.files) {
        expect(f.text >= 0 && f.text < data.texts.length, `${p.name}: ${f.name}. ${STALE}`).toBe(true);
      }
    }
  });
});

describe("classifyLicence", () => {
  it("reads a single permissive id and OR, AND, WITH and slashes", () => {
    expect(classifyLicence("MIT")).toBe("permissive");
    expect(classifyLicence("MIT OR Apache-2.0")).toBe("permissive");
    expect(classifyLicence("MIT/Apache-2.0")).toBe("permissive");
    expect(classifyLicence("Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT")).toBe("permissive");
    expect(classifyLicence("(MIT OR Apache-2.0) AND Unicode-3.0")).toBe("permissive");
  });

  it("calls an OR with a copyleft choice dual, and copyleft-only copyleft", () => {
    expect(classifyLicence("MIT OR Apache-2.0 OR LGPL-2.1-or-later")).toBe("dual");
    expect(classifyLicence("MPL-2.0")).toBe("copyleft");
    expect(classifyLicence("MIT AND GPL-2.0-only")).toBe("copyleft");
  });

  it("leaves ids it does not know, missing ids and odd syntax unknown", () => {
    expect(classifyLicence(null)).toBe("unknown");
    expect(classifyLicence("OFL-1.1")).toBe("unknown");
    expect(classifyLicence("SEE LICENSE IN LICENSE.md")).toBe("unknown");
    expect(classifyLicence("MIT (")).toBe("unknown");
  });
});
