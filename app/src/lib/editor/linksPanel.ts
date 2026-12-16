import { t } from "#lib/i18n/index.svelte.ts";
import type { MessageKey } from "#lib/i18n/en.ts";
import type { Backlink, BlockLink, JotPageRef, Meta, Page } from "#lib/tauri/bindings.ts";
import { linkTitle, noteBacklinks, resolveLink, type LinkCtx } from "./links";

/*
 * The lists the Links panel (components/LinksPanel.svelte) shows: which
 * outgoing links the page has, and how each backlink reads. Pure, so the
 * order and the wording are tested.
 */

/** A group of the page's links, as `linkGroups` gives it, with what it shows now. */
export type OutgoingRow<G extends { id: string; link: BlockLink }> = G & {
  /** "Missing: {label}" for a target that is gone, otherwise the current title. */
  text: string;
  missing: boolean;
};

/** The page's outgoing groups, in the order given, each with its current title. */
export function outgoingRows<G extends { id: string; link: BlockLink }>(groups: G[], ctx: LinkCtx): OutgoingRow<G>[] {
  return groups.map((g) => {
    const missing = resolveLink(g.link, ctx).kind === "missing";
    const text = missing ? t("misc.links.missing", { label: g.link.label }) : linkTitle(g.link, ctx);
    return { ...g, text, missing };
  });
}

/** Where a backlink points on this note: its page, another page of it, or the whole notebook. */
export type BacklinkAim = "this-page" | "other-page" | "notebook";

export function backlinkAim(row: Backlink, pageId: string | null | undefined): BacklinkAim {
  if (!row.target_page) return "notebook";
  return row.target_page === pageId ? "this-page" : "other-page";
}

/**
 * The key of a backlink row in the panel's list: one row per linking page and
 * target page, so the keyed list never holds two rows with the same key.
 */
export function backlinkKey(row: Backlink): string {
  return `${row.path}|${row.page_id}|${row.target_page ?? ""}`;
}

/* Keys, not text: the text is read when a row is built, so it follows the language. */
const AIM_KEY: Record<BacklinkAim, MessageKey> = {
  "this-page": "misc.links.aim.this-page",
  "other-page": "misc.links.aim.other-page",
  notebook: "misc.links.aim.notebook",
};

/** A backlink row as the panel shows it: the notebook's title, and the linking page and where it points. */
export function backlinkRow(row: Backlink, pageId: string | null | undefined): { title: string; meta: string; aim: BacklinkAim } {
  const aim = backlinkAim(row, pageId);
  const page = row.page_name.trim() || t("misc.links.page-number", { n: row.page_index + 1 });
  return { title: row.title.trim() || t("misc.links.untitled"), meta: `${page} · ${t(AIM_KEY[aim])}`, aim };
}

/** The reference `openJotRef` takes to open a row's page. */
export function backlinkRef(row: Backlink): JotPageRef {
  return {
    path: row.path,
    note_id: row.note_id,
    note_title: row.title,
    page_id: row.page_id,
    page_number: row.page_index + 1,
  };
}

/**
 * The backlinks each open tab of this window holds for `targetNoteId`, read
 * from memory. `path` is "" for a tab that was never saved.
 */
export function openTabBacklinks(
  tabs: { meta: Meta; pages: Page[]; path?: string }[],
  targetNoteId: string,
): { noteId: string; rows: Backlink[] }[] {
  return tabs.map((t) => ({ noteId: t.meta.id, rows: noteBacklinks(t, t.path ?? "", targetNoteId) }));
}
