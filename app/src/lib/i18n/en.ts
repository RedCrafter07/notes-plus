/**
 * The interface strings in English. This is the source of truth: every
 * `MessageKey` is a key here, and `de.ts` must have all of them (a missing
 * German key fails the type check). The strings live in one file per area
 * under `en/` and `de/`. Keys are flat, dotted and area first:
 * `sidebar.search`, `settings.language.label`.
 *
 * `{name}` is replaced by `params.name`. A plural message has `one` and
 * `other`; `params.n` picks the form (see `translate.ts`).
 */
import { sidebar } from "./en/sidebar.ts";
import { shell } from "./en/shell.ts";
import { editor } from "./en/editor.ts";
import { pages } from "./en/pages.ts";
import { settings } from "./en/settings.ts";
import { library } from "./en/library.ts";
import { exporting } from "./en/exporting.ts";
import { common } from "./en/common.ts";
import { misc } from "./en/misc.ts";
import type { Message } from "./messages.ts";

export type { Message } from "./messages.ts";

export const en = {
  ...sidebar,
  ...shell,
  ...editor,
  ...pages,
  ...settings,
  ...library,
  ...exporting,
  ...common,
  ...misc,
} satisfies Record<string, Message>;

export type MessageKey = keyof typeof en;
