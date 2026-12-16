import type { Message } from "../messages.ts";
import type { settings as enSettings } from "../en/settings.ts";

/** German strings of one area; a missing key is a type error. */
export const settings: Record<keyof typeof enSettings, Message> = {
  "settings.language.label": "Sprache",
  "settings.language.system": "System",
  "settings.language.en": "English",
  "settings.language.de": "Deutsch",
};
