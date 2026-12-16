<script module lang="ts">
  /** Its `overlayManager` name. */
  export const JOT_PAGE_PICKER = "jotPagePicker";
</script>

<script lang="ts">
  import { tick, untrack } from "svelte";
  import { IconArrowLeft, IconBook, IconLink, IconSearch } from "@tabler/icons-svelte";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { fsStore } from "#lib/state/fsStore.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import type { Tab } from "#lib/state/tab.svelte.ts";
  import { sessionAssets, type Assets } from "#lib/editor/assets.ts";
  import { commands } from "#lib/platform/index.ts";
  import type { JotPageRef, Page } from "#lib/tauri/bindings.ts";
  import { gridArrowKey } from "#lib/util/gridNav.ts";
  import Overlay from "./Overlay.svelte";
  import PageThumbnail from "./PageThumbnail.svelte";
  import NotebookCover from "./NotebookCover.svelte";
  import { hasCoverLook } from "#lib/library/cover.ts";

  /*
   * Picks the page a jot note points to: a notebook first, then one of its
   * pages by thumbnail. A notebook that is not open is read just for this
   * (`peekNote`, which leaves the recent list alone) and let go on leaving.
   * The same picker picks a link target (LinkPicker): `here` lists the note
   * open in this tab first, saved or not, and `onPickNote` links a whole notebook.
   *
   * Keys: arrows move between the thumbnails; Enter picks; Escape goes back
   * from a notebook's pages to the notebooks, and from the notebooks closes
   * the picker. Closing returns focus to the control that opened it.
   */

  let {
    current,
    onPick,
    onPickNote,
    heading,
    here = false,
    overlay = JOT_PAGE_PICKER,
  }: {
    /** The jot's page so far: its notebook opens straight away. */
    current?: JotPageRef | null;
    onPick: (ref: JotPageRef) => void;
    /** Given a notebook, from its page view: links the notebook as a whole. */
    onPickNote?: (note: { path: string; note_id: string; note_title: string }) => void;
    heading?: string;
    /** List the note open in this tab first, as "This notebook". */
    here?: boolean;
    /** The `overlayManager` name it shows under. */
    overlay?: string;
  } = $props();

  const visible = $derived(overlayManager.open === overlay);

  interface Notebook {
    path: string;
    title: string;
    folder: string | null;
    preview: string | null;
    cover_color?: string | null;
    cover_image?: string | null;
    cover_title?: string | null;
    cover_subtitle?: string | null;
    cover_icon?: string | null;
    open: boolean;
    /** The note open in this tab (listed as "This notebook"). */
    here?: boolean;
  }

  interface Chosen {
    path: string;
    title: string;
    noteId: string;
    pages: Page[];
    assets: Assets;
    /** Set when read for the picker: closed again afterwards. */
    session?: string;
  }

  let query = $state("");
  let chosen = $state.raw<Chosen>();
  let loading = $state(false);
  let search = $state<HTMLInputElement>();
  let notebookGrid = $state<HTMLElement>();
  let pageGrid = $state<HTMLElement>();
  /** The control that opened the picker; focus goes back there on closing. */
  let opener: HTMLElement | null = null;

  const notebooks = $derived.by((): Notebook[] => {
    const cur = tabManager.tab;
    const open = new Set(tabManager.tabs.map((t) => t.path).filter(Boolean));
    const list = fsStore.store.allFiles
      .filter((f) => !(here && f.path === cur?.path))
      .map((f) => ({
        path: f.path,
        title: f.title || "Untitled",
        folder: f.folder,
        preview: f.preview,
        cover_color: f.cover_color,
        cover_image: f.cover_image,
        cover_title: f.cover_title,
        cover_subtitle: f.cover_subtitle,
        cover_icon: f.cover_icon,
        open: open.has(f.path),
        edited: f.edited_at,
      }))
      // Open notebooks first, then the most recently edited.
      .sort((a, b) => Number(b.open) - Number(a.open) || b.edited.localeCompare(a.edited));
    const q = query.trim().toLowerCase();
    const matches = q ? list.filter((n) => `${n.title} ${n.folder ?? ""}`.toLowerCase().includes(q)) : list;
    // A search finds it by "This notebook" or by its title.
    const thisNotebook = t("shell.jot-page-picker.this-notebook");
    if (!here || !cur || !`${thisNotebook} ${cur.note.meta.title}`.toLowerCase().includes(q)) return matches;
    return [{ path: cur.path ?? "", title: thisNotebook, folder: null, preview: null, open: true, here: true }, ...matches];
  });

  function release() {
    if (chosen?.session) commands.closeAssetSession(chosen.session);
    chosen = undefined;
  }

  /** Puts focus on the linked page, or the first one, once a notebook's pages show. */
  async function focusPages() {
    await tick();
    (pageGrid?.querySelector<HTMLElement>('[aria-current="true"]') ??
      pageGrid?.querySelector<HTMLElement>("[data-cell]"))?.focus();
  }

  /** Shows the pages of a notebook open in this window (saved or not). */
  function showOpen(tab: Tab, title: string) {
    chosen = {
      path: tab.path ?? "",
      title: tab.note.meta.title || title,
      noteId: tab.note.meta.id,
      pages: tab.note.content.pages,
      assets: sessionAssets(tab.assets),
    };
    void focusPages();
  }

  async function choose(n: { path: string; title: string; here?: boolean }) {
    if (loading) return;
    if (n.here) {
      // The row says "This notebook"; the chosen title is the note's own, or "Untitled" (not that label).
      if (tabManager.tab) showOpen(tabManager.tab, "Untitled");
      return;
    }
    const tab = tabManager.tabs.find((t) => t.path === n.path);
    if (tab) return showOpen(tab, n.title);
    loading = true;
    try {
      const data = await commands.peekNote(n.path);
      if (!data) return;
      // Closed in the meantime: nobody will release it.
      if (!visible) return void commands.closeAssetSession(data.assets);
      chosen = {
        path: n.path,
        title: data.note_data.meta.title || n.title,
        noteId: data.note_data.meta.id,
        pages: data.note_data.content.pages,
        assets: sessionAssets(data.assets),
        session: data.assets,
      };
      void focusPages();
    } finally {
      loading = false;
    }
  }

  function pick(page: Page, index: number) {
    if (!chosen) return;
    onPick({
      path: chosen.path,
      note_id: chosen.noteId,
      note_title: chosen.title,
      page_id: page.id,
      page_number: index + 1,
    });
    close();
  }

  /** Links the notebook being viewed as a whole, then closes. */
  function linkNotebook() {
    if (!chosen) return;
    onPickNote?.({ path: chosen.path, note_id: chosen.noteId, note_title: chosen.title });
    close();
  }

  /** Back from a notebook's pages to the list of notebooks. */
  async function back() {
    release();
    await tick();
    search?.focus();
  }

  /** Escape in a notebook goes back to the notebooks; only then does it close the picker. */
  function contentKey(e: KeyboardEvent) {
    if (e.key !== "Escape" || !chosen) return;
    e.stopPropagation();
    void back();
  }

  function close() {
    if (overlayManager.open === overlay) overlayManager.close();
  }

  // Opening starts at the jot's notebook, if it has one; closing lets go and
  // hands focus back to whatever opened the picker.
  $effect(() => {
    const shown = visible;
    untrack(() => {
      if (!shown) {
        release();
        const returnTo = opener;
        opener = null;
        if (returnTo?.isConnected) returnTo.focus();
        return;
      }
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      query = "";
      if (current?.path) void choose({ path: current.path, title: current.note_title });
      else queueMicrotask(() => search?.focus());
    });
  });

  /** A section name above the first page of each run. */
  function sectionStart(pages: Page[], i: number) {
    const s = pages[i].section;
    return s && pages[i - 1]?.section?.id !== s.id ? s.name : undefined;
  }
</script>

<Overlay title={chosen ? chosen.title : (heading ?? t("shell.jot-page-picker.heading"))} closeCb={close} {visible}>
  {#if chosen}
    {@const c = chosen}
    <!-- Escape here goes back to the notebooks (contentKey), so it must not reach the window. -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="contents" onkeydown={contentKey}>
      <div class="flex flex-row flex-wrap items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          class="flex flex-row items-center gap-1.5 h-10 px-3 rounded-xl text-content-2 hover:text-content-1 hover:bg-overlay/30 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          onclick={back}
        >
          <IconArrowLeft size={18} /> {t("shell.jot-page-picker.all-notebooks")}
        </button>
        {#if onPickNote}
          <button
            type="button"
            class="flex flex-row items-center gap-1.5 h-10 px-3 rounded-xl text-content-2 hover:text-content-1 hover:bg-overlay/30 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            title={t("shell.jot-page-picker.link-notebook-title")}
            onclick={linkNotebook}
          >
            <IconLink size={18} /> {t("shell.jot-page-picker.link-notebook")}
          </button>
        {/if}
      </div>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div bind:this={pageGrid} class="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3" onkeydown={gridArrowKey}>
        {#each c.pages as page, i (page.id)}
          {@const section = sectionStart(c.pages, i)}
          {@const linked = current?.page_id === page.id}
          {#if section}
            <p class="col-span-full pt-2 text-xs font-semibold uppercase tracking-wide text-content-3">{section}</p>
          {/if}
          <button
            type="button"
            data-cell
            aria-current={linked ? "true" : undefined}
            class={[
              "flex flex-col gap-1.5 p-1.5 rounded-xl text-left transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              linked ? "bg-primary/15 ring-2 ring-primary" : "hover:bg-overlay/30",
            ]}
            onclick={() => pick(page, i)}
            aria-label={page.name
              ? t("shell.jot-page-picker.page-named-aria", { page: i + 1, name: page.name })
              : t("shell.jot-page-picker.page-aria", { page: i + 1 })}
          >
            <PageThumbnail {page} assets={c.assets} maxSize={200} />
            <span class="px-1 text-xs text-content-2 truncate">
              <span class="font-semibold tabular-nums">{i + 1}</span>{page.name ? ` · ${page.name}` : ""}
            </span>
          </button>
        {/each}
      </div>
    </div>
  {:else}
    <!-- Stays at the top while the notebooks scroll under it. -->
    <div class="sticky -top-4 z-10 shrink-0 -mx-4 -mt-4 px-4 pt-4 pb-1 bg-base-1">
      <label
        class="flex flex-row items-center gap-3 px-4 h-11 rounded-xl bg-base-2 border border-content-1/10 focus-within:ring-2 focus-within:ring-primary"
      >
        <IconSearch size={20} class="text-content-3 shrink-0" />
        <input
          bind:this={search}
          bind:value={query}
          class="flex-1 min-w-0 h-full bg-transparent text-base focus:outline-none"
          placeholder={t("shell.jot-page-picker.search")}
          onkeydown={(e) => {
            if (e.key === "Enter" && notebooks[0]) void choose(notebooks[0]);
            else if (e.key === "ArrowDown") {
              e.preventDefault();
              notebookGrid?.querySelector<HTMLElement>("[data-cell]")?.focus();
            }
          }}
        />
      </label>
    </div>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      bind:this={notebookGrid}
      class="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3"
      aria-busy={loading}
      onkeydown={gridArrowKey}
    >
      {#each notebooks as n (n.path)}
        <button
          type="button"
          data-cell
          class="flex flex-col gap-1.5 p-1.5 rounded-xl text-left hover:bg-overlay/30 active:scale-95 transition-all disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          disabled={loading}
          onclick={() => void choose(n)}
        >
          <div class="relative w-full aspect-[1/1.41] rounded-md overflow-hidden bg-base-3 grid place-items-center">
            {#if hasCoverLook({ color: n.cover_color, image: n.cover_image, icon: n.cover_icon })}
              <!-- Covers are 3:4, the page well is A4: the cover keeps its shape. -->
              <div class="relative w-full aspect-[3/4]">
                <NotebookCover color={n.cover_color} image={n.cover_image} icon={n.cover_icon} />
              </div>
            {:else if n.preview}
              <img src={n.preview} alt="" class="max-w-full max-h-full object-contain" draggable="false" />
            {:else}
              <IconBook class="text-content-3" />
            {/if}
          </div>
          <span class="px-1 text-sm truncate">{n.title}</span>
          {#if n.folder || n.open}
            <span class="px-1 -mt-1.5 text-xs text-content-3 truncate">
              {n.open ? t("shell.jot-page-picker.open") : ""}{n.open && n.folder ? " · " : ""}{n.folder ?? ""}
            </span>
          {/if}
        </button>
      {:else}
        <p class="col-span-full text-sm text-content-3">{t("shell.jot-page-picker.empty")}</p>
      {/each}
    </div>
  {/if}
</Overlay>
