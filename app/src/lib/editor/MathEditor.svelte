<script lang="ts">
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { mathEditor } from "./state/mathEditor.svelte";
  import { mathBlockSize } from "./math/mathEdit";
  import { mathPlacement } from "./math/mathShape";
  import { MATH_TEXT_FONT } from "./render/math";

  // The popover is about this wide, and this tall, for keeping it on screen.
  const POPOVER_WIDTH = 352;
  const POPOVER_HEIGHT = 240;

  const zoom = $derived(contentManager.zoom);
  const d = $derived(mathEditor.draft);
  const pos = $derived(d ? canvasManager.translateToAbsolute(d) : undefined);
  const status = $derived(mathEditor.preview);
  const shape = $derived(status?.status === "ready" ? status.shape : undefined);
  const size = $derived(shape && d ? mathBlockSize(shape, d.fontSize) : undefined);
  const matrix = $derived(
    shape && size && d ? mathPlacement(shape, { x: 0, y: 0, width: size.width, height: size.height }, d.fontSize) : undefined,
  );

  // The visible part of the window: the on-screen keyboard takes the bottom of it.
  let viewport = $state({ top: 0, height: 0, width: 0 });
  $effect(() => {
    const vv = window.visualViewport;
    const read = () => {
      viewport = {
        top: vv?.offsetTop ?? 0,
        height: vv?.height ?? window.innerHeight,
        width: vv?.width ?? window.innerWidth,
      };
    };
    read();
    window.addEventListener("resize", read);
    vv?.addEventListener("resize", read);
    vv?.addEventListener("scroll", read);
    return () => {
      window.removeEventListener("resize", read);
      vv?.removeEventListener("resize", read);
      vv?.removeEventListener("scroll", read);
    };
  });

  /** Below the formula when it fits above the keyboard, else above it; kept on the left edge too. */
  const popAt = $derived.by(() => {
    if (!d || !pos) return undefined;
    const h = (size?.height ?? d.fontSize) * zoom;
    const below = pos.y + h + 12;
    const bottom = viewport.top + viewport.height - 12;
    const top = Math.max(viewport.top + 12, Math.min(below, bottom - POPOVER_HEIGHT));
    const left = Math.max(12, Math.min(pos.x, viewport.width - POPOVER_WIDTH - 12));
    return { left, top };
  });

  let input = $state<HTMLTextAreaElement>();
  $effect(() => {
    if (input && d) input.focus();
  });

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      mathEditor.cancel();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      mathEditor.commit();
      return;
    }
    // Ctrl+Z and Ctrl+Y undo typing here, not the note.
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y")) {
      e.stopPropagation();
    }
  }

  const toggleOn = "bg-primary/15 text-primary";
  const toggleOff = "text-content-2 hover:bg-overlay/30 hover:text-content-1";
</script>

<!-- The formula as it will be drawn, at its true place and zoom. Its markup is SVG paths from the typesetter, never HTML. -->
{#if d && pos && size && matrix && shape}
  <div
    data-ui="true"
    class="absolute pointer-events-none"
    style="left: {pos.x}px; top: {pos.y}px; width: {size.width * zoom}px; height: {size.height * zoom}px;{d.rotation
      ? ` transform: rotate(${d.rotation}rad); transform-origin: center;`
      : ''}"
  >
    <svg class="w-full h-full overflow-visible" viewBox="0 0 {size.width} {size.height}" aria-hidden="true">
      <g transform="matrix({matrix.join(' ')})">
        {#each shape.parts as part, i (i)}
          <path d={part.d} fill={canvasManager.inkShown(part.color ?? d.color)} />
        {/each}
        {#each shape.texts as t, i (i)}
          <text
            x={t.x}
            y={t.y}
            font-size={t.size}
            font-family={MATH_TEXT_FONT}
            fill={canvasManager.inkShown(t.color ?? d.color)}>{t.text}</text
          >
        {/each}
      </g>
    </svg>
  </div>
{/if}

{#if d && popAt}
  <div
    data-ui="true"
    class="absolute z-10 flex flex-col gap-2 p-3 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 w-[min(22rem,calc(100vw-1.5rem))]"
    style="left: {popAt.left}px; top: {popAt.top}px;"
  >
    <textarea
      bind:this={input}
      value={d.latex}
      oninput={(e) => mathEditor.setLatex(e.currentTarget.value)}
      onkeydown={onKey}
      readonly={d.committing}
      rows="3"
      spellcheck="false"
      autocapitalize="off"
      autocomplete="off"
      aria-label="LaTeX source"
      placeholder={"\\frac{a}{b} + x^2"}
      class="block w-full min-h-[4.5rem] rounded-xl bg-base-2 border-2 border-transparent focus:border-primary outline-none px-3 py-2 font-mono text-sm text-content-1 resize-y"
    ></textarea>

    {#if status?.status === "failed"}
      <p class="text-xs text-destructive break-words" role="alert">{status.error}</p>
    {/if}

    <div class="flex items-center gap-2">
      <div class="flex items-center gap-1" role="group" aria-label="Style">
        <button
          type="button"
          aria-pressed={!d.inline}
          onclick={() => mathEditor.setInline(false)}
          class="h-10 px-3 rounded-xl text-sm font-semibold active:scale-95 transition-all {!d.inline ? toggleOn : toggleOff}"
        >
          Display
        </button>
        <button
          type="button"
          aria-pressed={d.inline}
          onclick={() => mathEditor.setInline(true)}
          class="h-10 px-3 rounded-xl text-sm font-semibold active:scale-95 transition-all {d.inline ? toggleOn : toggleOff}"
        >
          Inline
        </button>
      </div>
      <span class="flex-1"></span>
      <button
        type="button"
        onclick={() => mathEditor.cancel()}
        class="h-10 px-3 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all"
      >
        Cancel
      </button>
      <button
        type="button"
        disabled={d.committing}
        onclick={() => mathEditor.commit()}
        class="h-10 px-4 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all disabled:opacity-50"
      >
        Done
      </button>
    </div>
  </div>
{/if}
