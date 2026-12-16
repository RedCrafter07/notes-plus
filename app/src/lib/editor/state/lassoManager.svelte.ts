import { untrack } from "svelte";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { arrange, type Arrange } from "#lib/editor/arrange.ts";
import { moveBlocksToPage } from "#lib/editor/movePage.ts";
import {
  runSelection,
  selectionFromIds,
  selectionIds,
  type LassoSelection,
} from "#lib/editor/tools/lasso.ts";
import type { Block, BlockLink, CropRect, Point } from "#lib/tauri/bindings.ts";
import { BLOCK_TYPES, type BlockType } from "#lib/editor/lassoFilter.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { DEFAULT_FILL, fillFields, isClosedStroke, TINT_OPACITY, withoutFill, type ShapeFill } from "#lib/editor/fills.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { t } from "#lib/i18n/index.svelte.ts";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { unionBounds, type ContentBounds, type Point2D } from "#lib/util/canvasBounds.ts";
import {
  blockBounds,
  blockColor,
  cloneBlock,
  mirrorBlock,
  newId,
  recolorBlock,
  scaleBlock,
  transformBlock,
  type ImageBlock,
  type LassoMode,
  type Similarity,
  translateBlock,
} from "../blocks";
import { applyImageCrop } from "../crop";
import {
  blockLink,
  canCarryLink,
  newBlockLink,
  relinkCopies,
  sharedLink,
  withLink,
  withoutLink,
  type LinkTarget,
} from "../links";
import { coverTape } from "../tape";
import { isSelectionTap } from "../selectionTap";
import { LEVEL_MIN_TURN, levelBlock, levelTurn as measureLevel } from "../straighten/level";
import { planWriting } from "../straighten/writing";
import { bakeForRotation } from "../straighten/bake";
import {
  NO_CHANGE,
  planStraighten,
  previewStraighten,
  sameIds,
  releasedBlock,
  sameStrengths,
  straightener,
  straightenShown,
  withRelease,
  type Release,
  type StraightenPlan,
  type StraightenPreview,
  type Strengths,
} from "../straighten/session";

/** How close (in screen pixels) a press must be to a handle to grab it. */
const HANDLE_HIT_PX = 16;
/** An edge shorter than this on screen has its handle outside the frame,
 *  so it does not crowd the corners'. */
const EDGE_HANDLE_MIN_PX = 4 * HANDLE_HIT_PX;
/** How far outside the frame (screen px) such an edge handle sits. */
const EDGE_OUTSET_PX = 20;

/** Which way a scale handle scales: both axes alike (a corner), or one (an edge). */
export type HandleAxis = "both" | "x" | "y";
export interface ScaleHandle {
  /** Where the handle is drawn and grabbed. */
  at: Point2D;
  /** The point of the frame it moves: `at`, or the edge it sits outside of. */
  edge: Point2D;
  /** The point that stays put: the opposite corner or edge. */
  anchor: Point2D;
  axis: HandleAxis;
}
/** Scaling stops here, so a selection cannot collapse to nothing. */
const MIN_SCALE = 0.05;
/** A press this close (screen px) to the selection box, outside it, still grabs it. */
const GRAB_PX = 16;
/** How far below the frame (screen px) the rotate handle sits. Below, as
 *  the selection menu usually sits above (it leaves room, see LassoMenu). */
export const ROTATE_HANDLE_PX = 28;
/** A rotation this close to a multiple of `ROTATE_STEP` snaps to it. */
const ROTATE_SNAP = (3 * Math.PI) / 180;
const ROTATE_STEP = Math.PI / 12; // 15°

/*
 * Every mutation here assigns a *new* `blocks` array to the layer instead of
 * editing the old one in place. The renderer only watches array identity, and
 * history compares arrays, so in-place edits would be invisible to both.
 */
export class LassoManager {
  isSelecting = $state(true);
  points = $state<Point[]>([]);
  /** Always replaced whole, never edited in place; raw, so its blocks
   *  (often thousands of strokes) are not wrapped in proxies again. */
  selection = $state.raw<LassoSelection>();

  constructor() {
    // Clear the selection whenever the active page changes, unless the
    // selection already belongs to the new page (e.g. "Move to page" or
    // undo/redo restoring a selection on that page).
    let lastPageId: string | undefined;
    $effect.root(() => {
      $effect(() => {
        const page = contentManager.page;
        const pageId = page?.id;
        if (pageId === lastPageId) return;
        lastPageId = pageId;
        untrack(() => {
          if (!this.selection) {
            if (this.points.length > 0 || !this.isSelecting) this.reset();
            return;
          }
          const layerIds = new Set(page?.layers.map((l) => l.id) ?? []);
          const belongsHere = Object.keys(this.selection).every((id) => layerIds.has(id));
          if (!belongsHere) this.reset();
        });
      });
    });
  }

  dragOffsetX = $state(0);
  dragOffsetY = $state(0);
  dragStart = $state({ x: 0, y: 0 });

  isDraggingSelection = $state(false);

  selectedLayers = $derived(this.selection ? Object.keys(this.selection) : []);
  boundingBox = $derived(this.getSelectionBoundingBox());
  /** Ids of selected blocks; the canvas skips them and the overlay draws them. */
  selectedIds = $derived(new Set(selectionIds(this.selection)));

  /** The unpadded bounds of everything selected, or null when nothing is. */
  private getSelectionExtent(): ContentBounds | null {
    if (!this.selection) return null;

    let acc: ContentBounds | null = null;
    for (const entries of Object.values(this.selection))
      for (const { block } of entries) {
        const b = blockBounds(block);
        if (b) acc = acc ? unionBounds(acc, b) : b;
      }
    return acc;
  }

  private getSelectionBoundingBox() {
    if (!this.selection) return;

    const acc = this.getSelectionExtent();
    if (!acc) return { x: 0, y: 0, width: 0, height: 0 };

    const padding = 4;
    return {
      x: acc.min.x - padding,
      y: acc.min.y - padding,
      width: acc.width + padding * 2,
      height: acc.height + padding * 2,
    };
  }

  updateSelection() {
    this.selection = runSelection(this.points, this.lassoMode, this.lassoTypes);
  }

  /** Replaces each selected block via `fn`, keeping positions and the selection. */
  private mapSelection(fn: (b: Block) => Block) {
    if (!this.selection) return;
    const next: LassoSelection = {};

    for (const layerId of this.selectedLayers) {
      const layer = contentManager.layers.find((l) => l.id === layerId);
      if (!layer) continue;

      const blocks = [...layer.blocks];
      // One pass over the layer, not one search per selected block: a big
      // selection on a full page made dropping it take seconds.
      const indexOf = new Map(blocks.map((b, i) => [b.id, i]));
      next[layerId] = this.selection[layerId].map(({ block }) => {
        const index = indexOf.get(block.id) ?? -1;
        const replaced = fn(block);
        if (index !== -1) blocks[index] = replaced;
        return { index, block: replaced };
      });

      layer.blocks = blocks;
    }

    this.selection = next;
  }

  /** Whether something selected can carry a link (ink, text, images). */
  get canLink(): boolean {
    return Object.values(this.selection ?? {}).some((e) => e.some(({ block }) => canCarryLink(block)));
  }

  /** The one link the whole selection shares (see `sharedLink`), or `null`. */
  get selectionLink(): BlockLink | null {
    return sharedLink(Object.values(this.selection ?? {}).flatMap((e) => e.map(({ block }) => block)));
  }

  /**
   * Gives the linkable blocks of the selection one new group that points at
   * `target`, as one undo step. Blocks that have a link now get the new one.
   * The selection stays on the same blocks, whose ids change.
   */
  linkSelection(target: LinkTarget) {
    if (!this.canLink) return;
    const link = newBlockLink(target, newId());
    tabManager.transact(t("editor.lasso.undo.link"), () => {
      this.mapSelection((b) => withLink(b, link));
    });
  }

  /** Removes the link from the selected blocks that have one, as one undo step. */
  unlinkSelection() {
    if (!this.selectionLink) return;
    tabManager.transact(t("editor.lasso.link.remove"), () => {
      this.mapSelection((b) => (blockLink(b) ? withoutLink(b) : b));
    });
  }

  /**
   * Selects the blocks with these ids, as a finished lasso does (the tool
   * must already be the lasso). A link button uses it for "Select ink".
   */
  selectBlocks(ids: string[]) {
    this.points = [];
    this.selection = selectionFromIds(ids) ?? undefined;
    this.isSelecting = !this.selection;
  }

  deleteSelection() {
    tabManager.transact(t("editor.lasso.delete.title"), () => {
      const ids = this.selectedIds;
      for (const layerId of this.selectedLayers) {
        const layer = contentManager.layers.find((l) => l.id === layerId);
        if (layer) layer.blocks = layer.blocks.filter((b) => !ids.has(b.id));
      }
      this.reset();
    });
  }

  /**
   * Covers the selection with one tape on the active layer, then clears the
   * selection. One undo step. `color` is the tape tool's colour.
   */
  coverWithTape(color: string) {
    const extent = this.getSelectionExtent();
    if (!extent) return;
    const layer = contentManager.layers[contentManager.activeLayer];
    if (!layer) return;
    // The pen's rule: a locked or hidden layer takes no new ink.
    if (layer.locked || !layer.visible) {
      popupManager.add({
        type: "warning",
        message: t("editor.lasso.layer-state", {
          name: layer.name,
          state: layer.locked ? t("editor.lasso.layer.locked") : t("editor.lasso.layer.hidden"),
        }),
      });
      return;
    }

    tabManager.transact(t("editor.lasso.tape.cover"), () => {
      layer.blocks = [...layer.blocks, coverTape(extent, color)];
      this.reset();
    });
  }

  duplicateSelection() {
    if (!this.selection) return;

    tabManager.transact(t("editor.lasso.duplicate.title"), () => {
      const next: LassoSelection = {};
      // One map for every layer: a link group over two layers stays one group.
      const fresh = new Map<string, string>();

      for (const layerId of this.selectedLayers) {
        const layer = contentManager.layers.find((l) => l.id === layerId);
        if (!layer) continue;

        const ids = new Set(this.selection![layerId].map((s) => s.block.id));
        let last = -1;
        layer.blocks.forEach((b, i) => {
          if (ids.has(b.id)) last = i;
        });
        if (last === -1) continue;

        // Offset the copies so they are visibly separate from the originals.
        const copies = relinkCopies(
          this.selection![layerId].map((s) => translateBlock(cloneBlock(s.block), 16, 16)),
          fresh,
        );
        layer.blocks = [
          ...layer.blocks.slice(0, last + 1),
          ...copies,
          ...layer.blocks.slice(last + 1),
        ];
        next[layerId] = copies.map((block, i) => ({ index: last + 1 + i, block }));
      }

      this.selection = next;
      this.dragOffsetX = 0;
      this.dragOffsetY = 0;
    });

    popupManager.add({ message: t("editor.lasso.duplicated"), type: "success" });
  }

  /** The shared colour of the selection, or `null` if mixed or colourless. */
  get selectionColor(): string | null {
    let color: string | null = null;
    for (const entries of Object.values(this.selection ?? {}))
      for (const { block } of entries) {
        const c = blockColor(block);
        if (c === null) continue;
        if (color === null) color = c;
        else if (c !== color) return null;
      }
    return color;
  }

  /** Whether the selection has a closed shape, which a fill applies to. */
  get canFill(): boolean {
    return Object.values(this.selection ?? {}).some((e) =>
      e.some(({ block }) => block.type === "Stroke" && isClosedStroke(block)),
    );
  }

  /** The fill of the first closed shape in the selection, as a `ShapeFill`. */
  get selectionFill(): ShapeFill {
    for (const entries of Object.values(this.selection ?? {}))
      for (const { block: b } of entries) {
        if (b.type !== "Stroke" || !isClosedStroke(b)) continue;
        if (!b.fill) return { ...DEFAULT_FILL, mode: "none" };
        if (b.fill === b.color && Math.abs((b.fill_opacity ?? 1) - TINT_OPACITY) < 1e-3)
          return { ...DEFAULT_FILL, mode: "tint" };
        return { mode: "custom", color: b.fill, opacity: b.fill_opacity ?? 1 };
      }
    return { ...DEFAULT_FILL };
  }

  /**
   * Fills (or unfills) the closed shapes in the selection. Live while the
   * opacity is dragged: like `previewColor`, the drag is one undo step,
   * which `endRecolor` closes; `commit` ends it at once (a tap).
   */
  fillSelection(f: ShapeFill, commit: boolean) {
    if (!this.selection) return;
    if (!this.#recoloring) {
      this.#recoloring = true;
      tabManager.tab?.history.begin(t("editor.lasso.undo.fill"));
    }
    this.mapSelection((b) => {
      if (b.type !== "Stroke" || !isClosedStroke(b)) return b;
      const fields = fillFields(f, b.color);
      if (b.fill === fields.fill && b.fill_opacity === fields.fill_opacity) return b;
      return { ...withoutFill(b), ...fields, id: newId() };
    });
    if (commit) this.endRecolor();
  }

  /** Widths of the selected strokes (text and images have none). */
  get strokeWidths(): number[] {
    return Object.values(this.selection ?? {}).flatMap((entries) =>
      entries.flatMap(({ block }) => (block.type === "Stroke" ? [block.thickness] : [])),
    );
  }

  /** The selection as it was when the current width change began. */
  #widthBase?: LassoSelection;

  /**
   * Sets the selected strokes to `factor` times the width they had when the
   * change began (not cumulative, so a slider can go back and forth), keeping
   * mixed widths in proportion. Text and images stay as they are. A drag is
   * one undo step: history opens on the first change and `endWidthChange`
   * closes it.
   */
  scaleWidth(factor: number) {
    if (!this.selection) return;
    if (!this.#widthBase) {
      this.#widthBase = this.selection;
      tabManager.tab?.history.begin(t("editor.lasso.undo.width"));
    }
    const base = this.#widthBase;
    const next: LassoSelection = {};

    for (const layerId of this.selectedLayers) {
      const layer = contentManager.layers.find((l) => l.id === layerId);
      if (!layer) continue;
      const blocks = [...layer.blocks];
      const indexOf = new Map(blocks.map((b, i) => [b.id, i]));
      next[layerId] = this.selection[layerId].map(({ block }, i) => {
        const original = base[layerId]?.[i]?.block ?? block;
        const replaced =
          original.type === "Stroke"
            ? { ...original, id: newId(), thickness: original.thickness * factor }
            : block;
        const index = indexOf.get(block.id) ?? -1;
        if (index !== -1) blocks[index] = replaced;
        return { index, block: replaced };
      });
      layer.blocks = blocks;
    }
    this.selection = next;
  }

  /** Ends a width change as one undo step. */
  endWidthChange() {
    if (!this.#widthBase) return;
    this.#widthBase = undefined;
    tabManager.tab?.history.commit();
  }

  /** The single selected image block, when exactly one image is selected. */
  get selectedImage(): ImageBlock | undefined {
    const entries = Object.values(this.selection ?? {}).flat();
    if (entries.length !== 1) return undefined;
    const b = entries[0].block;
    return b.type === "Image" ? b : undefined;
  }

  /** Applies (or resets) a non-destructive crop on the single selected image. */
  cropSelectedImage(crop: CropRect | null) {
    if (!this.selectedImage) return;
    tabManager.transact(crop ? t("editor.lasso.crop") : t("editor.lasso.undo.reset-crop"), () => {
      this.mapSelection((b) => (b.type === "Image" ? applyImageCrop(b, crop) : b));
    });
  }

  /**
   * The selected blocks that may change now: those on layers that are not
   * locked or hidden. A selection can hold others, because undo, "Select
   * ink" and arrange select by id, and a layer can be locked while a
   * selection is up. `frozen` names the first such layer, for the toast.
   */
  get #changeable(): { blocks: Block[]; frozen?: { name: string; locked: boolean } } {
    const blocks: Block[] = [];
    let frozen: { name: string; locked: boolean } | undefined;
    for (const [layerId, entries] of Object.entries(this.selection ?? {})) {
      const layer = contentManager.layers.find((l) => l.id === layerId);
      if (layer && !layer.locked && layer.visible) blocks.push(...entries.map((e) => e.block));
      else if (layer) frozen ??= { name: layer.name, locked: layer.locked };
    }
    return { blocks, frozen };
  }

  /**
   * The turn that levels the selection (`straighten/level.ts`), measured on
   * the blocks that may change (by their lines of writing first,
   * `straighten/writing.ts`), or null when nothing gives a direction.
   * Derived, so the menu and Quick Open do not measure it again on every
   * render.
   */
  levelTurn = $derived.by(() => {
    const { blocks } = this.#changeable;
    const strokes = blocks.filter((b) => b.type === "Stroke");
    return measureLevel(blocks, strokes.length > 0 ? planWriting(strokes) : null);
  });

  /**
   * Turns the selection about its centre so it lines up with the nearest
   * page axis: one undo step, "Level". Raw ink is stored as its centre line
   * first (`bake.ts`). Blocks on locked or hidden layers stay as they are,
   * with a warning.
   */
  levelSelection() {
    const level = this.levelTurn;
    if (!this.selection || !level || Math.abs(level.turn) < LEVEL_MIN_TURN) return;
    const { blocks, frozen } = this.#changeable;
    let extent: ContentBounds | null = null;
    for (const b of blocks) {
      const r = blockBounds(b);
      if (r) extent = extent ? unionBounds(extent, r) : r;
    }
    if (!extent) return;
    const c = { x: extent.min.x + extent.width / 2, y: extent.min.y + extent.height / 2 };
    const sim: Similarity = { from: c, to: c, scale: 1, angle: level.turn };
    const change = new Set(blocks.map((b) => b.id));
    tabManager.transact(t("editor.lasso.level"), () => {
      this.mapSelection((block) => (change.has(block.id) ? levelBlock(block, sim) : block));
    });
    if (frozen) {
      popupManager.add({
        type: "warning",
        message: t("editor.lasso.layer-state.ink", {
          name: frozen.name,
          state: frozen.locked ? t("editor.lasso.layer.locked") : t("editor.lasso.layer.hidden"),
        }),
      });
    }
  }

  /*
   * The Straighten popover's sliders (`straighten/session.ts`). Opening it
   * plans once on the selection as it is (the base). A slider drag sets
   * only `straightenDrag`: the selection canvas draws the base, smoothed and
   * moved by it (`canvasManager`), and the note is untouched until release,
   * so Escape has nothing to undo. Both sliders share this session and
   * release path. Each release is one undo step, computed from the
   * base, so the sliders are absolute and going back to 0 puts the base
   * blocks back. Undo and redo restore selections by id, landing on a
   * release or the base, so the session survives them (`reset` keeps it);
   * any other selection makes it stale, and `syncStraighten` starts again.
   */
  straighten = $state.raw<{
    baseIds: ReadonlySet<string>;
    /** The base blocks by id, and in selection order for drawing. */
    base: ReadonlyMap<string, Block>;
    baseBlocks: readonly Block[];
    plan: StraightenPlan;
    /** The base id of each block a release wrote, so a later release maps from the base. */
    origin: ReadonlyMap<string, string>;
    releases: readonly Release[];
  }>();
  /** The strengths a slider shows while it is dragged; never in the note. */
  straightenDrag = $state.raw<Strengths>();
  /** Straighten writing also moves each word on to its line (remembered, see workspace.ts). */
  straightenSnap = $state(false);

  /** Starts a session on the selection as it is now. */
  openStraighten() {
    this.straightenDrag = undefined;
    if (!this.selection) {
      this.straighten = undefined;
      return;
    }
    const all = Object.values(this.selection).flatMap((e) => e.map(({ block }) => block));
    const strokes = this.#changeable.blocks.filter((b) => b.type === "Stroke");
    this.straighten = {
      baseIds: new Set(all.map((b) => b.id)),
      base: new Map(all.map((b) => [b.id, b])),
      baseBlocks: all,
      plan: planStraighten(strokes),
      origin: new Map(),
      releases: [],
    };
  }

  /** Shows a slider position while it is dragged. The note is not changed. */
  previewStraighten(st: Strengths) {
    if (this.straighten) this.straightenDrag = st;
  }

  /** Drops the drag's preview (Escape, or the pointer cancelled). */
  cancelStraightenPreview() {
    this.straightenDrag = undefined;
  }

  /** Starts again when the selection is no longer the session's (see above). */
  syncStraighten() {
    const s = this.straighten;
    if (!s || straightenShown(s, this.selectedIds) === "stale") this.openStraighten();
  }

  closeStraighten() {
    this.straighten = undefined;
    this.straightenDrag = undefined;
  }

  /** What the note holds now, relative to the session's base. */
  get straightenShown(): Strengths {
    const s = this.straighten;
    const shown = s ? straightenShown(s, this.selectedIds) : "stale";
    return shown === "stale" ? NO_CHANGE : shown;
  }

  #preview?: { plan: StraightenPlan; st: Strengths; preview: StraightenPreview };
  /** The drag's preview, computed when the canvas paints (once a frame) and kept while it holds. */
  get straightenPreview(): StraightenPreview | undefined {
    const s = this.straighten;
    const st = this.straightenDrag;
    if (!s || !st) return undefined;
    if (this.#preview?.plan !== s.plan || this.#preview.st !== st)
      this.#preview = { plan: s.plan, st, preview: previewStraighten(s.plan, s.base, st) };
    return this.#preview.preview;
  }

  /**
   * Writes the selection at `st` as one undo step `label`: each block from
   * its base, so a release replaces the last one's result. Nothing happens
   * when the note already holds `st` (a tap on the slider) or the session
   * is stale. Blocks on layers locked or hidden since are left, with a
   * warning.
   */
  commitStraighten(st: Strengths, label: string) {
    this.straightenDrag = undefined;
    const s = this.straighten;
    if (!s || !this.selection) return;
    const before = this.selectedIds;
    const shown = straightenShown(s, before);
    if (shown === "stale" || sameStrengths(shown, st)) return;

    const { blocks, frozen } = this.#changeable;
    const change = new Set(blocks.map((b) => b.id));
    const make = straightener(s.plan, st);
    const origin = new Map(s.origin);
    let skipped = false;
    tabManager.transact(label, () => {
      this.mapSelection((block) => {
        const baseId = origin.get(block.id) ?? block.id;
        const base = s.base.get(baseId);
        if (!base) return block;
        const next = make(base);
        if (!change.has(block.id)) {
          if (next !== base) skipped = true;
          return block;
        }
        const out = releasedBlock(block, base, next);
        origin.set(out.id, baseId);
        return out;
      });
    });
    const after = this.selectedIds;
    // Recorded now, before the effect that checks the session sees the new ids.
    if (!sameIds(before, after)) this.straighten = { ...s, origin, releases: withRelease(s, before, after, st) };
    if (skipped && frozen) {
      popupManager.add({
        type: "warning",
        message: t("editor.lasso.layer-state.ink", {
          name: frozen.name,
          state: frozen.locked ? t("editor.lasso.layer.locked") : t("editor.lasso.layer.hidden"),
        }),
      });
    }
  }

  /** Mirrors the selection horizontally ("x") or vertically ("y") around its centre. */
  mirrorSelection(axis: "x" | "y") {
    const b = this.boundingBox;
    if (!this.selection || !b) return;
    const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    tabManager.transact(axis === "x" ? t("editor.lasso.flip-horizontal") : t("editor.lasso.flip-vertical"), () => {
      this.mapSelection((block) => mirrorBlock(block, axis, center));
    });
  }

  /** Changes the drawing order of the selection within its layer(s): one
   *  undo step; the selection stays (see `arrange`). */
  arrangeSelection(how: Arrange) {
    if (!this.selection) return;
    const ids = this.selectedIds;
    tabManager.transact(t("editor.lasso.arrange"), () => {
      for (const layerId of this.selectedLayers) {
        const layer = contentManager.layers.find((l) => l.id === layerId);
        if (layer) layer.blocks = arrange(layer.blocks, ids, how);
      }
      this.selection = selectionFromIds([...ids]) ?? undefined;
    });
  }

  /**
   * Moves the selection to page `to` (an index, or "new" for a new page
   * after this one) at the same position, as one undo step, then shows that
   * page with the moved blocks still selected.
   */
  moveSelectionToPage(to: number | "new") {
    if (!this.selection) return;
    const ids = new Set(this.selectedIds);
    const from = contentManager.currentPage;
    const target = to === "new" ? from + 1 : to;
    let failed: string | undefined;

    tabManager.transact(t("editor.lasso.move"), () => {
      let next = contentManager.pages;
      if (to === "new") {
        next = next.slice();
        next.splice(target, 0, contentManager.newPageAfter(from));
      }
      const r = moveBlocksToPage(next, from, target, ids);
      if (!r.ok) {
        failed = r.reason;
        return;
      }
      contentManager.pages = r.pages;
      contentManager.currentPage = target;
      this.reset();
      this.selection = selectionFromIds(r.ids) ?? undefined;
      this.isSelecting = !this.selection;
    });

    if (failed === "no-layer") {
      popupManager.add({ type: "warning", message: t("editor.lasso.page-locked", { page: target + 1 }) });
    }
  }

  colorSelection(color: string) {
    this.endRecolor();
    tabManager.transact(t("editor.lasso.undo.recolour"), () => {
      this.mapSelection((b) => recolorBlock(b, color));
    });
  }

  #recoloring = false;

  /**
   * Recolours the selection live while a custom colour is being picked. Like
   * `scaleWidth`, the whole pick is one undo step: history opens on the
   * first change and `endRecolor` closes it.
   */
  previewColor(color: string) {
    if (!this.selection) return;
    if (!this.#recoloring) {
      this.#recoloring = true;
      tabManager.tab?.history.begin(t("editor.lasso.undo.recolour"));
    }
    this.mapSelection((b) => recolorBlock(b, color));
  }

  endRecolor() {
    if (!this.#recoloring) return;
    this.#recoloring = false;
    tabManager.tab?.history.commit();
  }

  updateDrag() {
    const dx = this.dragOffsetX;
    const dy = this.dragOffsetY;
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;

    if (dx === 0 && dy === 0) return;
    this.mapSelection((b) => translateBlock(b, dx, dy));
  }

  reset() {
    this.endWidthChange();
    this.endRecolor();
    // The session stays: undo and redo reset before restoring a selection.
    this.straightenDrag = undefined;
    this.points = [];
    this.isSelecting = true;
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;
    this.selection = undefined;
    this.isDraggingSelection = false;
    this.scaling = undefined;
    this.rotating = undefined;
    this.gesture = undefined;
  }

  /*
   * Scaling by a handle: a corner scales proportionally around the opposite
   * corner, an edge stretches one axis around the opposite edge. While the
   * pen moves only `scaling.sx`/`sy` change (the selection canvas and frame
   * preview it with a transform); the blocks are scaled once, on release, as
   * part of the gesture's undo step.
   */
  scaling = $state<{
    anchor: Point2D;
    handle: Point2D;
    axis: HandleAxis;
    sx: number;
    sy: number;
    /** Where the press was relative to `handle`, so grabbing does not jump. */
    grab: Point2D;
  }>();
  /** Whether scaling also changes line widths and font sizes (remembered,
   *  see workspace.ts). Off: they stay as they are. */
  scaleWidths = $state(true);
  /** Whether a block is selected when the loop touches it or only when it
   *  contains all of it (remembered, see workspace.ts). */
  lassoMode = $state<LassoMode>("touch");
  /** The block types a loop selects (remembered, see lassoFilter.ts). */
  lassoTypes = $state<BlockType[]>([...BLOCK_TYPES]);
  /** Two-finger gestures move and scale, but do not rotate (remembered). */
  rotationLock = $state(false);

  /** How far the top and bottom edge handles sit outside the frame (content
   *  units): 0 on a frame wide enough for them to sit on its edges. */
  get #outsetY(): number {
    const b = this.boundingBox;
    return b && b.width * contentManager.zoom < EDGE_HANDLE_MIN_PX ? EDGE_OUTSET_PX / contentManager.zoom : 0;
  }

  /**
   * The scale handles: the four corners, and the middle of each edge. On an
   * edge too short on screen for its handle not to crowd the corners', the
   * handle moves outside the frame.
   */
  get handles(): ScaleHandle[] {
    const b = this.boundingBox;
    if (!b) return [];
    const [x0, y0, x1, y1] = [b.x, b.y, b.x + b.width, b.y + b.height];
    const cx = x0 + b.width / 2;
    const cy = y0 + b.height / 2;
    const corner = (x: number, y: number, ax: number, ay: number): ScaleHandle => ({
      at: { x, y },
      edge: { x, y },
      anchor: { x: ax, y: ay },
      axis: "both",
    });
    const oy = this.#outsetY;
    const ox = b.height * contentManager.zoom < EDGE_HANDLE_MIN_PX ? EDGE_OUTSET_PX / contentManager.zoom : 0;
    return [
      corner(x0, y0, x1, y1),
      corner(x1, y0, x0, y1),
      corner(x1, y1, x0, y0),
      corner(x0, y1, x1, y0),
      { at: { x: cx, y: y0 - oy }, edge: { x: cx, y: y0 }, anchor: { x: cx, y: y1 }, axis: "y" },
      { at: { x: cx, y: y1 + oy }, edge: { x: cx, y: y1 }, anchor: { x: cx, y: y0 }, axis: "y" },
      { at: { x: x1 + ox, y: cy }, edge: { x: x1, y: cy }, anchor: { x: x0, y: cy }, axis: "x" },
      { at: { x: x0 - ox, y: cy }, edge: { x: x0, y: cy }, anchor: { x: x1, y: cy }, axis: "x" },
    ];
  }

  /** Starts scaling if `p` is on a handle (the nearest, if on several). */
  #startScale(p: Point): boolean {
    const reach = HANDLE_HIT_PX / contentManager.zoom;
    let best: ScaleHandle | undefined;
    let bestDist = reach;
    for (const h of this.handles) {
      const d = Math.hypot(p.x - h.at.x, p.y - h.at.y);
      if (d <= bestDist) [best, bestDist] = [h, d];
    }
    if (!best) return false;
    this.scaling = {
      anchor: best.anchor,
      handle: best.edge,
      axis: best.axis,
      sx: 1,
      sy: 1,
      grab: { x: p.x - best.edge.x, y: p.y - best.edge.y },
    };
    return true;
  }

  /**
   * A corner: the pointer's position along the anchor–corner diagonal sets
   * one scale for both axes. An edge: its distance from the opposite edge
   * sets the scale of that axis alone.
   */
  updateScale(pointer: Point) {
    const s = this.scaling;
    if (!s) return;
    const p = { x: pointer.x - s.grab.x, y: pointer.y - s.grab.y };
    const vx = s.handle.x - s.anchor.x;
    const vy = s.handle.y - s.anchor.y;
    if (s.axis === "x") {
      if (vx !== 0) this.scaling = { ...s, sx: Math.max(MIN_SCALE, (p.x - s.anchor.x) / vx) };
      return;
    }
    if (s.axis === "y") {
      if (vy !== 0) this.scaling = { ...s, sy: Math.max(MIN_SCALE, (p.y - s.anchor.y) / vy) };
      return;
    }
    const len2 = vx * vx + vy * vy;
    if (len2 === 0) return;
    const f = Math.max(MIN_SCALE, ((p.x - s.anchor.x) * vx + (p.y - s.anchor.y) * vy) / len2);
    this.scaling = { ...s, sx: f, sy: f };
  }

  /*
   * Rotating by the handle below the frame: the angle the pointer has turned
   * around the selection's centre since the press, snapping to 15° steps
   * when close to one. Previewed as a `gesture` (as a two-finger twist is)
   * and applied on release, in the stroke's undo step. Text and images stay
   * upright (they have no rotation of their own).
   */
  rotating = $state<{ center: Point2D; start: number }>();

  /** How far below the frame the rotate handle sits (screen px): further on
   *  a narrow frame, whose bottom edge handle sits outside it. */
  get rotateOffsetPx(): number {
    return ROTATE_HANDLE_PX + this.#outsetY * contentManager.zoom;
  }

  /** Room the handles take above the frame (screen px), for the menu: half a
   *  handle, or the top edge handle outside a narrow frame. */
  get topHandleRoomPx(): number {
    return this.#outsetY * contentManager.zoom + 8;
  }

  get rotateHandle(): Point2D | undefined {
    const b = this.boundingBox;
    if (!b) return;
    return { x: b.x + b.width / 2, y: b.y + b.height + this.rotateOffsetPx / contentManager.zoom };
  }

  #startRotate(p: Point): boolean {
    const h = this.rotateHandle;
    const b = this.boundingBox;
    if (!h || !b || Math.hypot(p.x - h.x, p.y - h.y) > HANDLE_HIT_PX / contentManager.zoom) return false;
    const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    this.rotating = { center, start: Math.atan2(p.y - center.y, p.x - center.x) };
    this.gesture = { from: center, to: center, scale: 1, angle: 0 };
    return true;
  }

  updateRotate(p: Point) {
    const r = this.rotating;
    if (!r) return;
    let angle = Math.atan2(p.y - r.center.y, p.x - r.center.x) - r.start;
    const step = Math.round(angle / ROTATE_STEP) * ROTATE_STEP;
    if (Math.abs(angle - step) < ROTATE_SNAP) angle = step;
    this.gesture = { from: r.center, to: r.center, scale: 1, angle };
  }

  commit() {
    if (this.rotating) {
      this.rotating = undefined;
      this.applyGesture();
      return;
    }

    if (this.scaling) {
      const { sx, sy, anchor } = this.scaling;
      this.scaling = undefined;
      const keepWidths = !this.scaleWidths;
      if (Math.abs(sx - 1) > 1e-3 || Math.abs(sy - 1) > 1e-3)
        this.mapSelection((b) => scaleBlock(b, { x: sx, y: sy }, anchor, { keepWidths }));
      return;
    }

    if (this.isDraggingSelection) {
      this.isDraggingSelection = false;
      // "Move from anywhere": a press outside that was a tap deselects as it
      // would without the setting. A tap moves nothing and adds no undo step.
      const moved = Math.hypot(this.dragOffsetX, this.dragOffsetY) * contentManager.zoom;
      if (this.#fromOutside && isSelectionTap(moved, performance.now() - this.#pressedAt)) {
        this.#fromOutside = false;
        this.reset();
        return;
      }
      this.#fromOutside = false;
      this.updateDrag();
      return;
    }

    if (!this.isSelecting) return;

    this.updateSelection();

    const hasSelection = this.selectedIds.size > 0;
    this.isSelecting = !hasSelection;
    if (!hasSelection) this.points = [];
  }

  begin(point: Point) {
    // A press on the canvas ends a slider's preview (it never reached the note).
    this.straightenDrag = undefined;
    if (this.isSelecting) {
      this.points = [point];
    } else if (this.#startRotate(point) || this.#startScale(point)) {
      // A rotate or scale handle (checked first, they are on or outside the frame).
    } else if (this.isInsideSelection(point)) {
      this.isDraggingSelection = true;
      this.dragStart = point;
    } else if (settingsStore.store.transform_anywhere) {
      // Move from anywhere; `commit` turns it back into a deselect if it was a tap.
      this.isDraggingSelection = true;
      this.#fromOutside = true;
      this.#pressedAt = performance.now();
      this.dragStart = point;
    } else {
      // A press outside deselects and starts a new loop right away, so the
      // same drag draws it (it used to take a second drag).
      this.reset();
      this.points = [point];
    }
  }

  /** Ends the gesture `begin` started without applying it (see `ToolHandlers.cancel`). */
  cancel() {
    if (this.rotating) {
      this.rotating = undefined;
      this.gesture = undefined;
    }
    this.scaling = undefined;
    this.isDraggingSelection = false;
    this.#fromOutside = false;
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;
    if (this.isSelecting) this.points = [];
  }

  /** The current move began outside the selection (see `commit`). */
  #fromOutside = false;
  /** When that press landed (ms, `performance.now`): a quick press may be a tap. */
  #pressedAt = 0;

  /*
   * Touch gestures with "move from anywhere": one finger moves the
   * selection, two fingers move, scale and rotate it. `gesture` is the
   * preview (a CSS transform of the selection canvas and frame), and
   * `applyGesture` writes it into the blocks; the canvas controller calls it
   * whenever the finger count changes and when the fingers lift. The whole
   * touch sequence is one undo step (`beginGestures` / `endGestures`).
   */
  gesture = $state<Similarity>();
  #gestureHistory = false;

  beginGestures() {
    if (this.#gestureHistory) return;
    this.#gestureHistory = true;
    tabManager.tab?.history.begin(t("editor.lasso.undo.transform"));
  }

  applyGesture() {
    const g = this.gesture;
    this.gesture = undefined;
    if (!g) return;
    const still =
      g.from.x === g.to.x && g.from.y === g.to.y && Math.abs(g.scale - 1) < 1e-4 && Math.abs(g.angle) < 1e-4;
    if (still) return;
    const keepWidths = !this.scaleWidths;
    const t = { ...g, scale: Math.max(MIN_SCALE, g.scale) };
    // Raw ink is stored as its centre line before it turns, or the pixel
    // staircase would come back (`straighten/bake.ts`).
    this.mapSelection((b) => transformBlock(bakeForRotation(b, t.angle), t, { keepWidths }));
  }

  endGestures() {
    this.applyGesture();
    if (!this.#gestureHistory) return;
    this.#gestureHistory = false;
    tabManager.tab?.history.commit();
  }

  /** Inside the box, or within `GRAB_PX` of it on screen: a press that near
   *  moves the selection rather than deselecting it. */
  isInsideSelection(p: Point) {
    const b = this.boundingBox;
    if (!b) return false;

    const m = GRAB_PX / contentManager.zoom;
    return (
      p.x >= b.x - m && p.x <= b.x + b.width + m && p.y >= b.y - m && p.y <= b.y + b.height + m
    );
  }
}

export const lassoManager = new LassoManager();
