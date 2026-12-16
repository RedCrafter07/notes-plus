import { en, type MessageKey } from "./en.ts";
import { t } from "./index.svelte.ts";

/**
 * The search text of catalogue keys for `matchesSetting`: the English text
 * and the text in the current language, so a German UI still finds a setting
 * by its English name. Call it inside a `$derived` so the German text updates
 * with the language. Plain strings only (plural messages are not searched).
 */
export function searchTerms(...keys: MessageKey[]): string[] {
  return keys.flatMap((key) => {
    const english = en[key];
    const current = t(key);
    return typeof english === "string" && english !== current ? [english, current] : [current];
  });
}
