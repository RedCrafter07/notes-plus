/**
 * The interface strings in English. This file is the source of truth: every
 * `MessageKey` is a key here, and `de.ts` must have all of them (a missing
 * German key fails the type check). Keys are flat, dotted and area first:
 * `sidebar.search`, `settings.language.label`.
 *
 * `{name}` is replaced by `params.name`. A plural message has `one` and
 * `other`; `params.n` picks the form (see `translate.ts`).
 */
export type Message = string | { one: string; other: string };

export const en = {
  "sidebar.search": "Search",
  "sidebar.search.title": "Search (Ctrl+K)",
  "sidebar.home": "Home",
  "sidebar.new-notebook": "New notebook",
  "sidebar.open-files": "Open files",
  "sidebar.import": "Import…",
  "sidebar.import.title": "Open notebooks of other apps",
  "sidebar.problems": "Problems",
  "sidebar.problems.title": "Files that can't be opened",
  "sidebar.collaborate": "Collaborate",
  "sidebar.collaborate.title": "Collaborate and share",
  "sidebar.notifications": "Notifications",
  "sidebar.settings": "Settings",
  "sidebar.collapse": "Collapse",
  "sidebar.collapse.aria": "Collapse sidebar",
  "sidebar.expand.aria": "Expand sidebar",

  "settings.language.label": "Language",
  "settings.language.system": "System",
  "settings.language.en": "English",
  "settings.language.de": "Deutsch",
} satisfies Record<string, Message>;

export type MessageKey = keyof typeof en;
