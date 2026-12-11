/*
 * Smoke test of the newer features in the running dev app (see cdp.ts):
 * study tape (reveal by tap and by one-finger touch, reveal and cover all,
 * flashcard review), formulas (the Formula tool, inline formulas in a text
 * box: Alt+=, typing $…$, paste, copy, undo, tap to edit; the block popover
 * on screen at several places and zooms; Edit formula from a lasso) and links (Link…
 * from a lasso, follow the on-page link badge, the Links panel's backlinks).
 * Real pointer and key input where the behaviour depends on it; clipboard
 * data goes through synthetic ClipboardEvents with a DataTransfer.
 *
 *   cd app && bun scripts/smoke/features.ts
 *
 * Safety: it refuses to run unless the app is the portable build under
 * temp/measure (its notebooks are then copies in temp/measure/.../data), and
 * it checks the real library's folder before and after. It works in new
 * notebooks and leaves them in that portable data folder. Screenshots and
 * the console log go to temp/smoke/.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Page, Report, scribble, sleep, until } from "./cdp";

const ROOT = resolve(import.meta.dir, "../../..");
const OUT = resolve(ROOT, "temp/smoke");
const PORTABLE_DATA = resolve(ROOT, "temp/measure/target/debug/data");
const REAL_LIB = resolve(process.env.APPDATA ?? "", "sh.redi.notes-plus");
mkdirSync(OUT, { recursive: true });

const page = await Page.connect("localhost:1420");
const report = new Report();
const m = Page.module;
const norm = (p: string) => p.replace(/\\/g, "/").toLowerCase();
let skipped = 0;
const skip = (name: string, why: string) => {
  skipped++;
  console.log(`skip ${name} (could not drive: ${why})`);
};

/** A digest of the real library's folder listing, to show the run did not touch it. */
function realLibraryDigest() {
  const lines: string[] = [];
  for (const n of readdirSync(REAL_LIB).sort()) {
    const s = statSync(resolve(REAL_LIB, n));
    lines.push(`${n}|${s.size}|${s.mtimeMs}`);
  }
  for (const n of readdirSync(resolve(REAL_LIB, "notebooks")).sort()) {
    const s = statSync(resolve(REAL_LIB, "notebooks", n));
    lines.push(`notebooks/${n}|${s.size}|${s.mtimeMs}`);
  }
  return { count: lines.length, sha1: createHash("sha1").update(lines.join("\n")).digest("hex") };
}
const realBefore = realLibraryDigest();

// Console errors so far, printed per stage, to show which step makes an app error.
const stage = (name: string) => console.log(`-- ${name} (console errors so far: ${page.console.filter((c) => c.type === "error").length})`);

// ---- 0. Isolation: refuse to run unless the app is the portable copy ----
const exePaths = execFileSync("powershell", ["-NoProfile", "-Command", "Get-Process rednotes-plus -ErrorAction SilentlyContinue | ForEach-Object { $_.Path }"], { encoding: "utf8" });
const webviews = execFileSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | ForEach-Object { $_.CommandLine }"], { encoding: "utf8" });
const exeInTemp = norm(exePaths).includes(norm(resolve(ROOT, "temp/measure/target/debug")));
const profileInData = norm(webviews).includes(norm(resolve(PORTABLE_DATA, "webview")));
report.check("app is the temp/measure build", exeInTemp, exePaths.trim());
report.check("WebView2 profile is in the portable data folder", profileInData);
if (!exeInTemp || !profileInData) {
  console.log("Not the isolated portable instance; stopping before any write.");
  process.exit(1);
}
await page.eval(`(async () => {
  const [notes, tabs, content, canvas, lasso, mathEd, textEd, tape, actions, fs, zoomBox] = await Promise.all([
    ${Page.module("/src/lib/util/notes.svelte.ts")},
    ${Page.module("/src/lib/state/tabManager.svelte.ts")},
    ${Page.module("/src/lib/state/contentManager.svelte.ts")},
    ${Page.module("/src/lib/editor/state/canvasManager.svelte.ts")},
    ${Page.module("/src/lib/editor/state/lassoManager.svelte.ts")},
    ${Page.module("/src/lib/editor/state/mathEditor.svelte.ts")},
    ${Page.module("/src/lib/editor/state/textEditor.svelte.ts")},
    ${Page.module("/src/lib/study/tapeView.svelte.ts")},
    ${Page.module("/src/lib/library/actions.svelte.ts")},
    ${Page.module("/src/lib/state/fsStore.svelte.ts")},
    ${Page.module("/src/lib/editor/state/zoomBoxManager.svelte.ts")},
  ]);
  const canvasEl = () => {
    const cm = canvas.canvasManager;
    let el = document.querySelector("canvas");
    while (el && Math.abs(el.getBoundingClientRect().width - cm.width) > 1) el = el.parentElement;
    return el;
  };
  window.__f = {
    notes, tabs: tabs.tabManager, content: content.contentManager, canvas: canvas.canvasManager,
    lasso: lasso.lassoManager, math: mathEd.mathEditor, text: textEd.textEditor, tape: tape.tapeView,
    actions, fs, zoomBox: zoomBox.zoomBoxManager,
    // A formula popover drawn in its window: whether it is on screen, and whether Cancel and Done take a click.
    popoverCheck: () => {
      const pop = document.querySelector('textarea[aria-label="LaTeX source"]')?.parentElement;
      if (!pop) return null;
      const r = pop.getBoundingClientRect();
      const hit = (name) => {
        const b = [...pop.querySelectorAll("button")].find((x) => x.textContent.trim() === name);
        if (!b) return { found: false, isButton: false };
        const br = b.getBoundingClientRect();
        const el = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2);
        return { found: true, isButton: !!el && (el === b || b.contains(el)) };
      };
      return {
        inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        rect: [r.left, r.top, r.right, r.bottom].map(Math.round),
        cancel: hit("Cancel"),
        done: hit("Done"),
      };
    },
    // Zooms the canvas, then opens the block formula popover at a height (fraction of the canvas, from its top).
    openFormulaAt: (zoom, fy) => {
      canvas.canvasManager.zoomTo(zoom);
      const c = document.querySelector('[role="document"]').getBoundingClientRect();
      const p = canvas.canvasManager.translateToRelative(c.width / 2, c.height * fy);
      mathEd.mathEditor.create(p, canvas.canvasManager.sizes.math, canvas.canvasManager.color);
    },
    blocks: () => content.contentManager.layers.flatMap((l) => l.blocks),
    recentPaths: () => fs.recentStore.store.map((e) => e.file?.path ?? ""),
    // Window position of a page point (page units, as blocks store them).
    toWin: (x, y) => {
      const r = canvasEl().getBoundingClientRect();
      const a = canvas.canvasManager.translateToAbsolute({ x, y });
      return [r.left + a.x, r.top + a.y];
    },
    // Window position of a point given as fractions of the page.
    onPage: (fx, fy) => {
      const pg = content.contentManager.page;
      return window.__f.toWin(pg.width * fx, pg.height * fy);
    },
    onCanvas: (x, y) => {
      const el = document.elementFromPoint(x, y);
      return el?.tagName === "CANVAS" && !el.closest('[data-ui="true"]');
    },
    // Centre of the first element matching a selector, in window pixels.
    center: (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    },
    exists: (sel) => !!document.querySelector(sel),
  };
})()`);

const s = <T = unknown>(expr: string) => page.eval<T>(`(() => { const F = window.__f; return ${expr}; })()`);
const settle = () => sleep(250);
const shot = async (name: string) => {
  const r = await page.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(resolve(OUT, `features-${name}.png`), Buffer.from(r.data, "base64"));
};
/** A real click at window pixels from `s(...)` (returns null if the element is absent). */
const clickAt = async (p: [number, number] | null | undefined, what: string) => {
  if (!p) throw new Error(`${what} is not on screen`);
  await page.click(p[0], p[1]);
};
const clickSel = async (sel: string, what = sel) => clickAt(await s<[number, number] | null>(`F.center(${JSON.stringify(sel)})`), what);
const key = (k: string, code: string, vk: number, mods = 0, text = "") => page.key(k, code, vk, mods, text);
/** Gives MathJax time to typeset (the first formula loads it); there is no DOM flag to poll. */
const formulasSettled = () => sleep(2000);
/** A draw on the page at fractions; fails if the drag would start on UI. */
const draw = async (pts: [number, number][]) => {
  // The page may still be laying out after a save or a tab switch: wait for its start point.
  const first = () => s<[number, number]>(`F.onPage(${pts[0][0]}, ${pts[0][1]})`);
  await until(async () => s<boolean>(`(() => { const p = F.onPage(${pts[0][0]}, ${pts[0][1]}); return F.onCanvas(p[0], p[1]); })()`), 8000, "the page to be on screen").catch(() => undefined);
  const win = await s<[number, number][]>(`(${JSON.stringify(pts)}).map(([fx, fy]) => F.onPage(fx, fy))`);
  if (!(await s(`F.onCanvas(${win[0][0]}, ${win[0][1]})`))) {
    const what = await s<string>(`(() => { const el = document.elementFromPoint(${win[0][0]}, ${win[0][1]}); const c = document.querySelector("canvas")?.getBoundingClientRect(); return (el?.tagName ?? "none") + " " + (el?.className?.toString().slice(0, 80) ?? "") + " canvas=" + (c ? [c.left, c.top, c.width, c.height].map(Math.round).join(",") : "none") + " tool=" + F.canvas.tool; })()`);
    await shot("draw-blocked");
    throw new Error(`A drag would start on UI at ${win[0].map(Math.round)}: ${what}`);
  }
  await page.drag(win);
};
const line = (fy: number, from = 0.2, to = 0.8): [number, number][] =>
  Array.from({ length: 25 }, (_, i) => [from + ((to - from) * i) / 24, fy + Math.sin(i / 2) * 0.01]);
const ring = (cx: number, cy: number, rx: number, ry: number): [number, number][] =>
  Array.from({ length: 33 }, (_, i) => {
    const a = (i / 32) * Math.PI * 2;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
  });

/** Creates a new notebook, saves it into the portable library and opens it. */
async function newSavedNote(title: string) {
  const before = await s<number>(`F.tabs.tabs.length`);
  await page.eval(`window.__f.notes.newNote()`);
  await until(async () => (await s<number>(`F.tabs.tabs.length`)) > before, 15_000, "a new tab");
  const tabIndex = await s<number>(`F.tabs.tabs.indexOf(F.tabs.tab)`);
  await until(() => page.eval(`location.pathname.startsWith("/edit/")`) as Promise<boolean>, 15_000, "the editor");
  await page.eval(`window.__f.actions.saveToLibrary(window.__f.tabs.tab, { title: ${JSON.stringify(title)}, folder: null, tags: [] })`);
  await until(() => s<boolean>(`!!F.tabs.tab.path`), 15_000, "the library save");
  await sleep(500);
  return tabIndex;
}

/** Types each character as a key press (keyDown with text), so handlers that read keys see it. */
const typeKeys = async (text: string) => {
  for (const ch of text) await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: ch, text: ch, unmodifiedText: ch });
};

const openTabs: number[] = [];
// Titles carry a run id: the picker lists every earlier run's notebooks too.
const RUN = Date.now().toString(36);
const TITLE_A = `Smoke features A ${RUN}`;
const TITLE_B = `Smoke features B ${RUN}`;
const TITLE_C = `Smoke features C ${RUN}`;

try {
  // ---- 1. Dashboard is the portable library only ----
  // A popup left open by an earlier run (the Link picker) would cover the canvas: close them first.
  await key("Escape", "Escape", 27);
  await sleep(200);
  await key("Escape", "Escape", 27);
  await sleep(200);
  const recents = await s<string[]>(`F.recentPaths()`);
  const allPortable = recents.length > 0 && recents.every((p) => norm(p).startsWith(norm(PORTABLE_DATA)));
  report.check("dashboard lists only portable copies", allPortable, recents.map((p) => p.split(/[\\/]/).at(-1)).join(", "));
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });

  stage("study tape");
  // ---- 2. Study tape ----
  openTabs.push(await newSavedNote(TITLE_A));
  await s(`(F.tabs.tab.external = false)`);
  await sleep(500);

  await s(`(F.canvas.tool = "tape")`);
  await draw(line(0.25, 0.2, 0.6));
  await settle();
  const tapes = await s<{ id: string; card_id: string; x: number; y: number; width: number; height: number }[]>(
    `F.blocks().filter((b) => b.type === "Tape")`,
  );
  report.check("tape tool drags a strip", tapes.length === 1, `${tapes.length} tape(s)`);
  await shot("tape-drawn");

  const tapeCentre = async () =>
    s<[number, number]>(`(() => { const b = F.blocks().find((b) => b.type === "Tape"); return F.toWin(b.x + b.width / 2, b.y + b.height / 2); })()`);
  const isRevealed = () => s<boolean>(`F.tape.isRevealed(F.tabs.tab, F.blocks().find((b) => b.type === "Tape").card_id)`);

  const blocksBeforeStudy = await s<number>(`F.blocks().length`);
  await s(`(F.canvas.tool = "study")`);
  await settle();
  await clickAt(await tapeCentre(), "the tape");
  await settle();
  report.check("study mode: tap reveals the tape", (await isRevealed()) === true);
  // The first tape of a fresh tab must also draw as revealed: a faint fill (0.15), not covered (1).
  const overlayFills = () => s<string[]>(`[...document.querySelectorAll("polygon[fill-opacity]")].map((p) => p.getAttribute("fill-opacity"))`);
  report.check("study mode: the first tape draws revealed", (await overlayFills())[0] === "0.15", JSON.stringify(await overlayFills()));
  await clickAt(await tapeCentre(), "the tape");
  await settle();
  report.check("study mode: second tap covers it again", (await isRevealed()) === false);

  // Reveal all / cover all in the study options bar, then the review overlay.
  await clickSel(`[title="Reveal every tape in this notebook"]`, "Reveal every tape");
  await settle();
  report.check("Reveal all reveals every tape", (await isRevealed()) === true);
  report.check("reveal adds no history entry", (await s<number>(`F.blocks().length`)) === blocksBeforeStudy);
  await clickSel(`[title="Cover every tape in this notebook again"]`, "Cover every tape");
  await settle();
  report.check("Cover all covers every tape again", (await isRevealed()) === false);

  await clickSel(`[title="Review the flashcards made from this notebook's tape"]`, "Review cards");
  await until(() => page.eval(`[...document.querySelectorAll("h1,h2,h3,[role=dialog] *")].some((e) => e.textContent?.trim() === "Review cards")`) as Promise<boolean>, 5000, "the review overlay")
    .then(() => report.check("Review cards opens the flashcard overlay", true))
    .catch(() => report.check("Review cards opens the flashcard overlay", false));
  await sleep(800); // the overlay fades in
  await shot("review-cards");
  await key("Escape", "Escape", 27);
  await settle();

  // One-finger reveal: touch in the pen tool, which must toggle the tape.
  await s(`(F.canvas.tool = "pen")`);
  await settle();
  await s(`(window.__ptr = [], addEventListener("pointerdown", (e) => window.__ptr.push(e.pointerType), true), true)`);
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await page.touchTap(...(await tapeCentre()));
  await settle();
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  const pointerTypes = await s<string[]>(`window.__ptr`);
  if (pointerTypes.includes("touch")) {
    report.check("one-finger tap reveals the tape (pen tool)", (await isRevealed()) === true);
  } else {
    skip("one-finger tap reveals the tape", `pointerdown types were ${JSON.stringify(pointerTypes)}`);
  }
  await s(`(F.canvas.tool = "pen")`);
  await settle();

  stage("card review picture");
  // ---- 2b. Review: a steep strip's card is tall; its picture keeps its ratio and the buttons stay on screen ----
  openTabs.push(await newSavedNote(TITLE_C));
  await s(`(F.tabs.tab.external = false)`);
  await sleep(500);
  await s(`(F.canvas.tool = "tape")`);
  await draw([[0.3, 0.12], [0.5, 0.9]]);
  await settle();
  await s(`(F.canvas.tool = "study")`);
  await settle();
  await clickSel(`[title="Review the flashcards made from this notebook's tape"]`, "Review cards");
  await until(() => s<boolean>(`!!document.querySelector('img[alt^="Card,"]')`), 8000, "the card picture")
    .then(() => report.check("review shows the card picture", true))
    .catch(() => report.check("review shows the card picture", false));
  await sleep(600);
  // The picture's own ratio (its rect) against the PNG's natural ratio, within 1 %.
  const pictureRatio = () =>
    s<{ shown: number; natural: number } | null>(`(() => {
      const img = document.querySelector('img[alt^="Card,"]');
      if (!img || !img.complete || !img.naturalWidth) return null;
      const r = img.getBoundingClientRect();
      return { shown: r.width / r.height, natural: img.naturalWidth / img.naturalHeight };
    })()`);
  const ratioOk = (r: { shown: number; natural: number } | null) => !!r && Math.abs(r.shown / r.natural - 1) < 0.01;
  const frontRatio = await pictureRatio();
  report.check("review: the covered card keeps its ratio (1 %)", ratioOk(frontRatio), JSON.stringify(frontRatio));
  await clickSel(`[aria-label="Show answer"]`, "the card");
  await sleep(600);
  const backRatio = await pictureRatio();
  report.check("review: the answer keeps its ratio (1 %)", ratioOk(backRatio), JSON.stringify(backRatio));
  // A short window (600 px high): the grading buttons must still be on screen and take a click.
  const { innerWidth: w, devicePixelRatio: dpr } = await s<{ innerWidth: number; devicePixelRatio: number }>(`({ innerWidth, devicePixelRatio })`);
  await page.send("Emulation.setDeviceMetricsOverride", { width: w, height: 600, deviceScaleFactor: dpr, mobile: false });
  await sleep(800);
  const shortRatio = await pictureRatio();
  report.check("review at 600 px: the picture keeps its ratio (1 %)", ratioOk(shortRatio), JSON.stringify(shortRatio));
  const gotIt = await s<{ onScreen: boolean; reachable: boolean; bottom: number; height: number }>(`(() => {
    const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Got it");
    if (!b) return { onScreen: false, reachable: false, bottom: 0, height: innerHeight };
    const r = b.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { onScreen: r.bottom <= innerHeight && r.top >= 0, reachable: !!el && (el === b || b.contains(el)), bottom: Math.round(r.bottom), height: innerHeight };
  })()`);
  report.check("review at 600 px: Got it is on screen and clickable", gotIt.onScreen && gotIt.reachable, JSON.stringify(gotIt));
  await shot("review-short-window");
  await page.send("Emulation.clearDeviceMetricsOverride");
  await sleep(500);
  await key("Escape", "Escape", 27);
  await settle();
  await s(`(F.canvas.tool = "pen")`);
  // Back to note A: the stages below work on it.
  await s(`F.notes.switchTab(${openTabs[0]})`);
  await settle();

  stage("formula tool");
  // ---- 3. Formula tool ----
  await s(`(F.canvas.tool = "math")`);
  await settle();
  await clickAt(await s<[number, number]>(`F.onPage(0.3, 0.7)`), "the page (Formula tool)");
  await until(() => s<boolean>(`!!F.math.draft`), 5000, "the formula editor").then(
    () => report.check("Formula tool: a tap on empty space opens the editor", true),
    () => report.check("Formula tool: a tap on empty space opens the editor", false),
  );
  await page.insertText("x^2+y^2");
  await settle();
  await key("Enter", "Enter", 13);
  await settle();
  await formulasSettled();
  const mathBlocks = await s<number>(`F.blocks().filter((b) => b.type === "Math").length`);
  report.check("Formula tool: Enter stores a formula block", mathBlocks === 1, `${mathBlocks} Math block(s)`);
  await shot("formula-block");

  stage("inline formulas");
  // ---- 4. Inline formulas in a text box ----
  await s(`(F.canvas.tool = "text")`);
  await settle();
  await clickAt(await s<[number, number]>(`F.onPage(0.2, 0.88)`), "the page (Text tool)");
  await until(() => s<boolean>(`!!F.text.draft`), 5000, "the text box").then(
    () => report.check("Text tool: a tap opens a text box", true),
    () => report.check("Text tool: a tap opens a text box", false),
  );
  await settle();
  await page.insertText("Area ");
  await key("=", "Equal", 187, 1); // Alt+=
  await until(() => s<boolean>(`!!F.math.inline`), 3000, "the inline formula popover").then(
    () => report.check("Alt+= opens the formula popover in the box", true),
    () => report.check("Alt+= opens the formula popover in the box", false),
  );
  await page.insertText("a^2");
  await key("Enter", "Enter", 13);
  await settle();
  const atomSource = () =>
    s<string[]>(`[...document.querySelectorAll("[contenteditable=true] [data-latex]")].map((e) => e.dataset.latex)`);
  await until(async () => (await atomSource()).includes("a^2"), 5000, "the inline atom").then(
    () => report.check("Alt+= + Enter stores an inline atom (data-latex a^2)", true),
    () => report.check("Alt+= + Enter stores an inline atom (data-latex a^2)", false),
  );
  await shot("inline-atom");
  // The box is tiny at this zoom: a clip at 4x shows the atom's baseline and size against the text.
  const boxRect = await s<number[] | null>(`(() => { const el = document.querySelector("[contenteditable=true]"); if (!el) return null; const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`);
  if (boxRect) {
    const [x, y, w, h] = boxRect.map((v) => v - 4);
    const r = await page.send("Page.captureScreenshot", { format: "png", clip: { x, y, width: w + 8, height: h + 8, scale: 4 } });
    writeFileSync(resolve(OUT, "features-inline-atom-zoom.png"), Buffer.from(r.data, "base64"));
    const metrics = await s<string>(`(() => { const el = document.querySelector("[contenteditable=true]"); const a = el.querySelector("[data-latex]"); const cs = getComputedStyle(el); const ar = a ? a.getBoundingClientRect() : null; const er = el.getBoundingClientRect(); return JSON.stringify({ fontSize: cs.fontSize, lineHeight: cs.lineHeight, atomHeightCss: ar ? Math.round(ar.height * 10) / 10 : null, atomWidthCss: ar ? Math.round(ar.width * 10) / 10 : null, boxHeightCss: Math.round(er.height * 10) / 10 }); })()`);
    console.log("  inline atom metrics (CSS px at the current zoom): " + metrics);
  }
  // Where focus is after Enter: the box, or nowhere (typing would then go nowhere).
  const focusAfterEnter = await s<string>(`(() => { const a = document.activeElement; return a ? a.tagName + (a.isContentEditable ? "[contenteditable]" : "") + " " + (a.getAttribute("aria-label") ?? a.className?.toString().slice(0, 60) ?? "") : "none"; })()`);
  console.log(`  focus after Enter in the inline popover: ${focusAfterEnter}`);
  if (!focusAfterEnter.includes("[contenteditable]")) {
    // A user taps back into the box; the smoke test does the same, End to the line's end.
    await clickSel(`[contenteditable=true]`, "the text box");
    await key("End", "End", 35);
    await settle();
  }

  // Typing $…$ with real keys: the closing $ makes the formula.
  await typeKeys(" plus $b_1$");
  await settle();
  console.log(`  after typing " plus $b_1$": box=${JSON.stringify(await s<string>(`document.querySelector("[contenteditable=true]")?.textContent ?? "(no box)"`))} inline=${await s<boolean>(`!!F.math.inline`)} draft=${await s<boolean>(`!!F.text.draft`)} active=${await s<string>(`document.activeElement?.tagName + " " + (document.activeElement?.isContentEditable ? "contenteditable" : "")`)}`);
  await until(async () => (await atomSource()).includes("b_1"), 3000, "the typed formula").then(
    () => report.check("typing $b_1$ makes a formula", true),
    () => report.check("typing $b_1$ makes a formula", false),
  );

  // Ctrl+Z takes the typed formula back to its literal text (one step).
  await key("z", "KeyZ", 90, 2);
  await settle();
  const afterCtrlZ = await atomSource();
  const literal = await s<string>(`document.querySelector("[contenteditable=true]")?.textContent ?? ""`);
  if (!afterCtrlZ.includes("b_1") && literal.includes("$b_1$")) {
    report.check("Ctrl+Z gives back the literal $b_1$", true);
  } else {
    await page.command("undo");
    await settle();
    const viaCommand = await s<string>(`document.querySelector("[contenteditable=true]")?.textContent ?? ""`);
    report.check("Ctrl+Z gives back the literal $b_1$ (keys)", false, `after Ctrl+Z atoms=${JSON.stringify(afterCtrlZ)} text=${JSON.stringify(literal)}; after undo command text=${JSON.stringify(viaCommand)}`);
  }

  // Paste: a synthetic paste with text/plain that holds a formula.
  await s(`(() => {
    const el = document.querySelector("[contenteditable=true]");
    el.focus();
    const dt = new DataTransfer();
    dt.setData("text/plain", "see $c^3$ ok");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  })()`);
  await settle();
  report.check("paste turns $c^3$ into an atom", (await atomSource()).includes("c^3"), (await atomSource()).join(", "));

  // Copy: the selection's text/plain writes the formula as $latex$.
  const copied = await s<string>(`(() => {
    const el = document.querySelector("[contenteditable=true]");
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    const dt = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent("copy", { clipboardData: dt, bubbles: true, cancelable: true }));
    return dt.getData("text/plain");
  })()`);
  report.check("copy writes the formula as $latex$", copied.includes("$c^3$"), JSON.stringify(copied));

  // Tap an atom to edit it.
  const atomCentre = await s<[number, number] | null>(`(() => { const a = document.querySelector("[contenteditable=true] [data-latex='a^2']"); if (!a) return null; const r = a.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  if (atomCentre) {
    await clickAt(atomCentre, "the a^2 atom");
    await until(() => s<boolean>(`!!F.math.inline`), 3000, "the atom popover").then(
      () => report.check("tapping an inline atom opens its popover", true),
      () => report.check("tapping an inline atom opens its popover", false),
    );
    await key("Escape", "Escape", 27);
    await settle();
  } else {
    skip("tapping an inline atom opens its popover", "no a^2 atom on screen");
  }

  // Leave the text tool: that commits the open box (a tap on empty page would start a new one).
  await s(`(F.canvas.tool = "pen")`);
  await settle();
  await formulasSettled();
  const textBlocks = await s<number>(`F.blocks().filter((b) => b.type === "Text").length`);
  report.check("the text box is stored after the tap", textBlocks >= 1 && !(await s<boolean>(`!!F.text.draft`)), `${textBlocks} Text block(s)`);
  await shot("text-box-done");
  // A formula on the canvas, tapped with the text tool, opens the box and that formula's popover.
  // The note stores a text block's x/y but not where a run sits inside it, so the run's screen point
  // is measured in the box: open it by tapping the block, read the atom's rect, commit, then tap there.
  const textTop = await s<[number, number]>(`(() => { const b = F.blocks().find((b) => b.type === "Text"); return F.toWin(b.x + 2, b.y + 2); })()`);
  await s(`(F.canvas.tool = "text")`);
  await settle();
  await clickAt(textTop, "the text block");
  await until(() => s<boolean>(`!!F.text.draft`), 3000, "the text box to reopen");
  await settle();
  const atomPoint = await s<[number, number] | null>(`(() => { const a = document.querySelector("[contenteditable=true] [data-latex='a^2']"); if (!a) return null; const r = a.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await s(`(F.canvas.tool = "pen")`); // commits the box
  await settle();
  await s(`(F.canvas.tool = "text")`);
  await settle();
  if (atomPoint) {
    await clickAt(atomPoint, "the a^2 formula on the canvas");
    await until(() => s<boolean>(`!!F.math.inline`), 3000, "the formula popover").then(
      () => report.check("tapping a formula on the canvas (text tool) opens its popover", true),
      () => report.check("tapping a formula on the canvas (text tool) opens its popover", false),
    );
    await shot("canvas-formula-popover");
    await key("Escape", "Escape", 27);
    await settle();
    await s(`(F.canvas.tool = "pen")`);
    await settle();
  } else {
    skip("tap a formula on the canvas with the text tool", "no a^2 atom found when the box reopened");
  }

  stage("formula popover placement");
  // ---- 4a. The block formula popover stays on screen, and its buttons take a click ----
  // Opened in several places and zooms, with the zoom writing box open too; the view is put back after.
  const view0 = await s<{ z: number; x: number; y: number }>(`({ z: F.content.zoom, x: F.content.panX, y: F.content.panY })`);
  const placements: [string, number, number, boolean][] = [
    ["near the top", 1, 0.05, false],
    ["in the middle", 1, 0.5, false],
    ["near the bottom", 1, 0.95, false],
    ["near the bottom, zoomed in", 2, 0.95, false],
    ["near the bottom, zoomed out", 0.5, 0.95, false],
    ["near the bottom, zoom writing box open", 1, 0.95, true],
    ["near the top, zoomed in, zoom writing box open", 2, 0.05, true],
  ];
  for (const [label, zoom, fy, box] of placements) {
    if ((await s<boolean>(`F.zoomBox.open`)) !== box) await s(`F.zoomBox.toggle()`);
    await s(`F.openFormulaAt(${zoom}, ${fy})`);
    await sleep(250);
    const pc = await s<any>(`F.popoverCheck()`);
    report.check(`formula popover ${label}: inside the window`, !!pc?.inside, JSON.stringify(pc?.rect));
    report.check(`formula popover ${label}: Cancel and Done take a click`, !!pc?.cancel?.isButton && !!pc?.done?.isButton, JSON.stringify({ cancel: pc?.cancel?.isButton, done: pc?.done?.isButton }));
    await s(`F.math.cancel()`);
    await sleep(150);
  }
  if (await s<boolean>(`F.zoomBox.open`)) await s(`F.zoomBox.toggle()`);
  await s(`F.canvas.zoomTo(${view0.z})`);
  await s(`(F.content.panX = ${view0.x}, F.content.panY = ${view0.y})`);
  await settle();

  stage("edit formula from the lasso");
  // ---- 4b. A formula on the canvas, lassoed alone: Edit formula opens its popover ----
  // Plain numbers copied out in the page: a state proxy does not come back by value.
  const mathBlock = await s<{ id: string; x: number; y: number; width: number; height: number } | undefined>(
    `(() => { const b = F.blocks().find((b) => b.type === "Math"); return b ? { id: b.id, x: b.x, y: b.y, width: b.width, height: b.height } : undefined; })()`,
  );
  if (mathBlock) {
    await s(`(F.canvas.tool = "lasso")`);
    await settle();
    // A closed ring around the formula's box, in window pixels (the formula's box is in page units).
    const [cx, cy] = await s<[number, number]>(`F.toWin(${mathBlock.x} + ${mathBlock.width} / 2, ${mathBlock.y} + ${mathBlock.height} / 2)`);
    const zoom = await s<number>(`F.content.zoom`);
    const rx = (mathBlock.width * zoom) / 2 + 14;
    const ry = (mathBlock.height * zoom) / 2 + 14;
    const around: [number, number][] = Array.from({ length: 33 }, (_, i) => {
      const a = (i / 32) * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
    });
    await page.drag(around);
    await settle();
    const editable = await until(() => s<boolean>(`F.exists('[aria-label="Edit formula"]')`), 3000, "the Edit formula button").then(
      () => true,
      () => false,
    );
    report.check("lasso of one formula shows Edit formula", editable);
    if (editable) {
      const errorsBefore = page.console.filter((c) => c.type === "error").length + page.exceptions.length;
      const onButton = await s<boolean>(`(() => { const b = document.querySelector('[aria-label="Edit formula"]'); const r = b.getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!el && (el === b || b.contains(el)); })()`);
      report.check("Edit formula is on screen and takes a click", onButton);
      await clickSel(`[aria-label="Edit formula"]`, "Edit formula");
      const opened = await until(() => s<boolean>(`F.math.draft?.original?.id === ${JSON.stringify(mathBlock.id)}`), 3000, "the formula popover").then(
        () => true,
        () => false,
      );
      report.check("Edit formula opens the formula's popover", opened);
      await settle();
      const pc = await s<any>(`F.popoverCheck()`);
      report.check("the edited formula's popover is on screen and its buttons take a click", !!pc?.inside && !!pc?.cancel?.isButton && !!pc?.done?.isButton, JSON.stringify(pc?.rect));
      await s(`F.math.cancel()`);
      await settle();
      const errorsAfter = page.console.filter((c) => c.type === "error").length + page.exceptions.length;
      report.check("Edit formula logs no console error or exception", errorsAfter === errorsBefore, `${errorsAfter - errorsBefore} new`);
    }
  } else {
    report.check("a formula is on the canvas to lasso", false, "no Math block in the note");
  }
  await s(`(F.canvas.tool = "pen")`);
  await settle();

  stage("links");
  // ---- 5. Links between two saved notes ----
  // Note B holds one stroke; A's lasso links to it.
  const tabA = openTabs[0];
  openTabs.push(await newSavedNote(TITLE_B));
  await s(`(F.canvas.tool = "pen")`);
  await draw(line(0.5, 0.2, 0.7));
  await settle();
  const bId = await s<string>(`F.tabs.tab.note.meta.id`);
  await s(`F.notes.switchTab(${tabA})`);
  await until(() => s<boolean>(`F.tabs.tab.note.meta.title === ${JSON.stringify(TITLE_A)}`), 5000, "note A").catch(() => undefined);
  await settle();

  await s(`(F.canvas.tool = "pen")`);
  await draw(line(0.6, 0.2, 0.7));
  await settle();
  await s(`(F.canvas.tool = "lasso")`);
  await settle();
  await draw(ring(0.45, 0.6, 0.3, 0.07));
  await settle();
  report.check("lasso selects the ink", (await s<boolean>(`!!F.lasso.selection`)) === true);
  await until(() => s<boolean>(`F.exists('[aria-label="Link…"]')`), 3000, "the Link… button").then(
    async () => {
      await clickSel(`[aria-label="Link…"]`, "Link…");
      await sleep(400);
      await shot("link-picker");
      await page.insertText(TITLE_B);
      await sleep(400);
      const picked = await page
        .eval<boolean>(`(() => { const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(${JSON.stringify(TITLE_B)}) && b.getBoundingClientRect().top > 150); if (!btn) return false; const r = btn.getBoundingClientRect(); window.__pick = [r.left + r.width / 2, r.top + r.height / 2]; return true; })()`)
        .catch(() => false);
      if (picked) {
        const p = await s<[number, number]>(`window.__pick`);
        await clickAt(p, "note B in the picker");
        await sleep(600);
        await shot("link-card-clicked");
        console.log(`  after the note B card: page buttons=${await s<number>(`document.querySelectorAll('[aria-label^="Page "]').length`)} tab=${await s<string>(`F.tabs.tab.note.meta.title`)} picked=${JSON.stringify(await s<unknown>(`window.__pick`))}`);
        await until(() => s<boolean>(`F.exists('[aria-label^="Page 1"]')`), 5000, "the page list").catch(() => undefined);
        await clickSel('[aria-label^="Page 1"]', "Page 1 of note B").catch(() => undefined);
        await settle();
        await shot("link-picked");
      }
      const linked = await s<number>(`F.blocks().filter((b) => b.link).length`);
      report.check("Link… links the lasso's ink to note B", linked > 0 && (await s<boolean>(`F.blocks().some((b) => b.link?.note === ${JSON.stringify(bId)})`)), `${linked} linked block(s)`);
    },
    () => report.check("lasso shows Link…", false),
  );
  await shot("linked-ink");

  stage("link badge");
  // Follow the on-page link badge (a real tap).
  await s(`(F.canvas.tool = "pen")`);
  await settle();
  const badge = await s<[number, number] | null>(`F.center('[aria-label^="Open link:"]')`);
  if (badge) {
    await clickAt(badge, "the link badge");
    await until(() => s<boolean>(`F.tabs.tab.note.meta.id === ${JSON.stringify(bId)}`), 5000, "note B").then(
      () => report.check("tapping the link badge opens note B", true),
      () => report.check("tapping the link badge opens note B", false),
    );
  } else {
    report.check("an on-page link badge is shown", false, "no [aria-label^='Open link:'] element");
  }

  stage("backlinks");
  // Backlinks: in B's Links panel, "Linked from" lists note A.
  // The right bar is collapsed until its toggle ("Show pages and layers") is pressed.
  const showToggle = await s<[number, number] | null>(`(() => { const b = [...document.querySelectorAll("button")].find((x) => x.getAttribute("aria-label") === "Show pages and layers"); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  if (showToggle) await clickAt(showToggle, "Show pages and layers");
  await sleep(500);
  // Links tab of the right bar.
  await s(`(() => { const t = [...document.querySelectorAll("[role=tab]")].find((e) => e.textContent?.trim() === "Links"); if (t) t.click(); return !!t; })()`);
  await sleep(600);
  const linkedFrom = await s<boolean>(`(() => { const sec = document.querySelector('section[aria-label="Linked from"]'); return !!sec && sec.textContent.includes(${JSON.stringify(TITLE_A)}); })()`);
  report.check("Links panel in B lists A under Linked from", linkedFrom);
  await shot("backlinks-in-B");

  // Dark pages is a view setting (it changes no note): one screenshot with it on, then back.
  const darkButton = await s<[number, number] | null>(`(() => { const b = [...document.querySelectorAll("button")].find((x) => /dark/i.test(x.title || x.getAttribute("aria-label") || "")); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  if (darkButton) {
    await clickAt(darkButton, "Dark pages");
    await settle();
    await shot("dark-pages");
    await clickAt(darkButton, "Dark pages");
    await settle();
  } else {
    skip("dark pages screenshot", "no button titled Dark…");
  }
} catch (e) {
  report.check("run completed without an exception", false, (e as Error).message);
} finally {
  // Close the notes this run opened (nothing saved is edited again).
  for (const i of openTabs.reverse()) {
    await page.eval(`(() => { const F = window.__f; const t = F.tabs.tabs[${i}]; if (t) F.tabs.remove(${i}, true); })()`).catch(() => undefined);
  }
}

// ---- 6. Console and exceptions ----
const bad = page.console.filter((c) => c.type === "error" || c.type === "warning");
const history = page.console.filter((c) => c.text.includes("[history]"));
report.check("no [history] warning", history.length === 0, history.map((c) => c.text).join(" | "));
report.check("no uncaught exception", page.exceptions.length === 0, page.exceptions.join(" | ").slice(0, 400));
report.check("no console error or warning", bad.length === 0, `${bad.length} message(s)`);
writeFileSync(resolve(OUT, "features-console.json"), JSON.stringify({ console: page.console, exceptions: page.exceptions }, null, 2));

// ---- 7. The real library was not touched ----
const realAfter = realLibraryDigest();
report.check("real library folder unchanged", realAfter.sha1 === realBefore.sha1 && realAfter.count === realBefore.count);

console.log(`(${skipped} skipped: could not be driven)`);
page.close();
report.done();
