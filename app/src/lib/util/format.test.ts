import { describe, expect, it } from "vitest";
import { formatBytes } from "./format";

describe("formatBytes", () => {
  it("shows bytes below a kilobyte as whole bytes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
  });

  it("uses one decimal below ten of a unit and whole numbers above", () => {
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(12 * 1024)).toBe("12 KB");
    expect(formatBytes(1024 * 1024)).toBe("1 MB");
    expect(formatBytes(3.25 * 1024 * 1024)).toBe("3.3 MB");
  });

  it("does not print 1024 of a smaller unit when rounding", () => {
    expect(formatBytes(1023.9 * 1024)).toBe("1 MB");
    expect(formatBytes(1023.7)).toBe("1 KB");
  });

  it("takes the u64 strings the backend sends", () => {
    expect(formatBytes("12288")).toBe("12 KB");
    expect(formatBytes("0")).toBe("0 B");
  });

  it("does not claim a size for a value that is not one", () => {
    expect(formatBytes("nope")).toBe("unknown size");
    expect(formatBytes(-1)).toBe("unknown size");
  });
});
