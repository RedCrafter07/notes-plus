import { describe, expect, test } from "vitest";
import type { Block, Layer, Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect } from "#lib/util/canvasBounds.ts";
import {
  COVER_PAD,
  TAPE_COLORS,
  TAPE_MIN_LENGTH,
  coverTape,
  pageTapes,
  removalMessage,
  removeTapesFromLayers,
  removeTapesFromPages,
  tapeAt,
  tapeCardIds,
  tapeCount,
  tapeFromDrag,
  tapeGesture,
  tapeLook,
  type TapeBlock,
} from "./tape";

const tape = (over: Partial<TapeBlock> = {}): TapeBlock =>
  ({ type: "Tape", id: "t", card_id: "c", x: 0, y: 0, width: 100, height: 10, color: "#f9e2af", ...over }) as TapeBlock;

const layer = (id: string, blocks: Block[], visible = true): Layer =>
  ({ id, name: id, visible, locked: false, blocks }) as Layer;

const pageWith = (...layers: Layer[]): Pick<Page, "layers"> => ({ layers });

describe("tapeFromDrag", () => {
  test("a horizontal strip runs from A to B at the chosen width", () => {
    const t = tapeFromDrag({ x: 10, y: 50 }, { x: 110, y: 50 }, { shape: "strip", width: 24, color: "#a6e3a1" });
    expect(t).toMatchObject({ type: "Tape", x: 10, y: 38, width: 100, height: 24, color: "#a6e3a1" });
    expect(t).not.toHaveProperty("rotation");
  });

  test("a drag of less than the minimum length makes nothing", () => {
    expect(tapeFromDrag({ x: 0, y: 0 }, { x: TAPE_MIN_LENGTH - 1, y: 0 }, { shape: "strip", width: 40, color: "#fff" })).toBeUndefined();
    expect(tapeFromDrag({ x: 0, y: 0 }, { x: 3, y: 4 }, { shape: "box", width: 40, color: "#fff" })).toBeUndefined();
  });

  test("a strip within 4 degrees of flat snaps flat", () => {
    const t = tapeFromDrag({ x: 0, y: 0 }, { x: 100, y: 6 }, { shape: "strip", width: 10, color: "#fff" });
    expect(t).not.toHaveProperty("rotation");
  });

  test("a steeper strip keeps its angle, about the midpoint", () => {
    const t = tapeFromDrag({ x: 0, y: 0 }, { x: 100, y: 100 }, { shape: "strip", width: 10, color: "#fff" });
    expect(t!.rotation).toBeCloseTo(Math.PI / 4);
    expect(t!.width).toBeCloseTo(Math.hypot(100, 100));
    expect(t!.x + t!.width / 2).toBeCloseTo(50 + 0);
  });

  test("a box is the rectangle between the two corners, whichever way it was dragged", () => {
    const t = tapeFromDrag({ x: 100, y: 80 }, { x: 20, y: 30 }, { shape: "box", width: 40, color: "#fff" });
    expect(t).toMatchObject({ x: 20, y: 30, width: 80, height: 50 });
    expect(t).not.toHaveProperty("rotation");
  });

  test("a box needs both sides at least the minimum length", () => {
    expect(tapeFromDrag({ x: 0, y: 0 }, { x: 60, y: 0 }, { shape: "box", width: 40, color: "#fff" })).toBeUndefined();
    expect(tapeFromDrag({ x: 0, y: 0 }, { x: 60, y: TAPE_MIN_LENGTH - 1 }, { shape: "box", width: 40, color: "#fff" })).toBeUndefined();
    expect(tapeFromDrag({ x: 0, y: 0 }, { x: 60, y: TAPE_MIN_LENGTH }, { shape: "box", width: 40, color: "#fff" })).toMatchObject({
      width: 60,
      height: TAPE_MIN_LENGTH,
    });
  });

  test("a drag no longer than the tap distance makes nothing, even past the minimum length", () => {
    const opts = { shape: "strip" as const, width: 10, color: "#fff" };
    expect(tapeFromDrag({ x: 0, y: 0 }, { x: 20, y: 0 }, opts, 24)).toBeUndefined();
    expect(tapeFromDrag({ x: 0, y: 0 }, { x: 24, y: 0 }, opts, 24)).toBeUndefined();
    expect(tapeFromDrag({ x: 0, y: 0 }, { x: 25, y: 0 }, opts, 24)).toMatchObject({ width: 25 });
  });

  test("every tape gets its own id and card id", () => {
    const a = tapeFromDrag({ x: 0, y: 0 }, { x: 50, y: 0 }, { shape: "strip", width: 10, color: "#fff" })!;
    const b = tapeFromDrag({ x: 0, y: 0 }, { x: 50, y: 0 }, { shape: "strip", width: 10, color: "#fff" })!;
    expect(a.id).not.toBe(b.id);
    expect(a.card_id).not.toBe(b.card_id);
    expect(a.card_id).not.toBe(a.id);
  });
});

describe("coverTape", () => {
  test("covers the bounds with padding on every side", () => {
    const t = coverTape(boundsFromRect(100, 200, 50, 20), "#89b4fa");
    expect(t).toMatchObject({
      type: "Tape",
      x: 100 - COVER_PAD,
      y: 200 - COVER_PAD,
      width: 50 + 2 * COVER_PAD,
      height: 20 + 2 * COVER_PAD,
      color: "#89b4fa",
    });
    expect(t).not.toHaveProperty("rotation");
  });

  test("takes the padding it is given", () => {
    expect(coverTape(boundsFromRect(0, 0, 10, 10), "#fff", 0)).toMatchObject({ x: 0, y: 0, width: 10, height: 10 });
  });

  test("offers four opaque colours, the first the default", () => {
    expect(TAPE_COLORS).toHaveLength(4);
    for (const c of TAPE_COLORS) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("tapeAt", () => {
  test("hits inside an axis-aligned tape and misses outside it", () => {
    const page = pageWith(layer("l", [tape()]));
    expect(tapeAt(page, { x: 50, y: 5 }, 0)?.id).toBe("t");
    expect(tapeAt(page, { x: 50, y: 20 }, 0)).toBeUndefined();
  });

  test("the tolerance widens the hit", () => {
    const page = pageWith(layer("l", [tape()]));
    expect(tapeAt(page, { x: 50, y: 14 }, 0)).toBeUndefined();
    expect(tapeAt(page, { x: 50, y: 14 }, 5)?.id).toBe("t");
  });

  test("a rotated tape is hit along its own axis, not the box's", () => {
    // Quarter turn clockwise: the 100-long strip now runs down from the centre.
    const page = pageWith(layer("l", [tape({ x: -50, y: -5, rotation: Math.PI / 2 })]));
    expect(tapeAt(page, { x: 0, y: 40 }, 0)?.id).toBe("t");
    expect(tapeAt(page, { x: 40, y: 0 }, 0)).toBeUndefined();
  });

  test("the topmost tape wins: the later one in the layer order", () => {
    const page = pageWith(
      layer("a", [tape({ id: "under" })]),
      layer("b", [tape({ id: "over" })]),
    );
    expect(tapeAt(page, { x: 50, y: 5 }, 0)?.id).toBe("over");
  });

  test("a hidden layer's tape cannot be hit", () => {
    const page = pageWith(layer("a", [tape({ id: "hidden" })], false));
    expect(tapeAt(page, { x: 50, y: 5 }, 0)).toBeUndefined();
  });
});

describe("pageTapes", () => {
  test("lists the visible layers' tape in layer order, and nothing else", () => {
    const stroke = { type: "Stroke", id: "s" } as unknown as Block;
    const page = pageWith(
      layer("a", [stroke, tape({ id: "a1" })]),
      layer("hidden", [tape({ id: "h1" })], false),
      layer("b", [tape({ id: "b1" }), tape({ id: "b2" })]),
    );
    expect(pageTapes(page).map((t) => t.id)).toEqual(["a1", "b1", "b2"]);
  });
});

describe("tapeLook", () => {
  const t = tape();

  test("omit draws nothing", () => {
    expect(tapeLook(t, "omit")).toBe("none");
  });

  test("cover covers every tape", () => {
    expect(tapeLook(t, "cover")).toBe("cover");
  });

  test("a function decides per tape", () => {
    const mode = (x: TapeBlock) => (x.card_id === "open" ? "revealed" : "cover");
    expect(tapeLook(tape({ card_id: "open" }), mode)).toBe("revealed");
    expect(tapeLook(tape({ card_id: "shut" }), mode)).toBe("cover");
  });
});

describe("tapeGesture", () => {
  const opts = { shape: "strip" as const, width: 40, color: "#89b4fa" };
  const page = pageWith(layer("a", [tape({ id: "hit", card_id: "hit-card", x: 0, y: 0, width: 100, height: 40 })]));
  const TOL = 12;
  const TAP = 12;

  test("a drag of the minimum length or more creates a tape", () => {
    const g = tapeGesture(page, { x: 200, y: 200 }, { x: 260, y: 200 }, opts, TOL, TAP);
    expect(g?.kind).toBe("create");
    expect(g && g.kind === "create" && g.tape).toMatchObject({ x: 200, y: 180, width: 60, height: 40, color: "#89b4fa" });
  });

  test("a long drag that starts on a tape still makes a new one", () => {
    const g = tapeGesture(page, { x: 10, y: 10 }, { x: 90, y: 10 }, opts, TOL, TAP);
    expect(g?.kind).toBe("create");
  });

  test("a tap on a tape toggles that tape, and a short drag from it does too", () => {
    const g = tapeGesture(page, { x: 50, y: 20 }, { x: 53, y: 21 }, opts, TOL, TAP);
    expect(g).toMatchObject({ kind: "toggle", tape: { card_id: "hit-card" } });
  });

  test("a tap within the tolerance of a tape toggles it, one outside does nothing", () => {
    expect(tapeGesture(page, { x: 110, y: 20 }, { x: 110, y: 20 }, opts, TOL, TAP)?.kind).toBe("toggle");
    expect(tapeGesture(page, { x: 130, y: 20 }, { x: 130, y: 20 }, opts, TOL, TAP)).toBeUndefined();
  });

  test("a tap on empty page makes nothing", () => {
    expect(tapeGesture(page, { x: 500, y: 500 }, { x: 501, y: 500 }, opts, TOL, TAP)).toBeUndefined();
  });

  test("a slide of 3 screen px at 25 % zoom is a tap: it toggles the tape under it", () => {
    const zoom = 0.25;
    const at = { x: 50, y: 20 };
    const slid = { x: 50 + 3 / zoom, y: 20 };
    const g = tapeGesture(page, at, slid, opts, 12 / zoom, 12 / zoom);
    expect(g).toMatchObject({ kind: "toggle", tape: { card_id: "hit-card" } });
  });

  test("a slide of 3 screen px at 25 % zoom on empty paper makes no tape", () => {
    const zoom = 0.25;
    const from = { x: 500, y: 500 };
    expect(tapeGesture(page, from, { x: 500 + 3 / zoom, y: 500 }, opts, 12 / zoom, 12 / zoom)).toBeUndefined();
  });

  test("a drag past the tap distance that makes no tape does nothing, even on a tape", () => {
    // A box 60 wide and 0 high: its side is too thin to be a tape, and the drag is not a tap.
    const box = { ...opts, shape: "box" as const };
    expect(tapeGesture(page, { x: 50, y: 20 }, { x: 110, y: 20 }, box, TOL, TAP)).toBeUndefined();
  });

  test("a tape on a hidden layer cannot be tapped", () => {
    const hidden = pageWith(layer("a", [tape({ x: 0, y: 0, width: 100, height: 40 })], false));
    expect(tapeGesture(hidden, { x: 50, y: 20 }, { x: 50, y: 20 }, opts, TOL, TAP)).toBeUndefined();
  });
});

describe("tapeCardIds", () => {
  test("collects the card of every tape on every layer, hidden ones too", () => {
    const pages = [
      pageWith(layer("a", [tape({ card_id: "one" })]), layer("b", [tape({ card_id: "two" })], false)),
      pageWith(layer("c", [tape({ card_id: "three" })])),
    ];
    expect([...tapeCardIds(pages)].sort()).toEqual(["one", "three", "two"]);
  });

  test("ignores blocks that are not tape", () => {
    const stroke = { type: "Stroke", id: "s", points: [], color: "#000", thickness: 1, opacity: 1 } as Block;
    expect(tapeCardIds([pageWith(layer("a", [stroke]))]).size).toBe(0);
  });
});

describe("removeTapesFromLayers", () => {
  const stroke = { type: "Stroke", id: "s", points: [], color: "#000", thickness: 1, opacity: 1 } as Block;
  const locked = (l: Layer): Layer => ({ ...l, locked: true });

  test("takes every tape off an unlocked layer and keeps the ink", () => {
    const a = layer("a", [stroke, tape({ id: "t1", card_id: "c1" }), tape({ id: "t2", card_id: "c2" })]);
    const r = removeTapesFromLayers([a]);
    expect(r.layers[0].blocks).toEqual([stroke]);
    expect(r.cardIds).toEqual(["c1", "c2"]);
    expect(r.kept).toBe(0);
  });

  test("a locked layer keeps its tapes and they are counted as kept", () => {
    const keep = tape({ id: "t1", card_id: "c1" });
    const a = locked(layer("a", [keep, stroke]));
    const b = layer("b", [tape({ id: "t2", card_id: "c2" })]);
    const r = removeTapesFromLayers([a, b]);
    expect(r.layers[0]).toBe(a);
    expect(r.layers[1].blocks).toEqual([]);
    expect(r.cardIds).toEqual(["c2"]);
    expect(r.kept).toBe(1);
  });

  test("a hidden layer loses its tapes: they are still in the note", () => {
    const hidden = layer("a", [tape({ card_id: "c1" })], false);
    const r = removeTapesFromLayers([hidden]);
    expect(r.layers[0].blocks).toEqual([]);
    expect(r.cardIds).toEqual(["c1"]);
  });

  test("a layer with no tape comes back as the same object", () => {
    const a = layer("a", [stroke]);
    const r = removeTapesFromLayers([a]);
    expect(r.layers[0]).toBe(a);
    expect(r.cardIds).toEqual([]);
  });

  test("the input layers are not edited in place", () => {
    const blocks = [tape({ card_id: "c1" }), stroke];
    const a = layer("a", blocks);
    removeTapesFromLayers([a]);
    expect(a.blocks).toBe(blocks);
    expect(blocks).toHaveLength(2);
  });
});

describe("removeTapesFromPages", () => {
  test("changes only the pages that had tape, and sums the counts", () => {
    const page = (...layers: Layer[]) => ({ layers }) as Page;
    const withTape = page(layer("a", [tape({ card_id: "c1" })]));
    const plain = page(layer("b", []));
    const lockedPage = page({ ...layer("c", [tape({ card_id: "c2" })]), locked: true });
    const r = removeTapesFromPages([withTape, plain, lockedPage]);
    expect(r.pages[0].layers[0].blocks).toEqual([]);
    expect(r.pages[1]).toBe(plain);
    expect(r.pages[2]).toBe(lockedPage);
    expect(r.cardIds).toEqual(["c1"]);
    expect(r.kept).toBe(1);
  });

  test("an empty notebook removes nothing", () => {
    const r = removeTapesFromPages([]);
    expect(r.pages).toEqual([]);
    expect(r.cardIds).toEqual([]);
    expect(r.kept).toBe(0);
  });
});

describe("removalMessage and tapeCount", () => {
  test("counts are singular for one and plural otherwise", () => {
    expect(tapeCount(1)).toBe("1 tape");
    expect(tapeCount(0)).toBe("0 tapes");
    expect(tapeCount(3)).toBe("3 tapes");
  });

  test("says what went and what a lock kept", () => {
    expect(removalMessage(3, 0, "page")).toBe("Removed 3 tapes from this page.");
    expect(removalMessage(1, 3, "notebook")).toBe(
      "Removed 1 tape from this notebook. 3 tapes on locked layers were kept.",
    );
    expect(removalMessage(2, 1, "page")).toBe("Removed 2 tapes from this page. 1 tape on locked layers was kept.");
  });

  test("with nothing removed, says so, and still names a kept lock", () => {
    expect(removalMessage(0, 0, "page")).toBe("There is no tape to remove on this page.");
    expect(removalMessage(0, 0, "notebook")).toBe("There is no tape to remove in this notebook.");
    expect(removalMessage(0, 2, "page")).toBe(
      "There is no tape to remove on this page. 2 tapes on locked layers were kept.",
    );
  });
});
