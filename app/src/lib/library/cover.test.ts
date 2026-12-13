import { describe, expect, it } from "vitest";
import {
  COVER_BG,
  COVER_COLORS,
  COVER_H,
  COVER_TEXT,
  COVER_W,
  PictureTooLargeError,
  changeCover,
  coverColor,
  coverFor,
  coverGeometry,
  dataUrlBytes,
  fitCoverPicture,
  coverEditDirty,
  coverEditFor,
  coverEditStyle,
  coverText,
  hasCover,
  hasCoverLook,
  type OpenNoteCover,
} from "./cover";

/** A cover with only a colour (and no picture or text), or the style that gives it. */
const look = (color: string | null) => ({ color, image: null, title: null, subtitle: null, icon: null });

describe("coverColor", () => {
  it("knows the palette's keys and nothing else", () => {
    expect(coverColor("mauve")).toBe("mauve");
    expect(coverColor("rosewater")).toBeNull();
    expect(coverColor("#ff0000")).toBeNull();
    expect(coverColor(null)).toBeNull();
    expect(coverColor(undefined)).toBeNull();
  });

  it("has a fill and a text class for every colour", () => {
    for (const { key } of COVER_COLORS) {
      expect(COVER_BG[key]).toBe(`bg-cover-${key}`);
      expect(COVER_TEXT[key]).toBe(`text-cover-${key}`);
    }
  });
});

describe("hasCover", () => {
  it("is drawn for a picture or a known colour, not for an unknown key alone", () => {
    expect(hasCover({ color: "teal" })).toBe(true);
    expect(hasCover({ image: "data:image/jpeg;base64,AA==" })).toBe(true);
    expect(hasCover({ color: "rosewater", image: "data:image/jpeg;base64,AA==" })).toBe(true);
    expect(hasCover({ color: "rosewater" })).toBe(false);
    expect(hasCover({ color: null, image: null })).toBe(false);
    expect(hasCover({})).toBe(false);
  });

  it("is drawn for any of the text and the icon, with or without a colour", () => {
    expect(hasCover({ title: "Physik" })).toBe(true);
    expect(hasCover({ subtitle: "Sem 3" })).toBe(true);
    expect(hasCover({ icon: "flask" })).toBe(true);
    expect(hasCover({ color: "rosewater", subtitle: "Sem 3" })).toBe(true);
  });

  it("is not drawn for an unknown icon alone, but a title still draws it", () => {
    expect(hasCover({ icon: "not-an-icon" })).toBe(false);
    expect(hasCover({ icon: "not-an-icon", title: "Physik" })).toBe(true);
  });
});

describe("hasCoverLook", () => {
  it("is drawn for a picture, a known colour or a known icon", () => {
    expect(hasCoverLook({ image: "data:image/jpeg;base64,AA==" })).toBe(true);
    expect(hasCoverLook({ color: "teal" })).toBe(true);
    expect(hasCoverLook({ icon: "flask" })).toBe(true);
  });

  it("is not drawn for text alone, so a small tile keeps its preview", () => {
    expect(hasCoverLook({ title: "Physik" })).toBe(false);
    expect(hasCoverLook({ title: "Physik", subtitle: "Sem 3" })).toBe(false);
  });

  it("is not drawn for an unknown colour or icon alone", () => {
    expect(hasCoverLook({ color: "rosewater", icon: "not-an-icon" })).toBe(false);
    expect(hasCoverLook({ color: "rosewater", title: "Physik" })).toBe(false);
  });
});

describe("coverText", () => {
  it("trims, and is none when empty", () => {
    expect(coverText("  Physik  ")).toBe("Physik");
    expect(coverText("")).toBeNull();
    expect(coverText("   ")).toBeNull();
  });

  it("turns control characters into spaces before trimming, as the Rust side does", () => {
    expect(coverText("Sem\t3")).toBe("Sem 3");
    expect(coverText("\u0085Physik\n")).toBe("Physik");
    expect(coverText("\u0000\t")).toBeNull();
  });

  it("is none for a title that repeats the notebook's name, so a rename still shows", () => {
    expect(coverText("Physik", "Physik")).toBeNull();
    expect(coverText(" Physik ", "Physik")).toBeNull();
    expect(coverText("Physik 2", "Physik")).toBe("Physik 2");
    expect(coverText("physik", "Physik")).toBe("physik");
  });
});

describe("coverEditFor and coverEditStyle", () => {
  it("opens with the stored parts, and an unknown icon key stays in the edit", () => {
    const edit = coverEditFor({ cover_color: "teal", cover_title: "Physik", cover_icon: "not-an-icon" });
    expect(edit).toEqual({ color: "teal", title: "Physik", subtitle: "", icon: "not-an-icon" });
    expect(coverEditStyle(edit, "Notes").icon).toBe("not-an-icon");
  });

  it("opens with nothing for a notebook with no cover", () => {
    expect(coverEditFor({})).toEqual({ color: null, title: "", subtitle: "", icon: null });
  });

  it("saves a title equal to the notebook's name as none", () => {
    const edit = { color: null, title: "Notes", subtitle: " Sem 3 ", icon: null };
    expect(coverEditStyle(edit, "Notes")).toEqual({ color: null, title: null, subtitle: "Sem 3", icon: null });
  });

  it("keeps an unknown colour key in the edit, so an edit of another part sends it back", () => {
    const edit = coverEditFor({ cover_color: "rosewater", cover_subtitle: "Sem 3" });
    expect(edit.color).toBe("rosewater");
    expect(coverEditStyle({ ...edit, title: "Physik" }, "Notes").color).toBe("rosewater");
  });
});

describe("coverEditDirty", () => {
  const name = "Notes";
  const before = coverEditFor({ cover_color: "teal", cover_title: "Physik", cover_subtitle: "Sem 3", cover_icon: "flask" });

  it("is clean when the dialog holds what it opened with", () => {
    expect(coverEditDirty(before, { ...before }, name, false)).toBe(false);
  });

  it("is dirty when any one of the five parts changes", () => {
    expect(coverEditDirty(before, { ...before, color: "red" }, name, false)).toBe(true);
    expect(coverEditDirty(before, { ...before, color: null }, name, false)).toBe(true);
    expect(coverEditDirty(before, { ...before, title: "Physik 2" }, name, false)).toBe(true);
    expect(coverEditDirty(before, { ...before, title: "" }, name, false)).toBe(true);
    expect(coverEditDirty(before, { ...before, subtitle: "Sem 4" }, name, false)).toBe(true);
    expect(coverEditDirty(before, { ...before, icon: "atom" }, name, false)).toBe(true);
    expect(coverEditDirty(before, { ...before, icon: null }, name, false)).toBe(true);
    expect(coverEditDirty(before, before, name, true)).toBe(true);
  });

  it("ignores spaces around a title or subtitle", () => {
    expect(coverEditDirty(before, { ...before, title: " Physik " }, name, false)).toBe(false);
  });

  it("is clean when a title typed as the notebook's name would save as none", () => {
    const blank = coverEditFor({});
    expect(coverEditDirty(blank, { ...blank, title: "Notes" }, name, false)).toBe(false);
    expect(coverEditDirty(blank, { ...blank, title: "Notes 2" }, name, false)).toBe(true);
  });

  it("is clean when only control characters are typed into a text part", () => {
    const blank = coverEditFor({});
    expect(coverEditDirty(blank, { ...blank, subtitle: "\t" }, name, false)).toBe(false);
  });

  it("is dirty for an unchanged unknown icon only when the user picks another", () => {
    const unknown = coverEditFor({ cover_icon: "not-an-icon" });
    expect(coverEditDirty(unknown, { ...unknown }, name, false)).toBe(false);
    expect(coverEditDirty(unknown, { ...unknown, icon: "atom" }, name, false)).toBe(true);
  });

  it("is clean for an unknown colour key the user does not change", () => {
    const unknown = coverEditFor({ cover_color: "rosewater" });
    expect(coverEditDirty(unknown, { ...unknown }, name, false)).toBe(false);
    expect(coverEditDirty(unknown, { ...unknown, color: "red" }, name, false)).toBe(true);
  });
});

describe("coverGeometry", () => {
  const ratio = (g: { sw: number; sh: number }) => g.sw / g.sh;

  it("takes the middle of a wide picture", () => {
    const g = coverGeometry(4000, 3000, null);
    expect(ratio(g)).toBeCloseTo(3 / 4);
    expect(g).toMatchObject({ sy: 0, sh: 3000, dw: COVER_W, dh: COVER_H });
    expect(g.sx).toBeCloseTo((4000 - 2250) / 2);
  });

  it("takes the middle of a tall picture", () => {
    const g = coverGeometry(1000, 3000, null);
    expect(g).toMatchObject({ sx: 0, sw: 1000, dw: COVER_W, dh: COVER_H });
    expect(g.sh).toBeCloseTo(4000 / 3);
    expect(g.sy).toBeCloseTo((3000 - 4000 / 3) / 2);
  });

  it("keeps an exact 3:4 picture whole", () => {
    expect(coverGeometry(1200, 1600, null)).toEqual({ sx: 0, sy: 0, sw: 1200, sh: 1600, dw: 600, dh: 800 });
  });

  it("never scales a small picture up", () => {
    const g = coverGeometry(300, 400, null);
    expect(g).toMatchObject({ dw: 300, dh: 400 });
  });

  it("cuts the 3:4 area out of the crop", () => {
    // The crop is the right half of a 2000 x 2000 picture: 1000 x 2000 px.
    const g = coverGeometry(2000, 2000, { x: 0.5, y: 0, width: 0.5, height: 1 });
    expect(g.sx).toBe(1000);
    expect(g.sw).toBe(1000);
    expect(g.sh).toBeCloseTo(4000 / 3);
    expect(g.sy).toBeCloseTo((2000 - 4000 / 3) / 2);
    expect(g.sx + g.sw).toBeLessThanOrEqual(2000);
  });

  it("draws at least one pixel", () => {
    const g = coverGeometry(1, 1, { x: 0, y: 0, width: 0.02, height: 0.02 });
    expect(g.dw).toBeGreaterThanOrEqual(1);
    expect(g.dh).toBeGreaterThanOrEqual(1);
  });
});

describe("coverFor", () => {
  it("is no cover when no part is set", () => {
    expect(coverFor({ color: null, image: null })).toBeNull();
    expect(coverFor({})).toBeNull();
  });

  it("keeps a colour alone, a picture alone, or both", () => {
    expect(coverFor({ color: "teal", image: null })).toEqual(look("teal"));
    expect(coverFor({ color: null, image: "img-1" })).toEqual({ ...look(null), image: "img-1" });
    expect(coverFor({ color: "teal", image: "img-1" })).toEqual({ ...look("teal"), image: "img-1" });
  });

  it("keeps text alone: a cover with only a title, or only an icon, is a cover", () => {
    expect(coverFor({ title: "Physik" })).toEqual({ ...look(null), title: "Physik" });
    expect(coverFor({ icon: "flask" })).toEqual({ ...look(null), icon: "flask" });
  });
});

describe("dataUrlBytes", () => {
  it("counts the decoded bytes, minus base64 padding", () => {
    expect(dataUrlBytes("data:image/jpeg;base64,AAAA")).toBe(3);
    expect(dataUrlBytes("data:image/jpeg;base64,AAA=")).toBe(2);
    expect(dataUrlBytes("data:image/jpeg;base64,AA==")).toBe(1);
    expect(dataUrlBytes("data:image/jpeg;base64,AAAAAAAA")).toBe(6);
  });
});

/** A JPEG data URL of exactly `bytes` bytes (a multiple of 3, so no padding). */
const jpeg = (bytes: number) => `data:image/jpeg;base64,${"A".repeat((bytes / 3) * 4)}`;

describe("fitCoverPicture", () => {
  it("takes the first encoding that fits and makes no more", async () => {
    const sizes = [3000, 1200, 999, 600];
    let calls = 0;
    const url = await fitCoverPicture(async () => jpeg(sizes[calls++]), 1000);
    expect(url).toBe(jpeg(999));
    expect(calls).toBe(3);
  });

  it("accepts a picture exactly at the cap", async () => {
    expect(await fitCoverPicture(async () => jpeg(999), 999)).toBe(jpeg(999));
  });

  it("walks down the steps in order, from full size to a smaller picture", async () => {
    const steps: { scale: number; quality: number }[] = [];
    await fitCoverPicture(async (step) => {
      steps.push(step);
      return steps.length < 3 ? jpeg(3000) : jpeg(300);
    }, 1000);
    expect(steps.map((s) => s.scale)).toEqual([1, 1, 0.85]);
    expect(steps[0].quality).toBeGreaterThan(steps[1].quality);
  });

  it("refuses a picture that is still too large at the smallest step", async () => {
    let calls = 0;
    await expect(fitCoverPicture(async () => (calls++, jpeg(3000)), 1000)).rejects.toBeInstanceOf(
      PictureTooLargeError,
    );
    expect(calls).toBe(5);
  });
});

describe("changeCover", () => {
  const picture = (data_url: string) => ({ kind: "Replace" as const, data_url });

  /** An open tab whose save can be made to fail, with calls recorded. */
  function fakeTab(cover: OpenNoteCover["cover"], o: { addId?: string | null; saved?: boolean } = {}) {
    const log: string[] = [];
    const tab: OpenNoteCover & { now: OpenNoteCover["cover"] } = {
      cover,
      now: cover,
      addPicture: async (url) => {
        log.push(`add ${url}`);
        return o.addId === undefined ? "new-id" : o.addId;
      },
      setAndSave: async (next) => {
        log.push(`save ${JSON.stringify(next)}`);
        tab.now = next;
        return o.saved ?? true;
      },
      restore: (back) => {
        log.push("restore");
        tab.now = back;
      },
    };
    return { tab, log };
  }

  const closed = (ok: boolean) => {
    let called = 0;
    return { run: async () => (called++, ok), count: () => called };
  };

  /** A style with only a colour, as the cover dialog sends it for a notebook with no text. */
  const colorStyle = (color: string | null) => ({ color, title: null, subtitle: null, icon: null });

  /** The cover a save is given: the colour and picture, with no text. */
  const saved = (color: string | null, image: string | null) => JSON.stringify({ ...look(color), image });

  it("uses the command, and not the tab, when the notebook is closed", async () => {
    const c = closed(true);
    expect(await changeCover({ style: colorStyle("teal"), picture: { kind: "Keep" } }, undefined, c.run)).toBe(true);
    expect(c.count()).toBe(1);
  });

  it("returns the command's failure for a closed notebook", async () => {
    expect(await changeCover({ style: colorStyle(null), picture: { kind: "Remove" } }, undefined, closed(false).run)).toBe(false);
  });

  it("a colour change keeps the open tab's picture without adding one", async () => {
    const { tab, log } = fakeTab({ color: "red", image: "old" });
    const c = closed(true);
    expect(await changeCover({ style: colorStyle("teal"), picture: { kind: "Keep" } }, tab, c.run)).toBe(true);
    expect(log).toEqual([`save ${saved("teal", "old")}`]);
    expect(c.count()).toBe(0);
  });

  it("removing the picture keeps the colour", async () => {
    const { tab, log } = fakeTab({ color: "red", image: "old" });
    await changeCover({ style: colorStyle("red"), picture: { kind: "Remove" } }, tab, closed(true).run);
    expect(log).toEqual([`save ${saved("red", null)}`]);
  });

  it("a colour change keeps the title, subtitle and icon when the dialog sends them back", async () => {
    const file = { cover_color: "red", cover_title: "Physik", cover_subtitle: "Sem 3", cover_icon: "flask" };
    const { tab, log } = fakeTab({ color: "red", image: "old", title: "Physik", subtitle: "Sem 3", icon: "flask" });
    const edit = { ...coverEditFor(file), color: "teal" };
    const style = coverEditStyle(edit, "Physik notes");
    expect(await changeCover({ style, picture: { kind: "Keep" } }, tab, closed(true).run)).toBe(true);
    expect(log).toEqual([
      `save ${JSON.stringify({ color: "teal", image: "old", title: "Physik", subtitle: "Sem 3", icon: "flask" })}`,
    ]);
  });

  it("removing the picture of a notebook with only text keeps the text", async () => {
    const { tab, log } = fakeTab({ color: null, image: "old", title: "Physik" });
    const style = coverEditStyle(coverEditFor({ cover_title: "Physik" }), "Notes");
    expect(await changeCover({ style, picture: { kind: "Remove" } }, tab, closed(true).run)).toBe(true);
    expect(log).toEqual([`save ${JSON.stringify({ ...look(null), title: "Physik" })}`]);
  });

  it("stores a new picture and saves it with the colour", async () => {
    const { tab, log } = fakeTab({ color: null, image: "old" });
    expect(
      await changeCover({ style: colorStyle("blue"), picture: picture("data:image/jpeg;base64,AA==") }, tab, closed(true).run),
    ).toBe(true);
    expect(log).toEqual(["add data:image/jpeg;base64,AA==", `save ${saved("blue", "new-id")}`]);
  });

  it("when the picture cannot be stored, leaves the note alone and saves nothing", async () => {
    const { tab, log } = fakeTab({ color: "red", image: "old" }, { addId: null });
    expect(
      await changeCover({ style: colorStyle("blue"), picture: picture("data:image/jpeg;base64,AA==") }, tab, closed(true).run),
    ).toBe(false);
    expect(log).toEqual(["add data:image/jpeg;base64,AA=="]);
    expect(tab.now).toEqual({ color: "red", image: "old" });
  });

  it("when the save fails, puts the old cover back in the tab", async () => {
    const { tab, log } = fakeTab({ color: "red", image: "old" }, { saved: false });
    expect(await changeCover({ style: colorStyle("blue"), picture: { kind: "Remove" } }, tab, closed(true).run)).toBe(false);
    expect(log.at(-1)).toBe("restore");
    expect(tab.now).toEqual({ color: "red", image: "old" });
  });
});
