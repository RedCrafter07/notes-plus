<script lang="ts">
  import { COVER_BG, coverColor } from "#lib/library/cover.ts";

  /**
   * A notebook's cover filling its well (the parent is `relative` and gives
   * the size and shape): the picture, else the colour, and with both a spine
   * in the colour on the left. With `title`, the title sits on a plate below
   * the card's corner buttons. Draw it only when `hasCover(...)`; a notebook
   * without a cover keeps its first-page preview or icon.
   */
  let {
    color,
    image,
    title,
    small = false,
  }: {
    color?: string | null;
    image?: string | null;
    title?: string;
    /** In a list row: a thinner spine. */
    small?: boolean;
  } = $props();

  const key = $derived(coverColor(color));
</script>

<div class={["absolute inset-0", key && !image && COVER_BG[key]]}>
  {#if image}
    <img src={image} alt="" draggable="false" class="w-full h-full object-cover" />
    {#if key}
      <span class={["absolute inset-y-0 left-0", small ? "w-1" : "w-2", COVER_BG[key]]}></span>
    {/if}
  {/if}
  {#if title}
    <span
      class="absolute inset-x-3 top-12 rounded-lg bg-base-1/85 backdrop-blur-sm px-2 py-1.5 font-display text-sm font-semibold text-content-1 line-clamp-3 break-words text-center"
    >
      {title}
    </span>
  {/if}
</div>
