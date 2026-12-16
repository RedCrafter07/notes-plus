import {
  IconBooks,
  IconClockX,
  IconCopy,
  IconPalette,
  IconPin,
  IconPinnedOff,
  IconShare,
  IconCursorText,
  IconExternalLink,
  IconFolderOpen,
  IconFolderSymlink,
  IconHistory,
  IconTag,
  IconTrash,
} from "@tabler/icons-svelte";
import { capabilities } from "#lib/platform/index.ts";
import { t } from "#lib/i18n/index.svelte.ts";
import type { MenuItem } from "#lib/state/contextMenu.svelte.ts";
import type { File } from "#lib/tauri/bindings.ts";
import {
  canSetCover,
  duplicateNotebook,
  isPinned,
  libraryDialog,
  openForDialog,
  openNotebook,
  removeRecent,
  revealNotebook,
  setPinned,
  trashNotebook,
} from "./actions.svelte.ts";
import { showVersionHistory } from "./versions.svelte.ts";

/**
 * The context menu of a notebook (right-click, long-press, or ⋯).
 * `external`: a file outside the notebooks folder, which the library
 * commands (rename, move, tags, duplicate, trash) do not touch; it gets a
 * shorter menu with "Save to library…". `recent`: shown in Recent files,
 * so it can be removed from there.
 */
export function notebookMenu(file: File, { external = false, recent = false } = {}) {
  const pinned = isPinned(file.path);
  const common: MenuItem[] = [
    { label: t("library.menu.open"), icon: IconExternalLink, onSelect: () => openNotebook(file) },
    {
      label: pinned ? t("library.menu.unpin") : t("library.menu.pin"),
      icon: pinned ? IconPinnedOff : IconPin,
      onSelect: () => setPinned(file.path, !pinned),
    },
  ];
  const tail: MenuItem[] = [
    ...(capabilities.versionHistory
      ? [{ label: t("library.menu.version-history"), icon: IconHistory, onSelect: () => showVersionHistory(file.path, file.title) }]
      : []),
    { label: t("library.menu.share"), icon: IconShare, onSelect: () => openForDialog(file, "share") },
    ...(recent
      ? [{ label: t("library.menu.remove-recent"), icon: IconClockX, onSelect: () => removeRecent(file.path) }]
      : []),
  ];
  if (external) {
    const items: MenuItem[] = [
      ...common,
      { label: t("library.menu.save-to-library"), icon: IconBooks, onSelect: () => openForDialog(file, "saveToLibrary") },
      ...tail,
      ...(capabilities.revealInFolder
        ? [{ label: t("library.menu.show-in-file-manager"), icon: IconFolderOpen, onSelect: () => revealNotebook(file), separator: true }]
        : []),
    ];
    return { title: file.title, items };
  }
  const items: MenuItem[] = [
    ...common,
    {
      label: t("library.menu.rename"),
      icon: IconCursorText,
      onSelect: () => {
        libraryDialog.current = { kind: "rename", file };
      },
    },
    {
      label: t("library.menu.move"),
      icon: IconFolderSymlink,
      onSelect: () => {
        libraryDialog.current = { kind: "move", files: [file] };
      },
    },
    {
      label: t("library.menu.tags"),
      icon: IconTag,
      onSelect: () => {
        libraryDialog.current = { kind: "tags", file };
      },
    },
    ...(canSetCover(file)
      ? [
          {
            label: t("library.menu.cover"),
            icon: IconPalette,
            onSelect: () => {
              libraryDialog.current = { kind: "cover", file };
            },
          },
        ]
      : []),
    { label: t("library.menu.duplicate"), icon: IconCopy, onSelect: () => duplicateNotebook(file) },
    ...tail,
    ...(capabilities.revealInFolder
      ? [
          {
            label: t("library.menu.show-in-file-manager"),
            icon: IconFolderOpen,
            onSelect: () => revealNotebook(file),
            separator: true,
          },
        ]
      : []),
    {
      label: t("library.menu.trash"),
      icon: IconTrash,
      destructive: true,
      separator: true,
      onSelect: () => trashNotebook(file),
    },
  ];
  return { title: file.title, items };
}

/** The context menu of a folder in the file browser. */
export function folderMenu(path: string, open: () => void) {
  const items: MenuItem[] = [
    { label: t("library.menu.open"), icon: IconFolderOpen, onSelect: open },
    {
      label: t("library.menu.rename"),
      icon: IconCursorText,
      onSelect: () => {
        libraryDialog.current = { kind: "renameFolder", folder: path };
      },
    },
  ];
  return { title: path, items };
}
