import { t } from "#lib/i18n/index.svelte.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import type { Block, MathBlock, Point } from "#lib/tauri/bindings.ts";
import { getMathShape, loadMath, type MathState } from "../render/math";
import { requestRedraw } from "../render/scheduler";
import { decideMathCommit, mathBlockAt, mathBlockFromEdit, type MathEdit } from "../math/mathEdit";

export interface MathDraft extends MathEdit {
  layerId: string;
  /** The formula being edited; `undefined` for a new one. */
  original?: MathBlock;
  /** Set while the source typesets: the commit runs when its shape lands. */
  committing: boolean;
  /** A route that is leaving the editor asked for the commit: a failed source is stored, not kept open. */
  leaving: boolean;
}

/**
 * A formula being edited inside a text box (`inline`, see MathEditor.svelte).
 * The text box stores it: `apply` writes the atom and returns `false` when the
 * popover has to stay open (a failed or too long source). `cancel` restores the
 * text box's focus and caret without a change.
 */
export interface InlineMathEdit {
  latex: string;
  /** Where the popover sits: the atom's rect, or the caret's. */
  anchor: DOMRect;
  apply(latex: string, forced: boolean): boolean;
  cancel(): void;
  /** Whether focus moving to `target` keeps the text box open (the text box itself). */
  isOwnFocus(target: EventTarget | null): boolean;
}

/*
 * The formula editor, as the text editor is: a draft lives here while a
 * popover (MathEditor.svelte) edits it, and committing replaces the original
 * block with a new one at the same index, in one history step. A formula in a
 * text box is `inline`: the text box stores it, not this class.
 *
 * Typesetting is asynchronous, so a commit whose source is still typesetting
 * waits for it. Routes that leave the note or page (`leaveThen`) wait too,
 * because history records against the active note: the change must land
 * before that note is left, never after.
 */
class MathEditor {
  draft = $state<MathDraft>();
  /** The formula open in a text box, if any. Only one popover shows at a time: the block draft or this. */
  inline = $state.raw<InlineMathEdit>();
  #settling: Promise<void> | undefined;
  #afterCommit: (() => void)[] = [];

  openInline(edit: InlineMathEdit) {
    this.inline = edit;
  }

  /**
   * Stores the open inline formula. It is cleared first, so the popover's own
   * focus changes (the textarea leaving as the text box takes focus back) find
   * nothing to do; it is put back only when the text box keeps it open.
   */
  commitInline(forced: boolean): void {
    const edit = this.inline;
    if (!edit) return;
    this.inline = undefined;
    if (!edit.apply(edit.latex, forced)) this.inline = edit;
  }

  cancelInline(): void {
    const edit = this.inline;
    if (!edit) return;
    this.inline = undefined;
    edit.cancel();
  }

  /** Id of the formula hidden from the canvas while it is edited. */
  get hiddenId() {
    return this.draft?.original?.id;
  }

  /** The shape of the draft's source, as the preview draws it (undefined while empty). */
  get preview(): MathState | undefined {
    const d = this.draft;
    if (!d || d.latex.trim() === "") return undefined;
    return getMathShape(d.latex.trim(), d.inline);
  }

  /** A formula on a visible, unlocked layer under `p`, topmost first. */
  hitTest(p: Point): { layerId: string; block: MathBlock } | undefined {
    const layers = contentManager.layers;
    for (let li = layers.length - 1; li >= 0; li--) {
      const l = layers[li];
      if (!l.visible || l.locked) continue;
      for (let i = l.blocks.length - 1; i >= 0; i--) {
        const b = l.blocks[i];
        if (b.type === "Math" && mathBlockAt(b, p)) return { layerId: l.id, block: b };
      }
    }
  }

  create(p: Point, fontSize: number, color: string) {
    const layer = contentManager.layers[contentManager.activeLayer];
    if (!layer || layer.locked || !layer.visible) return;
    this.draft = {
      layerId: layer.id,
      x: p.x,
      y: p.y,
      fontSize,
      color,
      latex: "",
      inline: false,
      committing: false,
      leaving: false,
    };
    requestRedraw();
  }

  edit(layerId: string, block: MathBlock) {
    this.draft = {
      layerId,
      original: block,
      x: block.x,
      y: block.y,
      fontSize: block.font_size,
      color: block.color,
      rotation: block.rotation ?? undefined,
      latex: block.latex,
      inline: !!block.inline,
      committing: false,
      leaving: false,
    };
    requestRedraw();
  }

  setLatex(latex: string) {
    if (this.inline) this.inline = { ...this.inline, latex };
    else if (this.draft && !this.draft.committing) this.draft.latex = latex;
  }

  setInline(inline: boolean) {
    if (this.draft && !this.draft.committing) this.draft.inline = inline;
  }

  setColor(color: string) {
    if (this.draft && !this.draft.committing) this.draft.color = color;
  }

  setFontSize(size: number) {
    if (this.draft && !this.draft.committing) this.draft.fontSize = size;
  }

  /**
   * Stores the draft, or drops it when nothing changed. `leaving` is set by
   * routes that must not keep the editor open. A formula still typesetting
   * is committed when its shape lands (`settled()` resolves then).
   */
  commit(leaving = false): void {
    const d = this.draft;
    if (!d) return;
    if (d.committing) {
      d.leaving ||= leaving;
      return;
    }
    const edit: MathEdit = {
      latex: d.latex,
      inline: d.inline,
      x: d.x,
      y: d.y,
      fontSize: d.fontSize,
      color: d.color,
      rotation: d.rotation,
    };
    const latex = d.latex.trim();
    const decision = decideMathCommit(
      edit,
      d.original,
      () => getMathShape(latex, d.inline),
      leaving,
    );
    switch (decision.kind) {
      case "none":
        this.#end();
        return;
      case "delete":
        this.#apply(d, undefined);
        return;
      case "write":
        this.#apply(d, mathBlockFromEdit(edit, latex, decision));
        return;
      case "keepOpen":
        // The popover shows the message; the draft stays for the author to fix.
        return;
      case "wait":
        this.#wait(d, leaving);
        return;
    }
  }

  /** Resolves once a commit in progress has landed or been dropped. */
  async settled(): Promise<void> {
    await this.#settling;
  }

  /**
   * Runs `fn`, a page, tab or note change, after the draft is committed. The
   * commit happens first when the shape is ready; otherwise `fn` waits for it.
   */
  leaveThen(fn: () => void) {
    this.commit(true);
    if (this.draft?.committing) this.#afterCommit.push(fn);
    else fn();
  }

  /** Drops the draft without changing the note. */
  cancel() {
    this.#end();
  }

  #wait(d: MathDraft, leaving: boolean) {
    d.committing = true;
    d.leaving = leaving;
    this.#settling = loadMath([{ latex: d.latex.trim(), inline: d.inline }]).then(() => {
      // Cancelled while it typeset: the draft is gone, nothing to store.
      if (this.draft !== d) return;
      d.committing = false;
      this.commit(d.leaving);
    });
  }

  #apply(d: MathDraft, next: Block | undefined) {
    tabManager.transact(d.original ? t("common.history.edit-formula") : t("common.history.add-formula"), () => {
      const layer = contentManager.layers.find((l) => l.id === d.layerId);
      if (!layer) return;

      const blocks = [...layer.blocks];
      const index = d.original ? blocks.findIndex((b) => b.id === d.original!.id) : -1;

      if (index === -1) {
        if (next) blocks.push(next);
      } else if (!next) {
        blocks.splice(index, 1); // emptied: delete
      } else {
        blocks[index] = next;
      }

      layer.blocks = blocks;
    });
    this.#end();
  }

  #end() {
    this.draft = undefined;
    requestRedraw();
    for (const fn of this.#afterCommit.splice(0)) fn();
  }
}

export const mathEditor = new MathEditor();
