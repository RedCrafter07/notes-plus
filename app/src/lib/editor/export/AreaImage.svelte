<script lang="ts">
  import { encodeCanvas } from "#lib/util/encode.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import type { Page } from "#lib/tauri/bindings.ts";
  import type { ContentBounds } from "#lib/util/canvasBounds.ts";
  import { renderArea } from "../render/page";
  import type { ResolvedBackground } from "../render/background";
  import type { TapeMode } from "../tape";

  /** A rendered rectangle of a page, re-rendered (debounced) when it changes. */
  let {
    page,
    area,
    pixelWidth,
    background,
    only,
    keepTape = false,
  }: {
    page: Page;
    area: ContentBounds;
    /** Render width in device pixels; height follows the area's ratio. */
    pixelWidth: number;
    /** What is drawn behind the ink, as the export draws it; the page's paper when absent. */
    background?: ResolvedBackground;
    only?: Set<string>;
    /** Covered tape over the content, as the export's "Keep tape over content" draws it. */
    keepTape?: boolean;
  } = $props();

  let src = $state<string>();

  $effect(() => {
    for (const l of page.layers) void l.blocks;
    const a = { ...area.min, w: area.width, h: area.height };
    const w = Math.max(1, Math.round(pixelWidth));
    const tapes: TapeMode = keepTape ? "cover" : "omit";
    const opts = { background, only, tapes };

    let cancelled = false;
    const timer = setTimeout(async () => {
      const canvas = await renderArea(page, contentManager.assets, area, {
        width: w,
        height: (w * a.h) / a.w,
        ...opts,
      });
      const next = canvas ? await encodeCanvas(canvas) : undefined;
      if (!cancelled) src = next;
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });
</script>

{#if src}
  <img {src} alt="" draggable="false" class="block w-full h-full pointer-events-none select-none" />
{/if}
