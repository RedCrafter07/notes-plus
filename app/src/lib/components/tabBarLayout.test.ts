import { describe, expect, it } from "vitest";
import { barChromeWidth, planBar, revealOffset, type BarAction } from "./tabBarLayout.ts";

describe("revealOffset", () => {
  // A strip 300 px wide, showing 0–300.
  it("keeps the scroll when the tab is already fully visible", () => {
    expect(revealOffset(100, 150, 0, 300)).toBe(0);
    expect(revealOffset(100, 150, 50, 300)).toBe(50);
  });

  it("scrolls back so a tab left of the view starts at the strip's edge", () => {
    expect(revealOffset(120, 100, 400, 300)).toBe(120);
  });

  it("scrolls forward so a tab right of the view ends at the strip's edge", () => {
    // Tab 400–500 in a view 0–300: scroll to 200, so 500 meets the right edge.
    expect(revealOffset(400, 100, 0, 300)).toBe(200);
  });

  it("treats a tab that exactly meets an edge as visible", () => {
    expect(revealOffset(200, 100, 0, 300)).toBe(0);
    // Its left edge meets the view's left edge: visible, so no scroll.
    expect(revealOffset(100, 100, 100, 300)).toBe(100);
  });

  it("aligns the left edge of a tab wider than the strip", () => {
    expect(revealOffset(500, 400, 0, 300)).toBe(500);
    expect(revealOffset(500, 300, 0, 300)).toBe(500);
  });
});

// The editor's actions in leave-first order: Present, the bell, then Export. Collaborate is
// in More actions unless a session is live.
function editor(
  { presenting = false, live = false, collab = true, presenter = true }: { presenting?: boolean; live?: boolean; collab?: boolean; presenter?: boolean } = {},
): BarAction[] {
  return [
    { id: "pages", available: true, pinned: false, always: "inline" },
    { id: "settings", available: true, pinned: false, always: "menu" },
    { id: "collab", available: collab, pinned: live, always: live ? "auto" : "menu" },
    { id: "present", available: presenter, pinned: presenting, always: "auto" },
    { id: "bell", available: true, pinned: false, always: "auto" },
    { id: "export", available: true, pinned: false, always: "auto" },
  ];
}

const WIDE_MERGED = { compact: false, fixed: barChromeWidth({ compact: false, merged: true }) };

describe("planBar, the editor on the merged title bar", () => {
  // Thresholds: 328 fixed + Pages (48) + More (48) + 48 per auto action + 320.
  it.each([
    [888, ["pages", "present", "bell", "export"], ["settings", "collab"]],
    [887, ["pages", "bell", "export"], ["settings", "collab", "present"]],
    [840, ["pages", "bell", "export"], ["settings", "collab", "present"]],
    [839, ["pages", "export"], ["settings", "collab", "present", "bell"]],
    [792, ["pages", "export"], ["settings", "collab", "present", "bell"]],
    [791, ["pages"], ["settings", "collab", "present", "bell", "export"]],
  ])("at %i px keeps %j inline", (width, inline, menu) => {
    const plan = planBar(width, WIDE_MERGED, editor());
    expect(plan.inline).toEqual(inline);
    expect(plan.menu.sort()).toEqual([...menu].sort());
  });

  it("keeps Present and Collaborate inline while presenting and in a live session, even below the minimum", () => {
    const plan = planBar(500, WIDE_MERGED, editor({ presenting: true, live: true }));
    expect(plan.inline.sort()).toEqual(["collab", "pages", "present"]);
    expect(plan.menu.sort()).toEqual(["bell", "export", "settings"]);
  });

  it("leaves Present unpinned when the window is below the minimum and it is not presenting", () => {
    const plan = planBar(500, WIDE_MERGED, editor({ live: true }));
    expect(plan.inline.sort()).toEqual(["collab", "pages"]);
  });

  it("drops the menu slot when nothing is in More actions", () => {
    const plan = planBar(
      500,
      WIDE_MERGED,
      [{ id: "pages", available: true, pinned: false, always: "inline" }],
    );
    expect(plan).toEqual({ inline: ["pages"], menu: [] });
  });
});

describe("planBar, other layouts", () => {
  it("uses 40 px slots below 640 px", () => {
    // 700 - 244 with four 40 px buttons and More (200) is 256 < 320: Present leaves,
    // giving 296 < 320: the bell leaves, giving 336 ≥ 320. Export stays.
    const plan = planBar(700, { compact: true, fixed: barChromeWidth({ compact: true, merged: true }) }, editor());
    expect(plan.inline.sort()).toEqual(["export", "pages"]);
  });

  it("drops every threshold by the window controls and drag strip on the system title bar", () => {
    const system = { compact: false, fixed: barChromeWidth({ compact: false, merged: false }) };
    expect(planBar(600, system, editor()).inline.sort()).toEqual(["export", "pages"]);
    expect(planBar(700, system, editor()).inline.sort()).toEqual(["bell", "export", "pages", "present"]);
  });

  it("on the web, with no collaboration or presenter, only the bell and Export take part", () => {
    const web = { compact: false, fixed: barChromeWidth({ compact: false, merged: false }) };
    const plan = planBar(700, web, editor({ collab: false, presenter: false }));
    expect(plan).toEqual({ inline: ["pages", "bell", "export"], menu: ["settings"] });
  });

  it("on the dashboard with tabs open, the first move only adds the More slot, so both leave", () => {
    const dashboard: BarAction[] = [
      { id: "collab", available: true, pinned: false, always: "auto" },
      { id: "bell", available: true, pinned: false, always: "auto" },
    ];
    expect(planBar(800, WIDE_MERGED, dashboard)).toEqual({ inline: ["collab", "bell"], menu: [] });
    // 700: one move frees nothing (the More slot replaces it); two leave 324 px.
    expect(planBar(700, WIDE_MERGED, dashboard)).toEqual({ inline: [], menu: ["collab", "bell"] });
  });
});
