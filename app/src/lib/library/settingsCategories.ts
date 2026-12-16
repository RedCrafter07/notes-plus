import {
  IconAppWindow,
  IconDeviceFloppy,
  IconFileText,
  IconInfoCircle,
  IconLanguage,
  IconPalette,
  IconPencil,
  IconPointer,
  IconPresentation,
  IconPuzzle,
  IconUsers,
} from "@tabler/icons-svelte";
import { capabilities } from "#lib/platform/index.ts";
import { t } from "#lib/i18n/index.svelte.ts";

/**
 * The settings categories, in the order they appear on `/settings` and in its
 * sidebar. Each `id` is the section anchor (`#pen`, `#about`, …); QuickOpen
 * offers one command per category. `label` is a getter, so it reads the
 * language in use when it is read, not when this module loads.
 */
export const SETTINGS_CATEGORIES = [
  { id: "general", get label() { return t("settings.category.general"); }, icon: IconLanguage },
  { id: "appearance", get label() { return t("settings.category.appearance"); }, icon: IconPalette },
  { id: "pen", get label() { return t("settings.category.pen"); }, icon: IconPencil },
  { id: "editing", get label() { return t("settings.category.editing"); }, icon: IconPointer },
  { id: "pages", get label() { return t("settings.category.pages"); }, icon: IconFileText },
  { id: "saving", get label() { return t("settings.category.saving"); }, icon: IconDeviceFloppy },
  { id: "window", get label() { return t("settings.category.window"); }, icon: IconAppWindow },
  { id: "presenting", get label() { return t("settings.category.presenting"); }, icon: IconPresentation },
  { id: "collaboration", get label() { return t("settings.category.collaboration"); }, icon: IconUsers },
  { id: "plugins", get label() { return t("settings.category.plugins"); }, icon: IconPuzzle },
  { id: "about", get label() { return t("settings.category.about"); }, icon: IconInfoCircle },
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
