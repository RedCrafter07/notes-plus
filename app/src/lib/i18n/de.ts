import type { Message, MessageKey } from "./en.ts";

/**
 * The interface strings in German. Typed as a full record, so a key added to
 * `en.ts` without a German line is a type error. Native language names
 * (`English`, `Deutsch`) are never translated.
 */
export const de: Record<MessageKey, Message> = {
  "sidebar.search": "Suchen",
  "sidebar.search.title": "Suchen (Strg+K)",
  "sidebar.home": "Start",
  "sidebar.new-notebook": "Neues Notizbuch",
  "sidebar.open-files": "Dateien öffnen",
  "sidebar.import": "Importieren…",
  "sidebar.import.title": "Notizbücher anderer Apps öffnen",
  "sidebar.problems": "Probleme",
  "sidebar.problems.title": "Dateien, die sich nicht öffnen lassen",
  "sidebar.collaborate": "Zusammenarbeiten",
  "sidebar.collaborate.title": "Zusammenarbeiten und teilen",
  "sidebar.notifications": "Benachrichtigungen",
  "sidebar.settings": "Einstellungen",
  "sidebar.collapse": "Einklappen",
  "sidebar.collapse.aria": "Seitenleiste einklappen",
  "sidebar.expand.aria": "Seitenleiste ausklappen",

  "settings.language.label": "Sprache",
  "settings.language.system": "System",
  "settings.language.en": "English",
  "settings.language.de": "Deutsch",
};
