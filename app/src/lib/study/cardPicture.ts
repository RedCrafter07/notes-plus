import type { Assets } from "#lib/editor/assets.ts";
import { renderArea } from "#lib/editor/render/page.ts";
import type { TapeMode } from "#lib/editor/tape.ts";
import type { Page } from "#lib/tauri/bindings.ts";
import { encodeCanvas } from "#lib/util/encode.ts";
import { cardArea, type DeckCard } from "./deck";

/*
 * A card's two pictures, rendered on the CPU like every other page render.
 * Each is made once per page object and side, so going back to a card, or
 * prefetching the next one, costs nothing the second time.
 */

export type CardSide = "front" | "back";

/** Pixels across a card picture: enough for a tablet at full width. */
export const CARD_PIXELS = 1200;

const pictures = new WeakMap<Page, Map<string, Promise<string | null>>>();

/** A card picture's size in pixels: `CARD_PIXELS` across, its height to the area's ratio. */
export function pictureSize(area: { width: number; height: number }): { width: number; height: number } {
  const width = CARD_PIXELS;
  return { width, height: Math.max(1, Math.round((width * area.height) / area.width)) };
}

/**
 * How each tape draws on one side. The card's own tapes are covered on the
 * front and revealed on the back; every other tape stays covered ("hide all,
 * guess one"). A card id shared by several tapes reveals all of them.
 */
export function cardLook(cardId: string, side: CardSide): TapeMode {
  return (tape) => (side === "back" && tape.card_id === cardId ? "revealed" : "cover");
}

/**
 * The card's picture on one side, as a PNG data URL, or `null` if the page
 * could not be drawn (a blank draw, or a render error).
 */
export function cardPicture(card: DeckCard, side: CardSide, assets: Assets): Promise<string | null> {
  let perPage = pictures.get(card.page);
  if (!perPage) {
    perPage = new Map();
    pictures.set(card.page, perPage);
  }
  const key = `${card.tape.id}:${side}`;
  let picture = perPage.get(key);
  if (!picture) {
    const area = cardArea(card.page, card.tape);
    const { width, height } = pictureSize(area);
    picture = renderArea(card.page, assets, area, { width, height, tapes: cardLook(card.cardId, side) })
      .then((canvas) => (canvas ? encodeCanvas(canvas) : null))
      .catch(() => null);
    perPage.set(key, picture);
  }
  return picture;
}
