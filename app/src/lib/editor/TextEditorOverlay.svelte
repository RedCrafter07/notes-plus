<script lang="ts">
  import { untrack } from "svelte";
  import { matchesShortcut, parseShortcut } from "#lib/commands/shortcuts.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { textEditor, type InlineFormat, type TextDraft } from "./state/textEditor.svelte";
  import { mathEditor } from "./state/mathEditor.svelte";
  import { resolveFontFamily, TEXT_FONT_FAMILY, TEXT_LINE_HEIGHT } from "./text";
  import { domToRichText, hydrateRichDom, isSafeCssValue, querySelectionStyle } from "./richDom";
  import { mathEpoch } from "./render/mathEpoch.svelte";
  import { cleanInlineLatex, decideInlineApply } from "./math/inlineMath";
  import { ATOM_SELECTOR, createMathAtom, guardAtom, markSelectedAtoms, rehydrateAtoms, renderAtom } from "./math/mathAtom";
  import { getMathShape } from "./render/math";

  let el = $state<HTMLDivElement>();
  const zoom = $derived(contentManager.zoom);
  const d = $derived(textEditor.draft);
  const pos = $derived(d ? canvasManager.translateToAbsolute(d) : undefined);

  /** Alt+= (OneNote's equation key). On a German layout "=" is Shift+0, so both are the same key. */
  const FORMULA_KEYS = [parseShortcut("Alt+="), parseShortcut("Alt+Shift+=")];

  /** Tracks which draft instance has been hydrated into `el.innerHTML`. */
  let hydratedDraft: TextDraft | undefined;

  function syncFromDom() {
    if (!el || !textEditor.draft) return;
    const { text, runs } = domToRichText(el, {
      color: textEditor.draft.color,
      fontSize: textEditor.draft.fontSize,
      fontFamily: textEditor.draft.fontFamily,
    });
    textEditor.draft.text = text;
    textEditor.draft.runs = runs;
    textEditor.activeStyle = querySelectionStyle(el);
  }

  function hasNonCollapsedSelection(): Range | null {
    if (!el) return null;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return null;
    return range;
  }

  /** The selection inside the box, or the caret at its end: a range the box can return to. */
  function savedRange(root: HTMLElement): Range {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && root.contains(sel.anchorNode)) return sel.getRangeAt(0).cloneRange();
    const range = document.createRange();
    range.selectNodeContents(root);
    range.collapse(false);
    return range;
  }

  /** Puts focus and the caret back in the box, as a formula popover closes. */
  function restoreBox(range: Range) {
    if (!el) return;
    el.focus();
    if (!el.contains(range.startContainer)) return;
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  /** The popover's anchor: the range's rect, or the box when the range has none (a caret at an edge). */
  function anchorOf(range: Range): DOMRect {
    const rect = range.getBoundingClientRect();
    return rect.width || rect.height ? rect : el!.getBoundingClientRect();
  }

  /** The caret just after `node`. */
  function caretAfter(node: Node): Range {
    const range = document.createRange();
    range.setStartAfter(node);
    range.collapse(true);
    return range;
  }

  /**
   * Stores a formula at `target` (the range it replaces: the caret, the selection,
   * or the atom being edited). Returns `false` when the popover must stay open. A
   * forced store (the box is closing) always writes, and leaves focus where it is
   * unless the box is still open. The atom is put in by `insertHTML`, so Ctrl+Z
   * takes it back, and its picture is drawn from its shape once it is in.
   */
  function storeInline(
    target: Range,
    source: string,
    existing: HTMLElement | undefined,
    forced: boolean,
    restore: Range,
  ): boolean {
    if (!el) return true;
    const latex = cleanInlineLatex(source);
    const state = latex ? getMathShape(latex, true) : undefined;
    const decision = decideInlineApply(latex, {
      existing: !!existing,
      unchanged: !!existing && existing.dataset.latex === latex,
      failed: state?.status === "failed" ? state.error : undefined,
      forced,
    });
    if (decision.kind === "keepOpen") return false;
    if (decision.kind === "nothing") {
      if (!forced) restoreBox(restore);
      return true;
    }

    el.focus();
    const sel = window.getSelection();
    const select = (range: Range) => {
      sel?.removeAllRanges();
      sel?.addRange(range);
    };

    if (decision.kind === "remove") {
      const range = document.createRange();
      range.selectNode(existing!);
      select(range);
      if (!document.execCommand("delete", false)) existing!.remove();
      syncFromDom();
      if (!forced) restoreBox(restore);
      return true;
    }

    const atom = createMathAtom(latex);
    // A marker finds the atom again after insertHTML, which may move or re-parse it.
    atom.dataset.rnNew = "";
    select(target);
    let inserted = document.execCommand("insertHTML", false, atom.outerHTML)
      ? el.querySelector<HTMLElement>("[data-rn-new]")
      : null;
    if (!inserted) {
      target.deleteContents();
      target.insertNode(atom);
      inserted = atom;
    }
    inserted.removeAttribute("data-rn-new");
    renderAtom(inserted, (c) => canvasManager.inkShown(c));
    guardAtom(inserted);
    syncFromDom();
    if (forced) return true;
    restoreBox(caretAfter(inserted));
    return true;
  }

  /** Formula at the caret, or replacing the selection, from the Formula button or Alt+=. */
  function insertMath() {
    if (!el || !textEditor.draft || mathEditor.inline) return;
    const range = savedRange(el);
    mathEditor.openInline({
      latex: range.collapsed ? "" : cleanInlineLatex(range.toString()),
      anchor: anchorOf(range),
      apply: (source, forced) => storeInline(range, source, undefined, forced, range),
      cancel: () => restoreBox(range),
      isOwnFocus: (t) => !!el && t === el,
    });
  }

  /** Tap on a formula in the box: the same popover, at the atom, replacing or removing it. */
  function editAtom(atom: HTMLElement) {
    if (!el || !textEditor.draft || mathEditor.inline) return;
    const target = document.createRange();
    target.selectNode(atom);
    const after = caretAfter(atom);
    mathEditor.openInline({
      latex: atom.dataset.latex ?? "",
      anchor: atom.getBoundingClientRect(),
      apply: (source, forced) => storeInline(target, source, atom, forced, after),
      cancel: () => restoreBox(after),
      isOwnFocus: (t) => !!el && t === el,
    });
  }

  /** Where the last press began, so a drag that ends on a formula is not taken for a tap. */
  let pressAt: { x: number; y: number } | undefined;
  const TAP_SLOP = 6;

  /** A tap on a formula opens it; a press that moved (a drag-select) does not. */
  function onBoxClick(e: MouseEvent) {
    const moved = pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > TAP_SLOP;
    pressAt = undefined;
    if (moved || !(e.target instanceof Element)) return;
    const atom = e.target.closest<HTMLElement>(ATOM_SELECTOR);
    if (atom && el?.contains(atom)) editAtom(atom);
  }

  function wrapSelectionSpan(
    configure: (span: HTMLSpanElement) => void,
    clearDescendant: (child: HTMLElement) => void,
  ): boolean {
    const range = hasNonCollapsedSelection();
    if (!range || !el) return false;
    if (document.activeElement !== el) el.focus();
    const span = document.createElement("span");
    configure(span);
    const fragment = range.cloneContents();
    for (const child of fragment.querySelectorAll<HTMLElement>("*")) {
      clearDescendant(child);
    }
    span.appendChild(fragment);
    const marker = `rn-fmt-${Math.random().toString(36).slice(2)}`;
    span.setAttribute("data-rn-marker", marker);
    // Insert via execCommand so the formatting change is recorded in the text box's own undo stack.
    const inserted = document.execCommand("insertHTML", false, span.outerHTML);
    if (!inserted) {
      span.removeAttribute("data-rn-marker");
      range.deleteContents();
      range.insertNode(span);
    }
    const targets = [...el.querySelectorAll<HTMLElement>(`[data-rn-marker="${marker}"]`)];
    if (targets.length === 0 && !inserted) targets.push(span);
    for (const node of targets) node.removeAttribute("data-rn-marker");
    if (targets.length > 0) {
      const sel = window.getSelection();
      if (sel) {
        const next = document.createRange();
        next.setStartBefore(targets[0]);
        next.setEndAfter(targets[targets.length - 1]);
        sel.removeAllRanges();
        sel.addRange(next);
      }
    }
    syncFromDom();
    return true;
  }

  function execFormat(fmt: InlineFormat) {
    if (!el || !textEditor.draft) return;
    if (document.activeElement !== el) el.focus();
    const cmd = fmt === "strikethrough" ? "strikeThrough" : fmt;
    document.execCommand(cmd, false);
    syncFromDom();
  }

  // Register bridge so Toolbar buttons can format the active selection.
  $effect(() => {
    if (!d) {
      textEditor.registerBridge(undefined);
      hydratedDraft = undefined;
      return;
    }
    textEditor.registerBridge({
      toggleFormat: execFormat,
      insertMath,
      settleInline() {
        mathEditor.commitInline(true);
      },
      applyColor(color: string) {
        return wrapSelectionSpan(
          (span) => {
            span.dataset.color = color;
            span.style.color = canvasManager.inkShown(color);
          },
          (child) => {
            delete child.dataset.color;
            child.style.removeProperty("color");
          },
        );
      },
      applyFontSize(size: number) {
        return wrapSelectionSpan(
          (span) => {
            span.dataset.fontSize = String(size);
            span.style.fontSize = `${size * contentManager.zoom}px`;
          },
          (child) => {
            delete child.dataset.fontSize;
            child.style.removeProperty("font-size");
          },
        );
      },
      applyFontFamily(family: string) {
        return wrapSelectionSpan(
          (span) => {
            span.dataset.fontFamily = family;
            span.style.fontFamily = resolveFontFamily(family);
          },
          (child) => {
            delete child.dataset.fontFamily;
            child.style.removeProperty("font-family");
          },
        );
      },
    });
    return () => {
      textEditor.registerBridge(undefined);
      // A box that closes without storing its formula (a route that drops the draft) drops it too.
      mathEditor.inline = undefined;
    };
  });

  // A formula's picture is drawn when its shape arrives (`mathEpoch`), and the box's atoms follow the state.
  $effect(() => {
    mathEpoch();
    if (el && d) untrack(() => rehydrateAtoms(el!, (c) => canvasManager.inkShown(c)));
  });

  // Hydrate contenteditable DOM when a new draft opens and focus at the end.
  $effect(() => {
    if (!d || !el || hydratedDraft === d) return;
    hydratedDraft = d;
    const initialZoom = untrack(() => contentManager.zoom);
    hydrateRichDom(
      el,
      d.text,
      d.runs,
      { color: d.color, fontSize: d.fontSize, fontFamily: d.fontFamily },
      initialZoom,
      (c) => canvasManager.inkShown(c),
    );
    el.focus();
    const sel = window.getSelection();
    if (sel) {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    textEditor.activeStyle = querySelectionStyle(el);
  });

  // Keep inline font-size spans scaled with zoom while editing.
  $effect(() => {
    const z = zoom;
    if (!el || !d) return;
    for (const span of el.querySelectorAll<HTMLElement>("[data-font-size]")) {
      const sz = Number(span.dataset.fontSize);
      if (Number.isFinite(sz) && sz > 0) span.style.fontSize = `${sz * z}px`;
    }
  });

  // Keep inline coloured spans adapted when dark-paper mode changes while editing.
  $effect(() => {
    if (!el || !d) return;
    // Touch reactive ink adaptation so this re-runs on theme/paper changes.
    void canvasManager.inkShown(d.color);
    for (const span of el.querySelectorAll<HTMLElement>("[data-color]")) {
      if (span.dataset.color) span.style.color = canvasManager.inkShown(span.dataset.color);
    }
  });

  // Track caret/selection changes so toolbar toggles stay in sync.
  $effect(() => {
    if (!d || !el) return;
    const node = el;
    const onSelectionChange = () => {
      if (document.activeElement === node) {
        textEditor.activeStyle = querySelectionStyle(node);
        markSelectedAtoms(node);
      }
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  });

  // Drag the right edge to change the wrap width.
  let resizing: { startX: number; startY: number; startWidth: number } | undefined;
  function resizeStart(e: PointerEvent) {
    if (!d) return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    resizing = { startX: e.clientX, startY: e.clientY, startWidth: d.width };
  }
  function resizeMove(e: PointerEvent) {
    if (!resizing || !textEditor.draft) return;
    const r = textEditor.draft.rotation ?? 0;
    const delta =
      (e.clientX - resizing.startX) * Math.cos(r) +
      (e.clientY - resizing.startY) * Math.sin(r);
    textEditor.draft.width = Math.max(40, resizing.startWidth + delta / zoom);
  }
</script>

{#if d && pos}
  <div
    data-ui="true"
    class="absolute"
    style="left: {pos.x}px; top: {pos.y}px; width: {d.width * zoom}px;{d.rotation ? ` transform: rotate(${d.rotation}rad); transform-origin: center;` : ''}"
  >
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      bind:this={el}
      contenteditable="true"
      role="textbox"
      aria-multiline="true"
      aria-label="Edit text"
      tabindex="0"
      spellcheck="true"
      data-placeholder="Type…"
      class="block w-full min-h-[1.35em] bg-transparent p-0 m-0 border-0 outline-1 outline-dashed outline-primary/70 outline-offset-4 empty:before:content-[attr(data-placeholder)] empty:before:opacity-40 empty:before:pointer-events-none"
      style:font-family={isSafeCssValue(resolveFontFamily(d.fontFamily)) ? resolveFontFamily(d.fontFamily) : TEXT_FONT_FAMILY}
      style:font-size="{d.fontSize * zoom}px"
      style:line-height={TEXT_LINE_HEIGHT}
      style:color={isSafeCssValue(canvasManager.inkShown(d.color)) ? canvasManager.inkShown(d.color) : undefined}
      style:text-align={d.align}
      style:white-space="pre-wrap"
      style:overflow-wrap="anywhere"
      oninput={syncFromDom}
      onpointerdown={(e) => (pressAt = { x: e.clientX, y: e.clientY })}
      onclick={onBoxClick}
      onpaste={(e) => {
        e.preventDefault();
        const plain = e.clipboardData?.getData("text/plain") ?? "";
        if (plain) document.execCommand("insertText", false, plain);
        syncFromDom();
      }}
      onblur={() => {
        // Focus is in a formula's popover while one is open: the popover decides when the box closes.
        if (mathEditor.inline) return;
        syncFromDom();
        textEditor.commit();
      }}
      onkeydown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          el?.blur();
          return;
        }
        if (e.altKey && !e.isComposing && FORMULA_KEYS.some((s) => matchesShortcut(e, s))) {
          e.preventDefault();
          e.stopPropagation();
          insertMath();
          return;
        }
        if (e.ctrlKey || e.metaKey) {
          const k = e.key.toLowerCase();
          if (k === "b") {
            e.preventDefault();
            e.stopPropagation();
            execFormat("bold");
            return;
          }
          if (k === "i") {
            e.preventDefault();
            e.stopPropagation();
            execFormat("italic");
            return;
          }
          if (k === "u") {
            e.preventDefault();
            e.stopPropagation();
            execFormat("underline");
            return;
          }
          if (e.shiftKey && k === "x") {
            e.preventDefault();
            e.stopPropagation();
            execFormat("strikethrough");
            return;
          }
          // Ctrl+Z/Y should undo typing, not the canvas.
          if (k === "z" || k === "y") e.stopPropagation();
        }
      }}
    ></div>
    <!-- Width handle: wide enough to hit with a finger. -->
    <button
      type="button"
      tabindex="-1"
      aria-label="Resize text box"
      class="absolute top-0 -right-5 w-6 h-full flex items-center justify-center cursor-ew-resize touch-none"
      onmousedown={(e) => e.preventDefault()}
      onpointerdown={resizeStart}
      onpointermove={resizeMove}
      onpointerup={() => (resizing = undefined)}
      onpointercancel={() => (resizing = undefined)}
    >
      <span class="w-1.5 h-6 rounded-full bg-primary/80"></span>
    </button>
  </div>
{/if}
