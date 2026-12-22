<script module lang="ts">
  import type { Page } from "#lib/tauri/bindings.ts";
  import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
  import { pageAssetRevs } from "#lib/editor/assetRevisions.svelte.ts";
  import { depsKey, thumbQueue, type ThumbRequest } from "#lib/render/thumbQueue.ts";

  /*
   * Rendered thumbnails, shared by the side panel, the page overview and the
   * rail, so opening any of them doesn't render every page again. Keyed by
   * page object; `deps` are what the render depends on, compared by identity
   * (blocks arrays are replaced, never edited, so a new array means new content).
   */
  const cache = new WeakMap<Page, { deps: unknown[]; src: string | undefined }>();

  function deps(page: Page): unknown[] {
    return [
      page.width,
      page.height,
      page.pattern,
      page.pattern_scale,
      page.pattern_color,
      page.background_color,
      page.background_asset,
      page.background_crop,
      settingsStore.store.page_dates && page.created_at,
      ...page.layers.flatMap((l) => [l.id, l.blocks, l.visible]),
      // Only the attachments this page draws: one that arrives late redraws
      // the thumbnails that use it (see assetRevisions).
      ...pageAssetRevs(page),
    ];
  }

  /**
   * How long a page rests after an edit before its thumbnail is drawn again.
   * Longer than the pauses between words, or writing with a page list open
   * would draw and encode the whole page again every few strokes.
   */
  const EDIT_DELAY_MS = 1200;

  const same = (a: unknown[], b: unknown[]) =>
    a.length === b.length && a.every((x, i) => x === b[i]);
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { encodeCanvas } from "#lib/util/encode.ts";
  import { renderPageChecked } from "#lib/editor/render/page.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import type { Assets } from "#lib/editor/assets.ts";

  /** `assets`: the note's attachments, when it is not the open note. */
  let { page, maxSize = 240, assets }: { page: Page; maxSize?: number; assets?: Assets } = $props();

  let src = $state<string>();
  /** Whether the thumbnail is in view (with a margin). Leaving the view drops a render that has not started. */
  let visible = $state(false);
  const ratio = $derived(page.width > 0 ? (page.height > 0 ? page.width / page.height : 1 / Math.SQRT2) : 1);

  function observe(node: HTMLElement) {
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries.at(-1)?.isIntersecting ?? false;
      },
      { rootMargin: "300px" },
    );
    io.observe(node);
    return { destroy: () => io.disconnect() };
  }

  // Re-render when what is drawn changes. Renders go through the shared queue
  // (a few at a time, when idle); a re-render after an edit waits a moment so
  // drawing does not re-render the thumbnail on every stroke.
  $effect(() => {
    if (!visible) return;
    const d = [...deps(page), maxSize];
    const hit = cache.get(page);
    if (hit && same(hit.deps, d)) {
      src = hit.src;
      return;
    }

    let cancelled = false;
    let request: ThumbRequest<string | undefined> | undefined;
    const snapshot = page;
    const render = () => {
      request = thumbQueue.request(snapshot, depsKey(d), async () => {
        const rendered = await renderPageChecked(snapshot, assets ?? contentManager.assets, {
          maxSize,
          smallImages: true,
          tapes: "cover",
          roughInk: true,
        });
        const next = rendered ? await encodeCanvas(rendered.canvas) : undefined;
        // Cached even if this thumbnail has left the view: the work is done.
        // A blank render is shown but not cached, so the next view draws it again.
        if (!rendered?.suspect) cache.set(snapshot, { deps: d, src: next });
        return next;
      });
      request.promise.then((next) => {
        if (!cancelled) src = next;
      });
    };
    const timer = untrack(() => src) ? setTimeout(render, EDIT_DELAY_MS) : undefined;
    if (timer === undefined) render();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      request?.cancel();
    };
  });
</script>

<div
  use:observe
  class="w-full rounded-md overflow-hidden bg-base-3 grid place-items-center"
  style="aspect-ratio: {Math.max(ratio, 0.5)};"
>
  {#if src}
    <img {src} alt="" class="max-w-full max-h-full object-contain" draggable="false" />
  {:else if page.width < 0}
    <span class="text-xs text-content-3">{t("common.page-thumbnail.empty")}</span>
  {/if}
</div>
