import type { NoteData, Page } from "#lib/tauri/bindings.ts";
import { withoutPrivate, type PrivacyOptions } from "#lib/library/share.ts";

/** A part of the export that goes into the embedded notebook. */
export interface EmbedJob {
  page: Page;
  /** Only these blocks (a selection export). */
  only?: Set<string>;
}

export interface EmbedOptions {
  /** Keep the imported PDF of the exported pages (the export has paper). */
  includePaper: boolean;
  /** What the copy leaves out, as the share dialog does (dates, bookmarks, regions, links to other notebooks). */
  privacy: PrivacyOptions;
  /** Keep the notebook's cover (its picture is large, so it is off unless asked). */
  cover: boolean;
}

/**
 * The notebook an export embeds: the exported pages of `full`, a selection
 * only its selected blocks. It is a fresh note with no folder or tags, its
 * view reset, and `privacy` applied to what is left. Pure, so it is tested;
 * `packEmbeddedRnpf` packs the result through the backend.
 */
export function embeddedNote(full: NoteData, jobs: EmbedJob[], o: EmbedOptions, now: string): NoteData {
  const pageById = new Map(full.content.pages.map((p) => [p.id, p]));
  const seen = new Set<string>();
  const exported: Page[] = [];

  for (const job of jobs) {
    if (job.only) {
      const src = pageById.get(job.page.id) ?? job.page;
      const copy: Page = {
        ...src,
        layers: src.layers.map((l) => ({
          ...l,
          blocks: l.blocks.filter((b) => job.only!.has(b.id)),
        })),
      };
      if (!o.includePaper) {
        copy.background_asset = null;
        copy.background_crop = null;
      }
      exported.push(copy);
    } else if (!seen.has(job.page.id)) {
      seen.add(job.page.id);
      exported.push(pageById.get(job.page.id) ?? job.page);
    }
  }

  const kept = withoutPrivate(exported, full.meta, o.privacy, now);
  return {
    // Without `cover`, no cover: an export is some pages, not the notebook, and the picture is large.
    meta: { ...kept.meta, id: crypto.randomUUID(), folder: null, tags: [], cover: o.cover ? (full.meta.cover ?? null) : null },
    content: { pages: kept.pages },
    state: {
      zoom: 1,
      pan_x: 0,
      pan_y: 0,
      current_page: 0,
      current_layer: 0,
      collapsed_sections: [],
      active_layers: {},
      cards: {},
      scroll: false,
    },
  };
}
