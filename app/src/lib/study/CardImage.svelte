<script lang="ts">
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { cardPicture, pictureSize, type CardSide } from "./cardPicture";
  import { cardArea, type DeckCard } from "./deck";

  /*
   * One side of a flashcard: the page around its tape. The front covers the
   * tape, the back reveals it. Drawn like a region export (RegionCanvas.svelte).
   * The picture is as wide as its container (`cqw`) allows at its own ratio,
   * and no taller than the container (`cqh`), so a short container shrinks it
   * and never stretches it. The parent must be a size container.
   */

  let { card, side }: { card: DeckCard; side: CardSide } = $props();

  const size = $derived(pictureSize(cardArea(card.page, card.tape)));

  let src = $state<string | null>(null);

  $effect(() => {
    let live = true;
    src = null;
    void cardPicture(card, side, contentManager.assets).then((next) => {
      if (live) src = next;
    });
    return () => {
      live = false;
    };
  });
</script>

{#if src}
  <img
    {src}
    alt={side === "front" ? "Card, covered" : "Card, answer"}
    draggable="false"
    class="block pointer-events-none select-none"
    style="width: min(100cqw, calc(100cqh * {size.width} / {size.height})); aspect-ratio: {size.width} / {size.height};"
  />
{/if}
