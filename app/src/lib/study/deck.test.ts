import { describe, expect, test } from "vitest";
import type { Block, Layer, Page } from "#lib/tauri/bindings.ts";
import type { TapeBlock } from "#lib/editor/tape.ts";
import { cardArea, collectCards, dueCards, type DeckCard } from "./deck";

/** A tape block with a card id, unrotated unless given. */
function tape(id: string, cardId: string, x: number, y: number, width: number, height: number, rotation?: number): Block {
  return {
    type: "Tape",
    id,
    card_id: cardId,
    x,
    y,
    width,
    height,
    color: "#f9e2af",
    ...(rotation !== undefined ? { rotation } : {}),
  } as Block;
}

const layer = (id: string, blocks: Block[] = [], visible = true): Layer =>
  ({ id, name: id, blocks, visible, locked: false }) as unknown as Layer;

/** A page of `width` × `height` (negative for the open-ended kinds), with `layers`. */
function page(id: string, layers: Layer[], opts: { width?: number; height?: number; section?: string | null } = {}): Page {
  const section = opts.section ?? null;
  return {
    id,
    name: id,
    width: opts.width ?? 200,
    height: opts.height ?? 1000,
    layers,
    section: section === null ? null : { id: section, name: section },
  } as unknown as Page;
}

const ids = (cards: DeckCard[]) => cards.map((c) => c.cardId);

describe("collectCards scope", () => {
  // Page 0 has no section; 1 and 2 share S1; 3 is S2; 4 is S1 again, not a run with 1 and 2.
  const pages = [
    page("p0", [layer("l", [tape("t0", "c0", 0, 0, 10, 10)])]),
    page("p1", [layer("l", [tape("t1", "c1", 0, 0, 10, 10)])], { section: "S1" }),
    page("p2", [layer("l", [tape("t2", "c2", 0, 0, 10, 10)])], { section: "S1" }),
    page("p3", [layer("l", [tape("t3", "c3", 0, 0, 10, 10)])], { section: "S2" }),
    page("p4", [layer("l", [tape("t4", "c4", 0, 0, 10, 10)])], { section: "S1" }),
  ];

  test("page covers only the current page", () => {
    expect(ids(collectCards(pages, "page", 1))).toEqual(["c1"]);
  });

  test("section covers the run of consecutive pages with the same section", () => {
    expect(ids(collectCards(pages, "section", 1))).toEqual(["c1", "c2"]);
    expect(ids(collectCards(pages, "section", 4))).toEqual(["c4"]);
  });

  test("pages before the first section form their own run", () => {
    expect(ids(collectCards(pages, "section", 0))).toEqual(["c0"]);
  });

  test("notebook covers every page in order", () => {
    expect(ids(collectCards(pages, "notebook", 3))).toEqual(["c0", "c1", "c2", "c3", "c4"]);
  });

  test("a current index out of range is clamped, and no pages make no cards", () => {
    expect(ids(collectCards(pages, "page", 99))).toEqual(["c4"]);
    expect(collectCards([], "notebook", 0)).toEqual([]);
  });
});

describe("collectCards order", () => {
  test("by page, then top and left by each tape's box, rotation included", () => {
    // B is 10 wide and 100 tall at y 0, turned flat: its box is 45 to 55 down the page,
    // below A (20) and C (20), even though its unturned y is 0.
    const a = tape("a", "A", 0, 20, 50, 10);
    const c = tape("c", "C", 10, 20, 10, 10);
    const b = tape("b", "B", 0, 0, 10, 100, Math.PI / 2);
    const cards = collectCards([page("p", [layer("l", [b, c, a])])], "notebook", 0);
    expect(ids(cards)).toEqual(["A", "C", "B"]);
  });

  test("a later page comes after an earlier one whatever the positions", () => {
    const pages = [
      page("p0", [layer("l", [tape("x", "low", 0, 900, 10, 10)])]),
      page("p1", [layer("l", [tape("y", "high", 0, 0, 10, 10)])]),
    ];
    expect(ids(collectCards(pages, "notebook", 0))).toEqual(["low", "high"]);
  });
});

describe("collectCards uniqueness and hidden layers", () => {
  test("tapes sharing a card id are one card, placed by its first tape", () => {
    const pages = [
      page("p0", [layer("l", [tape("t-low", "dup", 0, 50, 10, 10), tape("t-high", "dup", 0, 10, 10, 10)])]),
      page("p1", [layer("l", [tape("t-other", "dup", 0, 0, 10, 10), tape("t-own", "own", 0, 0, 10, 10)])]),
    ];
    const cards = collectCards(pages, "notebook", 0);
    expect(ids(cards)).toEqual(["dup", "own"]);
    expect(cards[0].tape.id).toBe("t-high");
  });

  test("a tape on a hidden layer is not a card and does not take a visible one's id", () => {
    const pages = [
      page("p0", [
        layer("shown", [tape("v", "visible", 0, 0, 10, 10)]),
        layer("hidden", [tape("h", "visible", 0, 0, 10, 10), tape("h2", "secret", 0, 0, 10, 10)], false),
      ]),
    ];
    const cards = collectCards(pages, "notebook", 0);
    expect(ids(cards)).toEqual(["visible"]);
    expect(cards[0].tape.id).toBe("v");
  });
});

describe("dueCards", () => {
  test("a new card is due, a card due later is not, and a card due now is", () => {
    const now = 1_000_000;
    const pages = [
      page("p", [
        layer("l", [
          tape("t0", "new", 0, 0, 10, 10),
          tape("t1", "later", 0, 20, 10, 10),
          tape("t2", "now", 0, 40, 10, 10),
        ]),
      ]),
    ];
    const cards = collectCards(pages, "notebook", 0);
    const progress = { later: { level: 1, due: now + 1 }, now: { level: 2, due: now } };
    expect(ids(dueCards(cards, progress, now))).toEqual(["new", "now"]);
    expect(ids(dueCards(cards, undefined, now))).toEqual(["new", "later", "now"]);
  });
});

describe("cardArea", () => {
  test("a fixed page takes the full width, the tape plus 240 above and below", () => {
    const p = page("p", [layer("l")], { width: 200, height: 1000 });
    const area = cardArea(p, tape("t", "c", 40, 400, 100, 20) as TapeBlock);
    expect(area.min).toEqual({ x: 0, y: 160 });
    expect(area.max).toEqual({ x: 200, y: 660 });
    expect(area.width).toBe(200);
    expect(area.height).toBe(500);
  });

  test("the margin is clamped to the sheet", () => {
    const p = page("p", [layer("l")], { width: 200, height: 1000 });
    const area = cardArea(p, tape("t", "c", 40, 20, 100, 20) as TapeBlock);
    expect(area.min.y).toBe(0);
    expect(area.max.y).toBe(280);
  });

  test("a tall tape takes 1.5 times its height as the margin", () => {
    const p = page("p", [layer("l")], { width: 200, height: 2000 });
    const area = cardArea(p, tape("t", "c", 40, 800, 100, 300) as TapeBlock);
    expect(area.min.y).toBe(350);
    expect(area.max.y).toBe(1550);
  });

  test("a rotated tape is measured by its box, not its unturned height", () => {
    const p = page("p", [layer("l")], { width: 200, height: 1000 });
    // Unturned it is 100 tall from y 0; turned flat it is 10 tall from y 45.
    const area = cardArea(p, tape("t", "c", 0, 0, 10, 100, Math.PI / 2) as TapeBlock);
    expect(area.min.y).toBe(0);
    expect(area.max.y).toBe(295);
  });

  test("an endless page is the full width of its sheet", () => {
    const p = page("p", [layer("l")], { width: 200, height: -1 });
    const area = cardArea(p, tape("t", "c", 40, 400, 100, 20) as TapeBlock);
    expect(area.min.x).toBe(0);
    expect(area.max.x).toBe(200);
  });

  test("a free infinite page pads the tape by max(320, width / 2) on every side", () => {
    const p = page("p", [layer("l")], { width: -1, height: -1 });
    const area = cardArea(p, tape("t", "c", 100, 100, 40, 20) as TapeBlock);
    expect(area.min).toEqual({ x: -220, y: -220 });
    expect(area.max).toEqual({ x: 460, y: 440 });
  });
});
