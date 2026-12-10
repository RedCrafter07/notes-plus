import { describe, expect, it } from "vitest";
import { installNotice } from "./installNotice";

const base = { name: "Stamp", version: "1.2", upgraded: false, previous_version: null, enabled: false, error: null };

describe("installNotice", () => {
  it("says where to turn a new plugin on", () => {
    expect(installNotice(base)).toEqual({
      type: "success",
      message: 'Installed "Stamp" 1.2. Turn it on in Settings → Plugins.',
    });
  });

  it("says an upgrade replaced the version it names", () => {
    expect(installNotice({ ...base, upgraded: true, previous_version: "1.1" })).toEqual({
      type: "success",
      message: 'Replaced "Stamp" 1.2 (was 1.1). Turn it on in Settings → Plugins.',
    });
  });

  it("says an upgrade of a confirmed plugin is still on", () => {
    expect(installNotice({ ...base, upgraded: true, previous_version: "1.1", enabled: true }).message).toBe(
      'Replaced "Stamp" 1.2 (was 1.1). It is still on.',
    );
  });

  it("still says replaced when the old manifest could not be read", () => {
    expect(installNotice({ ...base, upgraded: true }).message).toBe(
      'Replaced "Stamp" 1.2. Turn it on in Settings → Plugins.',
    );
  });

  it("leaves out an empty version rather than printing a gap", () => {
    expect(installNotice({ ...base, version: "" }).message).toBe(
      'Installed "Stamp". Turn it on in Settings → Plugins.',
    );
  });

  it("reports an error as a destructive toast", () => {
    expect(installNotice({ ...base, error: "Archive contains no manifest.json." })).toEqual({
      type: "destructive",
      message: "Could not install plugin: Archive contains no manifest.json.",
    });
  });
});
