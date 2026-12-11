import { describe, expect, it } from "vitest";
import type { ContentBounds } from "#lib/util/canvasBounds.ts";
import { BADGE_SIZE, badgeBox, badgeMenu, badgeMode, onView, outlineBox, panelMenu } from "./linkBadges";
import { badgeAnchor } from "./links";

const bounds: ContentBounds = {
  min: { x: 100, y: 200 },
  max: { x: 300, y: 260 },
  width: 200,
  height: 60,
};

/** The screen mapping of `canvasManager.translateToAbsolute`, for a view of `width` × `height`. */
const view = (zoom: number, panX: number, panY: number, width = 800, height = 600) => (p: { x: number; y: number }) => ({
  x: (p.x + panX) * zoom + width / 2,
  y: (p.y + panY) * zoom + height / 2,
});

describe("badgeBox", () => {
  it("keeps the button the same size at any zoom", () => {
    for (const zoom of [0.1, 0.5, 1, 3]) {
      const box = badgeBox(bounds, view(zoom, 0, 0));
      expect(box.width).toBe(BADGE_SIZE);
      expect(box.height).toBe(BADGE_SIZE);
    }
  });

  it("puts the bottom-right corner on the screen anchor of the group", () => {
    for (const [zoom, panX, panY] of [
      [1, 0, 0],
      [0.5, -40, 25],
      [3, 120, -70],
    ]) {
      const toScreen = view(zoom, panX, panY);
      const corner = toScreen(badgeAnchor(bounds));
      const box = badgeBox(bounds, toScreen);
      expect(box.left + box.width).toBeCloseTo(corner.x);
      expect(box.top + box.height).toBeCloseTo(corner.y);
    }
  });

  it("moves with pan, and the gap to the ink grows with zoom", () => {
    const at1 = badgeBox(bounds, view(1, 0, 0));
    const shifted = badgeBox(bounds, view(1, 50, 0));
    expect(shifted.left - at1.left).toBeCloseTo(50);
    expect(shifted.top).toBeCloseTo(at1.top);
    const gap = (zoom: number) => {
      const toScreen = view(zoom, 0, 0);
      return toScreen(bounds.min).x - (badgeBox(bounds, toScreen).left + BADGE_SIZE);
    };
    expect(gap(3)).toBeGreaterThan(gap(1));
    expect(gap(1)).toBeGreaterThan(gap(0.5));
  });
});

describe("outlineBox", () => {
  it("is the group's bounds on screen", () => {
    // At zoom 2 with the view centred: min (100, 200) → (600, 700), max (300, 260) → (1000, 820).
    expect(outlineBox(bounds, view(2, 0, 0))).toEqual({ left: 600, top: 700, width: 400, height: 120 });
  });
});

describe("onView", () => {
  const box = { left: 10, top: 10, width: 36, height: 36 };
  it("keeps a button that is partly in view", () => {
    expect(onView({ ...box, left: -20 }, 800, 600)).toBe(true);
    expect(onView({ ...box, top: 590 }, 800, 600)).toBe(true);
  });
  it("drops one that is wholly out of view", () => {
    expect(onView({ ...box, left: -40 }, 800, 600)).toBe(false);
    expect(onView({ ...box, left: 800 }, 800, 600)).toBe(false);
    expect(onView({ ...box, top: -36 }, 800, 600)).toBe(false);
  });
});

describe("badgeMode", () => {
  it("is active when nothing is going on", () => {
    expect(badgeMode({ editing: false, gesture: false, cooling: false })).toBe("active");
  });
  it("is inert during a gesture and its cooldown", () => {
    expect(badgeMode({ editing: false, gesture: true, cooling: false })).toBe("inert");
    expect(badgeMode({ editing: false, gesture: false, cooling: true })).toBe("inert");
  });
  it("is hidden while a text or formula editor is open, whatever else holds", () => {
    expect(badgeMode({ editing: true, gesture: false, cooling: false })).toBe("hidden");
    expect(badgeMode({ editing: true, gesture: true, cooling: true })).toBe("hidden");
  });
});

describe("badgeMenu", () => {
  it("offers every action in an editable tab", () => {
    expect(badgeMenu(false, true)).toEqual(["open", "change", "select", "remove"]);
  });
  it("offers only Open in a view-only tab", () => {
    expect(badgeMenu(true, true)).toEqual(["open"]);
  });
  it("offers only Open when the group has no ink it may change (all locked)", () => {
    expect(badgeMenu(false, false)).toEqual(["open"]);
  });
});

describe("panelMenu", () => {
  it("offers Select ink, Change link and Remove link, without Open", () => {
    expect(panelMenu(false, true)).toEqual(["select", "change", "remove"]);
  });
  it("has no menu in a view-only tab", () => {
    expect(panelMenu(true, true)).toEqual([]);
  });
  it("offers only Open when the group has no ink it may change", () => {
    expect(panelMenu(false, false)).toEqual(["open"]);
  });
});
