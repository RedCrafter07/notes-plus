import { describe, expect, test } from "vitest";
import {
  cleanName,
  DEFAULT_NAME_TEMPLATE,
  exportFileName,
  exportStems,
  isoDate,
  MAX_NAME_LENGTH,
  templateHasPage,
} from "./fileName";

const ctx = { notebook: "Physics", page: "Forces", date: "2026-12-16", untitled: "Note" };

describe("the default template", () => {
  // Exports were always named after the notebook: the same names as before
  // the template existed, for every name the old code handled.
  test("is the notebook name, cleaned as the old file names were", () => {
    expect(DEFAULT_NAME_TEMPLATE).toBe("{notebook}");
    expect(exportFileName(DEFAULT_NAME_TEMPLATE, { notebook: "Physics 1", date: "2026-12-16" })).toBe("Physics 1");
    expect(exportFileName(DEFAULT_NAME_TEMPLATE, { notebook: "Notes (2) ✓", date: "" })).toBe("Notes (2) ✓");
    expect(exportFileName(DEFAULT_NAME_TEMPLATE, { notebook: "a/b\\c:d*e?f\"g<h>i|j", date: "" })).toBe("a-b-c-d-e-f-g-h-i-j");
    expect(exportFileName(DEFAULT_NAME_TEMPLATE, { notebook: "  Week 1  ", date: "" })).toBe("Week 1");
  });

  test("a single file is named by the notebook alone", () => {
    expect(exportStems(DEFAULT_NAME_TEMPLATE, ctx, ["Forces"])).toEqual(["Physics"]);
  });

  test("several files keep the ` - NN page` suffix", () => {
    expect(exportStems(DEFAULT_NAME_TEMPLATE, ctx, ["Forces", "Waves"])).toEqual([
      "Physics - 01 Forces",
      "Physics - 02 Waves",
    ]);
  });
});

describe("tokens", () => {
  test("{notebook}, {page} and {date} are filled in", () => {
    expect(exportFileName("{notebook} - {page}", ctx)).toBe("Physics - Forces");
    expect(exportFileName("{date} {notebook}", ctx)).toBe("2026-12-16 Physics");
  });

  test("text that is not a token stays", () => {
    expect(exportFileName("Notes {foo} v2 {Page}", ctx)).toBe("Notes {foo} v2 {Page}");
  });

  test("a value is never read as a token", () => {
    expect(exportFileName("{notebook}", { notebook: "{page}", date: "", page: "X" })).toBe("{page}");
    expect(exportFileName("{notebook} {page}", { notebook: "{date}", page: "{notebook}", date: "d" })).toBe(
      "{date} {notebook}",
    );
  });

  test("{page} without a page is empty, and the notebook name is the fallback", () => {
    expect(exportFileName("{page}", { notebook: "Physics", date: "" })).toBe("Physics");
  });

  test("a token that comes out empty takes its separator with it", () => {
    expect(exportFileName("{notebook} - {page}", { notebook: "Physics", page: "", date: "" })).toBe("Physics");
    expect(exportFileName("{page} - {notebook}", { notebook: "Physics", date: "" })).toBe("Physics");
    expect(exportFileName("{date} - {page} - {notebook}", { notebook: "Physics", date: "2026-12-16" })).toBe(
      "2026-12-16 - Physics",
    );
    // A separator the user typed in the middle of a name stays.
    expect(exportFileName("Week 1 - {notebook}", { notebook: "Physics", date: "" })).toBe("Week 1 - Physics");
  });

  test("a page called with its own dots or spaces is cleaned too", () => {
    expect(exportFileName("{notebook} - {page}", { notebook: "Physics", page: " Forces. ", date: "" })).toBe(
      "Physics - Forces",
    );
  });
});

describe("cleaning", () => {
  test("reserved characters and control characters become a dash or a space", () => {
    expect(cleanName("a\tb\nc")).toBe("a b c");
    expect(cleanName("x\u0000y\u007fz")).toBe("x y z");
    expect(cleanName("a:b")).toBe("a-b");
  });

  test("whitespace collapses and dots and spaces leave the ends", () => {
    expect(cleanName("  a   b  ")).toBe("a b");
    expect(cleanName("..Notes..")).toBe("Notes");
    expect(cleanName(" . Notes . ")).toBe("Notes");
    expect(cleanName("v1.2")).toBe("v1.2");
  });

  test("the length is capped, counting characters rather than bytes", () => {
    const long = "a".repeat(300);
    expect(cleanName(long)).toHaveLength(MAX_NAME_LENGTH);
    // Emoji are two UTF-16 units each: the cap must not split one.
    const emoji = cleanName("😀".repeat(200));
    expect(Array.from(emoji)).toHaveLength(MAX_NAME_LENGTH);
    expect(emoji).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });

  test("a cap that lands after a space leaves no trailing space", () => {
    const name = cleanName("a".repeat(119) + " b");
    expect(name).toBe("a".repeat(119));
  });
});

describe("fallbacks", () => {
  test("an empty result falls back to the notebook name", () => {
    expect(exportFileName("...", { notebook: "Physics", date: "" })).toBe("Physics");
    expect(exportFileName("{page}", { notebook: "Physics", page: "", date: "" })).toBe("Physics");
  });

  test("with no notebook name either, it is Untitled", () => {
    expect(exportFileName("{notebook}", { notebook: "  ", date: "" })).toBe("Untitled");
    expect(exportFileName("{notebook}", { notebook: "", date: "", untitled: "Note" })).toBe("Note");
  });
});

describe("templateHasPage", () => {
  test("is true only when {page} appears", () => {
    expect(templateHasPage("{notebook} - {page}")).toBe(true);
    expect(templateHasPage("{notebook}")).toBe(false);
    expect(templateHasPage("{date} {notebook}")).toBe(false);
  });
});

describe("exportStems", () => {
  test("a single file takes the page's name, with {page} filled", () => {
    expect(exportStems("{notebook} - {page}", ctx, ["Forces"])).toEqual(["Physics - Forces"]);
  });

  test("several files with {page} lead with the number so they sort", () => {
    expect(exportStems("{notebook} - {page}", ctx, ["Forces", "Waves"])).toEqual([
      "01 - Physics - Forces",
      "02 - Physics - Waves",
    ]);
  });

  test("several files without {page} keep the page name after the number", () => {
    expect(exportStems("{date} {notebook}", ctx, ["Forces", "Waves"])).toEqual([
      "2026-12-16 Physics - 01 Forces",
      "2026-12-16 Physics - 02 Waves",
    ]);
  });

  test("the number is two digits and counts past nine", () => {
    const pages = Array.from({ length: 12 }, (_, i) => `P${i + 1}`);
    const names = exportStems("{notebook} - {page}", ctx, pages);
    expect(names[0]).toBe("01 - Physics - P1");
    expect(names[11]).toBe("12 - Physics - P12");
  });

  test("with no pages, the notebook is the one name", () => {
    expect(exportStems("{notebook} - {page}", { notebook: "Physics", date: "" }, [])).toEqual(["Physics"]);
  });

  test("a page name with reserved characters is cleaned in the multi-file suffix", () => {
    expect(exportStems("{notebook}", ctx, ["A/B", "C"])).toEqual(["Physics - 01 A-B", "Physics - 02 C"]);
  });
});

describe("isoDate", () => {
  test("is the local day as YYYY-MM-DD", () => {
    expect(isoDate(new Date(2026, 11, 6, 23, 59))).toBe("2026-12-06");
    expect(isoDate(new Date(2026, 0, 1))).toBe("2026-01-01");
  });
});
