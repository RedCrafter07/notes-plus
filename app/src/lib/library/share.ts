import { blockLink, relativizeLinks, withoutLink } from "#lib/editor/links.ts";
import type { Block, Layer, NoteData, Page } from "#lib/tauri/bindings.ts";

/**
 * A copy for someone else without the layer each page showed: that choice
 * is this window's view, not part of the notebook. The legacy index goes
 * too, so the receiver starts on the first drawing layer of each page. Study
 * progress is yours, so it goes too. Pure, so it is tested.
 */
export function withoutActiveLayers(note: NoteData): NoteData {
  return { ...note, state: { ...note.state, active_layers: {}, current_layer: 0, cards: {} } };
}

/** What a copy leaves out of its pages and dates (shared copies and embedded notebooks). */
export interface PrivacyOptions {
  timestamps: boolean;
  bookmarks: boolean;
  regions: boolean;
  /** Links to other notebooks, which name them and their titles. Links to this note stay. */
  links: boolean;
}

/** What a shared copy leaves out. */
export interface ShareOptions extends PrivacyOptions {
  folder: boolean;
  tags: boolean;
  /** Keep the cover (its colour, title and picture); off clears `meta.cover`. */
  cover: boolean;
  /** Only these pages (ids); all when undefined. */
  pages?: string[];
}

/**
 * The blocks of a copy of note `sourceId` with their links fixed. A link to
 * the note itself is made relative, since the copy gets a new id; with
 * `leaveOut`, the links that still name a note go. Unchanged blocks stay the
 * same objects.
 */
function copyBlocks(blocks: Block[], sourceId: string, leaveOut: boolean): Block[] {
  const own = relativizeLinks(blocks, sourceId);
  return leaveOut ? own.map((b) => (blockLink(b)?.note ? withoutLink(b) : b)) : own;
}

/** `layer` with its links fixed as `copyBlocks` does. The same layer when no block changes. */
function copyLayer(layer: Layer, sourceId: string, leaveOut: boolean): Layer {
  const blocks = copyBlocks(layer.blocks, sourceId, leaveOut);
  return blocks.every((b, i) => b === layer.blocks[i]) ? layer : { ...layer, blocks };
}

/**
 * The pages and metadata of a copy with what `o` leaves out removed: page
 * dates, bookmarks and export regions, links to other notebooks, and the
 * note's dates (set to `now`). `meta.id` is the source note's id. Pure, so it
 * is tested.
 */
export function withoutPrivate(
  pages: Page[],
  meta: NoteData["meta"],
  o: PrivacyOptions,
  now: string,
): { pages: Page[]; meta: NoteData["meta"] } {
  return {
    pages: pages.map((p) => {
      const copy = { ...p, layers: p.layers.map((l) => copyLayer(l, meta.id, o.links)) };
      if (o.timestamps) delete copy.created_at;
      if (o.bookmarks) delete copy.bookmarked;
      if (o.regions) copy.regions = [];
      return copy;
    }),
    meta: o.timestamps ? { ...meta, created_at: now, edited_at: now } : meta,
  };
}

/**
 * A clean copy of a note for someone else: a fresh id (it is their note
 * now), the view reset to the first page, and what is private to you
 * (folder, tags, and optionally dates, bookmarks, export regions) left out.
 * The cover is kept only with `o.cover`: the backend writes its picture only
 * when `meta.cover` points at it. Pure, so it is tested.
 */
export function shareCopy(note: NoteData, o: ShareOptions, freshState: NoteData["state"], now: string): NoteData {
  const kept = withoutPrivate(
    note.content.pages.filter((p) => !o.pages || o.pages.includes(p.id)),
    note.meta,
    o,
    now,
  );
  return {
    meta: {
      ...kept.meta,
      id: crypto.randomUUID(),
      folder: o.folder ? null : note.meta.folder,
      tags: o.tags ? [] : note.meta.tags,
      cover: o.cover ? note.meta.cover : null,
    },
    content: { ...note.content, pages: kept.pages },
    // Study progress is the sender's own: a copy starts with none.
    state: { ...freshState, collapsed_sections: [], active_layers: {}, cards: {} },
  };
}
