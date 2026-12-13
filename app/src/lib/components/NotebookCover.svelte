<script lang="ts">
  import { COVER_BG, coverColor } from "#lib/library/cover.ts";
  import { coverIcon } from "#lib/library/coverIcons.ts";

  /**
   * A notebook's cover filling its well (the parent is `relative` and gives
   * the size and shape): the picture, else the colour, else a neutral surface,
   * and with both a spine in the colour on the left. With `title`, a plate
   * below the card's corner buttons holds the icon, the title and a smaller
   * subtitle. Without a title (a list row, a picker) the icon alone sits in
   * the middle. Draw it only when `hasCover(...)` (a card) or `hasCoverLook(...)`
   * (a small tile); otherwise the notebook keeps its first-page preview or icon.
   */
  let {
    color,
    image,
    title,
    subtitle,
    icon,
    small = false,
  }: {
    color?: string | null;
    image?: string | null;
    title?: string;
    subtitle?: string | null;
    icon?: string | null;
    /** In a list row: a thinner spine, and a smaller icon. */
    small?: boolean;
  } = $props();

  const key = $derived(coverColor(color));
  const glyph = $derived(coverIcon(icon));
</script>

<div class={["absolute inset-0", !image && (key ? COVER_BG[key] : "bg-base-2")]}>
  {#if image}
    <img src={image} alt="" draggable="false" class="w-full h-full object-cover" />
    {#if key}
      <span class={["absolute inset-y-0 left-0", small ? "w-1" : "w-2", COVER_BG[key]]}></span>
    {/if}
  {/if}
  {#if title}
    <span
      class="absolute inset-x-3 top-12 rounded-lg bg-base-1/85 backdrop-blur-sm px-2 py-1.5 flex flex-col items-center gap-0.5 text-center text-content-1"
    >
      {#if glyph}
        {@const Glyph = glyph.icon}
        <Glyph size={20} />
      {/if}
      <span class="font-display text-sm font-semibold line-clamp-3 break-words">{title}</span>
      {#if subtitle}
        <span class="text-xs text-content-2 line-clamp-2 break-words">{subtitle}</span>
      {/if}
    </span>
  {:else if glyph}
    {@const Glyph = glyph.icon}
    <span class="absolute inset-0 grid place-items-center pointer-events-none">
      <span class={["grid place-items-center rounded-full bg-base-1/85 backdrop-blur-sm text-content-1", small ? "w-7 h-7" : "w-9 h-9"]}>
        <Glyph size={small ? 16 : 20} />
      </span>
    </span>
  {/if}
</div>
