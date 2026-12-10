<script lang="ts">
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { cardPicture, type CardSide } from "./cardPicture";
  import type { DeckCard } from "./deck";

  /*
   * One side of a flashcard: the page around its tape. The front covers the
   * tape, the back reveals it. Drawn like a region export (RegionCanvas.svelte).
   */

  let { card, side }: { card: DeckCard; side: CardSide } = $props();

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
    class="block w-full h-full pointer-events-none select-none"
  />
{/if}
