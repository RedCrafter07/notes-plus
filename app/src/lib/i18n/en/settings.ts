import type { Message } from "../messages.ts";

/** English strings of one area; see `../en.ts`. */
export const settings = {
  "settings.language.label": "Language",
  "settings.language.system": "System",
  "settings.language.en": "English",
  "settings.language.de": "Deutsch",
} satisfies Record<string, Message>;
