import type { Page } from "#lib/tauri/bindings.ts";

/*
 * Which pages changed since the last save, for incremental saves: a save
 * writes only the changed pages and copies the rest from the file as it was.
 *
 * A page is dirty when its settings or layer list changed, or when a layer's
 * `blocks` array is another array. The settings are compared as JSON, not by
 * object identity, because the note is also changed in place (a linked
 * window's edit, `layer.visible = ...`) and identity would miss that. The
 * blocks are compared by identity, which the immutability rule makes sound:
 * a changed layer always gets a new array. A block changed in place against
 * that rule is not seen here; `saveGuard.ts` catches it in dev builds.
 */

/** A page's key at one save: its settings and its layers' block arrays. */
export type PageKey = {
  /** The page as JSON, with every layer's `blocks` left out. */
  shape: string;
  /** Each layer's `blocks` array, by identity, in layer order. */
  blocks: readonly unknown[];
};

/** Turns a (possibly proxied) value into plain data, such as the Svelte state snapshot the callers pass. */
export type Plain = (value: unknown) => unknown;

/** The file as a read or a save left it: its path and the keys of its pages. */
export type SavedPages = {
  path: string;
  pages: ReadonlyMap<string, PageKey>;
};

export type ChangedPages = {
  /** The id of every page, in note order (a repeated id appears once per page). */
  order: string[];
  /** The pages to write, in note order. */
  dirty: Page[];
  /** The keys to keep as the next baseline. A repeated id has none. */
  keys: Map<string, PageKey>;
};

/** The ids that occur once in `pages`. A repeated id cannot be matched to a baseline. */
export function uniqueIds(pages: readonly Page[]): Set<string> {
  const counts = new Map<string, number>();
  for (const p of pages) counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
  const out = new Set<string>();
  for (const [id, n] of counts) if (n === 1) out.add(id);
  return out;
}

export function pageKey(page: Page, plain: Plain): PageKey {
  // The blocks are left out before `plain` runs: a note's block list is
  // proxied and large, and walking it here would cost what the key saves.
  const shape = {
    ...page,
    layers: page.layers.map(({ blocks: _blocks, ...layer }) => layer),
  };
  return {
    shape: JSON.stringify(plain(shape)),
    blocks: page.layers.map((layer) => layer.blocks),
  };
}

/** Keys of the pages with a unique id, to keep as a baseline. */
export function pageKeys(pages: readonly Page[], plain: Plain): Map<string, PageKey> {
  const unique = uniqueIds(pages);
  const keys = new Map<string, PageKey>();
  for (const page of pages) if (unique.has(page.id)) keys.set(page.id, pageKey(page, plain));
  return keys;
}

/**
 * The pages of `pages` that differ from `baseline` (no baseline: all of them).
 * Pages sharing an id are always dirty, since a baseline cannot tell them apart.
 */
export function changedPages(
  pages: readonly Page[],
  baseline: ReadonlyMap<string, PageKey> | undefined,
  plain: Plain,
): ChangedPages {
  const unique = uniqueIds(pages);
  const order: string[] = [];
  const dirty: Page[] = [];
  const keys = new Map<string, PageKey>();
  for (const page of pages) {
    const key = pageKey(page, plain);
    order.push(page.id);
    if (!unique.has(page.id)) {
      dirty.push(page);
      continue;
    }
    keys.set(page.id, key);
    if (!baseline || differs(baseline.get(page.id), key)) dirty.push(page);
  }
  return { order, dirty, keys };
}

function differs(was: PageKey | undefined, now: PageKey): boolean {
  if (!was) return true;
  if (was.shape !== now.shape) return true;
  if (was.blocks.length !== now.blocks.length) return true;
  return now.blocks.some((blocks, i) => blocks !== was.blocks[i]);
}
