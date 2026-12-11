<script lang="ts" generics="T extends string | number">
  import { highlightStyle, keyTarget, tabStop, type SegmentOption } from "./segmented.ts";

  /*
   * Two to five options in one row, one of them chosen, with a highlight that
   * slides to the chosen one (docs/agents/style.md, "Segmented control").
   * `kind="tabs"` switches a view; `kind="radio"` picks a setting. Arrow keys
   * move the focus and choose at once, as the ARIA pattern asks.
   */
  let {
    options,
    value = $bindable(),
    kind = "tabs",
    label,
    columns,
    class: className = "w-full bg-base-2",
    onchange,
  }: {
    options: SegmentOption<T>[];
    /** The chosen option's id. Null, or an id with no option, highlights nothing. */
    value?: T | null;
    kind?: "tabs" | "radio";
    /** Names the group for screen readers. */
    label: string;
    /** Options per row, for a grid such as 2 × 2. Default: one row. */
    columns?: number;
    /** Every class of the track, so the width and colour are the caller's: the default is full width on `bg-base-2`. */
    class?: string;
    onchange?: (id: T) => void;
  } = $props();

  const cols = $derived(columns ?? options.length);
  const index = $derived(options.findIndex((o) => o.id === value));
  const disabled = $derived(options.map((o) => !!o.disabled));
  const stop = $derived(tabStop(index, disabled));

  let buttons: HTMLButtonElement[] = [];

  const NAV_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];

  function choose(i: number) {
    const id = options[i].id;
    value = id;
    onchange?.(id);
  }

  function onkeydown(e: KeyboardEvent) {
    const from = buttons.indexOf(e.target as HTMLButtonElement);
    if (from < 0 || !NAV_KEYS.includes(e.key)) return;
    e.preventDefault();
    const to = keyTarget(from, e.key, disabled, cols);
    if (to === from) return;
    buttons[to].focus();
    choose(to);
  }
</script>

<div
  class={["p-1 rounded-xl shrink-0", className]}
  role={kind === "tabs" ? "tablist" : "radiogroup"}
  aria-label={label}
  {onkeydown}
>
  <div
    class="relative grid tracking-wide text-center font-semibold"
    style="grid-template-columns: repeat({cols}, minmax(0, 1fr));"
  >
    {#if index >= 0}
      {@const h = highlightStyle(index, options.length, cols)}
      <div
        class="rounded-lg bg-overlay/20 absolute transition-all duration-100"
        style="left: {h.left}%; top: {h.top}%; width: {h.width}%; height: {h.height}%;"
      ></div>
    {/if}
    {#each options as o, i (o.id)}
      <button
        bind:this={buttons[i]}
        type="button"
        role={kind === "tabs" ? "tab" : "radio"}
        aria-selected={kind === "tabs" ? i === index : undefined}
        aria-checked={kind === "radio" ? i === index : undefined}
        tabindex={i === stop ? 0 : -1}
        disabled={o.disabled}
        title={o.title}
        class="relative rounded-lg p-2 flex flex-row items-center justify-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-30 disabled:pointer-events-none"
        onclick={() => choose(i)}
      >
        {#if o.icon}<o.icon size={18} />{/if}
        {o.label}
      </button>
    {/each}
  </div>
</div>
