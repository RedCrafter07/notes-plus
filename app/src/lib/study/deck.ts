import { isFreeInfinite, sheetBounds } from "#lib/editor/pageFormats.ts";
import { pageTapes, tapeCorners, type TapeBlock } from "#lib/editor/tape.ts";
import type { Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect, padBounds, type ContentBounds } from "#lib/util/canvasBounds.ts";
import { isDue, type CardProgress } from "./leitner";

/*
 * The flashcards of a notebook: every tape on a visible layer is a card
 * (image occlusion). Pure, so the review overlay and its tests share it.
 */

/** Which pages a review covers: the current page, its section, or the notebook. */
export type DeckScope = "page" | "section" | "notebook";

/** One card to review: a tape, and the page it is on (a plain copy). */
export interface DeckCard {
  cardId: string;
  pageIndex: number;
  page: Page;
  tape: TapeBlock;
}

/** The tape's box, rotation included: what a card's position is measured by. */
function tapeBox(tape: TapeBlock): ContentBounds {
  const corners = tapeCorners(tape);
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return boundsFromRect(x, y, Math.max(...xs) - x, Math.max(...ys) - y);
}

/** Pages with the same section run together; pages before the first section have none. */
function sectionKey(page: Page): string | null {
  return page.section?.id ?? null;
}

/** The inclusive range of page indexes the scope covers. */
function scopeRange(pages: readonly Page[], scope: DeckScope, current: number): [number, number] {
  if (pages.length === 0) return [0, -1];
  if (scope === "notebook") return [0, pages.length - 1];
  const at = Math.min(Math.max(current, 0), pages.length - 1);
  if (scope === "page") return [at, at];
  // A section is the run of consecutive pages around the current one.
  const key = sectionKey(pages[at]);
  let from = at;
  let to = at;
  while (from > 0 && sectionKey(pages[from - 1]) === key) from--;
  while (to < pages.length - 1 && sectionKey(pages[to + 1]) === key) to++;
  return [from, to];
}

/**
 * The cards of a scope, in review order: by page, then top to bottom and
 * left to right by each tape's box. A card id shared by several tapes is
 * one card, placed where its first tape is. Tapes on hidden layers are not
 * cards (`pageTapes` skips them).
 */
export function collectCards(pages: readonly Page[], scope: DeckScope, current: number): DeckCard[] {
  const [from, to] = scopeRange(pages, scope, current);
  const found: { card: DeckCard; box: ContentBounds }[] = [];
  for (let pageIndex = from; pageIndex <= to; pageIndex++) {
    const page = pages[pageIndex];
    for (const tape of pageTapes(page))
      found.push({ card: { cardId: tape.card_id, pageIndex, page, tape }, box: tapeBox(tape) });
  }
  found.sort(
    (a, b) =>
      a.card.pageIndex - b.card.pageIndex || a.box.min.y - b.box.min.y || a.box.min.x - b.box.min.x,
  );
  const seen = new Set<string>();
  const cards: DeckCard[] = [];
  for (const { card } of found) {
    if (seen.has(card.cardId)) continue;
    seen.add(card.cardId);
    cards.push(card);
  }
  return cards;
}

/** The cards due now, in the order given. A card with no record is new, so due. */
export function dueCards(
  cards: readonly DeckCard[],
  progress: Partial<Record<string, CardProgress>> | undefined,
  now: number,
): DeckCard[] {
  return cards.filter((card) => isDue(progress?.[card.cardId], now));
}

/**
 * The area a card shows: the page around its tape, with the tape covered.
 * On a fixed or endless page that is the full width of the sheet, the tape's
 * height plus a margin of `max(240, 1.5 × height)` above and below, clamped
 * to the sheet. On a free infinite page it is the tape padded on every side.
 */
export function cardArea(page: Page, tape: TapeBlock): ContentBounds {
  const box = tapeBox(tape);
  const sheet = isFreeInfinite(page) ? null : sheetBounds(page);
  if (!sheet) return padBounds(box, Math.max(320, tape.width / 2));
  const margin = Math.max(240, 1.5 * box.height);
  const top = Math.max(sheet.min.y, box.min.y - margin);
  const bottom = Math.min(sheet.max.y, box.max.y + margin);
  return boundsFromRect(sheet.min.x, top, sheet.width, bottom - top);
}
