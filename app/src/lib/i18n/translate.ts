import { de } from "./de.ts";
import { en, type Message, type MessageKey } from "./en.ts";

/** A language the interface is written in. */
export type Locale = "en" | "de";

/** The `language` setting; `system` follows the operating system's language. */
export type LanguageSetting = "system" | "en" | "de";

export type Params = Record<string, string | number>;

/** Each locale's strings. A locale may lack a key; English is then the fallback. */
export type Catalogues = Record<Locale, Partial<Record<string, Message>>>;

const catalogues: Catalogues = { en, de };

/** The locale to use for a setting. `navigatorLanguage` is the browser's, e.g. "de-DE". */
export function resolveLocale(setting: LanguageSetting, navigatorLanguage: string): Locale {
  if (setting === "en" || setting === "de") return setting;
  return navigatorLanguage.toLowerCase().startsWith("de") ? "de" : "en";
}

export function translate(locale: Locale, key: MessageKey, params?: Params): string {
  return translateFrom(catalogues, locale, key, params);
}

/**
 * `translate` over the given catalogues, so the fallback chain can be tested
 * with a locale that lacks a key (the real German table cannot).
 * Order: the locale, then English, then the key itself.
 */
export function translateFrom(
  tables: Catalogues,
  locale: Locale,
  key: string,
  params: Params = {},
): string {
  const message = tables[locale][key] ?? tables.en[key];
  if (message === undefined) return key;
  return format(message, locale, params);
}

function format(message: Message, locale: Locale, params: Params): string {
  let text: string;
  if (typeof message === "string") {
    text = message;
  } else {
    // Plural rules are the locale's, so German "0 Dateien" takes the other form.
    const one = typeof params.n === "number" && new Intl.PluralRules(locale).select(params.n) === "one";
    text = one ? message.one : message.other;
  }
  // An unknown placeholder stays visible, so a missing param shows up in the UI.
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
}
