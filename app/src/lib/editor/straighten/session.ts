import type { Block } from "#lib/tauri/bindings.ts";
import { transformBlock, type Similarity, type StrokeBlock } from "../blocks";
import { bakeForRotation } from "./bake";
import { planSmoothing, smoothStroke, type SmoothPlan } from "./smooth";
import { planWriting, writingTransforms, type WritingPlan } from "./writing";

/*
 * A straighten session: the lasso menu's Straighten popover plans once on
 * the selection as it was when the popover opened (the base), previews each
 * slider position on the selection canvas only, and writes one undo step
 * per release. The sliders are absolute against the base: 50 % and then
 * 80 % gives 80 %, and each release replaces the last one's result.
 */

/** The slider positions (0..1) and the snap toggle. */
export interface Strengths {
  writing: number;
  /** Also move each word on to its line (`writingTransforms`). */
  snap: boolean;
  smooth: number;
}
export const NO_CHANGE: Strengths = { writing: 0, snap: false, smooth: 0 };

export function sameStrengths(a: Strengths, b: Strengths): boolean {
  // Snap changes nothing while the writing slider is at 0.
  return a.writing === b.writing && a.smooth === b.smooth && (a.snap === b.snap || a.writing === 0);
}

export interface StraightenPlan {
  /** Lines of writing; may be empty. */
  writing: WritingPlan;
  /** Part 2: the wobbly strokes, keyed by base id. */
  smooth: Map<string, SmoothPlan>;
}

/** Plans from the selection's strokes on layers that may change. */
export function planStraighten(strokes: readonly StrokeBlock[]): StraightenPlan {
  const writing = planWriting(strokes);
  // Letters are never smoothed; underlines (riders) may be.
  const letters = new Set(writing.lines.flatMap((l) => l.words.flat()));
  const drawn = strokes.filter((s) => !letters.has(s.id));
  // No lines means no x-height, and no size guard for the smoothing.
  return { writing, smooth: planSmoothing(drawn, writing.xHeight || undefined) };
}

/**
 * What the selection canvas draws while a slider moves. Each base stroke is
 * drawn as its `shapes` entry when part 2 reshapes it, else as it is, and
 * then moved rigidly by its `transforms` entry, in the order `straightener`
 * applies them.
 */
export interface StraightenPreview {
  transforms: Map<string, Similarity>;
  /** Strokes part 2 reshapes, keyed by base id: the smoothed stroke, before its move. */
  shapes: Map<string, StrokeBlock>;
}

/** `base` holds the session's base blocks by id (the plan is keyed by them). */
export function previewStraighten(plan: StraightenPlan, base: ReadonlyMap<string, Block>, st: Strengths): StraightenPreview {
  const shapes = new Map<string, StrokeBlock>();
  for (const id of plan.smooth.keys()) {
    const b = base.get(id);
    if (b?.type !== "Stroke") continue;
    const s = smoothStroke(b, plan.smooth.get(id)!, st.smooth);
    if (s !== b) shapes.set(id, s);
  }
  return { transforms: writingTransforms(plan.writing, st.writing, st.snap), shapes };
}

/**
 * What the note gets for each base block at `st`: the block itself when
 * nothing changes it, otherwise a new block (new id). Part 2 smooths first,
 * then part 1 moves it rigidly: the order is fixed, because smoothing a
 * rotated raw stroke would see a broken input grid (`bake.ts`). Raw ink that
 * turns is baked first, so the preview, which turns the drawn outline,
 * matches the result. The moves are computed once.
 */
export function straightener(plan: StraightenPlan, st: Strengths): (b: Block) => Block {
  const transforms = writingTransforms(plan.writing, st.writing, st.snap);
  return (b) => {
    let cur = b;
    const sp = b.type === "Stroke" ? plan.smooth.get(b.id) : undefined;
    if (b.type === "Stroke" && sp) cur = smoothStroke(b, sp, st.smooth);
    const t = b.type === "Stroke" ? transforms.get(b.id) : undefined;
    if (!t) return cur;
    return transformBlock(bakeForRotation(cur, t.angle), t, { keepWidths: true });
  };
}

/**
 * The block a release leaves in place of `current`, which came from `base`.
 * `next` is `make(base)`: a moved block, or `base` itself when the strengths
 * change nothing. Going back to no change then restores the base block and
 * its id, not a copy of it.
 */
export function releasedBlock(current: Block, base: Block, next: Block): Block {
  if (next !== base) return next;
  return current.id === base.id ? current : base;
}

/** One release in a session: the selection ids it left, and the strengths that made them. */
export interface Release {
  ids: ReadonlySet<string>;
  st: Strengths;
}

export interface SessionIds {
  baseIds: ReadonlySet<string>;
  releases: readonly Release[];
}

export function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

/** Which release (−1: the base) holds exactly `selected`, latest first; null if none. */
function releaseAt(session: SessionIds, selected: ReadonlySet<string>): number | null {
  for (let i = session.releases.length - 1; i >= 0; i--) if (sameIds(session.releases[i].ids, selected)) return i;
  return sameIds(session.baseIds, selected) ? -1 : null;
}

/**
 * The strengths the note holds for the selection `selected`: those of the
 * release that left exactly these ids, `NO_CHANGE` for the base, and
 * "stale" for anything else (a move, Level, another window's edit, an undo
 * past the base): the session then starts again from the selection.
 * Undo and redo restore selections by id, so each step lands on a release
 * or the base, and the sliders walk back with them.
 */
export function straightenShown(session: SessionIds, selected: ReadonlySet<string>): Strengths | "stale" {
  const at = releaseAt(session, selected);
  if (at === null) return "stale";
  return at === -1 ? NO_CHANGE : session.releases[at].st;
}

/**
 * The releases after one from `before` to `after`: those after the one
 * `before` matched are dropped first (the user undid them and dragged
 * again), as history drops its redo branch.
 */
export function withRelease(session: SessionIds, before: ReadonlySet<string>, after: ReadonlySet<string>, st: Strengths): Release[] {
  const at = releaseAt(session, before) ?? session.releases.length - 1;
  return [...session.releases.slice(0, at + 1), { ids: after, st }];
}
