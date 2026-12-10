import type { Block, Layer, Page } from "#lib/tauri/bindings.ts";

/*
 * Page patches for the presenter. A block never changes under the same id,
 * so a patch names blocks by id and carries only the blocks the audience has
 * not seen yet. No runes here: this runs on plain copies.
 */

export interface PagePatch {
  pageId: string;
  /** The page's own fields (everything but `layers`). */
  fields: Omit<Page, "layers">;
  layers: {
    /** The layer's own fields (everything but `blocks`). */
    fields: Omit<Layer, "blocks">;
    /** The layer's block ids, in order. */
    ids: string[];
    /** Blocks of this layer that are in no layer of the sent page. */
    added: Block[];
  }[];
}

/**
 * The patch that turns `sent` into `next`, or `null` when they are different
 * pages (then send the whole page).
 */
export function makePatch(sent: Page, next: Page): PagePatch | null {
  if (sent.id !== next.id) return null;

  const known = new Set<string>();
  for (const l of sent.layers) for (const b of l.blocks) known.add(b.id);

  const { layers, ...fields } = next;
  return {
    pageId: next.id,
    fields,
    layers: layers.map((l) => {
      const { blocks, ...layerFields } = l;
      return {
        fields: layerFields,
        ids: blocks.map((b) => b.id),
        added: blocks.filter((b) => !known.has(b.id)),
      };
    }),
  };
}

/**
 * `page` with `patch` applied, as a new page (`page` is not changed). Returns
 * `null` when the page id differs or a block the patch names is not known.
 */
export function applyPatch(page: Page, patch: PagePatch): Page | null {
  if (page.id !== patch.pageId) return null;

  const byId = new Map<string, Block>();
  for (const l of page.layers) for (const b of l.blocks) byId.set(b.id, b);
  for (const l of patch.layers) for (const b of l.added) byId.set(b.id, b);

  const layers: Layer[] = [];
  for (const l of patch.layers) {
    const blocks: Block[] = [];
    for (const id of l.ids) {
      const b = byId.get(id);
      if (!b) return null;
      blocks.push(b);
    }
    layers.push({ ...l.fields, blocks } as Layer);
  }
  return { ...patch.fields, layers } as Page;
}
