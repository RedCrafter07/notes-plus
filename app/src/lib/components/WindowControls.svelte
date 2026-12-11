<script lang="ts">
  import { platformWindow } from "#lib/platform/index.ts";
  import { IconCopy, IconMinus, IconSquare, IconX } from "@tabler/icons-svelte";
  import { onMount } from "svelte";

  /*
   * Minimise / maximise / close for the merged title bar. Closing goes
   * through the normal close request, so the unsaved-changes check in the
   * root layout still runs.
   */
  let maximized = $state(false);

  onMount(() => {
    let unlisten: (() => void) | undefined;
    (async () => {
      maximized = await platformWindow.isMaximized();
      unlisten = await platformWindow.onResized(async () => {
        maximized = await platformWindow.isMaximized();
      });
    })();
    return () => unlisten?.();
  });

  // As tall as the tab bar's other buttons, so the bar reads as one row.
  const btn =
    "w-9 sm:w-11 h-full grid place-items-center rounded-xl text-content-2 hover:text-content-1 active:scale-90 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  // The icons are smaller than the tab bar's own: these glyphs fill their box
  // and look heavy at the same size.
</script>

<div class="flex flex-row gap-1 h-full shrink-0" role="group" aria-label="Window">
  <button class="{btn} hover:bg-overlay/30" onclick={() => platformWindow.minimize()} aria-label="Minimise" title="Minimise">
    <IconMinus size={18} />
  </button>
  <button
    class="{btn} hover:bg-overlay/30"
    onclick={() => platformWindow.toggleMaximize()}
    aria-label={maximized ? "Restore" : "Maximise"}
    title={maximized ? "Restore" : "Maximise"}
  >
    {#if maximized}
      <IconCopy size={16} class="-scale-x-100" />
    {:else}
      <IconSquare size={15} />
    {/if}
  </button>
  <button
    class="{btn} hover:bg-destructive hover:text-destructive-content"
    onclick={() => platformWindow.close()}
    aria-label="Close"
    title="Close"
  >
    <IconX size={18} />
  </button>
</div>
