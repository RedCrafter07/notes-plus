import { sessionAssets } from "#lib/editor/assets.ts";
import { resolveActiveLayer, withActiveLayer } from "#lib/editor/activeLayer.ts";
import { applyPagePdfCrop } from "#lib/editor/crop.ts";
import { freshCopy } from "#lib/editor/pageCopy.ts";
import {
  firstContentLayerIndex,
  isContentLayer,
  isPatternLayer,
  isPdfLayer,
  makeContentLayer,
  makePatternLayer,
} from "#lib/editor/layers.ts";
import { startSection } from "#lib/editor/sections.ts";
import { mergePages } from "#lib/editor/movePage.ts";
import { resizePage } from "#lib/editor/resizePage.ts";
import { spacingRange } from "#lib/editor/paper.ts";
import { commands } from "#lib/platform/index.ts";
import type { CropRect, ExportRegion, Layer, Page } from "#lib/tauri/bindings.ts";
import { defaultsStore } from "./defaultsStore.svelte";
import { settingsStore } from "./settingsStore.svelte";
import { t } from "#lib/i18n/index.svelte.ts";
import { tabManager } from "./tabManager.svelte";

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 32;

/** Page fields that page setup may change. */
export type PageProps = Partial<
  Pick<
    Page,
    | "width"
    | "height"
    | "pattern"
    | "pattern_scale"
    | "pattern_color"
    | "background_color"
    | "name"
    | "bookmarked"
    | "created_at"
  >
>;

/**
 * A view onto the active tab's note.
 *
 * Structural edits (pages, layers) never mutate a page or layer list in
 * place: they assign a new object. That is what lets history record them as a
 * cheap before/after pair of references; see `historyManager`.
 */
class ContentManager {
  public updateEditDate() {
    this.#note.meta.edited_at = Math.floor(Date.now() / 1000).toString();
  }

  // ------------------------------------------------------------------ pages

  /** A blank page in the style of `source` (or the defaults). */
  #blankPage(source: Page | undefined, name: string): Page {
    const base = source ?? $state.snapshot(defaultsStore.store.page);
    // A spacing out of range for the page (e.g. a scaled-down PDF page's)
    // would give the new page tiny ruling.
    const spacing = spacingRange(base);
    const s = base.pattern_scale;
    return {
      ...$state.snapshot(base),
      pattern_scale: s < spacing.min || s > spacing.max ? spacing.fallback : s,
      id: crypto.randomUUID(),
      // An imported PDF background, its searchable text, bookmarks and export
      // regions belong to their page only.
      background_asset: null,
      background_text: null,
      background_crop: null,
      bookmarked: null,
      regions: [],
      layers: [
        makePatternLayer(),
        { ...$state.snapshot(defaultsStore.store.layer), id: crypto.randomUUID(), blocks: [], kind: undefined },
      ],
      name,
      created_at: Date.now(),
    };
  }

  /**
   * Inserts a page after `after` (default: the current page) and opens it.
   * It joins the section of the page before it.
   */
  public addPage(after = this.currentPage) {
    tabManager.transact(t("pages.history.add-page"), () => {
      const page = this.newPageAfter(after);
      const pages = this.pages.slice();
      pages.splice(after + 1, 0, page);
      this.pages = pages;
      this.currentPage = after + 1;
    });
  }

  /**
   * The empty page `addPage` would insert after `after`, without inserting
   * it: set up like that page (or the default, by the setting), in its
   * section.
   */
  public newPageAfter(after: number): Page {
    const source = settingsStore.store.use_last_page_settings ? this.pages[after] : undefined;
    return {
      ...this.#blankPage(source, t("pages.default.page-name", { n: this.pages.length + 1 })),
      section: $state.snapshot(this.pages[after]?.section) ?? null,
    };
  }

  /**
   * Inserts ready-made pages (e.g. from a PDF) at index `at` (default: the
   * end) and opens the first of them. They join the section of the page
   * before them. One undo step. A page keeps its id only if it is in `keepIds`
   * (a cut page pasted back, see `keptPageIds`); the others get new ones.
   */
  public insertPages(
    newPages: Page[],
    at = this.pages.length,
    label = t("pages.history.insert-pages"),
    keepIds: ReadonlySet<string> = new Set(),
  ) {
    if (newPages.length === 0) return;
    const section = $state.snapshot(this.pages[at - 1]?.section) ?? null;
    tabManager.transact(label, () => {
      const pages = this.pages.slice();
      pages.splice(at, 0, ...newPages.map((p) => ({ ...p, id: keepIds.has(p.id) ? p.id : crypto.randomUUID(), section })));
      this.pages = pages;
      this.currentPage = at;
    });
  }

  /** A copy of a page with fresh ids (pages, layers and blocks must stay unique). */
  #copyOf(src: Page, fresh?: Map<string, string>): Page {
    // `freshCopy` renews the layer, block and region ids (and a tape's card and link groups).
    return {
      ...freshCopy($state.snapshot(src), fresh),
      id: crypto.randomUUID(),
      name: `${src.name} (copy)`,
      created_at: Date.now(),
    };
  }

  public duplicatePage(i: number) {
    const src = this.pages[i];
    if (!src) return;

    tabManager.transact(t("pages.history.duplicate-page"), () => {
      const copy = this.#copyOf(src);
      const pages = this.pages.slice();
      pages.splice(i + 1, 0, copy);
      this.pages = pages;
      this.currentPage = i + 1;
    });
  }

  public deletePage(i: number) {
    tabManager.transact(t("pages.history.delete-page"), () => {
      const pages = this.pages.filter((_, j) => j !== i);
      if (pages.length === 0) pages.push(this.#blankPage(this.page, t("pages.default.page-name", { n: 1 })));

      const current = this.currentPage;
      this.pages = pages;
      this.currentPage =
        i < current ? current - 1 : Math.min(current, pages.length - 1);
    });
  }

  /**
   * Replaces the pages with `fn(pages)` as one undo step, staying on the
   * same page (by id) if it still exists. For reordering, sections and
   * other edits of the page list as a whole (see `editor/sections.ts`).
   */
  public restructure(label: string, fn: (pages: Page[]) => Page[]) {
    const current = this.page?.id;
    tabManager.transact(label, () => {
      const pages = fn(this.pages);
      if (pages === this.pages) return;
      this.pages = pages;
      const i = pages.findIndex((p) => p.id === current);
      this.currentPage = i === -1 ? Math.min(this.currentPage, pages.length - 1) : i;
    });
  }

  /** Adds a blank page at the end, as the first page of a new section. */
  public addSection(name: string) {
    tabManager.transact(t("pages.history.add-section"), () => {
      this.addPage(this.pages.length - 1);
      const i = this.pages.length - 1;
      this.pages = startSection(this.pages, i, name);
      this.currentPage = i;
    });
  }

  /** Deletes several pages in one step (keeping at least one page). */
  public deletePages(indices: number[], label?: string) {
    const gone = new Set(indices);
    this.restructure(label ?? t("pages.history.delete-pages", { n: gone.size }), (pages) => {
      const rest = pages.filter((_, i) => !gone.has(i));
      return rest.length ? rest : [this.#blankPage(pages[0], t("pages.default.page-name", { n: 1 }))];
    });
  }

  /**
   * Merges several pages into the first of them, in one step (see
   * `mergePages`), and opens it.
   */
  public mergePages(indices: number[]) {
    const first = Math.min(...indices);
    const id = this.pages[first]?.id;
    if (indices.length < 2 || !id) return;
    this.restructure(t("pages.history.merge-pages"), (pages) => mergePages(pages, indices, () => crypto.randomUUID()));
    const i = this.pages.findIndex((p) => p.id === id);
    if (i >= 0) this.currentPage = i;
  }

  /** Duplicates several pages, each copy right after the last of them. */
  public duplicatePages(indices: number[]) {
    const sorted = [...indices].sort((a, b) => a - b);
    if (sorted.length === 0) return;
    this.restructure(t("pages.history.duplicate-pages", { n: sorted.length }), (pages) => {
      const fresh = new Map<string, string>();
      const copies = sorted.map((i) => this.#copyOf(pages[i], fresh));
      const out = pages.slice();
      out.splice(sorted.at(-1)! + 1, 0, ...copies);
      return out;
    });
  }

  /** Whether a section is folded away in the page list and overview. */
  public isCollapsed(section: string) {
    return this.#note.state.collapsed_sections?.includes(section) ?? false;
  }

  /** Folds or unfolds a section. View state, like zoom: not an undo step. */
  public toggleSection(section: string) {
    const list = this.#note.state.collapsed_sections ?? [];
    this.#note.state.collapsed_sections = list.includes(section)
      ? list.filter((s) => s !== section)
      : [...list, section];
  }

  /** Applies page setup to one page, or to every page with `all`. */
  public setPageProps(i: number | "all", props: PageProps, label = t("pages.history.page-setup")) {
    tabManager.transact(label, () => {
      this.pages = this.pages.map((p, j) =>
        i === "all" || i === j ? { ...p, ...props } : p,
      );
    });
  }

  /** Stars or unstars page `i` (one undo step); starred pages are listed under Bookmarks. */
  public toggleBookmark(i: number) {
    const p = this.pages[i];
    if (!p) return;
    this.setPageProps(
      i,
      { bookmarked: !p.bookmarked },
      p.bookmarked ? t("pages.history.remove-bookmark") : t("pages.history.bookmark-page"),
    );
  }

  /** Indices of the starred pages, in page order. */
  get bookmarks(): number[] {
    return this.pages.flatMap((p, i) => (p.bookmarked ? [i] : []));
  }

  /** Scales pages and everything on them by `k` (one undo step, see resizePage.ts). */
  public resizePages(indices: number[], k: number) {
    const which = new Set(indices);
    this.restructure(t("pages.history.scale-pages", { n: which.size }), (pages) =>
      pages.map((p, i) => (which.has(i) ? resizePage(p, k) : p)),
    );
  }

  /** Replaces a page's export regions (one undo step). */
  public setRegions(i: number, regions: ExportRegion[], label = t("pages.history.edit-export-regions")) {
    if (!this.pages[i]) return;
    tabManager.transact(label, () => {
      this.pages = this.pages.map((p, j) => (j === i ? { ...p, regions } : p));
    });
  }

  /** Applies (or resets) a non-destructive crop on page `i`'s PDF background. */
  public cropPagePdf(i: number, crop: CropRect | null) {
    if (!this.pages[i]?.background_asset) return;
    tabManager.transact(crop ? t("pages.history.crop-pdf-page") : t("pages.history.reset-pdf-crop"), () => {
      this.pages = this.pages.map((p, j) => (j === i ? applyPagePdfCrop(p, crop) : p));
    });
  }

  // ----------------------------------------------------------------- layers

  #replaceLayers(label: string, fn: (layers: Layer[]) => Layer[]) {
    const i = this.currentPage;
    tabManager.transact(label, () => {
      this.pages = this.pages.map((p, j) =>
        j === i ? { ...p, layers: fn(p.layers.slice()) } : p,
      );
    });
  }

  public addLayer() {
    const n = this.layers.filter(isContentLayer).length + 1;
    this.#replaceLayers(t("pages.history.add-layer"), (layers) => [
      ...layers,
      makeContentLayer(t("pages.default.layer-name", { n })),
    ]);
    this.activeLayer = this.layers.length - 1;
  }

  /**
   * Returns the index of the page's `"Attachments"` content layer, creating it
   * below the Background pattern layer (and above any PDF layer) if needed.
   * Must be called inside a `tabManager.transact(...)` or standalone.
   */
  public ensureAttachmentsLayer(): number {
    const existing = this.layers.findIndex(
      (l) => isContentLayer(l) && l.name.toLowerCase() === "attachments",
    );
    if (existing !== -1) return existing;

    const patternIdx = this.layers.findIndex(isPatternLayer);
    const pdfIdx = this.layers.findIndex(isPdfLayer);
    const insertAt = patternIdx !== -1 ? patternIdx : pdfIdx !== -1 ? pdfIdx + 1 : 0;
    const active = this.layers[this.activeLayer];

    const i = this.currentPage;
    this.pages = this.pages.map((p, j) => {
      if (j !== i) return p;
      const next = p.layers.slice();
      next.splice(insertAt, 0, makeContentLayer("Attachments"));
      return { ...p, layers: next };
    });
    if (active) this.#choose(active.id);
    return insertAt;
  }

  public deleteLayer(index: number) {
    const target = this.layers[index];
    if (!target || !isContentLayer(target)) return;
    if (this.layers.filter(isContentLayer).length <= 1) return;
    const active = this.layers[this.activeLayer];
    this.#replaceLayers(t("pages.history.delete-layer"), (layers) =>
      layers.filter((_, j) => j !== index),
    );
    const nextActive = active ? this.layers.indexOf(active) : -1;
    this.activeLayer = nextActive !== -1 ? nextActive : Math.max(0, firstContentLayerIndex(this.layers));
  }

  public moveLayer(from: number, to: number) {
    if (to < 0 || to >= this.layers.length) return;
    const active = this.layers[this.activeLayer];
    this.#replaceLayers(t("pages.history.move-layer"), (layers) => {
      const [l] = layers.splice(from, 1);
      layers.splice(to, 0, l);
      return layers;
    });
    if (active) this.#choose(active.id);
  }

  /** Rename, hide or lock a layer. */
  public setLayerProps(
    index: number,
    props: Partial<Pick<Layer, "name" | "visible" | "locked">>,
  ) {
    this.#replaceLayers(t("pages.history.layer-settings"), (layers) =>
      layers.map((l, j) => (j === index ? { ...l, ...props } : l)),
    );
  }

  // ---------------------------------------------------------------- getters

  get size(): { width: number; height: number } | "Infinite" {
    const { width, height } = this.page;
    if (width < 0 || height < 0) return "Infinite";
    return { width, height };
  }

  get layers() {
    return this.page.layers;
  }

  get editedAt() {
    return this.#note.meta.edited_at;
  }

  get createdAt() {
    return this.#note.meta.created_at;
  }

  get id() {
    return this.#note.meta.id;
  }
  set id(newID) {
    this.#note.meta.id = newID;
  }

  /**
   * Index of the drawing layer the current page shows: the one chosen for this
   * page, by id (`State.active_layers`), else its first drawing layer.
   */
  get activeLayer() {
    return resolveActiveLayer(this.layers, this.#note.state.active_layers?.[this.page.id]);
  }

  set activeLayer(i: number) {
    const layer = this.layers[i];
    if (layer && isContentLayer(layer)) this.#choose(layer.id);
  }

  /**
   * Remembers `layerId` as the active layer of the current page, and points
   * the legacy `current_layer` index at it. View state, like a folded section:
   * not an undo step, and not an edit that marks the note as changed.
   */
  #choose(layerId: string) {
    const state = this.#note.state;
    state.active_layers = withActiveLayer(state.active_layers ?? {}, this.page.id, layerId, this.pages);
    this.#syncLegacyIndex();
  }

  /** Points the legacy `current_layer` index (read by older versions) at the active layer. */
  #syncLegacyIndex() {
    this.#note.state.current_layer = this.activeLayer;
  }

  get currentPage() {
    return this.#note.state.current_page;
  }

  set currentPage(page: number) {
    if (page >= 0 && page < this.pages.length) {
      // No layer to restore here: each page resolves its own (see `activeLayer`).
      this.#note.state.current_page = page;
      this.#syncLegacyIndex();
    }
  }

  /** Gets the active page */
  get page() {
    return this.pages[this.currentPage] ?? this.pages[0];
  }

  get pages() {
    return this.#note.content.pages;
  }

  set pages(pages: Page[]) {
    this.#note.content.pages = pages;
  }

  /** Asset id -> URL, for the active tab's attachments. */
  get assets() {
    return sessionAssets(tabManager.tab?.assets ?? "none");
  }

  /**
   * Hands new binary data (as a data URL) to the backend once and returns its
   * asset id; from then on it is loaded by URL (see `editor/assets.ts`).
   * `null` if it could not be stored (the backend has said why). Pass the
   * tab explicitly from async flows that may outlive a tab switch.
   */
  async addAsset(dataUrl: string, tab = tabManager.tab): Promise<string | null> {
    if (!tab) return null;
    const id = crypto.randomUUID();
    return (await commands.addAsset(tab.assets, id, dataUrl)) ? id : null;
  }

  get zoom() {
    return this.#note.state.zoom;
  }

  set zoom(input: number) {
    this.#note.state.zoom = Math.min(Math.max(input, MIN_ZOOM), MAX_ZOOM);
  }

  get panX() {
    return this.#note.state.pan_x;
  }
  get panY() {
    return this.#note.state.pan_y;
  }
  set panX(x: number) {
    this.#note.state.pan_x = x;
  }
  set panY(y: number) {
    this.#note.state.pan_y = y;
  }

  /** Scroll mode (pages in a column), saved per note; see scrollLayout.ts. */
  get scroll() {
    return this.#note.state.scroll ?? false;
  }
  set scroll(on: boolean) {
    this.#note.state.scroll = on;
  }

  get folder() {
    return this.#note.meta.folder;
  }

  set folder(folder: string | null) {
    if (folder === this.#note.meta.folder) return;
    this.#note.meta.folder = folder;
    tabManager.setEdited();
  }

  get #note() {
    return tabManager.note;
  }
  get title() {
    return this.#note.meta.title ?? t("pages.default.note-title");
  }
  set title(t: string) {
    this.#note.meta.title = t;
    tabManager.setEdited();
  }

  get tags() {
    return this.#note.meta.tags;
  }
  /** Saved with the note, like the title (see library/tags.ts for the rules). */
  set tags(t) {
    this.#note.meta.tags = t;
    tabManager.setEdited();
  }
}

export const contentManager = new ContentManager();
