import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { fsStore, loadNotebooks } from "#lib/state/fsStore.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";
import { deletedPageNotice, resolveLink, unlinkGroup, type LinkCtx } from "#lib/editor/links.ts";
import { textEditor } from "#lib/editor/state/textEditor.svelte.ts";
import { mathEditor } from "#lib/editor/state/mathEditor.svelte.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { libraryDialog } from "#lib/library/actions.svelte.ts";
import type { Tab } from "#lib/state/tab.svelte.ts";
import { commands } from "#lib/platform/index.ts";
import type { BlockLink, JotPageRef, OpenData } from "#lib/tauri/bindings.ts";

/** A new notebook, in `folder` if given (the file browser's "New notebook here"). */
export async function newNote(folder?: string | null) {
  const noteData = await commands.newNote();
  if (folder) noteData.meta.folder = folder;
  tabManager.add(noteData, true);
}

export function openNotes(files?: OpenData[], opts?: { promptExternal?: boolean }) {
  if (!files?.length) return;
  // As when switching tabs: the open tab's selection and text box end here,
  // or the selection stayed drawn over the new tab.
  textEditor.commit();
  mathEditor.leaveThen(() => {
    lassoManager.reset();
    const added: Tab[] = [];
    files.forEach(({ note_data: d, path, assets, is_external }, i, a) => {
      const tab = tabManager.add(d, i === a.length - 1, path || undefined, assets, is_external);
      if (tab) added.push(tab);
      if (i === a.length - 1) goto(resolve("/edit/[id]", { id: d.meta.id }));
    });
    if (opts?.promptExternal !== false && settingsStore.store.prompt_save_external && !libraryDialog.current) {
      const external = [...added].reverse().find((t) => t.external);
      if (external) libraryDialog.current = { kind: "saveToLibrary", tab: external };
    }
  });
}

/** Shows tab `i` (as clicking it in the tab bar does). */
export function switchTab(i: number) {
  const tab = tabManager.tabs[i];
  if (!tab) return;
  textEditor.commit();
  mathEditor.leaveThen(() => {
    lassoManager.reset();
    tabManager.activeTab = i;
    goto(resolve("/edit/[id]", { id: tab.note.meta.id }));
  });
}

/** The next (or previous) tab, wrapping around. */
export function cycleTab(step: 1 | -1) {
  const n = tabManager.tabs.length;
  if (n === 0) return;
  const from = tabManager.activeTab === -1 ? (step > 0 ? -1 : 0) : tabManager.activeTab;
  switchTab((from + step + n) % n);
}

/** Opens the most recently closed notebook again, if it still opens. */
export async function reopenClosedTab() {
  const path = tabManager.recentlyClosed.pop();
  if (path) openNotes(await commands.openNotes([path]));
}

/** Opens the notebook at `path` (or its tab, if open) at page `page`. */
export async function openAtPage(path: string, page?: number | null) {
  const open = tabManager.tabs.findIndex((t) => t.path === path);
  if (open !== -1) switchTab(open);
  else {
    if (await commands.focusFileWindow(path, null)) return;
    openNotes(await commands.openNotes([path]));
  }
  if (page != null && tabManager.tab?.path === path) contentManager.currentPage = page;
}

/**
 * Makes the page with id `pageId` current in the active tab. False if the note
 * has no such page (it was deleted, or the note is another one).
 */
function showPageById(pageId: string): boolean {
  const index = (tabManager.tab?.note.content.pages ?? []).findIndex((p) => p.id === pageId);
  if (index === -1) return false;
  // A selection belongs to its page, or it stays drawn over the new one.
  if (index !== contentManager.currentPage) lassoManager.reset();
  contentManager.currentPage = index;
  return true;
}

/**
 * Shows page `pageId` of the notebook open at `path` in this window. Another
 * window sends this when a link to that page is followed; a window that does
 * not have the file open ignores it.
 */
export function goToPage(path: string, pageId: string) {
  const open = tabManager.tabs.findIndex((t) => t.path === path);
  if (open === -1) return;
  switchTab(open);
  showPageById(pageId);
}

/** Opens the notebook referenced by a jot note and jumps to its `page_id` (falling back to `page_number`). */
export async function openJotRef(ref: JotPageRef) {
  const open = tabManager.tabs.findIndex(
    (t) => (ref.path && t.path === ref.path) || (ref.note_id && t.note.meta.id === ref.note_id),
  );
  if (open !== -1) {
    switchTab(open);
  } else if (ref.path) {
    if (await commands.focusFileWindow(ref.path, ref.page_id)) return;
    openNotes(await commands.openNotes([ref.path]));
  } else {
    return;
  }
  if (showPageById(ref.page_id)) return;
  const pages = tabManager.tab?.note.content.pages ?? [];
  if (pages.length > 0) {
    contentManager.currentPage = Math.max(0, Math.min(pages.length - 1, ref.page_number - 1));
  }
}

/** What the library and the open tabs hold now, for resolving a link and naming its target. */
export function linkContext(): LinkCtx {
  const cur = tabManager.tab;
  return {
    noteId: cur?.note.meta.id ?? "",
    tabs: tabManager.tabs.map((t, index) => ({ index, noteId: t.note.meta.id, path: t.path, title: t.note.meta.title })),
    files: fsStore.store.allFiles.map((f) => ({ id: f.id ?? "", path: f.path, edited_at: f.edited_at, title: f.title })),
  };
}

/** Makes page `pageId` current in the active tab, or warns that it was deleted. */
function showLinkedPage(kind: "here" | "tab" | "file", pageId?: string) {
  if (!pageId) return;
  const found = showPageById(pageId);
  const message = deletedPageNotice(kind, pageId, found);
  if (message) popupManager.add({ type: "warning", message });
}

/**
 * Goes where `link` points. The note here: its page. A note open in another
 * tab of this window: that tab, at its page. A library note open in another
 * window: that window is focused and shows the page. Any other library note
 * is opened. A note that is not in the library is looked for once more after
 * a library reload; if it is still gone, a warning offers to remove the link.
 */
export async function followLink(link: BlockLink) {
  let resolved = resolveLink(link, linkContext());
  if (resolved.kind === "missing") {
    await loadNotebooks();
    resolved = resolveLink(link, linkContext());
  }
  switch (resolved.kind) {
    case "here":
      showLinkedPage("here", resolved.pageId);
      return;
    case "tab":
      switchTab(resolved.tab);
      showLinkedPage("tab", resolved.pageId);
      return;
    case "file": {
      if (await commands.focusFileWindow(resolved.path, resolved.pageId ?? null)) return;
      openNotes(await commands.openNotes([resolved.path]));
      if (tabManager.tab?.path === resolved.path) showLinkedPage("file", resolved.pageId);
      return;
    }
    case "missing":
      popupManager.add({
        type: "warning",
        message: `“${link.label}” is not in the library any more.`,
        action: { label: "Remove link", onClick: () => removeLinkGroup(link.id) },
      });
  }
}

/** Removes the link group `linkId` from the open note's current page, as one undo step. */
export function removeLinkGroup(linkId: string) {
  tabManager.transact("Remove link", () => {
    for (const layer of contentManager.layers) {
      const blocks = unlinkGroup(layer.blocks, linkId);
      if (blocks !== layer.blocks) layer.blocks = blocks;
    }
  });
  // The selection held the old blocks, so it would point at nothing now.
  if (lassoManager.selectionLink?.id === linkId) lassoManager.reset();
}
