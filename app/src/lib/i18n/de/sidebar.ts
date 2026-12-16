import type { Message } from "../messages.ts";
import type { sidebar as enSidebar } from "../en/sidebar.ts";

/** German strings of one area; a missing key is a type error. */
export const sidebar: Record<keyof typeof enSidebar, Message> = {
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
};
