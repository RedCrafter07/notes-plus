import type { NoteData, Page, PagesSaveResult, PartialNote } from "#lib/tauri/bindings.ts";
import { changedPages, pageKeys, type PageKey, type Plain, type SavedPages } from "./savedPages";

/*
 * How a note is written to its file: only the pages that changed since the
 * file last held them (a partial save), or the whole note. The baseline is the
 * `SavedPages` a tab holds. It is set when the file is read and after each save
 * that wrote the file, and it is trusted only for the path it names. Anything
 * else (a linked mirror, a note with no file yet, a mirror promoted to owner)
 * gets a whole save.
 *
 * The platform writes are injected (`NoteFile`), so the rules are tested
 * without Tauri.
 */

export interface SavePlanInput {
  /** `capabilities.partialSave`: the web build writes whole notes only. */
  partialSave: boolean;
  /** The file the note is saved to; undefined for a note with none yet. */
  path: string | undefined;
  /** The tab's baseline (see `SavedPages`). */
  saved: SavedPages | undefined;
  /** The pages as they are now, live or plain. */
  pages: readonly Page[];
  /** Turns a page's settings into plain data (see `savedPages.ts`). */
  plain: Plain;
}

export interface SavePlan {
  /** Whether only `dirty` pages are written, in `order`; the backend may still ask for the whole note. */
  partial: boolean;
  /** The ids of the pages in their new order. */
  order: string[];
  /** The ids of the pages that are written whole. */
  dirty: ReadonlySet<string>;
  /** The keys of the pages as they are now: the baseline once the file holds them. */
  keys: ReadonlyMap<string, PageKey>;
}

export function planSave({ partialSave, path, saved, pages, plain }: SavePlanInput): SavePlan {
  // A baseline for another file says nothing about this one.
  const baseline = path !== undefined && saved?.path === path ? saved.pages : undefined;
  const changed = changedPages(pages, baseline, plain);
  return {
    partial: partialSave && baseline !== undefined,
    order: changed.order,
    dirty: new Set(changed.dirty.map((p) => p.id)),
    keys: changed.keys,
  };
}

/**
 * The input of a partial save: the meta and view state as they are, every page
 * id in order, and the dirty pages whole. `note` is a plain snapshot, so its
 * pages are the ones the plan was made from.
 */
export function partialInput(note: NoteData, plan: SavePlan): PartialNote {
  return {
    meta: note.meta,
    state: note.state,
    page_order: [...plan.order],
    changed: note.content.pages.filter((p) => plan.dirty.has(p.id)),
  };
}

/** The platform writes a note file takes. */
export interface NoteFile {
  /** `save_note_pages`. */
  savePages(input: PartialNote): Promise<PagesSaveResult>;
  /** `save_note`, the whole note. */
  saveWhole(): Promise<boolean>;
}

/**
 * Writes `note` to its file as `plan` says. `needsFull` means the backend
 * wrote nothing, so the whole note is written in its place. `failed` has
 * already been shown to the user, so nothing more is written. Returns whether
 * the file now holds the note; only then may the caller keep `plan.keys`.
 */
export async function writeNoteFile(note: NoteData, plan: SavePlan, file: NoteFile): Promise<boolean> {
  if (plan.partial) {
    const result = await file.savePages(partialInput(note, plan));
    if (result.status === "saved") return true;
    if (result.status === "failed") return false;
  }
  return file.saveWhole();
}

/**
 * The baseline of a note just read from `path`: the file holds the pages as
 * they were read. A linked mirror has none, since its owner saves the file.
 */
export function openedBaseline(
  path: string | undefined,
  linkedOwner: string | undefined,
  pages: readonly Page[],
  plain: Plain,
): SavedPages | undefined {
  if (path === undefined || linkedOwner !== undefined) return undefined;
  return { path, pages: pageKeys(pages, plain) };
}
