import {
  IconAppWindow,
  IconDeviceFloppy,
  IconFileText,
  IconInfoCircle,
  IconLanguage,
  IconPencil,
  IconPointer,
  IconPresentation,
  IconPuzzle,
  IconUsers,
} from "@tabler/icons-svelte";
import { capabilities } from "#lib/platform/index.ts";

/**
 * The settings categories, in the order they appear on `/settings` and in its
 * sidebar. Each `id` is the section anchor (`#pen`, `#about`, …); QuickOpen
 * offers one command per category.
 */
export const SETTINGS_CATEGORIES = [
  { id: "general", label: "General", icon: IconLanguage },
  { id: "pen", label: "Pen and touch", icon: IconPencil },
  { id: "editing", label: "Editing", icon: IconPointer },
  { id: "pages", label: "Pages", icon: IconFileText },
  { id: "saving", label: "Saving", icon: IconDeviceFloppy },
  { id: "window", label: "Window", icon: IconAppWindow },
  { id: "presenting", label: "Presenting", icon: IconPresentation },
  { id: "collaboration", label: "Collaboration", icon: IconUsers },
  { id: "plugins", label: "Plugins", icon: IconPuzzle },
  { id: "about", label: "About", icon: IconInfoCircle },
] as const;

export type SettingsCategoryId = (typeof SETTINGS_CATEGORIES)[number]["id"];

/** Categories supported by the current platform (desktop-only ones omitted on web). */
export const VISIBLE_SETTINGS_CATEGORIES = SETTINGS_CATEGORIES.filter((c) => {
  if (c.id === "window") return capabilities.nativeTitleBar;
  if (c.id === "presenting") return capabilities.presenter;
  if (c.id === "collaboration") return capabilities.collab;
  if (c.id === "plugins") return capabilities.plugins;
  return true;
});

/** Dispatched on `window` when QuickOpen jumps to a section that is already in `location.hash`. */
export const SETTINGS_JUMP_EVENT = "settings:jump";
