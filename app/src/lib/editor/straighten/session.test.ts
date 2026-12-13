import { describe, expect, it } from "vitest";
import type { Block } from "#lib/tauri/bindings.ts";
import { mapPoint, transformBlock, type StrokeBlock } from "../blocks";
import { centerLine } from "../svg";
import { gauss, ink, mulberry32, segment, turned, writingLine } from "./fixtures";
import {
  NO_CHANGE,
  planStraighten,
  previewStraighten,
  releasedBlock,
  sameStrengths,
  straightener,
  straightenShown,
  withRelease,
  type Strengths,
} from "./session";
import { planSmoothing, smoothStroke } from "./smooth";

const deg = (d: number) => (d * Math.PI) / 180;
const link = { id: "g", label: "Page 2", page: "p2" };

function tiltedWriting() {
  const { strokes } = writingLine({ angle: deg(3), words: 4, letters: 5, noise: 0.4, seed: 5 });
  return strokes.map((s, i) => (i === 0 ? { ...s, link } : s));
}

const at = (writing: number, snap = false): Strengths => ({ ...NO_CHANGE, writing, snap });
const smoothAt = (smooth: number): Strengths => ({ ...NO_CHANGE, smooth });
const baseOf = (strokes: readonly Block[]) => new Map(strokes.map((s) => [s.id, s] as const));
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe("straightener", () => {
  it("changes nothing at NO_CHANGE: the same objects, no moves", () => {
    const strokes = tiltedWriting();
    const plan = planStraighten(strokes);
    expect(plan.writing.lines).toHaveLength(1);
    expect(previewStraighten(plan, baseOf(strokes), NO_CHANGE).transforms.size).toBe(0);
    const make = straightener(plan, NO_CHANGE);
    for (const s of strokes) expect(make(s)).toBe(s);
  });

  it("gives every changed stroke a new id and keeps its link; text stays", () => {
    const strokes = tiltedWriting();
    const text: Block = { type: "Text", id: "t", x: 0, y: -40, width: 100, text: "Note", font_size: 16, color: "#000" };
    const make = straightener(planStraighten(strokes), at(1, true));
    expect(make(text)).toBe(text);
    const out = strokes.map(make);
    for (let i = 0; i < strokes.length; i++) expect(out[i].id).not.toBe(strokes[i].id);
    expect(out[0].type === "Stroke" && out[0].link).toEqual(link);
    // Raw ink that turned is stored as its centre line (bake.ts).
    expect(out.every((b) => b.type === "Stroke" && b.smoothed)).toBe(true);
  });

  it("commits what the preview draws: the base's centre line, moved", () => {
    const strokes = tiltedWriting();
    const plan = planStraighten(strokes);
    const st = at(0.6, true);
    const { transforms } = previewStraighten(plan, baseOf(strokes), st);
    const make = straightener(plan, st);
    for (const s of strokes) {
      const t = transforms.get(s.id)!;
      expect(t).toBeDefined();
      const drawn = centerLine(s.points, s.thickness).map((p) => mapPoint(t, p));
      const stored = (make(s) as StrokeBlock).points;
      // The stored points are a thinned subset of the drawn line.
      for (const p of stored) {
        const d = Math.min(...drawn.map((q) => Math.hypot(q.x - p.x, q.y - p.y)));
        expect(d).toBeLessThanOrEqual(1e-6);
      }
    }
  });

  it("is absolute against the base: 50 % then 80 % is 80 %", () => {
    const strokes = tiltedWriting();
    const plan = planStraighten(strokes);
    // A release always maps the base, never the last result.
    const direct = strokes.map(straightener(plan, at(0.8)));
    const again = strokes.map(straightener(plan, at(0.8)));
    const half = strokes.map(straightener(plan, at(0.5)));
    direct.forEach((b, i) => {
      const a = (b as StrokeBlock).points;
      const c = (again[i] as StrokeBlock).points;
      expect(c).toEqual(a);
      expect((half[i] as StrokeBlock).points).not.toEqual(a);
    });
  });
});

describe("planStraighten", () => {
  it("never smooths the strokes of a line of writing", () => {
    const { strokes } = writingLine({ angle: 0, words: 4, letters: 5, noise: 0.4, seed: 5 });
    const plan = planStraighten(strokes);
    const letters = plan.writing.lines.flatMap((l) => l.words.flat());
    expect(letters.length).toBeGreaterThan(0);
    expect(letters.filter((id) => plan.smooth.has(id))).toEqual([]);
  });

  it("in a selection with a word and a box, the box is smoothed and the word is left as it is", () => {
    const { strokes: words } = writingLine({ angle: 0, words: 3, letters: 4, noise: 0.4, seed: 5 });
    const rand = mulberry32(7);
    const corners = [{ x: 400, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 0 }];
    const edges = corners.slice(0, -1).flatMap((c, i) => segment(c, corners[i + 1], 40).slice(0, -1));
    const box = ink([...edges, corners[0]].map((p) => ({ x: p.x + gauss(rand, 0.5), y: p.y + gauss(rand, 0.5) })));
    const plan = planStraighten([...words, box]);
    expect(plan.writing.lines.length).toBeGreaterThan(0);
    expect(plan.smooth.has(box.id)).toBe(true);
    expect(words.filter((w) => plan.smooth.has(w.id))).toEqual([]);
    expect(straightener(plan, smoothAt(1))(words[0])).toBe(words[0]);
  });
});

describe("releasedBlock", () => {
  it("going back to 0 after a release restores the base block and its id", () => {
    const strokes = tiltedWriting();
    const plan = planStraighten(strokes);
    const base = strokes[0];
    const moved = straightener(plan, at(0.5))(base);
    expect(moved).not.toBe(base);
    expect(releasedBlock(moved, base, straightener(plan, NO_CHANGE)(base))).toBe(base);
    expect(releasedBlock(moved, base, straightener(plan, at(0.8))(base))).not.toBe(base);
  });
});

describe("session lookup", () => {
  const base = new Set(["a", "b"]);
  const r1 = { ids: new Set(["a1", "b1"]), st: at(0.5) };
  const r2 = { ids: new Set(["a2", "b2"]), st: at(0.8) };
  const session = { baseIds: base, releases: [r1, r2] };

  it("walks back with undo: release 2, release 1, the base", () => {
    expect(straightenShown(session, new Set(["b2", "a2"]))).toEqual(at(0.8));
    expect(straightenShown(session, new Set(["a1", "b1"]))).toEqual(at(0.5));
    expect(straightenShown(session, new Set(["a", "b"]))).toBe(NO_CHANGE);
  });

  it("is stale for any other selection", () => {
    expect(straightenShown(session, new Set(["a"]))).toBe("stale");
    expect(straightenShown(session, new Set(["a", "b", "c"]))).toBe("stale");
    expect(straightenShown(session, new Set(["x", "y"]))).toBe("stale");
  });

  it("drops the undone releases when a new one follows", () => {
    const r3 = withRelease(session, r1.ids, new Set(["a3", "b3"]), at(0.3));
    expect(r3.map((r) => r.st.writing)).toEqual([0.5, 0.3]);
    const fromBase = withRelease(session, base, new Set(["a4", "b4"]), at(1));
    expect(fromBase.map((r) => r.st.writing)).toEqual([1]);
    const onTop = withRelease(session, r2.ids, new Set(["a5", "b5"]), at(0.2));
    expect(onTop.map((r) => r.st.writing)).toEqual([0.5, 0.8, 0.2]);
  });

  it("treats snap as no change while the writing slider is at 0", () => {
    expect(sameStrengths(at(0, true), at(0, false))).toBe(true);
    expect(sameStrengths(at(0.5, true), at(0.5, false))).toBe(false);
    expect(sameStrengths(at(0.5), { ...at(0.5), smooth: 0.2 })).toBe(false);
  });
});

describe("smoothing then moving (test 39)", () => {
  it("equals move(smooth(b)) at 100 %, and not smooth(move(b)) for a raw stroke on the grid", () => {
    const tilt = deg(3);
    const H = 10;
    const { strokes } = writingLine({ angle: tilt, words: 4, letters: 5, noise: 0.4, seed: 6 });
    // An underline under the line: a gentle arc with a wobble, on the 2/3 grid. It rides with its
    // line and is smoothed. The arc matters: a straight target would come out the same either way.
    const wobble = ink(
      Array.from({ length: 151 }, (_, i) => {
        const bulge = 20 * (1 - ((i - 75) / 75) ** 2);
        return turned({ x: i, y: 0.5 * H + bulge + 1.5 * Math.sin((2 * Math.PI * i) / 25) }, tilt);
      }),
    );
    // Writing finds no rider for a curved underline, so the plan lists it as one by hand: the rider
    // turns with the line and is never shifted, which is what `writingTransforms` does for riders.
    const base = planStraighten(strokes);
    const [line] = base.writing.lines;
    const plan = {
      writing: { ...base.writing, lines: [{ ...line, riders: [wobble.id] }] },
      smooth: planSmoothing([wobble]),
    };
    const st: Strengths = { ...NO_CHANGE, writing: 1, snap: true, smooth: 1 };
    const t = previewStraighten(plan, new Map([[wobble.id, wobble]]), st).transforms.get(wobble.id);
    expect(plan.smooth.has(wobble.id)).toBe(true);
    expect(t).toBeDefined();

    const expected = transformBlock(smoothStroke(wobble, plan.smooth.get(wobble.id)!, 1), t!, { keepWidths: true }) as StrokeBlock;
    const got = straightener(plan, st)(wobble) as StrokeBlock;
    expect(got.points).toHaveLength(expected.points.length);
    got.points.forEach((p, i) => {
      expect(Math.hypot(p.x - expected.points[i].x, p.y - expected.points[i].y)).toBeLessThanOrEqual(1e-6);
    });

    const moved = transformBlock(wobble, t!, { keepWidths: true }) as StrokeBlock;
    const other = smoothStroke(moved, planSmoothing([moved]).get(moved.id)!, 1).points;
    const gap = Math.max(...other.map((p) => Math.min(...expected.points.map((q) => Math.hypot(q.x - p.x, q.y - p.y)))));
    expect(gap).toBeGreaterThan(0.05);
  });
});

describe("smoothing in the preview", () => {
  // A wobble of 2 pen-widths or so along 100 units: part 2 smooths it (smooth.test.ts, test 20).
  const wobbly = () =>
    ink(Array.from({ length: 401 }, (_, i) => ({ x: i * 0.5, y: 2 * Math.sin((2 * Math.PI * i * 0.5) / 25) })));

  it("draws the smoothed shape of each reshaped stroke, and nothing at 0 %", () => {
    const s = wobbly();
    const plan = planStraighten([s]);
    expect(plan.smooth.has(s.id)).toBe(true);
    expect(previewStraighten(plan, baseOf([s]), NO_CHANGE).shapes.size).toBe(0);
    const shape = previewStraighten(plan, baseOf([s]), smoothAt(0.5)).shapes.get(s.id);
    expect(shape?.type).toBe("Stroke");
    // With the writing slider at 0 the note commits exactly this shape.
    const committed = straightener(plan, smoothAt(0.5))(s) as StrokeBlock;
    expect(committed.points).toEqual((shape as StrokeBlock).points);
  });

  it("has no smooth plan for a line that is already straight, so no row", () => {
    const line = ink(Array.from({ length: 201 }, (_, i) => ({ x: i * 0.5, y: 0 })));
    expect(planStraighten([line]).smooth.size).toBe(0);
    expect(planStraighten([wobbly()]).smooth.size).toBe(1);
  });

  it("returns the base stroke, with its id, when the slider goes back to 0", () => {
    const s = wobbly();
    const plan = planStraighten([s]);
    const moved = straightener(plan, smoothAt(0.8))(s);
    expect(moved).not.toBe(s);
    expect(straightener(plan, NO_CHANGE)(s)).toBe(s);
    expect(releasedBlock(moved, s, straightener(plan, NO_CHANGE)(s))).toBe(s);
  });

  it("commits what the preview draws when it is also moved: the shape, then the rigid move", () => {
    const { strokes } = writingLine({ angle: deg(3), words: 4, letters: 5, noise: 0.4, seed: 6 });
    // An underline that rides its line, so `writingTransforms` moves it; part 2 smooths it.
    const underline = ink(
      Array.from({ length: 151 }, (_, i) => {
        const bulge = 20 * (1 - ((i - 75) / 75) ** 2);
        return turned({ x: i, y: 5 + bulge + 1.5 * Math.sin((2 * Math.PI * i) / 25) }, deg(3));
      }),
    );
    const base = planStraighten(strokes);
    const [line] = base.writing.lines;
    const plan = {
      writing: { ...base.writing, lines: [{ ...line, riders: [underline.id] }] },
      smooth: planSmoothing([underline]),
    };
    const st: Strengths = { ...NO_CHANGE, writing: 1, snap: true, smooth: 1 };
    const { transforms, shapes } = previewStraighten(plan, new Map([[underline.id, underline]]), st);
    const t = transforms.get(underline.id)!;
    const shape = shapes.get(underline.id)!;
    expect(t).toBeDefined();
    expect(shape).toBeDefined();
    const committed = straightener(plan, st)(underline) as StrokeBlock;
    expect(committed.points).toHaveLength(shape.points.length);
    committed.points.forEach((p, i) => expect(dist(p, mapPoint(t, shape.points[i]))).toBeLessThanOrEqual(1e-6));
  });
});
