import type { Message } from "../messages.ts";

/** English strings of one area; see `../en.ts`. */
export const misc = {
  "misc.study.grade.no-notebook": "Open a notebook to review its cards.",
  "misc.study.grade.linked": "Progress is kept by the window that owns this notebook. Review the cards there.",
  "misc.study.grade.view-only": "You joined this notebook view-only, so progress cannot be saved here.",

  "misc.study.due.today": "today",
  "misc.study.due.tomorrow": "tomorrow",
  "misc.study.due.in-days": { one: "in {n} day", other: "in {n} days" },
  "misc.study.due.date": "{day} {month}",
  "misc.study.due.date-year": "{day} {month} {year}",

  "misc.tape.count": { one: "{n} tape", other: "{n} tapes" },
  "misc.tape.removed.page": "Removed {count} from this page.",
  "misc.tape.removed.notebook": "Removed {count} from this notebook.",
  "misc.tape.none.page": "There is no tape to remove on this page.",
  "misc.tape.none.notebook": "There is no tape to remove in this notebook.",
  "misc.tape.kept": { one: "{count} on locked layers was kept.", other: "{count} on locked layers were kept." },

  "misc.math.too-long": "Formula is longer than {max} characters",
  "misc.math.too-deep": "Formula is too deeply nested, or needs a glyph set the app does not include",
  "misc.math.engine-failed": "The formula engine failed",
  "misc.math.timeout": "Took too long",

  "misc.links.missing": "Missing: {label}",
  "misc.links.aim.this-page": "Links to this page",
  "misc.links.aim.other-page": "Links to another page",
  "misc.links.aim.notebook": "Links to the whole notebook",
  "misc.links.page-number": "Page {n}",
  "misc.links.untitled": "Untitled",

  "misc.sections.default-name": "Section {n}",
} satisfies Record<string, Message>;
