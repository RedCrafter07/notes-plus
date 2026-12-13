/** The shape of `licenses.json`, written by `app/scripts/licenses.ts`. */

export interface LicenceFile {
  /** The file's name in its package, e.g. `LICENSE-MIT`. */
  name: string;
  /** An index into `LicenceData.texts`. */
  text: number;
}

export interface LicencePackage {
  name: string;
  version: string;
  ecosystem: "cargo" | "npm";
  /** The SPDX expression the package states, or null when it states none. */
  licence: string | null;
  authors: string[];
  /** An https URL, or null. */
  repository: string | null;
  files: LicenceFile[];
  /** Attribution the package ships without a licence file (MathJax's fonts). */
  note?: string;
}

export interface LicenceData {
  /** See `cargoLockHash` in `app/scripts/licenseSources.ts`. */
  cargoLockHash: string;
  /** Each distinct licence file text, once, LF line endings. */
  texts: string[];
  packages: LicencePackage[];
}

/** Whether every word of `query` appears in the package's name or licence. */
export function matchesLicence(pkg: LicencePackage, query: string): boolean {
  const haystack = `${pkg.name} ${pkg.licence ?? ""}`.toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}
