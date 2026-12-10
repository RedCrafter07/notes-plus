import type { JotNote } from "#lib/tauri/bindings.ts";

/*
 * Pure list edits for the jot notes in `jotStore`. They return new arrays and
 * never touch the store, so undoing a delete is just putting the jot back.
 */

/** `list` with `jot` inserted at `index`; an index past the end appends. */
export function insertJotAt(list: JotNote[], index: number, jot: JotNote): JotNote[] {
  const at = Math.min(Math.max(index, 0), list.length);
  return [...list.slice(0, at), jot, ...list.slice(at)];
}

/** `list` without jot `id`, with that jot and the index it was at; undefined if absent. */
export function takeJot(
  list: JotNote[],
  id: string,
): { list: JotNote[]; jot: JotNote; index: number } | undefined {
  const index = list.findIndex((j) => j.id === id);
  if (index < 0) return undefined;
  return { list: list.filter((_, i) => i !== index), jot: list[index], index };
}
