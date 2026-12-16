import { t } from "#lib/i18n/index.svelte.ts";
import type { Block, Layer, Page } from "#lib/tauri/bindings.ts";
import type { ContentBounds, Point2D } from "#lib/util/canvasBounds.ts";
import { newId, normalizeRotation, rotatedCorners } from "./blocks";

/*
 * Tape: opaque strips over part of a page, tapped to reveal (`Block::Tape`).
 * Tape is drawn above every layer of its page, so these functions read the
 * layers only for which tapes exist and which of them show. Pages passed in
 * must hold plain block copies (see plain.svelte.ts): a proxied note would
 * cost a proxy per block on every hit test or repaint.
 */

export type TapeBlock = Extract<Block, { type: "Tape" }>;

/** The colours the tape tool offers. Opaque; the first is the default. */
export const TAPE_COLORS = ["#f9e2af", "#a6e3a1", "#89b4fa", "#f5c2e7"] as const;

/** A drag shorter than this makes no tape, so a tap never leaves one behind. */
export const TAPE_MIN_LENGTH = 8;

/** Padding around a lasso selection when it is covered with tape. */
export const COVER_PAD = 8;

/** A strip dragged within this angle of flat is made exactly flat. */
const FLAT_SNAP = (4 * Math.PI) / 180;

/** The look of a revealed tape: a dashed outline, and a faint fill. Content units. */
export const REVEAL_LINE = 2;
export const REVEAL_DASH: readonly number[] = [6, 4];
export const REVEAL_FILL = 0.15;

/** How one tape draws: covered (opaque), revealed (outline), or not at all. */
export type TapeLook = "cover" | "revealed" | "none";

/**
 * Which tapes a render shows: none (`"omit"`, the default, so exports leave
 * them out), all covered, or a choice per tape.
 */
export type TapeMode = "omit" | "cover" | ((tape: TapeBlock) => TapeLook);

export function tapeLook(tape: TapeBlock, mode: TapeMode): TapeLook {
  if (mode === "omit") return "none";
  if (mode === "cover") return "cover";
  return mode(tape);
}

function makeTape(
  x: number,
  y: number,
  width: number,
  height: number,
  rotation: number | undefined,
  color: string,
): TapeBlock {
  return {
    type: "Tape",
    id: newId(),
    card_id: newId(),
    x,
    y,
    width,
    height,
    color,
    // Absent, not null, for an unrotated tape: a saved file reads the same as one from before.
    ...(rotation !== undefined ? { rotation } : {}),
  };
}

/** What the tape tool draws: a band along the drag, or the rectangle between its corners. */
export type TapeShape = "strip" | "box";

/**
 * The tape for a drag from `from` to `to`, or `undefined` for a drag that is
 * a tap: at most `tapMove` content units (the screen tap distance at this
 * zoom), or shorter than `TAPE_MIN_LENGTH`. A `strip` is `width` thick along
 * the drag, flat within `FLAT_SNAP`; a `box` is the rectangle between the two
 * corners, and both its sides must be `TAPE_MIN_LENGTH` or more.
 */
export function tapeFromDrag(
  from: Point2D,
  to: Point2D,
  { shape, width, color }: { shape: TapeShape; width: number; color: string },
  tapMove = 0,
): TapeBlock | undefined {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < TAPE_MIN_LENGTH || length <= tapMove) return undefined;

  if (shape === "box") {
    if (Math.abs(dx) < TAPE_MIN_LENGTH || Math.abs(dy) < TAPE_MIN_LENGTH) return undefined;
    return makeTape(
      Math.min(from.x, to.x),
      Math.min(from.y, to.y),
      Math.abs(dx),
      Math.abs(dy),
      undefined,
      color,
    );
  }

  const cx = (from.x + to.x) / 2;
  const cy = (from.y + to.y) / 2;
  const flat = Math.abs(dy) <= length * Math.sin(FLAT_SNAP);
  const rotation = flat ? undefined : normalizeRotation(Math.atan2(dy, dx));
  return makeTape(cx - length / 2, cy - width / 2, length, width, rotation, color);
}

/** A tape covering `bounds` with `pad` to spare on every side. */
export function coverTape(bounds: ContentBounds, color: string, pad = COVER_PAD): TapeBlock {
  return makeTape(
    bounds.min.x - pad,
    bounds.min.y - pad,
    bounds.width + 2 * pad,
    bounds.height + 2 * pad,
    undefined,
    color,
  );
}

/** The tapes of a page's visible layers, in drawing order: the last is on top. */
export function pageTapes(page: Pick<Page, "layers">): TapeBlock[] {
  const tapes: TapeBlock[] = [];
  for (const layer of page.layers) {
    if (!layer.visible) continue;
    for (const b of layer.blocks) if (b.type === "Tape") tapes.push(b);
  }
  return tapes;
}

/** Whether `p` is on the tape, or within `tolerance` of it, in its rotated frame. */
function tapeNear(tape: TapeBlock, p: Point2D, tolerance: number): boolean {
  const cx = tape.x + tape.width / 2;
  const cy = tape.y + tape.height / 2;
  // Back into the tape's own frame: undo its clockwise rotation.
  const angle = -(tape.rotation ?? 0);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = p.x - cx;
  const dy = p.y - cy;
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  return Math.abs(lx) <= tape.width / 2 + tolerance && Math.abs(ly) <= tape.height / 2 + tolerance;
}

/** The tape on top at `p` (within `tolerance` content units), if any. */
export function tapeAt(page: Pick<Page, "layers">, p: Point2D, tolerance: number): TapeBlock | undefined {
  const tapes = pageTapes(page);
  for (let i = tapes.length - 1; i >= 0; i--) if (tapeNear(tapes[i], p, tolerance)) return tapes[i];
  return undefined;
}

/**
 * What a tape-tool gesture from `from` to `to` does. A drag further than
 * `tapMove` content units (the tap distance in screen px at this zoom) that
 * makes a tape creates it; any other drag is a tap, which toggles the reveal
 * of the tape under `from` and otherwise does nothing. A drag that is too
 * short or too thin for a tape, such as a box with a 0 side, makes nothing.
 * `tolerance` is how far from a tape a tap still hits it (content units).
 */
export function tapeGesture(
  page: Pick<Page, "layers">,
  from: Point2D,
  to: Point2D,
  opts: { shape: TapeShape; width: number; color: string },
  tolerance: number,
  tapMove: number,
): { kind: "create"; tape: TapeBlock } | { kind: "toggle"; tape: TapeBlock } | undefined {
  const tape = tapeFromDrag(from, to, opts, tapMove);
  if (tape) return { kind: "create", tape };
  if (Math.hypot(to.x - from.x, to.y - from.y) > tapMove) return undefined;
  const hit = tapeAt(page, from, tolerance);
  return hit ? { kind: "toggle", tape: hit } : undefined;
}

/**
 * The card ids of every tape in `pages`, hidden layers included. A tape that
 * is pasted must not reuse one of these (see `pasteBlock`).
 */
export function tapeCardIds(pages: readonly Pick<Page, "layers">[]): Set<string> {
  const ids = new Set<string>();
  for (const page of pages)
    for (const layer of page.layers)
      for (const b of layer.blocks) if (b.type === "Tape") ids.add(b.card_id);
  return ids;
}

/** What removing tape takes out: the card ids of the removed tapes, and how many a lock kept. */
export type TapeRemoval = { cardIds: string[]; kept: number };

/**
 * `layers` without their tapes, and what that removed. A locked layer keeps
 * its tapes: the lock protects them. A hidden layer loses its tapes, since
 * they are still in the note and "remove all tape" means all of it. A layer
 * with no tape to remove is passed through as the same object.
 */
export function removeTapesFromLayers(layers: readonly Layer[]): TapeRemoval & { layers: Layer[] } {
  const cardIds: string[] = [];
  let kept = 0;
  const out = layers.map((layer) => {
    const tapes = layer.blocks.filter((b): b is TapeBlock => b.type === "Tape");
    if (tapes.length === 0) return layer;
    if (layer.locked) {
      kept += tapes.length;
      return layer;
    }
    cardIds.push(...tapes.map((t) => t.card_id));
    return { ...layer, blocks: layer.blocks.filter((b) => b.type !== "Tape") };
  });
  return { layers: out, cardIds, kept };
}

/** `removeTapesFromLayers` over every page. A page with no tape to remove is the same object. */
export function removeTapesFromPages(pages: readonly Page[]): TapeRemoval & { pages: Page[] } {
  const cardIds: string[] = [];
  let kept = 0;
  const out = pages.map((page) => {
    const r = removeTapesFromLayers(page.layers);
    cardIds.push(...r.cardIds);
    kept += r.kept;
    return r.cardIds.length > 0 ? { ...page, layers: r.layers } : page;
  });
  return { pages: out, cardIds, kept };
}

/** "1 tape" or "3 tapes". */
export function tapeCount(n: number): string {
  return t("misc.tape.count", { n });
}

/**
 * The toast after a removal of `removed` tapes from `place` ("page" or
 * "notebook"), noting the `kept` that a lock protected.
 */
export function removalMessage(removed: number, kept: number, place: "page" | "notebook"): string {
  const sentences = [
    removed > 0
      ? t(place === "page" ? "misc.tape.removed.page" : "misc.tape.removed.notebook", { count: tapeCount(removed) })
      : t(place === "page" ? "misc.tape.none.page" : "misc.tape.none.notebook"),
  ];
  if (kept > 0) sentences.push(t("misc.tape.kept", { n: kept, count: tapeCount(kept) }));
  return sentences.join(" ");
}

/** The corners of a tape, clockwise from its top-left, in content units. */
export function tapeCorners(tape: TapeBlock): Point2D[] {
  return [...rotatedCorners(tape.x, tape.y, tape.width, tape.height, tape.rotation)];
}
