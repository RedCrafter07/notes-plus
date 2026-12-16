<script lang="ts">
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import Switch from "#lib/components/Switch.svelte";
  import ColorPicker from "#lib/components/ColorPicker.svelte";
  import PagePickerGrid from "#lib/components/PagePickerGrid.svelte";
  import PageThumbnail from "#lib/components/PageThumbnail.svelte";
  import SegmentedControl from "#lib/components/SegmentedControl.svelte";
  import AreaImage from "#lib/editor/export/AreaImage.svelte";
  import RegionCanvas from "#lib/editor/export/RegionCanvas.svelte";
  import RegionList from "#lib/editor/export/RegionList.svelte";
  import {
    FORMAT_INFO,
    planJobs,
    runExport,
    canCopy,
    copyExport,
    exportBackground,
    exportNames,
    takeRequestedPages,
    type ExportFormat,
    type ExportMode,
  } from "#lib/editor/export/export.ts";
  import type { BackgroundMode, BackgroundOptions } from "#lib/editor/render/background.ts";
  import {
    coverContent,
    FIXED_FORMATS,
    isFree,
    move,
    nextRegion,
    nominalSize,
    regionFormats,
    reshape,
    resetScale,
    type ExportRegion,
  } from "#lib/editor/export/regions.ts";
  import { blockBounds } from "#lib/editor/blocks.ts";
  import { formatPageRanges, parsePageRanges } from "#lib/editor/import/pageRanges.ts";
  import { contentBounds, isInfinite, sheetBounds } from "#lib/editor/pageFormats.ts";
  import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import type { ContentBounds } from "#lib/util/canvasBounds.ts";
  import {
    IconArrowLeft,
    IconCheck,
    IconChevronLeft,
    IconChevronRight,
    IconClipboard,
    IconLayoutGrid,
    IconLoader2,
    IconPlus,
    IconRectangle,
    IconRectangleVertical,
    IconTrash,
  } from "@tabler/icons-svelte";

  /*
   * Export: choose *what* (pages, the lasso selection, or regions drawn on
   * the canvas), *how* (format, resolution, background) and see it on the right
   * before saving.
   */

  const tab = $derived(tabManager.tab);

  $effect(() => {
    if (!tabManager.tab) goto(resolve("/(dashboard)"));
  });

  const totalRegions = $derived(
    contentManager.pages.reduce((n, p) => n + p.regions.length, 0),
  );

  /** Pages picked before coming here (page overview, a section's menu). */
  const requested = takeRequestedPages();

  // Start in the mode that most likely matches what you came for.
  let mode = $state<ExportMode>(
    requested
      ? "pages"
      : lassoManager.selection
      ? "selection"
      : isInfinite(contentManager.page) ||
          contentManager.pages.some((p) => p.regions.length > 0)
        ? "regions"
        : "pages",
  );
  /*
   * Unified page selection: one `picked` list of page ids. Quick presets
   * (All / Current / None), the range input ("1-3, 7") and tapping thumbnails
   * or sections on the right all update the same selection.
   */
  let picked = $state<string[]>(requested ?? contentManager.pages.map((p) => p.id));
  const pages = $derived(contentManager.pages.length <= 1 ? ("all" as const) : picked);
  const allPicked = $derived(
    contentManager.pages.length > 0 && contentManager.pages.every((p) => picked.includes(p.id)),
  );
  const onlyCurrentPicked = $derived(
    picked.length === 1 && picked[0] === contentManager.page.id,
  );
  /** The quick pick that matches the selection; none for a range typed by hand. */
  const presetValue = $derived(
    allPicked ? "all" : onlyCurrentPicked ? "current" : picked.length === 0 ? "none" : null,
  );
  /** Picked pages as 1-based numbers, in page order. */
  const pickedNumbers = $derived(
    contentManager.pages.flatMap((p, i) => (picked.includes(p.id) ? [i + 1] : [])),
  );
  /** The range field's text while it is being typed (else it shows the pick). */
  let rangeDraft = $state<string>();
  const rangeValid = $derived(
    rangeDraft === undefined || rangeDraft.trim() === "" || parsePageRanges(rangeDraft, contentManager.pages.length) !== null,
  );

  function setPicked(next: string[]) {
    rangeDraft = undefined;
    picked = next;
  }

  function typeRange(text: string) {
    rangeDraft = text;
    const numbers = parsePageRanges(text, contentManager.pages.length);
    if (numbers) picked = numbers.map((n) => contentManager.pages[n - 1].id);
    else if (text.trim() === "") picked = [];
  }
  let format = $state<ExportFormat>("pdf");
  let scale = $state(2);
  // The page's own paper unless chosen otherwise; the ruling is on by default.
  let backgroundMode = $state<BackgroundMode>("paper");
  let backgroundColour = $state("#ffffff");
  let pattern = $state(true);
  const background = $derived<BackgroundOptions>({ mode: backgroundMode, colour: backgroundColour, pattern });
  // Tape is left out unless chosen: the export shows the notes as if revealed.
  let keepTape = $state(false);
  let embed = $state(false);
  // What the embedded copy leaves out: the share dialog's defaults (links to other notebooks).
  let embedOptions = $state({ timestamps: false, bookmarks: false, regions: false, links: true });
  // Off by default: the cover's picture is large. Shown only when the notebook has a cover.
  let embedCover = $state(false);
  let busy = $state(false);

  // The file name template as typed; saved when the field loses focus or a preset is picked.
  let nameDraft = $state(settingsStore.store.export_name);
  const NAME_PRESETS = $derived<{ template: string; label: string }[]>([
    { template: "{notebook}", label: t("exporting.name.preset.notebook") },
    { template: "{page}", label: t("exporting.name.preset.page") },
    { template: "{notebook} - {page}", label: t("exporting.name.preset.notebook-page") },
    { template: "{date} - {notebook}", label: t("exporting.name.preset.date-notebook") },
  ]);

  function saveNameTemplate(template: string) {
    nameDraft = template;
    updateSettings({ export_name: template.trim() });
  }

  let previewPage = $state(contentManager.currentPage);
  const page = $derived(contentManager.pages[previewPage]);
  /** Regions on the previewed page, in export order. */
  const regions = $derived(page?.regions ?? []);
  let selected = $state<string | undefined>(contentManager.page.regions[0]?.id);

  const jobs = $derived(planJobs({ mode, pages }));
  const region = $derived(regions.find((r) => r.id === selected));
  /** Regions on earlier pages, so the list numbers match the export order. */
  const regionOffset = $derived(
    contentManager.pages.slice(0, previewPage).reduce((n, p) => n + p.regions.length, 0),
  );

  // Derived, so the labels follow the language setting.
  const MODES = $derived<{ id: ExportMode; label: string }[]>([
    { id: "pages", label: t("exporting.mode.pages") },
    { id: "selection", label: t("exporting.mode.selection") },
    { id: "regions", label: t("exporting.mode.regions") },
  ]);

  const BACKGROUNDS = $derived<{ id: BackgroundMode; label: string }[]>([
    { id: "paper", label: t("exporting.background.paper") },
    { id: "white", label: t("exporting.background.white") },
    { id: "colour", label: t("exporting.background.colour") },
    { id: "transparent", label: t("exporting.background.transparent") },
  ]);

  const regionOptions = $derived(regionFormats());
  const FORMATS = (Object.keys(FORMAT_INFO) as ExportFormat[]).map((id) => ({ id, label: FORMAT_INFO[id].label }));
  const SCALES = [1, 2, 3].map((s) => ({ id: s, label: `${s}×` }));
  /** What the chosen background means in this format. */
  const backgroundHint = $derived(
    backgroundMode === "paper"
      ? t("exporting.background.hint.paper")
      : backgroundMode === "white"
        ? t("exporting.background.hint.white")
        : backgroundMode === "colour"
          ? t("exporting.background.hint.colour")
          : format === "png" || format === "svg"
            ? t("exporting.background.hint.transparent")
            : t("exporting.background.hint.no-transparency"),
  );

  /** Every region change is one undoable page edit. */
  function setRegions(next: ExportRegion[], label?: string) {
    contentManager.setRegions(previewPage, next, label);
  }

  function anchor(): ContentBounds | null {
    return page ? (sheetBounds(page) ?? contentBounds(page.layers)) : null;
  }

  function addRegion() {
    const r = nextRegion(regions, anchor(), totalRegions + 1);
    setRegions([...regions, r], t("exporting.history.add-region"));
    selected = r.id;
  }

  function cover() {
    const content = page && contentBounds(page.layers);
    if (!content) return;
    const blocks = page.layers
      .filter((l) => l.visible)
      .flatMap((l) => l.blocks)
      .map(blockBounds)
      .filter((b): b is ContentBounds => b !== null);
    const fmt = region ?? { format: "a4", orientation: "portrait" as const };
    const tiles = coverContent(content, blocks, fmt.format, fmt.orientation, totalRegions + 1);
    setRegions([...regions, ...tiles], t("exporting.history.cover"));
    selected = tiles[0]?.id ?? selected;
  }

  function patchRegion(fn: (r: ExportRegion) => ExportRegion, label?: string) {
    if (!region) return;
    const id = region.id;
    setRegions(regions.map((r) => (r.id === id ? fn(r) : r)), label);
  }

  function removeRegion(id: string) {
    const i = regions.findIndex((r) => r.id === id);
    const next = regions.filter((r) => r.id !== id);
    setRegions(next, t("exporting.history.remove-region"));
    if (selected === id) selected = next[Math.min(i, next.length - 1)]?.id;
  }

  async function doExport() {
    busy = true;
    try {
      await runExport({
        mode,
        pages,
        format,
        scale,
        background,
        keepTape,
        embed: format !== "jpg" && embed,
        embedOptions: { ...embedOptions },
        embedCover,
        nameTemplate: nameDraft,
      });
    } finally {
      busy = false;
    }
  }

  let copying = $state(false);
  const copyable = $derived(canCopy({ mode, pages, format }));
  async function doCopy() {
    copying = true;
    try {
      await copyExport({ mode, pages, format, scale, background, keepTape });
    } finally {
      copying = false;
    }
  }

  const count = $derived(jobs.length);
  /** The names the files of this export would get (without extensions). */
  const previewNames = $derived(exportNames(nameDraft, jobs, format));
  const summary = $derived(
    count === 0
      ? t("exporting.page.nothing")
      : mode === "selection"
        ? t("exporting.page.summary.selection", { n: count, format: FORMAT_INFO[format].label })
        : t(mode === "regions" ? "exporting.page.summary.region" : "exporting.page.summary.page", {
            n: count,
            format: FORMAT_INFO[format].label,
          }),
  );

  // Shared class strings (Tailwind: the active variant replaces, never stacks).
  const card = "flex flex-col gap-3 p-4 rounded-2xl bg-base-2";
  const btnBase =
    "h-11 rounded-xl border-2 hover:bg-overlay/30 active:scale-95 transition-all disabled:opacity-30 disabled:pointer-events-none";
  const idle = "border-content-1/10 text-content-2 hover:text-content-1";
  const iconBtn = `${btnBase} ${idle} w-11 grid place-items-center`;
  const iconToggle = (on: boolean) =>
    `${btnBase} w-11 grid place-items-center ${on ? "border-info text-info" : idle}`;
  const wideBtn = `${btnBase} ${idle} flex flex-row gap-2 items-center justify-center px-3 font-semibold`;
</script>

{#if tab}
  <div class="h-full flex flex-col md:flex-row gap-4 p-4 bg-base-1 overflow-y-auto md:overflow-hidden">
    <!-- Controls -->
    <aside class="md:w-[30rem] shrink-0 flex flex-col gap-4 md:min-h-0 md:overflow-y-auto">
      <div class="flex flex-row items-center gap-2">
        <button
          class={iconBtn}
          onclick={() => goto(resolve("/edit/[id]", { id: contentManager.id }))}
          aria-label={t("exporting.page.back")}
          title={t("exporting.page.back")}
        >
          <IconArrowLeft />
        </button>
        <div class="min-w-0">
          <h1 class="font-display text-2xl font-medium leading-tight">{t("exporting.page.title")}</h1>
          <p class="text-sm text-content-3 truncate">{contentManager.title}</p>
        </div>
      </div>

      <SegmentedControl options={MODES} bind:value={mode} label={t("exporting.page.what")} />

      {#if mode === "pages"}
        <section class={card}>
          {#if contentManager.pages.length > 1}
            <SegmentedControl
              kind="radio"
              label={t("exporting.pages.quick-pick")}
              class="w-full bg-base-1"
              options={[
                { id: "all", label: t("exporting.pages.all", { n: contentManager.pages.length }) },
                { id: "current", label: t("exporting.pages.current", { n: contentManager.currentPage + 1 }) },
                { id: "none", label: t("exporting.pages.none") },
              ]}
              value={presetValue}
              onchange={(id) =>
                setPicked(id === "all" ? contentManager.pages.map((p) => p.id) : id === "current" ? [contentManager.page.id] : [])}
            />
            <input
              class={[
                "w-full h-11 px-3 rounded-xl bg-base-3 focus:outline-none focus:ring-2",
                rangeValid ? "focus:ring-info" : "ring-2 ring-destructive",
              ]}
              placeholder={t("exporting.pages.range.placeholder")}
              aria-label={t("exporting.pages.range.label")}
              aria-invalid={!rangeValid}
              value={rangeDraft ?? formatPageRanges(pickedNumbers)}
              oninput={(e) => typeRange(e.currentTarget.value)}
              onblur={() => {
                if (rangeValid) rangeDraft = undefined;
              }}
            />
            <p class="text-sm text-content-3">{t("exporting.pages.tap-hint")}</p>
          {/if}
          <p class="text-sm text-content-3">{t("exporting.pages.size-hint")}</p>
        </section>
      {:else if mode === "selection"}
        <section class={card}>
          {#if lassoManager.selection}
            <p>
              <span class="font-semibold">{lassoManager.selectedIds.size}</span>
              {t("exporting.selection.count", {
                n: lassoManager.selectedIds.size,
                page: contentManager.currentPage + 1,
              })}
            </p>
          {:else}
            <p class="text-content-2">{t("exporting.selection.empty")}</p>
          {/if}
        </section>
      {:else}
        <section class={card}>
          <div class="flex flex-row items-center justify-between">
            <h2 class="font-semibold text-content-2">{t("exporting.regions.heading")}</h2>
            <span class="text-sm text-content-3">
              {totalRegions > regions.length
                ? t("exporting.regions.of-note", { total: totalRegions })
                : t("exporting.regions.each-page")}
            </span>
          </div>

          {#if regions.length > 0}
            <RegionList
              {regions}
              bind:selected
              offset={regionOffset}
              onreorder={(from, to) => setRegions(move(regions, from, to), t("exporting.history.reorder"))}
              onremove={removeRegion}
            />
          {:else}
            <p class="text-sm text-content-3">{t("exporting.regions.empty")}</p>
          {/if}

          <div class="grid grid-cols-2 gap-2">
            <button class={wideBtn} onclick={addRegion}>
              <IconPlus size={20} /> {t("exporting.regions.add")}
            </button>
            <button class={wideBtn} onclick={cover}>
              <IconLayoutGrid size={20} /> {t("exporting.regions.cover")}
            </button>
          </div>
        </section>

        {#if region}
          <section class={card}>
            <input
              class="h-11 px-3 rounded-xl bg-base-3 font-semibold focus:outline-none focus:ring-2 focus:ring-info"
              value={region.name}
              aria-label={t("exporting.regions.name-label")}
              onchange={(e) => {
                const name = e.currentTarget.value.trim();
                if (name) patchRegion((r) => ({ ...r, name }), t("exporting.history.rename-region"));
              }}
            />
            <div class="flex flex-row gap-2">
              <select
                class="flex-1 min-w-0 h-11 pl-3 pr-9 rounded-xl appearance-none bg-base-3 text-content-1 border-2 border-content-1/10 focus:outline-none focus:border-info bg-no-repeat bg-[length:1.1rem] bg-[right_0.6rem_center]"
                style="background-image: url(&quot;data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23a6adc8' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E&quot;);"
                aria-label={t("exporting.regions.format-label")}
                value={region.format}
                onchange={(e) => {
                  const id = e.currentTarget.value;
                  const f = FIXED_FORMATS.find((f) => f.id === id);
                  patchRegion((r) => reshape(r, id, f?.prefers ?? r.orientation), t("exporting.history.region-format"));
                }}
              >
                {#each regionOptions as f (f.id)}
                  <option class="bg-base-2 text-content-1" value={f.id}>{f.label} — {f.hint}</option>
                {/each}
              </select>
              {#each [["portrait", IconRectangleVertical], ["landscape", IconRectangle]] as const as [o, Icon] (o)}
                <button
                  class={iconToggle(region.orientation === o)}
                  disabled={region.format === "square" || isFree(region)}
                  onclick={() => patchRegion((r) => reshape(r, r.format, o), t("exporting.history.region-orientation"))}
                  aria-label={t(o === "portrait" ? "exporting.regions.portrait" : "exporting.regions.landscape")}
                  aria-pressed={region.orientation === o}
                  title={t(o === "portrait" ? "exporting.regions.portrait" : "exporting.regions.landscape")}
                >
                  <Icon />
                </button>
              {/each}
            </div>
            {#if isFree(region)}
              <p class="text-sm text-content-3">{t("exporting.regions.free-note")}</p>
            {:else}
              <div class="flex flex-row items-center gap-2">
                <span class="flex-1 text-sm text-content-3">
                  {t("exporting.regions.scale", {
                    percent: Math.round((nominalSize(region).width / region.width) * 100),
                  })}
                </span>
                <button
                  class="h-9 px-3 rounded-lg text-sm text-content-2 hover:bg-overlay/30 transition-all"
                  onclick={() => patchRegion(resetScale, t("exporting.history.reset-region"))}
                >
                  {t("exporting.regions.reset")}
                </button>
              </div>
            {/if}
          </section>
        {/if}
      {/if}

      <section class={card}>
        <span class="font-semibold text-content-2">{t("exporting.background.heading")}</span>
        <SegmentedControl
          kind="radio"
          label={t("exporting.background.heading")}
          columns={2}
          class="w-full bg-base-1"
          options={BACKGROUNDS}
          bind:value={backgroundMode}
        />
        <p class="text-sm text-content-3">{backgroundHint}</p>
        {#if backgroundMode === "colour"}
          <ColorPicker compact bind:value={backgroundColour} />
        {/if}
        <Switch
          id="export-pattern"
          label={t("exporting.background.pattern")}
          description={t("exporting.background.pattern.description")}
          checked={pattern && backgroundMode !== "transparent"}
          disabled={backgroundMode === "transparent"}
          onChange={(v) => {
            pattern = v;
          }}
        />
        <Switch
          id="export-tape"
          label={t("exporting.background.tape")}
          description={t("exporting.background.tape.description")}
          checked={keepTape}
          onChange={(v) => {
            keepTape = v;
          }}
        />
      </section>

      <section class={card}>
        <Switch
          id="export-embed"
          label={t("exporting.embed.label")}
          description={format === "jpg"
            ? t("exporting.embed.jpg")
            : t("exporting.embed.description")}
          checked={format !== "jpg" && embed}
          disabled={format === "jpg"}
          onChange={(v) => {
            embed = v;
          }}
        />
        {#if format !== "jpg" && embed}
          <div class="flex flex-col gap-3">
            <p class="text-sm text-content-3">{t("exporting.embed.folder-note")}</p>
            <Switch
              id="export-embed-dates"
              label={t("exporting.embed.dates")}
              description={t("exporting.embed.dates.description")}
              checked={embedOptions.timestamps}
              onChange={(v) => {
                embedOptions.timestamps = v;
              }}
            />
            <Switch
              id="export-embed-bookmarks"
              label={t("exporting.embed.bookmarks")}
              checked={embedOptions.bookmarks}
              onChange={(v) => {
                embedOptions.bookmarks = v;
              }}
            />
            <Switch
              id="export-embed-regions"
              label={t("exporting.embed.regions")}
              checked={embedOptions.regions}
              onChange={(v) => {
                embedOptions.regions = v;
              }}
            />
            <Switch
              id="export-embed-links"
              label={t("exporting.embed.links")}
              description={t("exporting.embed.links.description")}
              checked={embedOptions.links}
              onChange={(v) => {
                embedOptions.links = v;
              }}
            />
            {#if tab?.note.meta.cover}
              <Switch
                id="export-embed-cover"
                label={t("exporting.embed.cover")}
                description={t("exporting.embed.cover.description")}
                checked={embedCover}
                onChange={(v) => {
                  embedCover = v;
                }}
              />
            {/if}
          </div>
        {/if}
        {#if format === "png" || format === "jpg"}
          <div class="flex flex-row items-center gap-3">
            <span class="flex-1 font-semibold text-content-2">{t("exporting.resolution")}</span>
            <SegmentedControl kind="radio" label={t("exporting.resolution")} class="w-44 bg-base-1" options={SCALES} bind:value={scale} />
          </div>
        {/if}
      </section>

      <section class={card}>
        <span class="font-semibold text-content-2">{t("exporting.name.heading")}</span>
        <div class="flex flex-row flex-wrap gap-1">
          {#each NAME_PRESETS as preset (preset.template)}
            <button
              class={[
                "h-8 px-2.5 rounded-lg text-sm font-semibold whitespace-nowrap transition-all active:scale-95",
                nameDraft === preset.template ? "bg-primary/15 text-primary" : "text-content-2 hover:bg-overlay/30",
              ]}
              aria-pressed={nameDraft === preset.template}
              onclick={() => saveNameTemplate(preset.template)}
            >
              {preset.label}
            </button>
          {/each}
        </div>
        <input
          class="w-full h-11 px-3 rounded-xl bg-base-3 focus:outline-none focus:ring-2 focus:ring-info"
          placeholder={t("exporting.name.placeholder")}
          aria-label={t("exporting.name.label")}
          bind:value={nameDraft}
          onchange={() => saveNameTemplate(nameDraft)}
        />
        <p class="text-sm text-content-3">{t("exporting.name.hint")}</p>
        {#if count > 0}
          <p class="text-sm text-content-2 truncate">
            {t("exporting.name.preview", { name: `${previewNames[0]}.${format}`, n: previewNames.length, more: previewNames.length - 1 })}
          </p>
        {/if}
      </section>

      <div class="mt-auto flex flex-col gap-3 md:sticky md:bottom-0 bg-base-1 pt-2">
        <SegmentedControl kind="radio" label={t("exporting.page.file-format")} options={FORMATS} bind:value={format} />
        <div class="flex flex-row gap-2">
          <button
            class="flex-1 min-w-0 h-14 px-2 rounded-2xl border-2 border-success text-success hover:bg-success hover:text-success-content font-bold tracking-wide flex flex-row gap-2 items-center justify-center transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none"
            disabled={count === 0 || busy}
            onclick={doExport}
          >
            {#if busy}
              <IconLoader2 class="animate-spin" /> {t("exporting.page.exporting")}
            {:else}
              <IconCheck /> <span class="truncate">{summary}</span>
            {/if}
          </button>
          <!-- One image can go to the clipboard instead of a file. -->
          <button
            class="h-14 px-4 shrink-0 rounded-2xl border-2 border-content-1/10 text-content-2 hover:bg-overlay/30 hover:text-content-1 font-semibold flex flex-row gap-2 items-center justify-center transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none"
            disabled={!copyable || copying}
            onclick={doCopy}
            title={copyable
              ? format === "svg"
                ? t("exporting.page.copy.svg")
                : t("exporting.page.copy.image")
              : format === "pdf"
                ? t("exporting.page.copy.pdf")
                : t("exporting.page.copy.single")}
          >
            {#if copying}<IconLoader2 class="animate-spin" />{:else}<IconClipboard />{/if}
            {t("exporting.page.copy")}
          </button>
        </div>
      </div>
    </aside>

    <!-- Preview -->
    <main class="flex-1 shrink-0 md:shrink min-h-[24rem] md:min-h-0 min-w-0 rounded-2xl bg-base-3 relative overflow-hidden">
      {#if mode === "regions"}
        <div class="absolute inset-0 p-10 pt-14">
          <RegionCanvas pageIndex={previewPage} bind:selected />
        </div>
        {#if contentManager.pages.length > 1}
          <div class="absolute top-3 left-1/2 -translate-x-1/2 flex flex-row items-center gap-1 p-1 rounded-xl bg-base-1 shadow">
            <button class="w-9 h-9 grid place-items-center rounded-lg hover:bg-overlay/30 disabled:opacity-30" disabled={previewPage === 0} onclick={() => (previewPage -= 1)} title={t("exporting.page.preview.previous")} aria-label={t("exporting.page.preview.previous")}>
              <IconChevronLeft size={18} />
            </button>
            <span class="text-sm font-semibold tabular-nums px-2">{t("exporting.page.preview.of", { page: previewPage + 1, total: contentManager.pages.length })}</span>
            <button class="w-9 h-9 grid place-items-center rounded-lg hover:bg-overlay/30 disabled:opacity-30" disabled={previewPage >= contentManager.pages.length - 1} onclick={() => (previewPage += 1)} title={t("exporting.page.preview.next")} aria-label={t("exporting.page.preview.next")}>
              <IconChevronRight size={18} />
            </button>
          </div>
        {/if}
      {:else if mode === "selection"}
        {@const job = jobs[0]}
        {#if job}
          <div class="absolute inset-0 p-10 grid place-items-center">
            <div
              class="max-w-full max-h-full shadow-lg"
              style="aspect-ratio: {job.area.width} / {job.area.height}; width: min(100%, {job.area.width * 2}px);"
            >
              <AreaImage
                page={job.page}
                area={job.area}
                only={job.only}
                background={exportBackground({ background, format }, job.page)}
                {keepTape}
                pixelWidth={Math.min(1600, job.area.width * 2)}
              />
            </div>
          </div>
        {/if}
      {:else if contentManager.pages.length > 1}
        <!-- Every page, grouped by section, tap to toggle. -->
        <div class="absolute inset-0 overflow-y-auto p-6">
          <PagePickerGrid
            pages={contentManager.pages}
            selected={picked}
            onChange={setPicked}
          />
        </div>
      {:else}
        <div class="absolute inset-0 overflow-y-auto p-6">
          <div class="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-4">
            {#each jobs as job, i (i)}
              <figure class="flex flex-col gap-2">
                <div class="shadow-lg"><PageThumbnail page={job.page} /></div>
                <figcaption class="text-sm text-content-3 truncate">{i + 1} · {job.name}</figcaption>
              </figure>
            {/each}
          </div>
        </div>
      {/if}
    </main>
  </div>
{/if}
