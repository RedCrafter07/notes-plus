import type { Message } from "../messages.ts";

/** English strings of one area; see `../en.ts`. */
export const sidebar = {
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
} satisfies Record<string, Message>;
