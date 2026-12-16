<script lang="ts">
  import BackgroundPatterns from "#lib/editor/BackgroundPatterns.svelte";
  import {
    detectFormat,
    formatHint,
    formatLabel,
    formatSize,
    isEndless,
    isFreeInfinite,
    isInfinite,
    PAGE_FORMATS,
    type Orientation,
    type PageFormat,
  } from "#lib/editor/pageFormats.ts";
  import { contentManager, type PageProps } from "#lib/state/contentManager.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import type { BackgroundPattern } from "#lib/tauri/bindings.ts";
  import {
    IconCopy,
    IconCrop,
    IconInfinity,
    IconRectangle,
    IconRectangleVertical,
    IconRotate,
    IconStack2,
    IconTrash,
  } from "@tabler/icons-svelte";
  import { cropDialog } from "#lib/editor/state/cropDialog.svelte.ts";
  import DatePicker from "./DatePicker.svelte";
  import Input from "./Input.svelte";
  import Overlay from "./Overlay.svelte";
  import ColorInput from "./ColorInput.svelte";
  import Slider from "./Slider.svelte";
  import { factorFor } from "#lib/editor/resizePage.ts";
  import { spacingRange } from "#lib/editor/paper.ts";
  import { UNITS_PER_INCH } from "#lib/editor/pageFormats.ts";
  import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { collabManager } from "#lib/collab/collabManager.svelte.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import type { MessageKey } from "#lib/i18n/en.ts";

  /*
   * Page setup. Every control applies to the page immediately (and is one
   * undo step), so there is no Apply button to forget; "Apply to all pages"
   * copies this page's setup to the rest of the note.
   */

  const openIndex = $derived.by(() => {
    const m = overlayManager.open;
    if (!m?.startsWith("pagesettings-")) return undefined;
    const n = Number.parseInt(m.slice("pagesettings-".length), 10);
    return Number.isNaN(n) ? undefined : n;
  });
  const visible = $derived(openIndex !== undefined);
  // Keep the last opened page index while fading out so closing never flashes page 1.
  let activeIndex = $state(0);
  $effect(() => {
    if (openIndex !== undefined) activeIndex = openIndex;
  });
  const pageIndex = $derived(Math.min(activeIndex, Math.max(0, contentManager.pages.length - 1)));
  const page = $derived(contentManager.pages[pageIndex]);
  // View-only collab session: the page can be looked at, not changed.
  const editable = $derived(!collabManager.isViewOnlyTab(tabManager.tab));

  const detected = $derived(page ? detectFormat(page) : null);
  const orientation = $derived<Orientation>(detected?.orientation ?? "portrait");

  const chip = (active: boolean) =>
    `flex items-center justify-center rounded-xl border-2 transition-all active:scale-95 ${
      active
        ? "border-primary text-content-1 bg-primary/10"
        : "border-content-1/10 bg-base-2 text-content-2 hover:bg-overlay/30 hover:text-content-1"
    }`;
  const action =
    "h-11 w-11 shrink-0 grid place-items-center rounded-xl border-2 transition-all active:scale-95";

  // Labels are keys, read with t() where shown, so a language change shows at once.
  const PAPER_COLORS: { label: MessageKey; bg: string; line: string }[] = [
    { label: "pages.page-settings.paper-color.white", bg: "#ffffff", line: "#d4d4d8" },
    { label: "pages.page-settings.paper-color.cream", bg: "#fbf5e6", line: "#d9cfb6" },
    { label: "pages.page-settings.paper-color.grey", bg: "#e9e9ec", line: "#c4c4cc" },
    { label: "pages.page-settings.paper-color.dark", bg: "#1e1e2e", line: "#45475a" },
  ];

  const PATTERNS: { id: BackgroundPattern | null; label: MessageKey }[] = [
    { id: null, label: "pages.page-settings.pattern.blank" },
    { id: "Lines", label: "pages.page-settings.pattern.ruled" },
    { id: "Squares", label: "pages.page-settings.pattern.grid" },
    { id: "Dots", label: "pages.page-settings.pattern.dots" },
    { id: "Margin", label: "pages.page-settings.pattern.margin" },
    { id: "Cornell", label: "pages.page-settings.pattern.cornell" },
    { id: "Isometric", label: "pages.page-settings.pattern.isometric" },
    { id: "Staff", label: "pages.page-settings.pattern.staff" },
    { id: "Weekly", label: "pages.page-settings.pattern.weekly" },
  ];

  /** Line spacing while its slider is being dragged; applied on release. */
  let scaleDraft = $state<number>();
  const spacing = $derived(page ? spacingRange(page) : undefined);

  function set(props: PageProps) {
    contentManager.setPageProps(pageIndex, props);
  }

  /** A spacing outside the slider's range (e.g. from a scaled PDF page) is reset, or the ruling comes out tiny. */
  function choosePattern(pattern: BackgroundPattern | null) {
    const s = page?.pattern_scale ?? 0;
    const off = pattern && spacing && (s < spacing.min || s > spacing.max);
    set(off ? { pattern, pattern_scale: spacing.fallback } : { pattern });
  }

  function chooseFormat(f: PageFormat) {
    const o = detected?.format.id === f.id ? orientation : f.prefers;
    set(formatSize(f, o));
  }

  function chooseOrientation(o: Orientation) {
    if (!detected?.format.size || o === orientation) return;
    set(formatSize(detected.format, o));
  }

  function applyToAll() {
    if (!page) return;
    contentManager.setPageProps(
      "all",
      {
        width: page.width,
        height: page.height,
        pattern: page.pattern,
        pattern_scale: page.pattern_scale,
        pattern_color: page.pattern_color,
        background_color: page.background_color,
      },
      t("pages.history.apply-page-setup-all"),
    );
  }

  /** Width/height of the little format icon, max 28px. */
  function icon(f: PageFormat) {
    if (!f.size) return null;
    const { width, height } = f.endless
      ? f.size
      : formatSize(f, f.prefers);
    const k = 28 / Math.max(width, height);
    return { w: width * k, h: height * k, endless: !!f.endless };
  }

  // Scaling the page together with its content (see resizePage.ts).
  const SCALE_TO = PAGE_FORMATS.filter((f) => ["a4", "a5", "letter"].includes(f.id));
  let scalePercent = $state(100);
  /** The exact factor behind a paper button; the field shows it rounded. */
  let exactScale = $state<number>();
  let scaleAllAlike = $state(true);
  const mm = (u: number) => Math.round((u * 25.4) / UNITS_PER_INCH);
  /** Pages with exactly this page's size (e.g. every page of one imported PDF). */
  const alike = $derived(
    page ? contentManager.pages.flatMap((p, i) => (p.width === page.width && p.height === page.height ? [i] : [])) : [],
  );
  $effect(() => {
    void pageIndex;
    scalePercent = 100;
  });
  function chooseScale(k: number) {
    exactScale = k;
    scalePercent = Math.round(k * 1000) / 10;
  }
  function applyScale() {
    const rounded = exactScale !== undefined && Math.round(exactScale * 1000) / 10 === scalePercent;
    const k = rounded ? exactScale! : scalePercent / 100;
    if (!page || !(k > 0) || k === 1) return;
    contentManager.resizePages(scaleAllAlike && alike.length > 1 ? alike : [pageIndex], k);
    scalePercent = 100;
    // The page changed size under the view: show all of it again.
    if (pageIndex === contentManager.currentPage) canvasManager.fitPage();
  }

  let pageName = $state("");
  $effect(() => {
    if (page) pageName = page.name;
  });

  function setDate(next: number | null) {
    if (!page || next === (page.created_at ?? null)) return;
    contentManager.setPageProps(
      pageIndex,
      { created_at: next },
      next === null ? t("pages.history.clear-page-date") : t("pages.history.change-page-date"),
    );
  }
</script>

{#if page}
  <Overlay {visible} closeCb={() => overlayManager.close()} title={t("pages.page-settings.title")} minHeight>
    <!-- inert: the controls here are custom (Slider, ColorInput), so only the
         inert attribute keeps every one of them from changing the page. -->
    <div class={["flex flex-col gap-4 transition-opacity", !editable && "opacity-45"]} inert={!editable}>
    <div class="flex flex-row gap-2 items-center">
      <div class="flex-1">
        <Input
          id="page-name"
          placeholder={t("pages.page-settings.name-placeholder", { n: pageIndex + 1 })}
          bind:value={pageName}
          onBlur={() => {
            const name = pageName.trim() || t("pages.default.page-name", { n: pageIndex + 1 });
            if (name !== page.name) set({ name });
          }}
        />
      </div>
      <button
        class="{action} border-content-1/20 text-content-2 hover:bg-overlay/30"
        onclick={() =>
          overlayManager.has("pages")
            ? contentManager.duplicatePages([pageIndex])
            : contentManager.duplicatePage(pageIndex)
        }
        title={t("pages.page-settings.duplicate")}
        aria-label={t("pages.page-settings.duplicate")}
      >
        <IconCopy />
      </button>
      <button
        class="{action} border-destructive text-destructive hover:bg-destructive hover:text-destructive-content"
        onclick={() => {
          contentManager.deletePage(pageIndex);
          overlayManager.close();
        }}
        title={t("pages.page-settings.delete")}
        aria-label={t("pages.page-settings.delete-aria")}
      >
        <IconTrash />
      </button>
    </div>

    <DatePicker value={page.created_at} onChange={setDate} />

    <section class="flex flex-col gap-2">
      <h2 class="font-semibold text-content-2">{t("pages.page-settings.size")}</h2>
      <div class="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
        {#each PAGE_FORMATS as f (f.id)}
          {@const active = detected?.format.id === f.id}
          {@const ic = icon(f)}
          <button
            class={[chip(active), "flex-col h-24"]}
            onclick={() => chooseFormat(f)}
            aria-pressed={active}
          >
            <div class="h-8 grid place-items-center">
              {#if ic}
                <div
                  class={[
                    "border-2 border-current",
                    ic.endless ? "border-b-dashed rounded-t-sm" : "rounded-sm",
                  ]}
                  style="width: {ic.w}px; height: {ic.h}px;"
                ></div>
              {:else}
                <IconInfinity />
              {/if}
            </div>
            <span class="font-semibold">{formatLabel(f)}</span>
            <span class="text-xs opacity-70">{formatHint(f)}</span>
          </button>
        {/each}
      </div>
      {#if !detected}
        <p class="text-sm text-content-3">
          {t("pages.page-settings.custom-size", { width: Math.round(page.width), height: Math.round(page.height) })}
        </p>
      {/if}
      {#if detected?.format.size && detected.format.id !== "square"}
        <div class="flex flex-row gap-2">
          {#each [["portrait", "pages.page-settings.orientation.portrait", IconRectangleVertical], ["landscape", "pages.page-settings.orientation.landscape", IconRectangle]] as const as [o, label, Icon] (o)}
            <button
              class={[chip(orientation === o), "flex-1 flex-row gap-2 h-12"]}
              onclick={() => chooseOrientation(o)}
              aria-pressed={orientation === o}
            >
              <Icon />
              {t(label)}
            </button>
          {/each}
        </div>
      {/if}
      {#if isEndless(page)}
        <p class="text-sm text-content-3">
          {t("pages.page-settings.endless")}
        </p>
      {:else if isFreeInfinite(page)}
        <p class="text-sm text-content-3">
          {t("pages.page-settings.infinite")}
        </p>
      {/if}
    </section>

    {#if !isInfinite(page)}
      <section class="flex flex-col gap-2">
        <h2 class="font-semibold text-content-2">{t("pages.page-settings.scale-heading")}</h2>
        <p class="text-sm text-content-3">
          {t("pages.page-settings.scale-note")}
        </p>
        <div class="flex flex-row flex-wrap items-center gap-2">
          {#each SCALE_TO as f (f.id)}
            {@const k = factorFor(page, f.size!)}
            <button
              class={[chip(scalePercent === Math.round(k * 1000) / 10), "h-11 px-3"]}
              onclick={() => chooseScale(k)}
              title={t("pages.page-settings.scale-to-title", { format: formatLabel(f) })}
            >
              {t("pages.page-settings.scale-to", { format: formatLabel(f) })}
            </button>
          {/each}
          <label class="flex flex-row items-center gap-1">
            <input
              type="number"
              min="1"
              max="1000"
              step="0.1"
              bind:value={scalePercent}
              class="w-24 h-11 px-3 rounded-xl bg-base-2 border-2 border-content-1/10 focus:outline-none focus:border-primary tabular-nums"
              aria-label={t("pages.page-settings.scale-percent")}
            />
            <span class="text-content-2">%</span>
          </label>
        </div>
        {#if scalePercent > 0 && scalePercent !== 100}
          {@const k = scalePercent / 100}
          <div class="flex flex-row flex-wrap items-center gap-3">
            <span class="text-sm text-content-2">
              {mm(page.width)} × {mm(page.height)} mm → {mm(page.width * k)} × {mm(page.height * k)} mm
            </span>
            {#if alike.length > 1}
              <label class="flex flex-row items-center gap-2 text-sm text-content-2">
                <input type="checkbox" bind:checked={scaleAllAlike} class="w-4 h-4 accent-primary" />
                {t("pages.page-settings.scale-all-alike", { n: alike.length })}
              </label>
            {/if}
            <button
              class="ml-auto h-11 px-4 rounded-xl border-2 border-primary text-primary font-semibold hover:bg-primary hover:text-base-1 active:scale-95 transition-all"
              onclick={applyScale}
            >
              {t("pages.page-settings.scale-button")}
            </button>
          </div>
        {/if}
      </section>
    {/if}

    {#if page.background_asset && page.width > 0 && page.height > 0}
      {@const bgAsset = page.background_asset}
      <section class="flex flex-col gap-2">
        <h2 class="font-semibold text-content-2">{t("pages.page-settings.pdf-heading")}</h2>
        <div class="flex flex-row flex-wrap gap-2">
          <button
            class="{chip(false)} flex-row gap-2 h-11 px-4"
            onclick={() => {
              const src = contentManager.assets(bgAsset);
              if (!src) return;
              cropDialog.open({
                title: t("pages.page-settings.crop-pdf-title"),
                src,
                initial: page.background_crop ?? null,
                onApply: (next) => {
                  contentManager.cropPagePdf(pageIndex, next);
                  if (pageIndex === contentManager.currentPage) canvasManager.fitPage();
                },
              });
            }}
          >
            <IconCrop size={18} /> {t("pages.page-settings.crop-pdf")}
          </button>
          {#if page.background_crop}
            <button
              class="{chip(false)} flex-row gap-2 h-11 px-4"
              onclick={() => {
                contentManager.cropPagePdf(pageIndex, null);
                if (pageIndex === contentManager.currentPage) canvasManager.fitPage();
              }}
            >
              <IconRotate size={18} /> {t("pages.page-settings.reset-crop")}
            </button>
          {/if}
        </div>
      </section>
    {/if}

    <section class="flex flex-col gap-2">
      <h2 class="font-semibold text-content-2">{t("pages.page-settings.paper")}</h2>
      <div class="grid grid-cols-3 gap-2">
        {#each PATTERNS as p (p.label)}
          {@const active = page.pattern === p.id}
          <button
            class={[chip(active), "flex-col p-1 gap-1"]}
            onclick={() => choosePattern(p.id)}
            aria-pressed={active}
          >
            <div
              class="w-full h-16 rounded-lg overflow-hidden relative"
              style="background-color: {page.background_color};"
            >
              {#if p.id}
                <div class="absolute inset-0">
                  <BackgroundPatterns uuid pattern={p.id} color={page.pattern_color} scale={12} />
                </div>
              {/if}
            </div>
            <span class="text-sm">{t(p.label)}</span>
          </button>
        {/each}
      </div>

      <div class="flex flex-row flex-wrap gap-2 items-center">
        {#each PAPER_COLORS as c (c.label)}
          {@const active = page.background_color.toLowerCase() === c.bg}
          <button
            class={[chip(active), "flex-row gap-2 h-11 px-3"]}
            onclick={() => set({ background_color: c.bg, pattern_color: c.line })}
            aria-pressed={active}
          >
            <span class="w-5 h-5 rounded-full border border-content-1/30" style="background-color: {c.bg};"></span>
            {t(c.label)}
          </button>
        {/each}
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <ColorInput
          id="bg-color"
          description={t("pages.page-settings.paper-colour")}
          value={page.background_color}
          onChange={(v) => set({ background_color: v })}
        />
        <ColorInput
          id="pattern-color"
          description={t("pages.page-settings.line-colour")}
          value={page.pattern_color}
          onChange={(v) => set({ pattern_color: v })}
        />
      </div>

      {#if page.pattern && spacing}
        <div class="flex flex-col gap-1">
          <span class="flex flex-row justify-between text-sm text-content-2">
            <span>{t("pages.page-settings.line-spacing")}</span>
            <span class="tabular-nums">{scaleDraft ?? page.pattern_scale}</span>
          </span>
          <!-- Shown while dragging, applied (one undo step) on release. -->
          <Slider
            label={t("pages.page-settings.line-spacing")}
            min={spacing.min}
            max={spacing.max}
            step={spacing.step}
            value={scaleDraft ?? page.pattern_scale}
            onchange={(v) => (scaleDraft = v)}
            oncommit={(v) => {
              scaleDraft = undefined;
              if (v !== page.pattern_scale) set({ pattern_scale: v });
            }}
          />
        </div>
      {/if}
    </section>

    {#if contentManager.pages.length > 1}
      <button
        class="flex flex-row items-center justify-center gap-2 h-12 rounded-xl border-2 border-warning text-warning hover:bg-warning hover:text-warning-content transition-all active:scale-95"
        onclick={applyToAll}
      >
        <IconStack2 />
        {t("pages.page-settings.apply-all", { n: contentManager.pages.length })}
      </button>
    {/if}
    </div>
  </Overlay>
{/if}

