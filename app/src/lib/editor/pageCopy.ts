import type { Block, Page } from "#lib/tauri/bindings.ts";
import { blockAsset, cloneBlock, pasteBlock } from "./blocks";
import { absolutizeLinks, relativizeLinks, relinkCopies } from "./links";

/** The attachment ids the pages use. */
export function pageAssets(pages: Page[]): string[] {
  const ids = new Set<string>();
  for (const p of pages) {
    if (p.background_asset) ids.add(p.background_asset);
    for (const l of p.layers)
      for (const b of l.blocks) {
        const a = blockAsset(b);
        if (a) ids.add(a);
      }
  }
  return [...ids];
}

/** `page` with each layer's blocks mapped by `f`; everything else is shared. */
function mapBlocks(page: Page, f: (blocks: Block[]) => Block[]): Page {
  return { ...page, layers: page.layers.map((l) => ({ ...l, blocks: f(l.blocks) })) };
}

/** A copy taken from note `noteId`: its links to "this note" name that note (see `absolutizeLinks`). */
export function absolutizePage(page: Page, noteId: string): Page {
  return mapBlocks(page, (blocks) => absolutizeLinks(blocks, noteId));
}

/** A copy pasted into note `noteId`: links that name it point back to "this note" (see `relativizeLinks`). */
export function relativizePage(page: Page, noteId: string): Page {
  return mapBlocks(page, (blocks) => relativizeLinks(blocks, noteId));
}

/**
 * A copy with fresh ids for its layers, blocks and regions (insertPages gives
 * the page its own id). Link groups get fresh ids too, through `fresh`: pass
 * one map to several pages' copies to keep a group together across them.
 *
 * Tapes get new study cards. Pasting a cut passes the cards the note holds
 * (`cutInto`), so a tape whose card is free keeps its progress (`pasteBlock`).
 */
export function freshCopy(page: Page, fresh = new Map<string, string>(), cutInto?: ReadonlySet<string>): Page {
  const copy = (b: Block) => (cutInto ? pasteBlock(b, 0, 0, { cut: true, cardIdsInNote: cutInto }) : cloneBlock(b));
  return {
    ...page,
    layers: page.layers.map((l) => ({
      ...l,
      id: crypto.randomUUID(),
      blocks: relinkCopies(l.blocks.map(copy), fresh),
    })),
    regions: page.regions.map((r) => ({ ...r, id: crypto.randomUUID() })),
  };
}

/**
 * Whether a paste into note `targetNoteId` is the paste back of a cut made in
 * note `cutFrom` (null for a copy). Only that paste keeps the cut pages' ids
 * (`keptPageIds`) and tape progress; a paste into another note is a copy.
 */
export function isPasteBack(cutFrom: string | null, targetNoteId: string): boolean {
  return cutFrom !== null && cutFrom === targetNoteId;
}

/**
 * The page ids a paste keeps. A cut page keeps its id when the note has no
 * page with it, so links that point at the page work again. Any other copy
 * gets a new id, and so does a cut page whose id the note already has (a
 * second paste). Pass `idsInNote` read just before the paste.
 */
export function keptPageIds(
  pages: Page[],
  { cut, idsInNote }: { cut: boolean; idsInNote: ReadonlySet<string> },
): Set<string> {
  if (!cut) return new Set();
  return new Set(pages.map((p) => p.id).filter((id) => !idsInNote.has(id)));
}
