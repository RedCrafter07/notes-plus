<script lang="ts">
  import { untrack } from "svelte";
  import { collabManager } from "#lib/collab/collabManager.svelte.ts";
  import { plainPage } from "#lib/editor/plain.svelte.ts";
  import { panelMenu } from "#lib/editor/linkBadges.ts";
  import { linkGroupItems } from "#lib/editor/linkActions.ts";
  import { editableBlockIds, linkGroups, mergeBacklinks, type LinkGroup } from "#lib/editor/links.ts";
  import { backlinkKey, backlinkRef, backlinkRow, openTabBacklinks, outgoingRows, type OutgoingRow } from "#lib/editor/linksPanel.ts";
  import { saveCount } from "#lib/editor/handleSave.svelte.ts";
  import { commands } from "#lib/platform/index.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { contextMenu, contextMenuState } from "#lib/state/contextMenu.svelte.ts";
  import { editorComponents } from "#lib/state/editorComponents.svelte.ts";
  import { fsStore } from "#lib/state/fsStore.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { followLink, linkContext, openJotRef } from "#lib/util/notes.svelte.ts";
  import type { Backlink } from "#lib/tauri/bindings.ts";
  import { IconDots, IconLink, IconLinkOff } from "@tabler/icons-svelte";
  import PageThumbnail from "./PageThumbnail.svelte";
  import { t } from "#lib/i18n/index.svelte.ts";

  /*
   * The Links segment of the right bar: the links to this note ("Linked from")
   * and the links on the current page ("On this page"). The lists are built in
   * linksPanel.ts and links.ts; this file only keeps them fresh.
   */

  // The bar stays mounted at width 0 when closed, so the index is asked only when the panel shows.
  const shown = $derived(editorComponents.rightBarOpen && editorComponents.rightBarOption === "links");
  const noteId = $derived(tabManager.tab?.note.meta.id ?? "");
  const pageId = $derived(contentManager.page.id);
  const viewOnly = $derived(collabManager.isViewOnlyTab(tabManager.tab));
  // Every row has a menu outside a view-only tab (a locked group's offers only Open).
  const offersMenu = $derived(!viewOnly);

  // Window focus: a note saved by another window, or edited there, may have moved on.
  let focusTick = $state(0);
  $effect(() => {
    if (!shown) return;
    const onFocus = () => focusTick++;
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  });

  /** The open tabs' links to this note, counted from memory at the last refresh. */
  let local = $state<{ noteId: string; tabs: { noteId: string; rows: Backlink[] }[] }>();
  /** The saved notes' links, from the index. */
  let indexed = $state<{ noteId: string; rows: Backlink[] }>();

  // A refresh when the panel opens, the tab or the window changes, or this window saves.
  // The cleanup drops a result that arrives after a newer refresh or after the panel hid,
  // so an earlier note's rows never replace the current note's.
  $effect(() => {
    const id = noteId;
    if (!shown || !id) return;
    void focusTick;
    void saveCount.value;
    const tabs = untrack(() =>
      openTabBacklinks(
        tabManager.tabs.map((t) => ({ meta: t.note.meta, pages: t.note.content.pages.map(plainPage), path: t.path })),
        id,
      ),
    );
    local = { noteId: id, tabs };
    let live = true;
    commands.noteBacklinks(id).then((rows) => {
      if (live) indexed = { noteId: id, rows };
    });
    return () => {
      live = false;
    };
  });

  const merged = $derived.by(() => {
    if (!local || local.noteId !== noteId) return [];
    const saved = indexed?.noteId === noteId ? indexed.rows : [];
    return mergeBacklinks(saved, local.tabs, pageId);
  });

  const ctx = $derived(linkContext());
  const outgoing = $derived(outgoingRows(linkGroups(plainPage(contentManager.page).layers), ctx));
  const previews = $derived(new Map(fsStore.store.allFiles.map((f) => [f.path, f.preview])));

  const panelItems = (g: LinkGroup) => linkGroupItems(g, panelMenu(viewOnly, editableBlockIds(g).length > 0));

  function openMenu(el: HTMLElement, row: OutgoingRow<LinkGroup>) {
    const r = el.getBoundingClientRect();
    contextMenuState.show(r.right, r.bottom, panelItems(row), row.text);
  }
</script>

{#if shown}
  <div class="flex flex-col gap-3 pb-2">
    <section class="p-1 rounded-xl bg-base-2" aria-label={t("pages.links-panel.linked-from")}>
      <h3 class="px-2 pt-1 pb-1 text-xs font-semibold uppercase tracking-wide text-content-3">{t("pages.links-panel.linked-from")}</h3>
      {#if merged.length}
        <ul class="flex flex-col gap-1">
          {#each merged as row (backlinkKey(row))}
            {@const r = backlinkRow(row, pageId)}
            {@const page = row.note_id === noteId ? contentManager.pages.find((p) => p.id === row.page_id) : undefined}
            {@const preview = previews.get(row.path)}
            <li class="rounded-xl border-2 border-transparent hover:bg-overlay/20 transition-all">
              <button
                class="w-full p-1.5 flex flex-row items-center gap-2 rounded-xl text-left active:scale-[0.98] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                onclick={() => openJotRef(backlinkRef(row))}
                title={t("pages.links-panel.open-backlink", { title: r.title, meta: r.meta })}
                aria-label={t("pages.links-panel.open-backlink", { title: r.title, meta: r.meta })}
              >
                <span class="w-14 shrink-0 p-1 rounded-lg bg-base-3 grid place-items-center overflow-hidden aspect-[1/1.41]">
                  {#if page}
                    <PageThumbnail {page} />
                  {:else if preview}
                    <img src={preview} alt="" class="max-w-full max-h-full object-contain" draggable="false" />
                  {/if}
                </span>
                <span class="flex-1 min-w-0 flex flex-col">
                  <span class="truncate text-sm font-medium">{r.title}</span>
                  <span class="truncate text-xs text-content-3">{r.meta}</span>
                </span>
              </button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="px-2 pb-2 text-sm text-content-3">{t("pages.links-panel.no-backlinks")}</p>
      {/if}
    </section>

    <section class="p-1 rounded-xl bg-base-2" aria-label={t("pages.links-panel.on-this-page")}>
      <h3 class="px-2 pt-1 pb-1 text-xs font-semibold uppercase tracking-wide text-content-3">{t("pages.links-panel.on-this-page")}</h3>
      {#if outgoing.length}
        <ul class="flex flex-col gap-1">
          {#each outgoing as row (row.id)}
            <li
              class="flex flex-row items-center gap-1 rounded-xl border-2 border-transparent hover:bg-overlay/20 transition-all"
              use:contextMenu={() => ({ title: row.text, items: panelItems(row) })}
            >
              <button
                class="flex-1 min-w-0 h-10 px-2 flex flex-row items-center gap-2 rounded-lg text-left active:scale-[0.98] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                onclick={() => followLink(row.link)}
                title={t("pages.links-panel.open-link", { text: row.text })}
                aria-label={t("pages.links-panel.open-link", { text: row.text })}
              >
                {#if row.missing}
                  <IconLinkOff size={18} class="shrink-0 text-warning" />
                {:else}
                  <IconLink size={18} class="shrink-0 text-primary" />
                {/if}
                <span class={["flex-1 min-w-0 truncate text-sm", row.missing && "text-warning"]}>{row.text}</span>
              </button>
              {#if offersMenu}
                <button
                  class="w-9 h-9 shrink-0 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 active:scale-90 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  onclick={(e) => openMenu(e.currentTarget, row)}
                  aria-label={t("pages.links-panel.actions", { text: row.text })}
                  title={t("pages.links-panel.actions-title")}
                >
                  <IconDots size={18} />
                </button>
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p class="px-2 pb-2 text-sm text-content-3">{t("pages.links-panel.no-links")}</p>
      {/if}
    </section>
  </div>
{/if}
