<script lang="ts">
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { REVEAL_TAP_MOVE } from "#lib/study/reveal.ts";
  import { tapeView } from "#lib/study/tapeView.svelte.ts";
  import { plainPage } from "./plain.svelte";
  import { REVEAL_DASH, REVEAL_FILL, REVEAL_LINE, pageTapes, tapeCorners, tapeFromDrag, type TapeBlock } from "./tape";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { lassoManager } from "./state/lassoManager.svelte";

  /*
   * The page's tape, above its layer canvases and below the selection canvas
   * (see the editor route). Tape is above all the ink of the page, so this
   * SVG is drawn over every layer; a selected tape is drawn on the selection
   * canvas instead, so it is left out here.
   */

  const view = $derived(canvasManager.viewBounds());
  const clip = $derived(canvasManager.sheet);
  const visible = $derived(
    pageTapes(plainPage(contentManager.page)).filter((t) => !lassoManager.selectedIds.has(t.id)),
  );
  /** The tape the tool is dragging out, as it would be placed on lift. */
  const draft = $derived.by(() => {
    const d = canvasManager.tapeDraft;
    if (!d) return undefined;
    // The same tap distance as the tool's lift, so the preview is a tape only when lift would make one.
    return tapeFromDrag(
      d.from,
      d.to,
      { shape: canvasManager.tapeShape, width: canvasManager.size, color: canvasManager.color },
      REVEAL_TAP_MOVE / contentManager.zoom,
    );
  });

  const points = (t: TapeBlock) => tapeCorners(t).map((p) => `${p.x},${p.y}`).join(" ");
</script>

<!-- Fades with the layers while a selection is up, as the ink does. -->
<svg
  class={["w-full h-full absolute top-0 pointer-events-none transition-opacity", { "opacity-35": canvasManager.dimmed }]}
  viewBox="{view.min.x} {view.min.y} {view.width} {view.height}"
  preserveAspectRatio="none"
>
  {#if clip}
    <clipPath id="tape-clip">
      <rect x={clip.min.x} y={clip.min.y} width={clip.width} height={clip.height} />
    </clipPath>
  {/if}
  {#each visible as t (t.id)}
    {@const revealed = tapeView.isRevealed(tabManager.tab, t.card_id)}
    <polygon
      points={points(t)}
      fill={t.color}
      fill-opacity={revealed ? REVEAL_FILL : 1}
      stroke={revealed ? t.color : "none"}
      stroke-width={REVEAL_LINE}
      stroke-dasharray={revealed ? REVEAL_DASH.join(" ") : undefined}
      clip-path={clip ? "url(#tape-clip)" : undefined}
    />
  {/each}
  {#if draft}
    <polygon points={points(draft)} fill={draft.color} clip-path={clip ? "url(#tape-clip)" : undefined} />
  {/if}
</svg>
