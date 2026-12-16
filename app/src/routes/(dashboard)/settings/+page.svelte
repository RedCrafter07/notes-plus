<script lang="ts">
  import {
    IconAppWindow,
    IconDeviceFloppy,
    IconFileText,
    IconInfoCircle,
    IconLanguage,
    IconPointer,
    IconPresentation,
    IconSearch,
    IconUsers,
    IconX,
  } from "@tabler/icons-svelte";
  import { replaceState } from "$app/navigation";
  import { page } from "$app/state";
  import { onMount, tick } from "svelte";
  import SegmentedControl from "#lib/components/SegmentedControl.svelte";
  import type { SegmentOption } from "#lib/components/segmented.ts";
  import Switch from "#lib/components/Switch.svelte";
  import AboutSettings from "#lib/components/settings/AboutSettings.svelte";
  import NotebooksFolderDialog, {
    NOTEBOOKS_FOLDER_OVERLAY,
    type FolderChangeRequest,
  } from "#lib/components/settings/NotebooksFolderDialog.svelte";
  import NotebooksFolderList from "#lib/components/settings/NotebooksFolderList.svelte";
  import AppearanceSettings from "#lib/components/settings/AppearanceSettings.svelte";
  import PenSettings from "#lib/components/settings/PenSettings.svelte";
  import PluginsSettings from "#lib/components/settings/PluginsSettings.svelte";
  import {
    SETTINGS_JUMP_EVENT,
    VISIBLE_SETTINGS_CATEGORIES,
    type SettingsCategoryId,
  } from "#lib/library/settingsCategories.ts";
  import { matchesSetting, pickActiveCategory, type SectionMetric } from "#lib/library/settingsSearch.ts";
  import { capabilities, commands, shell } from "#lib/platform/index.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { searchTerms } from "#lib/i18n/searchTerms.ts";
  import { loadNotebooks } from "#lib/state/fsStore.svelte.ts";
import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { popupManager } from "#lib/state/popupManager.svelte.ts";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import { titleBar } from "#lib/state/titleBar.svelte.ts";
  import type {
    Language,
    NotebooksChange,
    NotebooksFolderEntry,
    NotebooksFolderSummary,
    NotebooksLocation,
    NotebooksTransfer,
    PageRailMode,
  } from "#lib/tauri/bindings.ts";

  // Labels are read at render, so they follow the language.
  const RETENTION_OPTIONS = $derived<{ days: number; label: string }[]>([
    { days: 7, label: t("settings.saving.retention.days", { n: 7 }) },
    { days: 30, label: t("settings.saving.retention.days", { n: 30 }) },
    { days: 90, label: t("settings.saving.retention.days", { n: 90 }) },
    { days: 365, label: t("settings.saving.retention.year") },
    { days: 0, label: t("settings.saving.retention.forever") },
  ]);

  let query = $state("");
  let activeId = $state<SettingsCategoryId>("general");
  let container = $state<HTMLDivElement>();
  let ignoreScrollUntil = 0;
  let syncedHash = "";
  let syncActive: (() => void) | null = null;

  let appearanceHasMatch = $state(true);
  let penHasMatch = $state(true);
  let pluginsHasMatch = $state(true);
  let aboutHasMatch = $state(true);

  // General. The labels are read through `t`, so the row follows the language it sets.
  const languageOptions = $derived<SegmentOption<Language>[]>([
    { id: "system", label: t("settings.language.system") },
    { id: "en", label: t("settings.language.en") },
    { id: "de", label: t("settings.language.de") },
  ]);
  // Search matches the English and the current-language text (`searchTerms`).
  const showLanguage = $derived(
    matchesSetting(
      query,
      ...searchTerms("settings.category.general", "settings.language.label"),
      ...languageOptions.map((o) => o.label),
    ),
  );
  const generalHasMatch = $derived(showLanguage);

  // Editing
  const showTransformAnywhere = $derived(
    matchesSetting(
      query,
      ...searchTerms(
        "settings.category.editing",
        "settings.editing.transform-anywhere.label",
        "settings.editing.transform-anywhere.description",
      ),
    ),
  );
  const showShapeSnap = $derived(
    matchesSetting(
      query,
      ...searchTerms("settings.category.editing", "settings.editing.shape-snap.label", "settings.editing.shape-snap.description"),
    ),
  );
  const showRulerGrid = $derived(
    matchesSetting(
      query,
      ...searchTerms("settings.category.editing", "settings.editing.ruler-grid.label", "settings.editing.ruler-grid.description"),
    ),
  );
  const showAttachmentsLayer = $derived(
    matchesSetting(
      query,
      ...searchTerms(
        "settings.category.editing",
        "settings.editing.attachments-layer.label",
        "settings.editing.attachments-layer.description",
      ),
    ),
  );
  const editingHasMatch = $derived(
    showTransformAnywhere || showShapeSnap || showRulerGrid || showAttachmentsLayer,
  );

  // Pages
  const showLastPage = $derived(
    matchesSetting(
      query,
      ...searchTerms(
        "settings.category.pages",
        "settings.pages.last-page.label",
        "settings.pages.last-page.description",
      ),
    ),
  );
  const showPageDates = $derived(
    matchesSetting(
      query,
      ...searchTerms("settings.category.pages", "settings.pages.dates.label", "settings.pages.dates.description"),
    ),
  );
  const showDarkPages = $derived(
    matchesSetting(
      query,
      ...searchTerms("settings.category.pages", "settings.pages.dark.label", "settings.pages.dark.description"),
    ),
  );
  const PAGE_RAIL_OPTIONS = $derived<{ id: PageRailMode; label: string; hint: string }[]>([
    { id: "off", label: t("settings.pages.rail.off"), hint: t("settings.pages.rail.off.hint") },
    { id: "left_hand", label: t("settings.pages.rail.left"), hint: t("settings.pages.rail.left.hint") },
    { id: "right_hand", label: t("settings.pages.rail.right"), hint: t("settings.pages.rail.right.hint") },
  ]);
  const showPageRail = $derived(
    matchesSetting(
      query,
      ...searchTerms("settings.category.pages", "settings.pages.rail.label", "settings.pages.rail.description"),
      "Off by default.",
      ...PAGE_RAIL_OPTIONS.flatMap((o) => [o.label, o.hint]),
    ),
  );
  const pagesHasMatch = $derived(showLastPage || showPageDates || showDarkPages || showPageRail);

  // Saving
  const showAutosave = $derived(
    matchesSetting(
      query,
      ...searchTerms("settings.category.saving", "settings.saving.autosave.label", "settings.saving.autosave.description"),
      "autosave",
    ),
  );
  const showPromptExternal = $derived(
    matchesSetting(
      query,
      ...searchTerms(
        "settings.category.saving",
        "settings.saving.prompt-external.label",
        "settings.saving.prompt-external.description",
      ),
    ),
  );
  const showVersionHistory = $derived(
    capabilities.versionHistory &&
      matchesSetting(
        query,
        ...searchTerms(
          "settings.category.saving",
          "settings.saving.versions.label",
          "settings.saving.versions.description",
          "settings.saving.retention.label",
        ),
        "retention days forever",
      ),
  );
  let notebooksLocation = $state<NotebooksLocation | null>(null);
  let changingFolder = $state(false);
  /** A folder change waiting for the user to choose what happens to the notebooks. */
  let folderChange = $state<FolderChangeRequest | null>(null);
  /** The transfer being carried out, while the change runs. */
  let folderTransfer = $state<NotebooksTransfer | null>(null);
  /** The known folders: the default one first, then the custom ones. */
  let notebooksFolders = $state<NotebooksFolderEntry[]>([]);

  async function refreshLocation() {
    notebooksLocation = await commands.getNotebooksLocation();
    notebooksFolders = await commands.getNotebooksFolders();
  }

  /** Up to three names, then how many more there are. */
  function listNames(names: string[]): string {
    const shown = names.slice(0, 3).join(", ");
    return names.length > 3 ? t("settings.saving.folder.names-more", { names: shown, n: names.length - 3 }) : shown;
  }

  /**
   * A folder the user picked, or the default one. A folder change needs a
   * choice only when the current folder holds notebooks; otherwise it switches.
   */
  async function reviewFolderChange(target: string | null, summary: NotebooksFolderSummary) {
    if (summary.relation === "Same") return;
    if (summary.relation !== "Separate") {
      popupManager.add({ type: "destructive", message: t("settings.saving.folder.nested") });
      return;
    }
    if (summary.current_count === 0) {
      await applyFolderChange(target, "Keep");
      return;
    }
    folderChange = { target, summary };
    overlayManager.setOpen(NOTEBOOKS_FOLDER_OVERLAY);
  }

  async function applyFolderChange(target: string | null, transfer: NotebooksTransfer) {
    changingFolder = true;
    folderTransfer = transfer;
    try {
      const res = await commands.changeNotebooksFolder(target, transfer);
      if (res.status === "error") {
        popupManager.add({
          type: "destructive",
          message: t("settings.saving.folder.change-failed", { error: res.error }),
        });
        return;
      }
      notebooksLocation = res.data.location;
      notebooksFolders = await commands.getNotebooksFolders();
      await loadNotebooks();
      reportFolderChange(target, transfer, res.data);
    } finally {
      changingFolder = false;
      folderTransfer = null;
      folderChange = null;
      if (overlayManager.open === NOTEBOOKS_FOLDER_OVERLAY) overlayManager.close();
    }
  }

  function chooseTransfer(transfer: NotebooksTransfer) {
    const request = folderChange;
    if (request) void applyFolderChange(request.target, transfer);
  }

  function cancelFolderChange() {
    folderChange = null;
    if (overlayManager.open === NOTEBOOKS_FOLDER_OVERLAY) overlayManager.close();
  }

  function reportFolderChange(target: string | null, transfer: NotebooksTransfer, change: NotebooksChange) {
    // A copy counts the notebooks it copied; a move counts the originals it removed.
    const count = transfer === "Move" ? change.removed : change.copied;
    const label = change.location.label;
    if (count > 0) {
      popupManager.add({
        type: "success",
        message: t(transfer === "Move" ? "settings.saving.folder.moved" : "settings.saving.folder.copied", {
          n: count,
          label,
        }),
      });
    } else if (target !== null) {
      popupManager.add({ type: "success", message: t("settings.saving.folder.set", { label }) });
    } else {
      popupManager.add({
        type: "success",
        message: capabilities.revealInFolder
          ? t("settings.saving.folder.reset-done")
          : t("settings.saving.folder.reset-web"),
      });
    }
    if (change.conflicts.length > 0) {
      popupManager.add({
        type: "warning",
        message: t("settings.saving.folder.conflicts", {
          n: change.conflicts.length,
          names: listNames(change.conflicts),
        }),
      });
    }
    if (change.left.length > 0) {
      popupManager.add({
        type: "destructive",
        message: t("settings.saving.folder.left", {
          n: change.left.length,
          names: listNames(change.left.map((problem) => problem.name)),
        }),
      });
    }
  }

  async function chooseFolder() {
    changingFolder = true;
    let picked: NotebooksFolderSummary | null = null;
    try {
      picked = await commands.pickNotebooksFolder();
    } finally {
      changingFolder = false;
    }
    if (picked) await reviewFolderChange(picked.path, picked);
  }

  async function grantFolderAccess() {
    changingFolder = true;
    try {
      const next = await commands.grantNotebooksAccess();
      if (!next) return;
      notebooksLocation = next;
      await loadNotebooks();
      popupManager.add({ type: "success", message: t("settings.saving.folder.connected", { label: next.label }) });
    } finally {
      changingFolder = false;
    }
  }

  /** Switches to the folder `target` (`null` for the default one), reviewed like a picked folder. */
  async function selectFolder(target: string | null) {
    changingFolder = true;
    let summary: NotebooksFolderSummary | null = null;
    try {
      const res = await commands.inspectNotebooksFolder(target);
      if (res.status === "error") {
        popupManager.add({
          type: "destructive",
          message: t("settings.saving.folder.change-failed", { error: res.error }),
        });
        return;
      }
      summary = res.data;
    } finally {
      changingFolder = false;
    }
    if (summary) await reviewFolderChange(target, summary);
  }

  /** A row of the folder list. The folder in use and missing folders cannot be chosen. */
  function chooseListedFolder(folder: NotebooksFolderEntry) {
    if (changingFolder || folder.active || !folder.exists) return;
    void selectFolder(folder.path);
  }

  /** Takes a folder off the list. Its files are left where they are. */
  async function forgetFolder(folder: NotebooksFolderEntry) {
    if (folder.path === null || folder.active) return;
    const res = await commands.forgetNotebooksFolder(folder.path);
    if (res.status === "error") {
      popupManager.add({
        type: "destructive",
        message: t("settings.saving.folder.remove-failed", { error: res.error }),
      });
      return;
    }
    notebooksFolders = await commands.getNotebooksFolders();
    popupManager.add({ type: "success", message: t("settings.saving.folder.list.removed", { name: folder.label }) });
  }

  async function openNotebooksFolder(folder: NotebooksFolderEntry) {
    try {
      await shell.revealItemInDir(folder.full_path);
    } catch (e) {
      popupManager.add({ type: "destructive", message: t("settings.saving.folder.open-failed", { error: String(e) }) });
    }
  }

  const showNotebooksFolder = $derived(
    matchesSetting(
      query,
      ...searchTerms(
        "settings.category.saving",
        "settings.saving.folder.label",
        "settings.saving.folder.description",
        "settings.saving.folder.description-web",
        "settings.saving.folder.list.aria",
        "settings.saving.folder.choose",
      ),
    ),
  );
  const savingHasMatch = $derived(
    showAutosave || showPromptExternal || showVersionHistory || showNotebooksFolder,
  );

  const visibleCategories = VISIBLE_SETTINGS_CATEGORIES;

  // Window
  const windowHasMatch = $derived(
    capabilities.nativeTitleBar &&
      matchesSetting(
        query,
        ...searchTerms(
          "settings.category.window",
          "settings.window.system-title-bar.label",
          "settings.window.system-title-bar.description",
        ),
      ),
  );

  // Presenting
  const presentingHasMatch = $derived(
    capabilities.presenter &&
      matchesSetting(
        query,
        ...searchTerms(
          "settings.category.presenting",
          "settings.presenting.fullscreen.label",
          "settings.presenting.fullscreen.description",
        ),
      ),
  );

  // Collaboration
  const collaborationHasMatch = $derived(
    capabilities.collab &&
      matchesSetting(
        query,
        ...searchTerms(
          "settings.category.collaboration",
          "settings.collab.name.label",
          "settings.collab.relay.label",
          "settings.collab.relay.hint",
        ),
        "iroh-relay",
      ),
  );

  const sectionMatches = $derived<Record<SettingsCategoryId, boolean>>({
    general: generalHasMatch,
    appearance: appearanceHasMatch,
    pen: penHasMatch,
    editing: editingHasMatch,
    pages: pagesHasMatch,
    saving: savingHasMatch,
    window: windowHasMatch,
    presenting: presentingHasMatch,
    collaboration: collaborationHasMatch,
    plugins: capabilities.plugins && pluginsHasMatch,
    about: aboutHasMatch,
  });

  const anyMatch = $derived(Object.values(sectionMatches).some(Boolean));

  function isCategoryId(s: string): s is SettingsCategoryId {
    return visibleCategories.some((c) => c.id === s);
  }

  async function jumpTo(id: SettingsCategoryId, behavior: ScrollBehavior = "smooth", syncHash = false) {
    ignoreScrollUntil = Date.now() + (behavior === "smooth" ? 600 : 100);
    if (!sectionMatches[id]) {
      query = "";
      await tick();
    }
    activeId = id;
    if (syncHash && page.url.hash !== `#${id}`) {
      syncedHash = id;
      replaceState(`#${id}`, page.state);
    }
    document.getElementById(id)?.scrollIntoView({ behavior, block: "start" });
  }

  // Keep the sidebar highlight in sync with the visible sections as the filter changes.
  let prevQuery = "";
  $effect(() => {
    const q = query;
    const changed = q !== prevQuery;
    prevQuery = q;
    if (!sectionMatches[activeId]) {
      const first = visibleCategories.find((c) => sectionMatches[c.id]);
      if (first) activeId = first.id;
      return;
    }
    if (changed) void tick().then(() => syncActive?.());
  });

  // Follow `#section` navigation from QuickOpen or the dashboard update banner.
  let initializedHash = false;
  $effect(() => {
    const hash = page.url.hash.replace(/^#/, "");
    const behavior: ScrollBehavior = initializedHash ? "smooth" : "instant";
    initializedHash = true;
    if (hash && hash === syncedHash) {
      syncedHash = "";
      return;
    }
    syncedHash = "";
    if (!hash || !isCategoryId(hash)) return;
    void tick().then(() => jumpTo(hash, behavior));
  });

  onMount(() => {
    void refreshLocation();
    const scroller = container?.closest<HTMLElement>(".overflow-y-auto");
    if (!scroller) return;

    const updateActive = () => {
      if (Date.now() < ignoreScrollUntil) return;
      const scrollerTop = scroller.getBoundingClientRect().top;
      const atBottom =
        scroller.scrollHeight > scroller.clientHeight + 16 &&
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 16;

      const metrics: SectionMetric<SettingsCategoryId>[] = [];
      for (const c of visibleCategories) {
        const el = document.getElementById(c.id);
        if (el) metrics.push({ id: c.id, offsetTop: el.getBoundingClientRect().top - scrollerTop });
      }
      const current = pickActiveCategory(metrics, { atBottom });
      if (current) activeId = current;
    };

    const onJump = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id === "string" && isCategoryId(id)) {
        void jumpTo(id, "smooth");
      }
    };

    syncActive = updateActive;
    scroller.addEventListener("scroll", updateActive, { passive: true });
    window.addEventListener(SETTINGS_JUMP_EVENT, onJump);
    if (!page.url.hash) updateActive();
    return () => {
      syncActive = null;
      scroller.removeEventListener("scroll", updateActive);
      window.removeEventListener(SETTINGS_JUMP_EVENT, onJump);
    };
  });
</script>

<div bind:this={container} class="flex flex-row gap-6 items-start">
  <nav class="flex flex-col gap-1 w-56 shrink-0 sticky top-0" aria-label={t("settings.nav.label")}>
    <h2 class="text-2xl font-semibold px-3 pb-2">{t("settings.title")}</h2>
    <div class="flex flex-row items-center gap-2 px-3 h-10 mb-2 rounded-xl bg-base-2 border border-content-1/10 focus-within:border-primary/60 transition-colors">
      <IconSearch size={18} class="text-content-3 shrink-0" />
      <input
        type="text"
        bind:value={query}
        placeholder={t("settings.search.placeholder")}
        aria-label={t("settings.search.label")}
        autocomplete="off"
        class="w-full min-w-0 bg-transparent text-sm focus:outline-none select-text"
        onkeydown={(e) => {
          if (e.key === "Escape" && query) {
            e.stopPropagation();
            query = "";
          }
        }}
      />
      {#if query}
        <button
          type="button"
          class="text-content-3 hover:text-content-1 transition-colors"
          title={t("settings.search.clear")}
          aria-label={t("settings.search.clear")}
          onclick={() => (query = "")}
        >
          <IconX size={16} />
        </button>
      {/if}
    </div>
    {#each visibleCategories as c (c.id)}
      {@const active = activeId === c.id && sectionMatches[c.id]}
      {@const dimmed = query.trim().length > 0 && !sectionMatches[c.id]}
      <a
        href="#{c.id}"
        onclick={(e) => {
          e.preventDefault();
          void jumpTo(c.id, "smooth", true);
        }}
        class={[
          "flex flex-row gap-3 items-center px-3 h-11 rounded-lg font-semibold transition-all active:scale-95",
          active ? "bg-primary text-base-1" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
          dimmed && "opacity-40",
        ]}
        aria-current={active ? "location" : undefined}
      >
        <c.icon size={20} />
        {c.label}
      </a>
    {/each}
  </nav>

  <div class="flex-1 min-w-0 flex flex-col gap-6 pb-8">
    {#if generalHasMatch}
      <section id="general" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconLanguage /> {t("settings.category.general")}
        </h3>
        <div class="flex gap-4 flex-col">
          {#if showLanguage}
            <div class="flex flex-row items-center gap-3">
              <span class="flex-1 font-semibold text-content-2">{t("settings.language.label")}</span>
              <SegmentedControl
                kind="radio"
                label={t("settings.language.label")}
                class="w-fit bg-base-1"
                options={languageOptions}
                value={settingsStore.store.language}
                onchange={(id) => updateSettings({ language: id })}
              />
            </div>
          {/if}
        </div>
      </section>
    {/if}

    <AppearanceSettings {query} bind:hasMatch={appearanceHasMatch} />

    <PenSettings {query} bind:hasMatch={penHasMatch} />

    {#if editingHasMatch}
      <section id="editing" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconPointer /> {t("settings.category.editing")}
        </h3>
        <div class="flex gap-4 flex-col">
          {#if showTransformAnywhere}
            <Switch
              id="transform-anywhere"
              label={t("settings.editing.transform-anywhere.label")}
              description={t("settings.editing.transform-anywhere.description")}
              checked={settingsStore.store.transform_anywhere}
              onChange={(v) => updateSettings({ transform_anywhere: v })}
            />
          {/if}
          {#if showShapeSnap}
            <Switch
              id="shape-snap"
              label={t("settings.editing.shape-snap.label")}
              description={t("settings.editing.shape-snap.description")}
              checked={settingsStore.store.shape_snap}
              onChange={(v) => updateSettings({ shape_snap: v })}
            />
          {/if}
          {#if showRulerGrid}
            <Switch
              id="ruler-grid"
              label={t("settings.editing.ruler-grid.label")}
              description={t("settings.editing.ruler-grid.description")}
              checked={settingsStore.store.ruler_grid}
              onChange={(v) => updateSettings({ ruler_grid: v })}
            />
          {/if}
          {#if showAttachmentsLayer}
            <Switch
              id="attachments-own-layer"
              label={t("settings.editing.attachments-layer.label")}
              description={t("settings.editing.attachments-layer.description")}
              checked={settingsStore.store.attachments_own_layer}
              onChange={(v) => updateSettings({ attachments_own_layer: v })}
            />
          {/if}
        </div>
      </section>
    {/if}

    {#if pagesHasMatch}
      <section id="pages" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconFileText /> {t("settings.category.pages")}
        </h3>
        <div class="flex gap-4 flex-col">
          {#if showLastPage}
            <Switch
              id="use-last-page-settings"
              label={t("settings.pages.last-page.label")}
              description={t("settings.pages.last-page.description")}
              checked={settingsStore.store.use_last_page_settings}
              onChange={(v) => updateSettings({ use_last_page_settings: v })}
            />
          {/if}
          {#if showPageDates}
            <Switch
              id="page-dates"
              label={t("settings.pages.dates.label")}
              description={t("settings.pages.dates.description")}
              checked={settingsStore.store.page_dates}
              onChange={(v) => updateSettings({ page_dates: v })}
            />
          {/if}
          {#if showDarkPages}
            <Switch
              id="dark-pages"
              label={t("settings.pages.dark.label")}
              description={t("settings.pages.dark.description")}
              checked={settingsStore.store.dark_pages}
              onChange={(v) => updateSettings({ dark_pages: v })}
            />
          {/if}
          {#if showPageRail}
            <div class="flex flex-col gap-2">
              <div class="flex flex-col">
                <span class="font-semibold">{t("settings.pages.rail.label")}</span>
                <span class="text-sm text-content-2">
                  {t("settings.pages.rail.description")}
                </span>
              </div>
              <div class="flex flex-row flex-wrap gap-1 p-1 rounded-xl bg-base-3 w-fit" role="radiogroup" aria-label={t("settings.pages.rail.aria")}>
                {#each PAGE_RAIL_OPTIONS as opt (opt.id)}
                  {@const active = settingsStore.store.page_rail === opt.id}
                  <button
                    type="button"
                    class={[
                      "px-4 h-10 rounded-lg font-semibold transition-all active:scale-95",
                      active ? "bg-primary text-base-1" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
                    ]}
                    role="radio"
                    aria-checked={active}
                    onclick={() => updateSettings({ page_rail: opt.id })}
                  >
                    {opt.label}
                  </button>
                {/each}
              </div>
              <span class="text-xs text-content-3">
                {PAGE_RAIL_OPTIONS.find((o) => o.id === settingsStore.store.page_rail)?.hint}
              </span>
            </div>
          {/if}
        </div>
      </section>
    {/if}

    {#if savingHasMatch}
      <section id="saving" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconDeviceFloppy /> {t("settings.category.saving")}
        </h3>
        <div class="flex gap-4 flex-col">
          {#if showAutosave}
            <Switch
              id="autosave"
              label={t("settings.saving.autosave.label")}
              description={t("settings.saving.autosave.description")}
              checked={settingsStore.store.autosave}
              onChange={(v) => updateSettings({ autosave: v })}
            />
          {/if}
          {#if showPromptExternal}
            <Switch
              id="prompt-save-external"
              label={t("settings.saving.prompt-external.label")}
              description={t("settings.saving.prompt-external.description")}
              checked={settingsStore.store.prompt_save_external}
              onChange={(v) => updateSettings({ prompt_save_external: v })}
            />
          {/if}
          {#if showVersionHistory}
            <Switch
              id="version-history"
              label={t("settings.saving.versions.label")}
              description={t("settings.saving.versions.description")}
              checked={settingsStore.store.version_history}
              onChange={(v) => updateSettings({ version_history: v })}
            />
            <div
              class={[
                "flex flex-col gap-2 pl-1 transition-opacity",
                !settingsStore.store.version_history && "opacity-45 pointer-events-none",
              ]}
            >
              <span class="text-sm font-semibold text-content-2">{t("settings.saving.retention.label")}</span>
              <div class="flex flex-row flex-wrap gap-2" role="radiogroup" aria-label={t("settings.saving.retention.label")}>
                {#each RETENTION_OPTIONS as opt (opt.days)}
                  {@const active = settingsStore.store.version_history_days === opt.days}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={active}
                    class={[
                      "h-9 px-3 rounded-xl text-sm font-semibold active:scale-95 transition-all cursor-pointer",
                      active
                        ? "bg-primary text-base-1"
                        : "bg-base-1 text-content-2 hover:bg-overlay/30 hover:text-content-1",
                    ]}
                    onclick={() => updateSettings({ version_history_days: opt.days })}
                  >
                    {opt.label}
                  </button>
                {/each}
              </div>
              <p class="text-xs text-content-3">
                {t("settings.saving.retention.hint")}
              </p>
            </div>
          {/if}
          {#if showNotebooksFolder && notebooksLocation}
            <div class="flex flex-col gap-2 pt-2 border-t border-content-1/10">
              <div class="flex flex-col gap-0.5">
                <span class="font-semibold">{t("settings.saving.folder.label")}</span>
                <p class="text-sm text-content-2">
                  {capabilities.revealInFolder
                    ? t("settings.saving.folder.description")
                    : t("settings.saving.folder.description-web")}
                </p>
              </div>
              {#if notebooksFolders.length > 0}
                <NotebooksFolderList
                  folders={notebooksFolders}
                  busy={changingFolder}
                  canOpen={capabilities.revealInFolder}
                  onchoose={chooseListedFolder}
                  onopen={openNotebooksFolder}
                  onremove={forgetFolder}
                />
              {:else}
                <div
                  class="px-3 py-2 rounded-xl bg-base-1 text-sm font-mono text-content-1 truncate select-text"
                  title={notebooksLocation.label}
                >
                  {notebooksLocation.label || t("settings.saving.folder.default")}
                </div>
              {/if}
              {#if notebooksLocation.needs_permission}
                <p class="flex flex-row gap-2 items-center text-sm text-content-2 rounded-lg bg-primary/10 border border-primary/30 px-3 py-2">
                  <IconInfoCircle size={18} class="shrink-0 text-primary" />
                  {t("settings.saving.folder.needs-permission")}
                </p>
              {:else if !notebooksLocation.supported}
                <p class="text-xs text-content-3">
                  {typeof window !== "undefined" && !window.isSecureContext
                    ? t("settings.saving.folder.insecure")
                    : t("settings.saving.folder.unsupported")}
                </p>
              {/if}
              <div class="flex flex-row flex-wrap gap-2">
                {#if notebooksLocation.needs_permission}
                  <button
                    type="button"
                    disabled={changingFolder}
                    class="h-10 px-4 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    onclick={grantFolderAccess}
                  >
                    {t("settings.saving.folder.grant")}
                  </button>
                {/if}
                {#if notebooksLocation.supported}
                  <button
                    type="button"
                    disabled={changingFolder}
                    class={[
                      "h-10 px-4 rounded-xl font-semibold active:scale-95 transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer",
                      notebooksLocation.needs_permission
                        ? "bg-base-3 text-content-1 hover:bg-overlay/30"
                        : "bg-primary text-base-1",
                    ]}
                    onclick={chooseFolder}
                  >
                    {t("settings.saving.folder.choose")}
                  </button>
                {/if}
                {#if notebooksLocation.is_custom}
                  <button
                    type="button"
                    disabled={changingFolder}
                    class="h-10 px-3 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 font-semibold active:scale-95 transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    onclick={() => selectFolder(null)}
                  >
                    {t("settings.saving.folder.reset")}
                  </button>
                {/if}
              </div>
            </div>
          {/if}
        </div>
      </section>
    {/if}

    {#if windowHasMatch}
      <section id="window" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconAppWindow /> {t("settings.category.window")}
        </h3>
        <div class="flex gap-4 flex-col">
          <Switch
            id="system-title-bar"
            label={t("settings.window.system-title-bar.label")}
            description={t("settings.window.system-title-bar.description")}
            checked={settingsStore.store.system_title_bar}
            onChange={(v) => updateSettings({ system_title_bar: v })}
          />
          {#if titleBar.needsRestart}
            <p class="flex flex-row gap-2 items-center text-sm text-content-2 rounded-lg bg-primary/10 border border-primary/30 px-3 py-2">
              <IconInfoCircle size={18} class="shrink-0 text-primary" />
              {t("settings.window.restart")}
            </p>
          {/if}
        </div>
      </section>
    {/if}

    {#if presentingHasMatch}
      <section id="presenting" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconPresentation /> {t("settings.category.presenting")}
        </h3>
        <div class="flex gap-4 flex-col">
          <Switch
            id="present-fullscreen"
            label={t("settings.presenting.fullscreen.label")}
            description={t("settings.presenting.fullscreen.description")}
            checked={settingsStore.store.present_fullscreen}
            onChange={(v) => updateSettings({ present_fullscreen: v })}
          />
        </div>
      </section>
    {/if}

    {#if collaborationHasMatch}
      <section id="collaboration" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconUsers /> {t("settings.category.collaboration")}
        </h3>
        <div class="flex gap-4 flex-col">
          <label class="flex flex-col gap-1.5">
            <span class="text-sm font-semibold text-content-2">{t("settings.collab.name.label")}</span>
            <input
              type="text"
              value={settingsStore.store.collab_name}
              placeholder={t("settings.collab.name.placeholder")}
              onchange={(e) => updateSettings({ collab_name: e.currentTarget.value.trim() })}
              class="h-11 px-3 rounded-xl bg-base-1 border-2 border-transparent focus:border-primary focus:outline-none text-sm"
            />
          </label>
          <label class="flex flex-col gap-1.5">
            <span class="text-sm font-semibold text-content-2">{t("settings.collab.relay.label")}</span>
            <input
              type="url"
              value={settingsStore.store.collab_relay_url ?? ""}
              placeholder={t("settings.collab.relay.placeholder")}
              onchange={(e) => {
                const v = e.currentTarget.value.trim();
                if (!v) {
                  updateSettings({ collab_relay_url: null });
                  return;
                }
                try {
                  const u = new URL(v);
                  if (u.protocol !== "http:" && u.protocol !== "https:") {
                    throw new Error("Relay URL must start with http:// or https://");
                  }
                  updateSettings({ collab_relay_url: u.toString() });
                } catch {
                  popupManager.add({
                    type: "warning",
                    message: t("settings.collab.relay.invalid"),
                  });
                  e.currentTarget.value = settingsStore.store.collab_relay_url ?? "";
                }
              }}
              class="h-11 px-3 rounded-xl bg-base-1 border-2 border-transparent focus:border-primary focus:outline-none text-sm font-mono"
            />
            <span class="text-xs text-content-3">
              {t("settings.collab.relay.hint")}
            </span>
          </label>
        </div>
      </section>
    {/if}

    {#if capabilities.plugins}
      <PluginsSettings {query} bind:hasMatch={pluginsHasMatch} />
    {/if}
    <AboutSettings {query} bind:hasMatch={aboutHasMatch} />

    {#if !anyMatch}
      <div class="flex flex-col items-start gap-3 p-6 rounded-xl bg-base-2 text-content-2">
        <p>{t("settings.search.none", { query: query.trim() })}</p>
        <button
          type="button"
          class="h-10 px-4 rounded-xl bg-base-3 text-content-1 hover:bg-overlay/30 font-semibold active:scale-95 transition-all"
          onclick={() => (query = "")}
        >
          {t("settings.search.clear")}
        </button>
      </div>
    {/if}
    <NotebooksFolderDialog
      request={folderChange}
      busy={folderTransfer}
      onchoose={chooseTransfer}
      oncancel={cancelFolderChange}
    />
  </div>
</div>
