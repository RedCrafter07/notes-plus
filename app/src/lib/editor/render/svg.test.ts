import { afterEach, describe, expect, test } from "vitest";
import type { Block, Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect } from "#lib/util/canvasBounds.ts";
import { areaToSvg } from "./svg";
import { installFakeMath, SQUARE, uninstallFakeMath, type FakeMathWorker } from "./mathFixtures";

const page: Page = {
  id: "p1",
  section: null,
  name: "Page 1",
  width: 794,
  height: 1123,
  pattern: "Lines",
  pattern_scale: 24,
  pattern_color: "#dddddd",
  background_color: "#ffffff",
  background_asset: null,
  regions: [],
  layers: [
    {
      id: "l",
      name: "Layer 1",
      visible: true,
      locked: false,
      blocks: [
        {
          type: "Stroke",
          id: "s",
          color: "#ff0000",
          thickness: 4,
          opacity: 0.35,
          points: [
            { x: 10, y: 10, pressure: 0.5 },
            { x: 50, y: 50, pressure: 0.5 },
          ],
        },
        { type: "Text", id: "t", x: 0, y: 0, width: 300, text: "a < b & c", font_size: 16, color: "#000000" },
      ],
    },
  ],
};

describe("areaToSvg", () => {
  const area = boundsFromRect(0, 0, 100, 200);

  test("sizes the document to the area and clips to the sheet", () => {
    const svg = areaToSvg(page, () => undefined, area);
    expect(svg).toContain('width="100" height="200" viewBox="0 0 100 200"');
    expect(svg).toContain('clip-path="url(#sheet)"');
    expect(svg).toContain('fill="url(#paper)"');
  });

  test("keeps highlighter opacity and escapes text", () => {
    const svg = areaToSvg(page, () => undefined, area);
    expect(svg).toContain('fill-opacity="0.35"');
    expect(svg).toContain("a &lt; b &amp; c");
  });

  test("without paper and filtered to a selection", () => {
    const svg = areaToSvg(page, () => undefined, area, { paper: false, only: new Set(["t"]) });
    expect(svg).not.toContain("url(#paper)");
    expect(svg).not.toContain("<path");
    expect(svg).toContain("<text");
  });

  test("leaves tape out of an export", () => {
    const withTape = {
      ...page,
      layers: [
        {
          ...page.layers[0],
          blocks: [
            ...page.layers[0].blocks,
            { type: "Tape", id: "tp", card_id: "c", x: 10, y: 10, width: 50, height: 20, color: "#ffee88" },
          ],
        },
      ],
    } as typeof page;
    const svg = areaToSvg(withTape, () => undefined, area);
    expect(svg).not.toContain("#ffee88");
    expect(svg).toContain("<path");
  });

  test("covers the tape over the ink when asked, rotation included", () => {
    const tape = {
      type: "Tape",
      id: "tp",
      card_id: "c",
      x: 10,
      y: 10,
      width: 50,
      height: 20,
      rotation: Math.PI / 2,
      color: "#ffee88",
    } as const;
    const withTape = {
      ...page,
      layers: [{ ...page.layers[0], blocks: [...page.layers[0].blocks, tape] }],
    } as typeof page;
    const svg = areaToSvg(withTape, () => undefined, area, { tapes: true });
    const points = svg.match(/<polygon points="([^"]+)" fill="#ffee88"\/>/)?.[1];
    expect(points).toBeDefined();
    // Drawn after the ink, so it covers it.
    expect(svg.indexOf("<polygon")).toBeGreaterThan(svg.lastIndexOf("<path"));
    // A quarter turn swaps the 50 x 20 strip's sides: 20 wide, 50 tall.
    const xs = points!.split(" ").map((p) => Number(p.split(",")[0]));
    const ys = points!.split(" ").map((p) => Number(p.split(",")[1]));
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(20);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(50);
  });

  test("keeps only the selected tape when covering", () => {
    const tape = { type: "Tape", id: "tp", card_id: "c", x: 10, y: 10, width: 50, height: 20, color: "#ffee88" } as const;
    const withTape = {
      ...page,
      layers: [{ ...page.layers[0], blocks: [...page.layers[0].blocks, tape] }],
    } as typeof page;
    const svg = areaToSvg(withTape, () => undefined, area, { tapes: true, only: new Set(["s"]) });
    expect(svg).not.toContain("#ffee88");
  });

  test("is well-formed XML", () => {
    const svg = areaToSvg(page, () => undefined, area);
    const opens = (svg.match(/<(svg|g|text|defs|pattern|clipPath)\b/g) ?? []).length;
    const closes = (svg.match(/<\/(svg|g|text|defs|pattern|clipPath)>/g) ?? []).length;
    expect(opens).toBe(closes);
  });

  test("honors explicit size, escapes image href, and draws dateLabel", () => {
    const withImg: Page = {
      ...page,
      layers: [
        {
          ...page.layers[0],
          blocks: [{ type: "Image", id: "i", x: 0, y: 0, width: 10, height: 10, asset: "a" }],
        },
      ],
    };
    const svg = areaToSvg(withImg, () => 'data:image/png;x="y"&z', area, {
      size: { width: 50, height: 100 },
      dateLabel: "28 Nov",
    });
    expect(svg).toContain('width="50" height="100" viewBox="0 0 100 200"');
    expect(svg).toContain('href="data:image/png;x=&quot;y&quot;&amp;z"');
    expect(svg).toContain(">28 Nov</text>");
  });

  test("renders weekly planner labels and handles endless vertical pages", () => {
    const weekly: Page = { ...page, pattern: "Weekly" };
    const weeklySvg = areaToSvg(weekly, () => undefined, boundsFromRect(0, 0, 794, 1123));
    expect(weeklySvg).toContain(">Monday</text>");
    expect(weeklySvg).toContain(">Notes</text>");
    expect(weeklySvg).not.toContain("url(#paper)");

    const endless: Page = { ...page, width: 1587, height: -1, pattern: "Margin" };
    const endlessSvg = areaToSvg(endless, () => undefined, boundsFromRect(0, 0, 1587, 3000));
    expect(endlessSvg).toContain('clip-path="url(#sheet)"');
    expect(endlessSvg).toContain('y2="3000"');
  });

  test("aligns mixed font sizes on one line to a shared alphabetic baseline", () => {
    const richPage: Page = {
      ...page,
      layers: [
        {
          ...page.layers[0],
          blocks: [
            {
              type: "Text",
              id: "rt",
              x: 10,
              y: 20,
              width: 400,
              text: "small BIG",
              font_size: 12,
              color: "#000000",
              runs: [
                { text: "small ", bold: false, italic: false, underline: false, strikethrough: false, math: false },
                { text: "BIG", bold: true, italic: false, underline: false, strikethrough: false, math: false, font_size: 36 },
              ],
            },
          ],
        },
      ],
    };
    const svg = areaToSvg(richPage, () => undefined, boundsFromRect(0, 0, 400, 200), { paper: false });
    expect(svg).toContain('dominant-baseline="alphabetic"');
    const ys = [...svg.matchAll(/<tspan[^>]*\sy="([^"]+)"/g)].map((m) => Number(m[1]));
    expect(ys).toHaveLength(2);
    expect(ys[0]).toBeCloseTo(ys[1]);
    // 20 + (36*1.35 - 36)/2 + 36*0.82 = 20 + 6.3 + 29.52 = 55.82
    expect(ys[0]).toBeCloseTo(55.82, 1);
  });
});

describe("areaToSvg formulas", () => {
  const area = boundsFromRect(0, 0, 100, 200);
  const formula = { type: "Math", id: "m", x: 10, y: 20, width: 10, height: 9, latex: "x", font_size: 10, color: "#112233" } as Block;
  const withBlock = (block: Block): Page => ({ ...page, layers: [{ ...page.layers[0], blocks: [block] }] });
  afterEach(() => uninstallFakeMath());

  test("a pending formula is left out until its shape arrives", () => {
    const fake: FakeMathWorker = installFakeMath();
    expect(areaToSvg(withBlock(formula), () => undefined, area)).not.toContain("M0 0L1000");
    fake.answer("x", { shape: SQUARE });
    const svg = areaToSvg(withBlock(formula), () => undefined, area);
    expect(svg).toContain("matrix(0.010000 0.000000 0.000000 0.010000 10.000000 27.000000)");
    expect(svg).toContain('<path d="M0 0L1000 0L1000 -700L0 -700Z" fill="#112233"/>');
  });

  test("a failed formula shows its source in the error colour, dashed and clipped", () => {
    const fake = installFakeMath();
    areaToSvg(withBlock(formula), () => undefined, area);
    fake.answer("x", { error: "Missing }" });
    const svg = areaToSvg(withBlock(formula), () => undefined, area);
    expect(svg).toContain('stroke="#f38ba8" stroke-width="1" stroke-dasharray="2 1.5"');
    expect(svg).toContain('clip-path="url(#math-m)"');
    expect(svg).toContain(">x</text>");
  });

  test("an inline formula is set on its text line's baseline, after the text", () => {
    const fake = installFakeMath();
    const plain = { bold: false, italic: false, underline: false, strikethrough: false };
    const text = {
      type: "Text",
      id: "t",
      x: 10,
      y: 20,
      width: 300,
      text: "a x",
      font_size: 10,
      color: "#000000",
      runs: [
        { text: "a ", ...plain, math: false },
        { text: "x", ...plain, math: true },
      ],
    } as Block;
    areaToSvg(withBlock(text), () => undefined, area);
    fake.answer("x", { shape: SQUARE });
    const svg = areaToSvg(withBlock(text), () => undefined, area);
    // The formula starts after "a " (11 units without a DOM) on the baseline 20 + 0.995 * 10.
    expect(svg).toContain('<g transform="matrix(0.010000 0.000000 0.000000 0.010000 21.000000 29.950000)">');
    expect(svg).toContain('<path d="M0 0L1000 0L1000 -700L0 -700Z" fill="#000000"/>');
    expect(svg).toContain("<g><text ");
  });

  test("a text block without formulas is one <text>, as before", () => {
    const svg = areaToSvg(withBlock({ type: "Text", id: "t", x: 0, y: 0, width: 50, text: "x", font_size: 10, color: "#000000" }), () => undefined, area);
    expect(svg).toContain("<text ");
    expect(svg).not.toContain("<g><text");
    expect(svg).not.toContain("matrix(");
  });
});
