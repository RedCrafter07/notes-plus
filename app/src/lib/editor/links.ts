import type { Backlink, Block, BlockLink, Layer, Meta, Page } from "#lib/tauri/bindings.ts";
import { unionBounds, type ContentBounds, type Point2D } from "#lib/util/canvasBounds.ts";
import { blockBounds, newId } from "./blocks";
import { isContentLayer } from "./layers";

/*
 * Links from ink, text and images to a page or a note (format v11). A link
 * is an optional `link` on those three block types, and the blocks linked in
 * one action share its `id`, so they get one badge. Links to "this note"
 * carry no `note`; a copy made for another note names the note instead
 * (`absolutizeLinks`), and a paste back into it drops the name again.
 *
 * Pure functions: the badges, the Links panel and the clipboards call them,
 * and `links.test.ts` covers them.
 */

type LinkableBlock = Extract<Block, { type: "Stroke" | "Text" | "Image" }>;

const isLinkable = (b: Block): b is LinkableBlock =>
  b.type === "Stroke" || b.type === "Text" || b.type === "Image";

/** Gap between a group's top-left corner and its badge, in content units. */
const BADGE_GAP = 8;

/** Longest label kept, in characters (code points, as the Rust side counts them). */
const LABEL_MAX = 200;

/** The link a block points to, or `null`. */
export function blockLink(b: Block): BlockLink | null {
  return isLinkable(b) ? (b.link ?? null) : null;
}

/** A copy of `b` with `link` set, or with it removed for `null`. Keeps the id. */
function setLink(b: Block, link: BlockLink | null): Block {
  if (!isLinkable(b)) return b;
  const out = { ...b };
  if (link) out.link = link;
  else delete out.link;
  return out;
}

/** `b` linked to `link`, with a new id (an edit, like every block change). */
export function withLink(b: Block, link: BlockLink): Block {
  return isLinkable(b) ? setLink({ ...b, id: newId() }, link) : b;
}

/** `b` without its link, with a new id. */
export function withoutLink(b: Block): Block {
  return isLinkable(b) ? setLink({ ...b, id: newId() }, null) : b;
}

/**
 * Gives the linked blocks in `blocks` fresh group ids: each old group becomes
 * one new group. Pass one `fresh` map to several calls to keep a group
 * together across them (a selection over several layers, or several pages).
 * Block ids stay as they are, so call it after the copies have their ids.
 */
export function relinkCopies(blocks: Block[], fresh = new Map<string, string>()): Block[] {
  return blocks.map((b) => {
    const link = blockLink(b);
    if (!link) return b;
    let id = fresh.get(link.id);
    if (id === undefined) {
      id = newId();
      fresh.set(link.id, id);
    }
    return setLink(b, { ...link, id });
  });
}

/**
 * Blocks copied out of note `sourceNoteId`: a link to "this note" (no `note`)
 * names that note, so it still points at it once pasted elsewhere. An empty
 * id changes nothing. Unlinked blocks come back as they are.
 */
export function absolutizeLinks(blocks: Block[], sourceNoteId: string): Block[] {
  if (!sourceNoteId) return blocks;
  return blocks.map((b) => {
    const link = blockLink(b);
    if (!link || link.note) return b;
    return setLink(b, { ...link, note: sourceNoteId });
  });
}

/**
 * Blocks pasted into note `targetNoteId`: a link that names that note goes
 * back to "this note" (no `note`). The inverse of `absolutizeLinks`.
 */
export function relativizeLinks(blocks: Block[], targetNoteId: string): Block[] {
  if (!targetNoteId) return blocks;
  return blocks.map((b) => {
    const link = blockLink(b);
    if (!link || link.note !== targetNoteId) return b;
    const out = { ...link };
    delete out.note;
    return setLink(b, out);
  });
}

/**
 * The link groups on the visible drawing layers: one per link id, with the
 * union of its blocks' bounds. Blocks on hidden layers are left out.
 */
export interface LinkGroup {
  id: string;
  link: BlockLink;
  bounds: ContentBounds;
  blocks: { layerId: string; blockId: string }[];
}

/** The linked blocks of one layer, by link id. Cached per `blocks` array. */
interface LayerLinks {
  link: BlockLink;
  blocks: Block[];
}

const layerLinksCache = new WeakMap<Block[], Map<string, LayerLinks>>();

function layerLinks(blocks: Block[]): Map<string, LayerLinks> {
  let byId = layerLinksCache.get(blocks);
  if (byId) return byId;
  byId = new Map();
  for (const b of blocks) {
    const link = blockLink(b);
    if (!link) continue;
    const entry = byId.get(link.id);
    if (entry) entry.blocks.push(b);
    else byId.set(link.id, { link, blocks: [b] });
  }
  layerLinksCache.set(blocks, byId);
  return byId;
}

/**
 * Only the linked blocks are cached, not their bounds: a text box's bounds
 * change when its font loads, so they are read each time.
 */
export function linkGroups(layers: Layer[]): LinkGroup[] {
  const groups = new Map<string, { link: BlockLink; bounds: ContentBounds | null; blocks: LinkGroup["blocks"] }>();
  for (const layer of layers) {
    if (!layer.visible || !isContentLayer(layer)) continue;
    for (const [id, entry] of layerLinks(layer.blocks)) {
      let g = groups.get(id);
      if (!g) {
        g = { link: entry.link, bounds: null, blocks: [] };
        groups.set(id, g);
      }
      for (const b of entry.blocks) {
        g.blocks.push({ layerId: layer.id, blockId: b.id });
        const bb = blockBounds(b);
        if (bb) g.bounds = g.bounds ? unionBounds(g.bounds, bb) : bb;
      }
    }
  }
  const out: LinkGroup[] = [];
  for (const [id, g] of groups) {
    if (g.bounds) out.push({ id, link: g.link, bounds: g.bounds, blocks: g.blocks });
  }
  return out;
}

/** Where a group's badge goes: just outside the top-left corner of its bounds. */
export function badgeAnchor(bounds: ContentBounds): Point2D {
  return { x: bounds.min.x - BADGE_GAP, y: bounds.min.y - BADGE_GAP };
}

/** What a link points at, as the app can reach it. */
export interface LinkCtx {
  /** The note open in this tab. */
  noteId: string;
  /** The tabs of this window, and the note each holds (saved or not). */
  tabs: { index: number; noteId: string; path?: string }[];
  /** The library's files, with their note ids. */
  files: { id: string; path: string; edited_at: string }[];
}

export type Resolved =
  | { kind: "here"; pageId?: string }
  | { kind: "tab"; tab: number; pageId?: string }
  | { kind: "file"; path: string; pageId?: string }
  | { kind: "missing" };

/**
 * Where `link` leads. An absent note, or this note's id, is here. Otherwise
 * a tab of this window with that note, then a library file with that id.
 * When several files share the id (one copied in Explorer), the one named
 * `<id>.rnpf` wins, then the most recently edited.
 */
export function resolveLink(link: BlockLink, ctx: LinkCtx): Resolved {
  const note = link.note;
  const pageId = link.page ?? undefined;
  if (!note || note === ctx.noteId) return { kind: "here", pageId };
  const tab = ctx.tabs.find((t) => t.noteId === note);
  if (tab) return { kind: "tab", tab: tab.index, pageId };
  const named = `${note}.rnpf`;
  const file = ctx.files
    .filter((f) => f.id === note)
    .sort((a, b) => Number(fileName(b.path) === named) - Number(fileName(a.path) === named) || newestFirst(a.edited_at, b.edited_at))[0];
  return file ? { kind: "file", path: file.path, pageId } : { kind: "missing" };
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? "";

/** Newer first. Dates that do not parse fall back to comparing the strings. */
function newestFirst(a: string, b: string): number {
  const x = Date.parse(a);
  const y = Date.parse(b);
  if (Number.isNaN(x) || Number.isNaN(y)) return a < b ? 1 : a > b ? -1 : 0;
  return y - x;
}

/** The label a link keeps for its target: "Title · Page 3", at most 200 characters. */
export function linkLabel(title: string, pageLabel?: string): string {
  const s = pageLabel ? `${title.trim()} · ${pageLabel}` : title.trim();
  const chars = Array.from(s);
  return chars.length > LABEL_MAX ? chars.slice(0, LABEL_MAX - 1).join("") + "…" : s;
}

/** A page's link targets, each once, in order of first appearance over all its layers, as stored. */
function pageLinkTargets(page: Page): { note?: string; page?: string }[] {
  const seen = new Set<string>();
  const out: { note?: string; page?: string }[] = [];
  for (const layer of page.layers)
    for (const b of layer.blocks) {
      const link = blockLink(b);
      if (!link) continue;
      const target = { note: link.note ?? undefined, page: link.page ?? undefined };
      const key = JSON.stringify([target.note ?? null, target.page ?? null]);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(target);
    }
  return out;
}

/**
 * The backlink rows an open note gives for `targetNoteId`, with the rules of
 * `common::io::links::backlinks`: every layer counts, hidden ones too, and a
 * link with no note points at the note itself. `path` is the note's file.
 * Unlike the index, the list is not capped.
 */
export function noteBacklinks(note: { meta: Meta; pages: Page[] }, path: string, targetNoteId: string): Backlink[] {
  const out: Backlink[] = [];
  if (!targetNoteId) return out;
  note.pages.forEach((page, page_index) => {
    for (const target of pageLinkTargets(page)) {
      if ((target.note ?? note.meta.id) !== targetNoteId) continue;
      out.push({
        path,
        note_id: note.meta.id,
        title: note.meta.title,
        folder: note.meta.folder,
        page_id: page.id,
        page_index,
        page_name: page.name,
        target_page: target.page ?? null,
      });
    }
  });
  return out;
}

/**
 * The Links panel's list: the indexed backlinks, with the rows of each note
 * open in this window (`local`) in place of that note's indexed rows. A
 * note listed twice keeps its first rows. The rows to `currentPageId` come
 * first; the rest keep their order (indexed rows, then local ones).
 */
export function mergeBacklinks(
  indexed: Backlink[],
  local: { noteId: string; rows: Backlink[] }[],
  currentPageId?: string | null,
): Backlink[] {
  const byNote = new Map<string, Backlink[]>();
  for (const l of local) if (!byNote.has(l.noteId)) byNote.set(l.noteId, l.rows);
  const rows = [...indexed.filter((r) => !byNote.has(r.note_id)), ...[...byNote.values()].flat()];
  if (!currentPageId) return rows;
  return [...rows.filter((r) => r.target_page === currentPageId), ...rows.filter((r) => r.target_page !== currentPageId)];
}
