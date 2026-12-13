import { describe, expect, it } from "vitest";
import { COVER_ICONS, coverIcon } from "./coverIcons";

describe("COVER_ICONS", () => {
  it("has about eighty icons, maths first", () => {
    expect(COVER_ICONS.length).toBeGreaterThanOrEqual(70);
    expect(COVER_ICONS.length).toBeLessThanOrEqual(90);
    expect(COVER_ICONS[0].key).toBe("calculator");
  });

  it("has keys that the common library accepts: 1 to 48 of [a-z0-9-]", () => {
    for (const { key } of COVER_ICONS) expect(key).toMatch(/^[a-z0-9-]{1,48}$/);
  });

  it("has a unique key and a component for each icon", () => {
    const keys = COVER_ICONS.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const { icon } of COVER_ICONS) expect(icon).toBeDefined();
  });

  it("labels each button in sentence case", () => {
    for (const { name } of COVER_ICONS) expect(name).toMatch(/^(DNA|[A-Z][a-z]*( [a-z]+)*)$/);
  });
});

describe("coverIcon", () => {
  it("finds the icon a key names", () => {
    expect(coverIcon("flask")?.name).toBe("Flask");
    expect(coverIcon("math-function")?.key).toBe("math-function");
  });

  it("is null for no key and for a key this build does not have", () => {
    expect(coverIcon(null)).toBeNull();
    expect(coverIcon(undefined)).toBeNull();
    expect(coverIcon("not-an-icon")).toBeNull();
    expect(coverIcon("Flask")).toBeNull();
  });
});
