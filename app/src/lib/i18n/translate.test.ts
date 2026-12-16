import { describe, expect, test } from "vitest";
import { de } from "./de.ts";
import { en, type Message } from "./en.ts";
import { resolveLocale, translate, translateFrom, type Catalogues } from "./translate.ts";

const tables: Catalogues = {
  en: {
    greet: "Hello {name}, you have {count} notes",
    files: { one: "{n} file", other: "{n} files" },
    onlyEnglish: "English only",
  },
  de: {
    greet: "Hallo {name}, du hast {count} Notizen",
    files: { one: "{n} Datei", other: "{n} Dateien" },
  },
};

describe("interpolation", () => {
  test("fills {name} placeholders from params", () => {
    expect(translateFrom(tables, "en", "greet", { name: "Ada", count: 3 })).toBe(
      "Hello Ada, you have 3 notes",
    );
  });

  test("leaves an unknown placeholder visible", () => {
    expect(translateFrom(tables, "en", "greet", { name: "Ada" })).toBe(
      "Hello Ada, you have {count} notes",
    );
  });
});

describe("plurals", () => {
  test("English picks one for 1 and other otherwise", () => {
    expect(translateFrom(tables, "en", "files", { n: 1 })).toBe("1 file");
    expect(translateFrom(tables, "en", "files", { n: 2 })).toBe("2 files");
    expect(translateFrom(tables, "en", "files", { n: 0 })).toBe("0 files");
  });

  test("German uses the German rule, where 0 takes the other form", () => {
    expect(translateFrom(tables, "de", "files", { n: 1 })).toBe("1 Datei");
    expect(translateFrom(tables, "de", "files", { n: 0 })).toBe("0 Dateien");
    expect(translateFrom(tables, "de", "files", { n: 5 })).toBe("5 Dateien");
  });
});

describe("fallback", () => {
  test("a key the locale lacks falls back to English", () => {
    expect(translateFrom(tables, "de", "onlyEnglish")).toBe("English only");
  });

  test("a key in neither locale is returned as the key", () => {
    expect(translateFrom(tables, "de", "no.such.key")).toBe("no.such.key");
  });

  test("the real tables translate a key in each language", () => {
    expect(translate("de", "sidebar.search")).toBe(de["sidebar.search"]);
    expect(translate("en", "sidebar.search")).toBe(en["sidebar.search"]);
  });
});

describe("resolveLocale", () => {
  test("an explicit setting wins over the browser language", () => {
    expect(resolveLocale("en", "de-DE")).toBe("en");
    expect(resolveLocale("de", "en-US")).toBe("de");
  });

  test("system follows a German browser and falls back to English", () => {
    expect(resolveLocale("system", "de-DE")).toBe("de");
    expect(resolveLocale("system", "de")).toBe("de");
    expect(resolveLocale("system", "en-US")).toBe("en");
    expect(resolveLocale("system", "fr-FR")).toBe("en");
  });
});

/** The `{name}` placeholders of a message, sorted, across every form. */
function placeholders(message: Message): string[] {
  const texts = typeof message === "string" ? [message] : [message.one, message.other];
  const names = texts.flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
  return [...new Set(names)].sort();
}

describe("the German catalogue", () => {
  test("has exactly the English keys", () => {
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
  });

  test("keeps the same placeholders as English for every key", () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(placeholders(de[key]), key).toEqual(placeholders(en[key]));
    }
  });
});
