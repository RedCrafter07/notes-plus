<script lang="ts">
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { mathEditor } from "./state/mathEditor.svelte";
  import { textEditor } from "./state/textEditor.svelte";
  import { blockPopoverPlacement, mathBlockSize } from "./math/mathEdit";
  import { mathPlacement } from "./math/mathShape";
  import { cleanInlineLatex, inlinePopoverPlacement } from "./math/inlineMath";
  import { insertSnippet, nextSlot, SYMBOL_TABS, type PaletteItem } from "./math/mathSnippets";
  import { getMathShape, MATH_TEXT_FONT, type MathState } from "./render/math";
  import { t } from "#lib/i18n/index.svelte.ts";

  const POPOVER_WIDTH = 352;
  // The popover is placed so this much of it fits above the keyboard; its palette scrolls in what is left.
  const POPOVER_MIN_HEIGHT = 200;

  const zoom = $derived(contentManager.zoom);
  const d = $derived(mathEditor.draft);
  // A formula open in a text box (`mathEditor.inline`) shares this popover, placed at its atom.
  const inline = $derived(mathEditor.inline);
  const pos = $derived(d ? canvasManager.translateToAbsolute(d) : undefined);
  // A zero-size anchor at the canvas's top left: its window position is the origin that `pos` is measured from.
  let canvasOrigin = $state<HTMLElement>();

  const blockStatus = $derived(d ? mathEditor.preview : undefined);
  const shape = $derived(blockStatus?.status === "ready" ? blockStatus.shape : undefined);
  const size = $derived(shape && d ? mathBlockSize(shape, d.fontSize) : undefined);
  const matrix = $derived(
    shape && size && d ? mathPlacement(shape, { x: 0, y: 0, width: size.width, height: size.height }, d.fontSize) : undefined,
  );

  // Typeset as inline (the text's style): the popover's error and its preview. The preview is the source
  // that is stored (cleanInlineLatex), so what the author sees is what the box draws.
  const inlineSource = $derived(inline ? cleanInlineLatex(inline.latex) : "");
  const inlineStatus = $derived<MathState | undefined>(inlineSource ? getMathShape(inlineSource, true) : undefined);
  const inlineShape = $derived(inlineStatus?.status === "ready" ? inlineStatus.shape : undefined);
  const status = $derived(inline ? inlineStatus : blockStatus);
  const latex = $derived(inline ? inline.latex : (d?.latex ?? ""));
  const committing = $derived(!inline && !!d?.committing);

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

  /**
   * Both popovers are `fixed`, in window pixels. A block formula's position is
   * canvas-relative, so the canvas's window origin is added (the canvas does not
   * start at the window's top). Below the formula when it fits above the keyboard,
   * else above it; kept on the left edge too. The popover never reaches past the
   * visible part of the window: `maxHeight` is what is left under its top, and the
   * palette scrolls in that. A text box's formula is placed under its atom instead.
   * The origin is read here, so it is current whenever the popover is placed.
   */
  const popover = $derived.by(() => {
    if (inline) return inlinePopoverPlacement(inline.anchor, viewport, POPOVER_WIDTH, POPOVER_MIN_HEIGHT);
    if (!d || !pos || !canvasOrigin) return undefined;
    const h = (size?.height ?? d.fontSize) * zoom;
    return blockPopoverPlacement(pos, canvasOrigin.getBoundingClientRect(), h, viewport, POPOVER_WIDTH, POPOVER_MIN_HEIGHT);
  });

  let input = $state<HTMLTextAreaElement>();
  $effect(() => {
    if (input && (d || inline)) input.focus();
  });

  let tabId = $state(SYMBOL_TABS[0].id);
  const tab = $derived(SYMBOL_TABS.find((t) => t.id === tabId) ?? SYMBOL_TABS[0]);

  /**
   * A symbol goes in at the caret, and the caret moves into its first empty
   * slot. The textarea keeps focus (the palette cancels the press), so the
   * on-screen keyboard stays up, and the caret is set here, because a
   * re-render would otherwise move it to the end.
   */
  function insertSymbol(item: PaletteItem) {
    const el = input;
    if (!el || committing) return;
    const edit = insertSnippet(el.value, el.selectionStart, el.selectionEnd, item.latex);
    mathEditor.setLatex(edit.text);
    el.value = edit.text;
    el.setSelectionRange(edit.caret, edit.caret);
  }

  /** A press on the palette, Done or Cancel must not take focus from the textarea (a text box's formula closes on that). */
  function keepFocus(e: Event) {
    e.preventDefault();
  }

  function done() {
    if (inline) mathEditor.commitInline(false);
    else mathEditor.commit();
  }

  function cancel() {
    if (inline) mathEditor.cancelInline();
    else mathEditor.cancel();
  }

  /**
   * Focus left the textarea. Into the text box: the formula is stored and the box
   * keeps it open. Anywhere else: the formula is stored and the text box closes,
   * as tapping outside a text box does.
   */
  function onInlineBlur(e: FocusEvent) {
    const edit = mathEditor.inline;
    if (!edit) return;
    const stays = edit.isOwnFocus(e.relatedTarget);
    mathEditor.commitInline(true);
    if (!stays) textEditor.commit();
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cancel();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      done();
      return;
    }
    // Tab jumps between the empty {} of a template; with none left, it moves focus as usual.
    if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing) {
      const el = e.currentTarget as HTMLTextAreaElement;
      const caret = nextSlot(el.value, e.shiftKey ? el.selectionStart : el.selectionEnd, !e.shiftKey);
      if (caret === undefined) return;
      e.preventDefault();
      el.setSelectionRange(caret, caret);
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

<span bind:this={canvasOrigin} class="absolute top-0 left-0 w-0 h-0 pointer-events-none" aria-hidden="true"></span>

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

{#if popover && (d || inline)}
  <div
    data-ui="true"
    class="fixed z-40 flex flex-col gap-2 p-3 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 overflow-hidden"
    style="left: {popover.left}px; top: {popover.top}px; width: {popover.width}px; max-height: {popover.maxHeight}px;"
  >
    {#if inline && inlineShape}
      <!-- How the formula will read in the text, in the popover's own colour. -->
      <svg
        class="shrink-0 h-10 w-full text-content-1 overflow-visible"
        viewBox="{inlineShape.bounds.x0} {inlineShape.bounds.y0} {inlineShape.bounds.x1 - inlineShape.bounds.x0} {inlineShape.bounds.y1 - inlineShape.bounds.y0}"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        {#each inlineShape.parts as part, i (i)}
          <path d={part.d} fill="currentColor" />
        {/each}
        {#each inlineShape.texts as t, i (i)}
          <text x={t.x} y={t.y} font-size={t.size} font-family={MATH_TEXT_FONT} fill="currentColor">{t.text}</text>
        {/each}
      </svg>
    {/if}

    <textarea
      bind:this={input}
      value={latex}
      oninput={(e) => mathEditor.setLatex(e.currentTarget.value)}
      onkeydown={onKey}
      onblur={inline ? onInlineBlur : undefined}
      readonly={committing}
      rows="3"
      spellcheck="false"
      autocapitalize="off"
      autocomplete="off"
      aria-label={t("editor.math.source")}
      placeholder={"\\frac{a}{b} + x^2"}
      class="shrink-0 block w-full min-h-[4.5rem] rounded-xl bg-base-2 border-2 border-transparent focus:border-primary outline-none px-3 py-2 font-mono text-sm text-content-1 resize-y"
    ></textarea>

    {#if status?.status === "failed"}
      <p class="shrink-0 text-xs text-destructive break-words" role="alert">{status.error}</p>
    {/if}

    <!-- Symbols and templates for pen and touch. The grid scrolls when the window is short. -->
    <div class="min-h-0 flex flex-col gap-2">
      <div class="shrink-0 flex flex-wrap gap-1" role="tablist" aria-label={t("editor.math.symbol-groups")}>
        {#each SYMBOL_TABS as t (t.id)}
          <button
            type="button"
            role="tab"
            aria-selected={tab.id === t.id}
            onpointerdown={keepFocus}
            onmousedown={keepFocus}
            onclick={() => (tabId = t.id)}
            class="h-8 px-2.5 rounded-lg text-sm font-semibold active:scale-95 transition-all {tab.id === t.id
              ? toggleOn
              : toggleOff}"
          >
            {t.label}
          </button>
        {/each}
      </div>
      <div class="min-h-0 overflow-y-auto touch-pan-y">
        <div class="grid grid-cols-[repeat(auto-fill,2.75rem)] gap-1" role="group" aria-label={tab.label}>
          {#each tab.items as item (item.name)}
            <button
              type="button"
              title={item.name}
              aria-label={item.name}
              disabled={committing}
              onpointerdown={keepFocus}
              onmousedown={keepFocus}
              onclick={() => insertSymbol(item)}
              class="w-11 h-11 grid place-items-center rounded-xl text-lg text-content-1 hover:bg-overlay/30 active:scale-90 transition-all disabled:opacity-30 disabled:pointer-events-none"
            >
              {item.glyph}
            </button>
          {/each}
        </div>
      </div>
    </div>

    <div class="shrink-0 flex items-center gap-2">
      {#if !inline && d}
        <div class="flex items-center gap-1" role="group" aria-label={t("editor.math.style")}>
          <button
            type="button"
            aria-pressed={!d.inline}
            onclick={() => mathEditor.setInline(false)}
            class="h-10 px-3 rounded-xl text-sm font-semibold active:scale-95 transition-all {!d.inline ? toggleOn : toggleOff}"
          >
            {t("editor.math.display")}
          </button>
          <button
            type="button"
            aria-pressed={d.inline}
            onclick={() => mathEditor.setInline(true)}
            class="h-10 px-3 rounded-xl text-sm font-semibold active:scale-95 transition-all {d.inline ? toggleOn : toggleOff}"
          >
            {t("editor.math.inline")}
          </button>
        </div>
      {/if}
      <span class="flex-1"></span>
      <button
        type="button"
        onpointerdown={keepFocus}
        onmousedown={keepFocus}
        onclick={cancel}
        class="h-10 px-3 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all"
      >
        {t("editor.math.cancel")}
      </button>
      <button
        type="button"
        disabled={committing}
        onpointerdown={keepFocus}
        onmousedown={keepFocus}
        onclick={done}
        class="h-10 px-4 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all disabled:opacity-50"
      >
        {t("editor.math.done")}
      </button>
    </div>
  </div>
{/if}
