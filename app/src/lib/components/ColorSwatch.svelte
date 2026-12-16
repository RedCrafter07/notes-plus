<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { quintOut } from "svelte/easing";
  import { scale } from "svelte/transition";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { motionMs } from "#lib/util/motion.ts";
  import { portal } from "#lib/util/portal.ts";
  import { placeTooltip, type RectLike } from "#lib/util/tooltip.ts";
  import ColorPicker from "./ColorPicker.svelte";

  /*
   * A colour swatch that opens `ColorPicker` in a popover. Colours are always
   * picked this way, never with a native `<input type="color">`, whose dialog
   * differs on every platform. The popover is portaled to <body> so an
   * Overlay's clipping panel cannot cut it off. A pick updates `value` at
   * once; `onchange` fires once, when the popover closes, so one pick is one
   * undo step for the caller.
   */
  let {
    value = $bindable(),
    onchange,
  }: {
    value: string;
    onchange?: (v: string) => void | Promise<void>;
  } = $props();

  const GAP = 8;
  const MARGIN = 8;

  let open = $state(false);
  let button = $state<HTMLButtonElement>();
  let panel = $state<HTMLDivElement>();
  let panelSize = $state({ width: 0, height: 0 });
  let anchor = $state.raw<RectLike>({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
  // The colour when the popover opened: a pick is one that differs from it.
  let opened = "";

  const place = $derived(
    placeTooltip(
      anchor,
      panelSize,
      { width: window.innerWidth, height: window.innerHeight },
      GAP,
      MARGIN,
    ),
  );

  function measure() {
    if (button) anchor = button.getBoundingClientRect();
  }

  function show() {
    measure();
    opened = value;
    open = true;
  }

  /** Closes the popover; a changed colour is reported once, here. */
  function hide(restoreFocus = false) {
    if (!open) return;
    open = false;
    if (value !== opened) onchange?.(value);
    if (restoreFocus) button?.focus();
  }

  // The page can close while the popover is open: the pick still counts.
  onDestroy(() => {
    if (open && value !== opened) onchange?.(value);
  });

  // Opened by a click or a key, focus goes to the colour area, so the
  // keyboard and Escape work at once. (No focus on the hex field: a tap there
  // would bring up the on-screen keyboard.)
  $effect(() => {
    if (!open) return;
    tick().then(() => panel?.querySelector<HTMLElement>('[role="slider"]')?.focus());
  });

  function onKeyDown(e: KeyboardEvent) {
    // Captured at the window, so Escape closes only the popover, not the dialog it sits in.
    if (!open || e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    hide(true);
  }

  function onPointerDown(e: PointerEvent) {
    if (!open || !(e.target instanceof Node)) return;
    if (button?.contains(e.target) || panel?.contains(e.target)) return;
    hide();
  }

  function onMove() {
    if (open) measure();
  }
</script>

<svelte:window
  onkeydowncapture={onKeyDown}
  onpointerdowncapture={onPointerDown}
  onscrollcapture={onMove}
  onresize={onMove}
/>

<button
  bind:this={button}
  type="button"
  class="-m-1.5 w-9 h-9 grid place-items-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-90 transition-all"
  aria-label={t("common.color-swatch.label")}
  title={t("common.color-swatch.label")}
  aria-haspopup="dialog"
  aria-expanded={open}
  onclick={() => (open ? hide() : show())}
>
  <span class="w-6 h-6 rounded-full border-2 border-content-3" style="background-color: {value};"></span>
</button>

{#if open}
  <!-- data-ui keeps the canvas from taking presses here, if this is ever opened over it. -->
  <div
    bind:this={panel}
    use:portal
    bind:clientWidth={panelSize.width}
    bind:clientHeight={panelSize.height}
    data-ui="true"
    role="dialog"
    aria-label={t("common.color-swatch.label")}
    class="fixed z-[58] w-64 p-3 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10"
    style:left="{place.x}px"
    style:top="{place.y}px"
    transition:scale={{ duration: motionMs(120), start: 0.95, easing: quintOut }}
  >
    <ColorPicker compact bind:value />
  </div>
{/if}
