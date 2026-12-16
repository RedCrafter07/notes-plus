import { settingsStore } from "#lib/state/settingsState.svelte.ts";
import type { MessageKey } from "./en.ts";
import { resolveLocale, translate, type Locale, type Params } from "./translate.ts";

/**
 * The language in use. Reads the `language` setting, so a template or
 * `$derived` that reads it updates when the setting changes.
 */
export const locale = {
  get current(): Locale {
    const navigatorLanguage = typeof navigator !== "undefined" ? navigator.language : "en";
    return resolveLocale(settingsStore.store.language, navigatorLanguage);
  },
};

/** The text of a message in the current language. Reactive, like `locale`. */
export function t(key: MessageKey, params?: Params): string {
  return translate(locale.current, key, params);
}

// The page's language for the browser (spell-check, hyphenation, screen readers).
$effect.root(() => {
  $effect(() => {
    if (typeof document !== "undefined") document.documentElement.lang = locale.current;
  });
});
