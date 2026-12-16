import type { Message } from "./messages.ts";
import type { MessageKey } from "./en.ts";
import { sidebar } from "./de/sidebar.ts";
import { shell } from "./de/shell.ts";
import { editor } from "./de/editor.ts";
import { pages } from "./de/pages.ts";
import { settings } from "./de/settings.ts";
import { library } from "./de/library.ts";
import { exporting } from "./de/exporting.ts";
import { common } from "./de/common.ts";
import { misc } from "./de/misc.ts";

/**
 * The interface strings in German, one file per area under `de/`. Typed as a
 * full record, so a key added to English without a German line is a type
 * error. Native language names (`English`, `Deutsch`) are never translated.
 */
export const de: Record<MessageKey, Message> = {
  ...sidebar,
  ...shell,
  ...editor,
  ...pages,
  ...settings,
  ...library,
  ...exporting,
  ...common,
  ...misc,
};
