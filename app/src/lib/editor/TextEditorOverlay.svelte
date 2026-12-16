<script lang="ts">
  import { untrack } from "svelte";
  import { matchesShortcut, parseShortcut } from "#lib/commands/shortcuts.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { textEditor, type InlineFormat, type TextDraft } from "./state/textEditor.svelte";
  import { mathEditor } from "./state/mathEditor.svelte";
  import { resolveFontFamily, TEXT_FONT_FAMILY, TEXT_LINE_HEIGHT } from "./text";
  import { domToRichText, hydrateRichDom, isSafeCssValue, querySelectionStyle } from "./richDom";
  import { mathEpoch } from "./render/mathEpoch.svelte";
  import { cleanInlineLatex, decideInlineApply } from "./math/inlineMath";
  import {
    ATOM_SELECTOR,
    createMathAtom,
    guardAtom,
    keepAtomsWhole,
    markSelectedAtoms,
    rehydrateAtoms,
    renderAtom,
  } from "./math/mathAtom";
  import { findDollarMath, runsToDollarText, splitDollarMath, type DollarPiece } from "./math/dollarMath";
  import {
    MATH_CLIPBOARD_TYPE,
    clipboardRuns,
    needsMathClipboard,
    parseMathRuns,
    serializeMathRuns,
    type ClipboardRun,
  } from "./math/mathClipboard";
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

  /** A copy of the selection in the box, its ends moved out of any atom it starts or ends in (keepAtomsWhole). */
  function hasNonCollapsedSelection(): Range | null {
    if (!el) return null;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const live = sel.getRangeAt(0);
    if (!el.contains(live.commonAncestorContainer)) return null;
    const range = live.cloneRange();
    keepAtomsWhole(range);
    return range;
  }

  /** The runs of a range's contents, read as the box reads itself (a formula is its source, no `$`). */
  function runsOf(range: Range, draft: TextDraft): { holder: HTMLDivElement; runs: ClipboardRun[] } {
    const holder = document.createElement("div");
    holder.append(range.cloneContents());
    const rich = domToRichText(holder, { color: draft.color, fontSize: draft.fontSize, fontFamily: draft.fontFamily });
    return { holder, runs: clipboardRuns(rich) };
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
   * takes it back, and its picture is drawn from its shape once it is in. `opened`
   * is the source a new formula opened with (the selected text), see decideInlineApply.
   */
  function storeInline(
    target: Range,
    source: string,
    existing: HTMLElement | undefined,
    forced: boolean,
    restore: Range,
    opened?: string,
  ): boolean {
    if (!el) return true;
    const latex = cleanInlineLatex(source);
    const state = latex ? getMathShape(latex, true) : undefined;
    const decision = decideInlineApply(latex, {
      existing: !!existing,
      unchanged: !!existing && existing.dataset.latex === latex,
      failed: state?.status === "failed" ? state.error : undefined,
      forced,
      initial: opened,
    });
    if (decision.kind === "keepOpen") return false;
    if (decision.kind === "nothing") {
      if (!forced) restoreBox(restore);
      return true;
    }

    if (decision.kind === "remove") {
      el.focus();
      const range = document.createRange();
      range.selectNode(existing!);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      if (!document.execCommand("delete", false)) existing!.remove();
      syncFromDom();
      if (!forced) restoreBox(restore);
      return true;
    }

    const inserted = putAtom(el, target, latex);
    syncFromDom();
    if (forced) return true;
    restoreBox(caretAfter(inserted));
    return true;
  }

  /**
   * Puts a formula atom in place of `target` (the caret, the selection or the atom
   * being replaced) by insertHTML, so the box's own undo stack records it. Its
   * picture is drawn from its shape, which is ready or pending.
   */
  function putAtom(root: HTMLElement, target: Range, latex: string): HTMLElement {
    root.focus();
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(target);
    const atom = createMathAtom(latex);
    // A marker finds the atom again after insertHTML, which may move or re-parse it.
    atom.dataset.rnNew = "";
    let inserted = document.execCommand("insertHTML", false, atom.outerHTML)
      ? root.querySelector<HTMLElement>("[data-rn-new]")
      : null;
    if (!inserted) {
      target.deleteContents();
      target.insertNode(atom);
      inserted = atom;
    }
    inserted.removeAttribute("data-rn-new");
    renderAtom(inserted, (c) => canvasManager.inkShown(c));
    guardAtom(inserted);
    return inserted;
  }

  /**
   * A closing `$` typed after `$…$` turns that text into a formula. It is one
   * insertHTML, so a single Ctrl+Z gives back the literal text. Prices and
   * unmatched `$` stay text (dollarMath.ts).
   */
  function convertTypedDollar() {
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || !sel.isCollapsed) return;
    const node = sel.anchorNode;
    if (!node || node.nodeType !== Node.TEXT_NODE || !el.contains(node)) return;
    const text = node.textContent ?? "";
    const caret = sel.anchorOffset;
    const match = findDollarMath(text.slice(0, caret), text.slice(caret));
    if (!match) return;
    // A source that is only zero-width spaces is not a formula; the text stays.
    const latex = cleanInlineLatex(match.latex);
    if (!latex) return;
    const target = document.createRange();
    target.setStart(node, match.start);
    target.setEnd(node, caret);
    const atom = putAtom(el, target, latex);
    syncFromDom();
    restoreBox(caretAfter(atom));
  }

  function onInput(e: Event) {
    const input = e as InputEvent;
    if (input.inputType === "insertText" && input.data === "$" && !input.isComposing) convertTypedDollar();
    syncFromDom();
  }

  /**
   * Pasted text: each `$…$` becomes a formula atom, and the rest goes in as
   * escaped text. A copy from a text box comes with its runs (MATH_CLIPBOARD_TYPE),
   * which win over the plain text, so its formulas come back exactly. Text with no
   * formula is inserted as plain text, as it always was.
   */
  function pasteClipboard(data: DataTransfer | null) {
    const runs = parseMathRuns(data?.getData(MATH_CLIPBOARD_TYPE) ?? "");
    if (runs) {
      insertPieces(runs, runs.map((p) => (p.kind === "math" ? p.latex : p.text)).join(""));
      return;
    }
    const plain = data?.getData("text/plain") ?? "";
    if (!plain) return;
    const pieces = splitDollarMath(plain);
    insertPieces(pieces, plain);
  }

  /** The pieces in one insertHTML: formulas as atoms, the rest as escaped text. `plain` is what is inserted if that fails. */
  function insertPieces(pieces: DollarPiece[], plain: string) {
    if (!el || !plain) return;
    if (!pieces.some((p) => p.kind === "math")) {
      document.execCommand("insertText", false, plain);
      return;
    }
    el.focus();
    const holder = document.createElement("div");
    for (const p of pieces) {
      const latex = p.kind === "math" ? cleanInlineLatex(p.latex) : "";
      if (p.kind === "math" && latex) {
        const atom = createMathAtom(latex);
        atom.dataset.rnNew = "";
        holder.append(atom);
        continue;
      }
      // Text, a `$` left as text, and line breaks as <br>, which the box reads back as "\n".
      const text = p.kind === "math" ? `$${p.latex}$` : p.text;
      text.replace(/\r\n?/g, "\n")
        .split("\n")
        .forEach((line, i) => {
          if (i > 0) holder.append(document.createElement("br"));
          holder.append(document.createTextNode(line));
        });
    }
    if (!document.execCommand("insertHTML", false, holder.innerHTML)) {
      document.execCommand("insertText", false, plain);
      return;
    }
    for (const atom of el.querySelectorAll<HTMLElement>("[data-rn-new]")) {
      atom.removeAttribute("data-rn-new");
      renderAtom(atom, (c) => canvasManager.inkShown(c));
      guardAtom(atom);
    }
  }

  /**
   * Copies a selection that holds a formula, or whose plain text a plain paste
   * would turn into one (a literal `$x$` the author kept). The custom type keeps
   * the runs; the plain text has each formula as `$latex$` (Markdown and Obsidian
   * read it), and the selection's HTML goes with it. Returns the selection, or
   * undefined when the browser's own copy is right.
   */
  function copyFormulas(e: ClipboardEvent): Range | undefined {
    const range = hasNonCollapsedSelection();
    const draft = textEditor.draft;
    if (!range || !draft) return undefined;
    const { holder, runs } = runsOf(range, draft);
    if (!holder.querySelector(ATOM_SELECTOR) && !needsMathClipboard(runs)) return undefined;
    e.clipboardData?.setData("text/plain", runsToDollarText(runs));
    e.clipboardData?.setData("text/html", holder.innerHTML);
    e.clipboardData?.setData(MATH_CLIPBOARD_TYPE, serializeMathRuns(runs));
    e.preventDefault();
    return range;
  }

  /** Formula at the caret, or replacing the selection, from the Formula button or Alt+=. */
  function insertMath() {
    const draft = textEditor.draft;
    if (!el || !draft || mathEditor.inline) return;
    const range = savedRange(el);
    keepAtomsWhole(range);
    // The selected text as the box reads it: a formula in it contributes its source, with no `$`.
    const opened = range.collapsed ? "" : cleanInlineLatex(runsOf(range, draft).runs.map((r) => r.text).join(""));
    mathEditor.openInline({
      latex: opened,
      anchor: anchorOf(range),
      apply: (source, forced) => storeInline(range, source, undefined, forced, range, opened),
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
    // insertHTML acts on the selection, so it is set to the range whose ends are whole atoms.
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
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
    // The atoms that insertHTML re-parsed are made non-editable and guarded again, as putAtom does.
    for (const target of targets) {
      for (const atom of target.querySelectorAll<HTMLElement>(ATOM_SELECTOR)) {
        atom.contentEditable = "false";
        guardAtom(atom);
      }
    }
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
    // A tap on a formula on the canvas opens its popover, now that its atom is in the box.
    // It is read and cleared untracked, so the popover's state is not a dependency here.
    untrack(() => {
      const ordinal = d.mathOrdinal;
      d.mathOrdinal = undefined;
      if (ordinal === undefined) return;
      const atom = el!.querySelectorAll<HTMLElement>(ATOM_SELECTOR)[ordinal];
      if (atom) editAtom(atom);
    });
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
      aria-label={t("editor.text-box.edit")}
      tabindex="0"
      spellcheck="true"
      data-placeholder={t("editor.text-box.placeholder")}
      class="block w-full min-h-[1.35em] bg-transparent p-0 m-0 border-0 outline-1 outline-dashed outline-primary/70 outline-offset-4 empty:before:content-[attr(data-placeholder)] empty:before:opacity-40 empty:before:pointer-events-none"
      style:font-family={isSafeCssValue(resolveFontFamily(d.fontFamily)) ? resolveFontFamily(d.fontFamily) : TEXT_FONT_FAMILY}
      style:font-size="{d.fontSize * zoom}px"
      style:line-height={TEXT_LINE_HEIGHT}
      style:color={isSafeCssValue(canvasManager.inkShown(d.color)) ? canvasManager.inkShown(d.color) : undefined}
      style:text-align={d.align}
      style:white-space="pre-wrap"
      style:overflow-wrap="anywhere"
      oninput={onInput}
      onpointerdown={(e) => (pressAt = { x: e.clientX, y: e.clientY })}
      onclick={onBoxClick}
      onpaste={(e) => {
        e.preventDefault();
        pasteClipboard(e.clipboardData);
        syncFromDom();
      }}
      oncopy={(e) => copyFormulas(e)}
      oncut={(e) => {
        const range = copyFormulas(e);
        if (!range) return;
        // Cut as an edit, so the box's own undo stack takes it back. execCommand acts on the
        // selection, so the selection is set to the range that was copied (its ends are whole atoms).
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        if (!document.execCommand("delete")) range.deleteContents();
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
      aria-label={t("editor.text-box.resize")}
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
