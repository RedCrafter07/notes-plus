import { describe, expect, it } from "vitest";
import { matchesLicence, type LicencePackage } from "./licenseList.ts";

const pkg: LicencePackage = {
  name: "svelte",
  version: "5.57.3",
  ecosystem: "npm",
  licence: "MIT",
  authors: [],
  repository: null,
  files: [],
};

describe("matchesLicence", () => {
  it("matches everything for an empty query", () => {
    expect(matchesLicence(pkg, "")).toBe(true);
    expect(matchesLicence(pkg, "   ")).toBe(true);
  });

  it("matches the name and the licence, ignoring case", () => {
    expect(matchesLicence(pkg, "SVEL")).toBe(true);
    expect(matchesLicence(pkg, "mit")).toBe(true);
  });

  it("needs every word of the query", () => {
    expect(matchesLicence(pkg, "svelte mit")).toBe(true);
    expect(matchesLicence(pkg, "svelte apache")).toBe(false);
  });

  it("matches a package with no licence id by its name only", () => {
    expect(matchesLicence({ ...pkg, licence: null }, "svelte")).toBe(true);
    expect(matchesLicence({ ...pkg, licence: null }, "mit")).toBe(false);
  });
});
