import { t } from "#lib/i18n/index.svelte.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import type { Point, TextAlign, TextRun } from "#lib/tauri/bindings.ts";
import type { TextBlock } from "../blocks";
import { textBlockFromEdit } from "../textBlock";
import { blockLocalPoint, layoutRichText, normalizeRuns } from "../text";
import { requestRedraw } from "../render/scheduler";

export type InlineFormat = "bold" | "italic" | "underline" | "strikethrough";

export interface TextDraft {
  layerId: string;
  /** The block being edited; `undefined` for a new one. */
  original?: TextBlock;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  color: string;
  fontFamily: string;
  align: TextAlign;
  text: string;
  runs?: TextRun[];
  rotation?: number;
  /** A formula to open its popover on once the box is filled, then cleared. */
  mathOrdinal?: number;
}

export interface RichEditorBridge {
  toggleFormat(fmt: InlineFormat): void;
  applyColor(color: string): boolean;
  applyFontSize(size: number): boolean;
  applyFontFamily(family: string): boolean;
  /** Opens the formula popover at the selection (Formula button, Alt+=). */
  insertMath(): void;
  /** Stores a formula whose popover is still open, before the box closes. */
  settleInline(): void;
}

const DEFAULT_WIDTH = 360;

function trimRunsEnd(runs: TextRun[] | undefined): TextRun[] | undefined {
  if (!runs || runs.length === 0) return undefined;
  const copy = runs.map((r) => ({ ...r }));
  while (copy.length > 0) {
    const last = copy[copy.length - 1];
    // A formula's source is not text to trim.
    if (last.math) break;
    const trimmed = last.text.replace(/\s+$/, "");
    if (trimmed === last.text) break;
    if (trimmed === "") copy.pop();
    else {
      last.text = trimmed;
      break;
    }
  }
  return copy.length > 0 ? copy : undefined;
}

function sameRuns(a: readonly TextRun[] | null | undefined, b: readonly TextRun[] | null | undefined): boolean {
  const al = a ?? [];
  const bl = b ?? [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    const x = al[i];
    const y = bl[i];
    if (
      x.text !== y.text ||
      !!x.bold !== !!y.bold ||
      !!x.italic !== !!y.italic ||
      !!x.underline !== !!y.underline ||
      !!x.strikethrough !== !!y.strikethrough ||
      !!x.math !== !!y.math ||
      (x.color ?? null) !== (y.color ?? null) ||
      (x.font_size ?? null) !== (y.font_size ?? null) ||
      (x.font_family ?? null) !== (y.font_family ?? null)
    ) {
      return false;
    }
  }
  return true;
}

/*
 * Editing happens in a contenteditable box laid over the canvas; the block
 * itself is hidden while its draft is open. Committing replaces the original
 * block with a new one (new id) at the same index, keeping the "never mutate a
 * block in place" invariant that history and the render caches rely on.
 */
class TextEditor {
  draft = $state<TextDraft>();
  defaultFontFamily = $state("sans");
  defaultAlign = $state<TextAlign>("left");
  activeStyle = $state({ bold: false, italic: false, underline: false, strikethrough: false });
  #bridge: RichEditorBridge | undefined;

  registerBridge(bridge: RichEditorBridge | undefined) {
    this.#bridge = bridge;
  }

  /** Id of the block hidden from the canvas while it is edited. */
  get hiddenId() {
    return this.draft?.original?.id;
  }

  get fontFamily(): string {
    return this.draft?.fontFamily ?? this.defaultFontFamily;
  }

  get align(): TextAlign {
    return this.draft?.align ?? this.defaultAlign;
  }

  toggleFormat(fmt: InlineFormat) {
    this.#bridge?.toggleFormat(fmt);
  }

  insertMath() {
    this.#bridge?.insertMath();
  }

  setFontFamily(family: string) {
    this.defaultFontFamily = family;
    if (!this.draft) return;
    if (this.#bridge?.applyFontFamily(family)) return;
    this.draft.fontFamily = family;
  }

  setAlign(align: TextAlign) {
    this.defaultAlign = align;
    if (this.draft) this.draft.align = align;
  }

  setColor(color: string) {
    if (!this.draft) return;
    if (this.#bridge?.applyColor(color)) return;
    this.draft.color = color;
  }

  setFontSize(size: number) {
    if (!this.draft) return;
    if (this.#bridge?.applyFontSize(size)) return;
    this.draft.fontSize = size;
  }

  /** Topmost text block under `p` on a visible, unlocked layer. */
  hitTest(p: Point): { layerId: string; block: TextBlock } | undefined {
    const layers = contentManager.layers;
    for (let li = layers.length - 1; li >= 0; li--) {
      const l = layers[li];
      if (!l.visible || l.locked) continue;
      for (let i = l.blocks.length - 1; i >= 0; i--) {
        const b = l.blocks[i];
        if (b.type !== "Text") continue;
        const { height, width } = layoutRichText(b);
        const local = blockLocalPoint(b, p, width, height);
        if (local.x >= 0 && local.x <= width && local.y >= 0 && local.y <= height)
          return { layerId: l.id, block: b };
      }
    }
  }

  /** `mathOrdinal` opens the formula at that index once the box is filled (a tap on a formula). */
  edit(layerId: string, block: TextBlock, opts: { mathOrdinal?: number } = {}) {
    this.draft = {
      layerId,
      original: block,
      mathOrdinal: opts.mathOrdinal,
      x: block.x,
      y: block.y,
      width: block.width,
      fontSize: block.font_size,
      color: block.color,
      fontFamily: block.font_family ?? "sans",
      align: block.align ?? "left",
      text: block.text,
      runs: block.runs ? block.runs.map((r) => ({ ...r })) : undefined,
      rotation: block.rotation ?? undefined,
    };
    requestRedraw();
  }

  create(p: Point, fontSize: number, color: string) {
    const layer = contentManager.layers[contentManager.activeLayer];
    if (!layer || layer.locked || !layer.visible) return;

    // Fit the box inside a fixed page instead of running off its edge.
    const page = contentManager.page;
    const maxWidth = page.width > 0 ? page.width - p.x - 16 : Infinity;

    this.draft = {
      layerId: layer.id,
      x: p.x,
      // Put the first line's centre at the tap, not its top.
      y: p.y - fontSize * 0.7,
      width: Math.max(80, Math.min(DEFAULT_WIDTH, maxWidth)),
      fontSize,
      color,
      fontFamily: this.defaultFontFamily,
      align: this.defaultAlign,
      text: "",
    };
  }

  commit() {
    // A formula still open in the box is stored first, so its atom is in the text read below.
    this.#bridge?.settleInline();
    const d = this.draft;
    if (!d) return;
    this.draft = undefined;
    this.activeStyle = { bold: false, italic: false, underline: false, strikethrough: false };

    const text = d.text.replace(/\s+$/, "");
    const runs = normalizeRuns(trimRunsEnd(d.runs), {
      color: d.color,
      fontSize: d.fontSize,
      fontFamily: d.fontFamily,
    });
    const fontFamily = d.fontFamily && d.fontFamily !== "sans" ? d.fontFamily : undefined;
    const align = d.align && d.align !== "left" ? d.align : undefined;

    const unchanged =
      d.original &&
      d.original.text === text &&
      d.original.width === d.width &&
      d.original.x === d.x &&
      d.original.y === d.y &&
      d.original.font_size === d.fontSize &&
      d.original.color === d.color &&
      (d.original.font_family ?? undefined) === fontFamily &&
      (d.original.align ?? undefined) === align &&
      sameRuns(d.original.runs, runs);

    if (unchanged || (!d.original && text === "")) {
      requestRedraw();
      return;
    }

    tabManager.transact(d.original ? t("common.history.edit-text") : t("common.history.add-text"), () => {
      const layer = contentManager.layers.find((l) => l.id === d.layerId);
      if (!layer) return;

      const blocks = [...layer.blocks];
      const index = d.original
        ? blocks.findIndex((b) => b.id === d.original!.id)
        : -1;

      const next = textBlockFromEdit(
        {
          x: d.x,
          y: d.y,
          width: d.width,
          text,
          fontSize: d.fontSize,
          color: d.color,
          rotation: d.rotation,
          fontFamily,
          align,
          runs,
        },
        d.original,
      );

      if (index === -1) {
        if (text !== "") blocks.push(next);
      } else if (text === "") {
        blocks.splice(index, 1); // emptied: delete
      } else {
        blocks[index] = next;
      }

      layer.blocks = blocks;
    });
  }

  cancel() {
    this.draft = undefined;
    this.activeStyle = { bold: false, italic: false, underline: false, strikethrough: false };
    requestRedraw();
  }
}

export const textEditor = new TextEditor();
