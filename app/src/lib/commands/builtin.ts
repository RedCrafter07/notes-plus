import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import { page } from "$app/state";
import { t } from "#lib/i18n/index.svelte.ts";
import {
  IconAngle,
  IconAppWindow,
  IconBell,
  IconDeviceFloppy,
  IconFileExport,
  IconFilePlus,
  IconFileTypePdf,
  IconFileImport,
  IconFolder,
  IconHome,
  IconLayoutGrid,
  IconLayoutRows,
  IconMathFunction,
  IconMoon,
  IconNotebook,
  IconPencil,
  IconPlus,
  IconPresentation,
  IconRuler2,
  IconSchool,
  IconSettings,
  IconStar,
  IconUsers,
  IconEraser,
  IconEye,
  IconEyeOff,
  IconZoomInArea,
  IconZoomReset,
} from "@tabler/icons-svelte";
import { handleSave } from "#lib/editor/handleSave.svelte.ts";
import { pickFiles } from "#lib/editor/import/image.ts";
import { pdfImport } from "#lib/editor/import/pdfImport.svelte.ts";
import { pickAndImport } from "#lib/editor/import/importNote.svelte.ts";
import { importers } from "#lib/plugins/importers.svelte.ts";
import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
import { cropDialog } from "#lib/editor/state/cropDialog.svelte.ts";
import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";
import { LEVEL_MIN_TURN } from "#lib/editor/straighten/level.ts";
import { mathEditor } from "#lib/editor/state/mathEditor.svelte.ts";
import { rulerManager } from "#lib/editor/state/rulerManager.svelte.ts";
import { zoomBoxManager } from "#lib/editor/state/zoomBoxManager.svelte.ts";
import { hideAllNotebookTape, openCardReview, revealAllNotebookTape } from "#lib/study/notebookTape.ts";
import { removeNotebookTape, removePageTape } from "#lib/study/removeTape.ts";
import type { Tool } from "#lib/editor/tools/registry.ts";
import {
  SETTINGS_JUMP_EVENT,
  VISIBLE_SETTINGS_CATEGORIES,
} from "#lib/library/settingsCategories.ts";
import { palette } from "#lib/palette/palette.svelte.ts";
import { presenter } from "#lib/present/presenter.svelte.ts";
import { blockClipboard } from "#lib/state/blockClipboard.svelte.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { editorComponents } from "#lib/state/editorComponents.svelte.ts";
import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { capabilities, commands as backend } from "#lib/platform/index.ts";
import { COLLAB_OVERLAY, collabManager } from "#lib/collab/collabManager.svelte.ts";
import { cycleTab, newNote, openNotes, reopenClosedTab, switchTab } from "#lib/util/notes.svelte.ts";
import { commandRegistry, type CommandDef } from "./registry.svelte.ts";

const TOOL_KEYS: [string, Tool][] = [
  ["p", "pen"],
  ["h", "highlighter"],
  ["e", "eraser"],
  ["s", "lasso"],
  ["t", "text"],
  ["g", "shape"],
];

/** Off for a view-only guest of a live session: these commands change the notebook. */
const editable = () => !collabManager.isViewOnlyTab(tabManager.tab);

/**
 * Starts a formula at the centre of the view, as a tap with the Formula tool
 * would. A formula still open is committed instead, and no second one starts
 * until that commit has landed.
 */
function insertFormula() {
  mathEditor.commit();
  if (mathEditor.draft) return;
  canvasManager.tool = "math";
  const centre = canvasManager.translateToRelative(canvasManager.width / 2, canvasManager.height / 2);
  mathEditor.create(centre, canvasManager.sizes.math, canvasManager.color);
}

/** Opens Settings at a section (`#plugins`), or scrolls there when Settings is already open. */
export function openSettingsSection(id: string): void | Promise<void> {
  if (page.route.id === "/(dashboard)/settings" && page.url.hash === `#${id}`) {
    window.dispatchEvent(new CustomEvent(SETTINGS_JUMP_EVENT, { detail: id }));
    return;
  }
  return goto(`${resolve("/(dashboard)/settings")}#${id}`);
}

/**
 * Registers every built-in global and editor command in the shared
 * `commandRegistry`. Editor commands are registered first so Quick Open lists
 * them ahead of global navigation commands while editing.
 */
export function registerBuiltinCommands(opts: { quit: () => Promise<void> }): () => void {
  const editorCommands: CommandDef[] = [
    {
      id: "editor.new-page",
      label: () => t("shell.commands.new-page"),
      icon: IconFilePlus,
      when: "editor",
      enabled: editable,
      run: () => contentManager.addPage(),
    },
    {
      id: "editor.pages-overview",
      label: () => t("shell.commands.pages-overview"),
      icon: IconLayoutGrid,
      shortcut: "Ctrl+G",
      when: "editor",
      allowInModal: true,
      enabled: () => !palette.open && !cropDialog.current,
      run: () => {
        if (overlayManager.has("pages")) overlayManager.closeAll();
        else overlayManager.setOpen("pages");
      },
    },
    {
      id: "editor.page-setup",
      label: () => t("shell.commands.page-setup"),
      icon: IconSettings,
      when: "editor",
      enabled: editable,
      run: () => overlayManager.setOpen(`pagesettings-${contentManager.currentPage}`),
    },
    {
      id: "editor.bookmark",
      label: () =>
        contentManager.page.bookmarked ? t("shell.commands.bookmark-remove") : t("shell.commands.bookmark-add"),
      icon: IconStar,
      when: "editor",
      enabled: editable,
      run: () => contentManager.toggleBookmark(contentManager.currentPage),
    },
    {
      id: "editor.scroll",
      label: () => (contentManager.scroll ? t("shell.commands.scroll-one") : t("shell.commands.scroll-through")),
      icon: IconLayoutRows,
      when: "editor",
      run: () => canvasManager.setScroll(!contentManager.scroll),
    },
    {
      id: "editor.ruler",
      label: () => (rulerManager.visible ? t("shell.commands.ruler-hide") : t("shell.commands.ruler-show")),
      icon: IconRuler2,
      when: "editor",
      run: () =>
        rulerManager.toggle(
          canvasManager.translateToRelative(canvasManager.width / 2, canvasManager.height / 2),
        ),
    },
    {
      id: "editor.zoom-box",
      label: () => (zoomBoxManager.open ? t("shell.commands.zoom-box-hide") : t("shell.commands.zoom-box-show")),
      icon: IconZoomInArea,
      when: "editor",
      enabled: editable,
      run: () => zoomBoxManager.toggle(),
    },
    {
      id: "editor.focus-mode",
      label: () => (canvasManager.focusMode ? t("shell.commands.toolbars-show") : t("shell.commands.toolbars-hide")),
      icon: IconEyeOff,
      shortcut: "Ctrl+Shift+H",
      when: "editor",
      run: () => canvasManager.toggleFocusMode(),
    },
    {
      id: "editor.dark-pages",
      label: () => (settingsStore.store.dark_pages ? t("shell.commands.pages-light") : t("shell.commands.pages-dark")),
      icon: IconMoon,
      when: "editor",
      run: () => updateSettings({ dark_pages: !settingsStore.store.dark_pages }),
    },
    {
      id: "editor.import-pdf",
      label: () => t("shell.commands.import-pdf"),
      icon: IconFileTypePdf,
      when: "editor",
      enabled: editable,
      run: async () => {
        const [file] = await pickFiles("application/pdf,.pdf");
        if (file) await pdfImport.start(file);
      },
    },
    {
      id: "import",
      label: () => t("shell.commands.import-notebook"),
      icon: IconFileImport,
      when: "global",
      enabled: () => importers.items.length > 0,
      run: pickAndImport,
    },
    {
      id: "editor.export",
      label: () => t("shell.commands.export"),
      icon: IconFileExport,
      shortcut: "Ctrl+E",
      when: "editor",
      run: () => goto(resolve("/export/[id]", { id: contentManager.id })),
    },
    // Bar buttons with no other route, or that may move into More actions:
    // Quick Open must reach them as well.
    {
      id: "editor.pages-layers",
      label: () =>
        editorComponents.rightBarOpen ? t("shell.commands.pages-layers-hide") : t("shell.commands.pages-layers-show"),
      icon: IconNotebook,
      when: "editor",
      enabled: () => tabManager.activeTab !== -1,
      run: () => editorComponents.toggleRightBar(),
    },
    {
      id: "editor.notebook-settings",
      label: () => t("shell.commands.notebook-settings"),
      icon: IconSettings,
      when: "editor",
      enabled: () => tabManager.activeTab !== -1,
      run: () => overlayManager.setOpen("notebook-settings"),
    },
    {
      id: "editor.collaborate",
      label: () => t("shell.commands.collaborate"),
      icon: IconUsers,
      when: "editor",
      enabled: () => capabilities.collab && tabManager.activeTab !== -1,
      run: () => overlayManager.setOpen(COLLAB_OVERLAY),
    },
    ...(capabilities.presenter
      ? [
          {
            id: "editor.present",
            label: () => (presenter.active ? t("shell.commands.present-stop") : t("shell.commands.present")),
            icon: IconPresentation,
            shortcut: "F5",
            when: "editor" as const,
            // Also over overlays: unhandled, F5 reloads the webview.
            allowInModal: true,
            run: () => presenter.toggle(),
          },
        ]
      : []),
    {
      id: "editor.save",
      label: () => t("shell.commands.save"),
      icon: IconDeviceFloppy,
      shortcut: "Ctrl+S",
      when: "editor",
      allowInInput: true,
      allowInModal: true,
      run: () => handleSave(false),
    },
    {
      id: "editor.save-as",
      shortcut: "Ctrl+Shift+S",
      when: "editor",
      allowInInput: true,
      allowInModal: true,
      run: () => handleSave(true),
    },
    {
      id: "editor.fit-page",
      label: () => t("shell.commands.fit-page"),
      icon: IconZoomReset,
      shortcut: "Ctrl+0",
      when: "editor",
      run: () => canvasManager.fitPage(),
    },
    {
      id: "editor.copy",
      shortcut: "Ctrl+C",
      when: "editor",
      enabled: () => !!lassoManager.selection,
      run: () => blockClipboard.copy(),
    },
    {
      id: "editor.cut",
      shortcut: "Ctrl+X",
      when: "editor",
      enabled: () => editable() && !!lassoManager.selection,
      run: () => blockClipboard.cut(),
    },
    {
      id: "editor.undo",
      shortcut: "Ctrl+Z",
      when: "editor",
      // Undo a page move or delete straight from the page overview.
      allowInModal: true,
      enabled: () => !cropDialog.current && !palette.open,
      run: () => tabManager.undo(),
    },
    {
      id: "editor.redo",
      shortcut: ["Ctrl+Shift+Z", "Ctrl+Y"],
      when: "editor",
      allowInModal: true,
      enabled: () => !cropDialog.current && !palette.open,
      run: () => tabManager.redo(),
    },
    {
      id: "editor.next-page",
      shortcut: "PageDown",
      when: "editor",
      run: () => {
        contentManager.currentPage += 1;
      },
    },
    {
      id: "editor.prev-page",
      shortcut: "PageUp",
      when: "editor",
      run: () => {
        contentManager.currentPage -= 1;
      },
    },
    {
      id: "editor.delete-selection",
      shortcut: ["Delete", "Backspace"],
      when: "editor",
      enabled: () => editable() && !!lassoManager.selection,
      run: () => lassoManager.deleteSelection(),
    },
    {
      // No shortcut: a deliberate, rare action, also in the lasso menu.
      id: "editor.level-selection",
      label: () => t("shell.commands.level-selection"),
      icon: IconAngle,
      when: "editor",
      enabled: () => {
        const turn = editable() ? lassoManager.levelTurn : null;
        return !!turn && Math.abs(turn.turn) >= LEVEL_MIN_TURN;
      },
      run: () => lassoManager.levelSelection(),
    },
    {
      id: "editor.study-mode",
      label: () => t("shell.commands.study-mode"),
      icon: IconSchool,
      when: "editor",
      run: () => canvasManager.toggleStudyMode(),
    },
    {
      id: "editor.reveal-all-tape",
      label: () => t("shell.commands.reveal-tape"),
      icon: IconEye,
      when: "editor",
      run: () => revealAllNotebookTape(),
    },
    {
      id: "editor.hide-all-tape",
      label: () => t("shell.commands.hide-tape"),
      icon: IconEyeOff,
      when: "editor",
      run: () => hideAllNotebookTape(),
    },
    {
      id: "editor.remove-page-tape",
      label: () => t("shell.commands.remove-page-tape"),
      icon: IconEraser,
      when: "editor",
      enabled: editable,
      run: () => removePageTape(),
    },
    {
      id: "editor.remove-notebook-tape",
      // The ellipsis: it opens a confirm dialog before it removes anything.
      label: () => t("shell.commands.remove-notebook-tape"),
      icon: IconEraser,
      when: "editor",
      enabled: editable,
      run: () => removeNotebookTape(),
    },
    {
      id: "editor.review-flashcards",
      label: () => t("shell.commands.review-flashcards"),
      icon: IconSchool,
      when: "editor",
      run: () => openCardReview(),
    },
    {
      id: "editor.insert-formula",
      label: () => t("shell.commands.insert-formula"),
      icon: IconMathFunction,
      // Alt+= (OneNote's equation key). On a German layout "=" is Shift+0, so the
      // shifted form is listed too: matching compares Shift exactly.
      shortcut: ["Alt+=", "Alt+Shift+="],
      when: "editor",
      enabled: editable,
      run: () => insertFormula(),
    },
    ...TOOL_KEYS.map(
      ([key, tool]): CommandDef => ({
        id: `editor.tool.${tool}`,
        shortcut: key,
        when: "editor",
        run: () => {
          canvasManager.tool = tool;
        },
      }),
    ),
  ];

  const globalCommands: CommandDef[] = [
    {
      id: "app.escape",
      shortcut: "Escape",
      allowInInput: true,
      allowInModal: true,
      enabled: () =>
        popupManager.centerOpen || !!cropDialog.current || overlayManager.open !== undefined,
      run: () => {
        if (popupManager.centerOpen) popupManager.closeCenter();
        else if (cropDialog.current) cropDialog.close();
        else if (overlayManager.open !== undefined) overlayManager.close();
      },
    },
    {
      id: "app.quick-open",
      shortcut: ["Ctrl+K", "Ctrl+P"],
      allowInInput: true,
      allowInModal: true,
      run: () => palette.toggle(),
    },
    {
      id: "app.new-notebook",
      label: () => t("shell.commands.new-notebook"),
      icon: IconPlus,
      shortcut: "Ctrl+N",
      allowInInput: true,
      allowInModal: true,
      run: () => newNote(),
    },
    ...(capabilities.multiWindow
      ? [
          {
            id: "app.new-window",
            label: () => t("shell.commands.new-window"),
            icon: IconAppWindow,
            shortcut: "Ctrl+Shift+N",
            allowInInput: true,
            allowInModal: true,
            run: () => backend.openInNewWindow(null),
          },
        ]
      : []),
    {
      id: "app.open-files",
      label: () => t("shell.commands.open-files"),
      icon: IconFolder,
      shortcut: "Ctrl+O",
      allowInInput: true,
      allowInModal: true,
      run: async () => {
        const data = await backend.openNotesDialog();
        openNotes(data);
      },
    },
    {
      id: "app.jot-down",
      label: () => t("shell.commands.jot-down"),
      icon: IconPencil,
      shortcut: "Ctrl+J",
      allowInInput: true,
      allowInModal: true,
      run: () => overlayManager.setOpen("jotDown"),
    },
    {
      id: "app.notifications",
      label: () => t("shell.commands.notifications"),
      icon: IconBell,
      run: () => popupManager.toggleCenter(),
    },
    {
      id: "app.home",
      label: () => t("shell.commands.home"),
      icon: IconHome,
      run: () => goto(resolve("/(dashboard)")),
    },
    {
      id: "app.settings",
      label: () => t("shell.commands.settings"),
      icon: IconSettings,
      shortcut: "Ctrl+,",
      allowInInput: true,
      allowInModal: true,
      run: () => goto(resolve("/(dashboard)/settings")),
    },
    ...VISIBLE_SETTINGS_CATEGORIES.map(
      (s): CommandDef => ({
        id: `app.settings.${s.id}`,
        label: () => t("shell.commands.settings-category", { name: s.label }),
        icon: s.icon,
        run: () => openSettingsSection(s.id),
      }),
    ),
    ...(capabilities.multiWindow
      ? [
          {
            id: "app.quit",
            shortcut: "Ctrl+Q",
            allowInInput: true,
            allowInModal: true,
            run: () => opts.quit(),
          },
        ]
      : []),
    {
      id: "tabs.next",
      shortcut: "Ctrl+Tab",
      allowInInput: true,
      allowInModal: true,
      run: () => cycleTab(1),
    },
    {
      id: "tabs.prev",
      shortcut: "Ctrl+Shift+Tab",
      allowInInput: true,
      allowInModal: true,
      run: () => cycleTab(-1),
    },
    {
      id: "tabs.close",
      shortcut: "Ctrl+W",
      allowInInput: true,
      allowInModal: true,
      enabled: () => tabManager.activeTab !== -1,
      run: () => tabManager.remove(tabManager.activeTab),
    },
    {
      id: "tabs.reopen",
      shortcut: "Ctrl+Shift+T",
      allowInInput: true,
      allowInModal: true,
      run: () => reopenClosedTab(),
    },
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(
      (n): CommandDef => ({
        id: `tabs.switch.${n}`,
        shortcut: `Ctrl+${n}`,
        allowInInput: true,
        allowInModal: true,
        enabled: () => tabManager.tabs.length > 0,
        run: () => switchTab(n === 9 ? tabManager.tabs.length - 1 : n - 1),
      }),
    ),
  ];

  return commandRegistry.registerMany([...editorCommands, ...globalCommands]);
}
