/*
 * Smoke test of the tab bar in the running dev app (see cdp.ts), at six
 * widths. At each one: the active tab and its close button are inside the
 * strip; the strip keeps MIN_TAB_AREA px, or every movable action is already
 * in More actions; each action is shown exactly once, inline or in More
 * actions; the window controls stay on screen; and some of the bar is still a
 * drag region. An unread warning puts its badge on the bell while the bell is
 * inline, and on More actions once the bell has moved there.
 *
 *   cd app && bun scripts/smoke/topbar.ts
 *
 * Safety: it refuses to run unless the app is the portable build under
 * temp/measure, as features.ts does. It works in six new unfiled notebooks,
 * closes them, and clears the notification centre. Screenshots go to temp/smoke/.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Page, Report, sleep, until } from "./cdp";
import { MIN_TAB_AREA } from "../../src/lib/components/tabBarLayout.ts";

const ROOT = resolve(import.meta.dir, "../../..");
const OUT = resolve(ROOT, "temp/smoke");
const PORTABLE_DATA = resolve(ROOT, "temp/measure/target/debug/data");
const WIDTHS = [1600, 1200, 900, 700, 520, 480];
const TITLES = [
  "Topbar smoke A: a long title that the tab has to truncate at narrow widths",
  "Topbar smoke B: the second of six notebooks",
  "Topbar smoke C: the third notebook with a title of similar length",
  "Topbar smoke D: the fourth notebook",
  "Topbar smoke E: the fifth notebook in the strip",
  "Topbar smoke F: the sixth and active notebook, the one that must stay in view",
];
mkdirSync(OUT, { recursive: true });

const page = await Page.connect("localhost:1420");
const report = new Report();
const m = Page.module;
const norm = (p: string) => p.replace(/\\/g, "/").toLowerCase();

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
  const [notes, tabs, popups, platform] = await Promise.all([
    ${m("/src/lib/util/notes.svelte.ts")},
    ${m("/src/lib/state/tabManager.svelte.ts")},
    ${m("/src/lib/state/popupManager.svelte.ts")},
    ${m("/src/lib/platform/index.ts")},
  ]);
  window.__topbar = { notes, tabs: tabs.tabManager, popups: popups.popupManager, caps: platform.capabilities };
})()`);
const s = <T>(expr: string) => page.eval(`(() => { const T = window.__topbar; return ${expr}; })()`) as Promise<T>;
const presenterOn = await s<boolean>(`T.caps.presenter`);
const collabOn = await s<boolean>(`T.caps.collab`);

// Six notebooks, each new one active, with a long title that is set in memory.
const opened: number[] = [];
for (const title of TITLES) {
  const before = await s<number>(`T.tabs.tabs.length`);
  await page.eval(`T.notes.newNote()`);
  await until(async () => (await s<number>(`T.tabs.tabs.length`)) > before, 15_000, "a new tab");
  await sleep(400);
  await page.eval(`(T.tabs.tab.note.meta.title = ${JSON.stringify(title)})`);
  opened.push(await s<number>(`T.tabs.tabs.indexOf(T.tabs.tab)`));
}
await sleep(500);

// An unread warning: a permanent toast, so its count is on the bell or on More actions.
// Other unread toasts may already be there, so the expected badge is read back.
await page.eval(`T.popups.add({ type: "warning", message: "Topbar smoke: an unread warning" })`);
await sleep(300);
const unread = await s<number>(`T.popups.unreadPermanentCount`);
const expectedBadge = unread > 9 ? "9+" : String(unread);

/** The bar at the current width: placements, the active tab, the drag area and the window controls. */
const measure = () =>
  page.eval(`(() => {
    const T = window.__topbar;
    const r = (el) => el.getBoundingClientRect();
    const bar = document.querySelector("#tab-bar");
    const strip = r(bar);
    const active = bar.querySelectorAll('[role="tab"]')[T.tabs.activeTab];
    const close = active?.querySelector('button[title^="Close "]');
    const inside = (el) => !!el && r(el).left >= strip.left - 1 && r(el).right <= strip.right + 1;
    const BAR = [
      ["pages", /^(Show|Hide) pages and layers$/],
      ["present", /^(Stop presenting|Present on a second screen)$/],
      ["collab", /^(Manage live collaboration|Collaborate and share)$/],
      ["bell", /^Notifications$/],
      ["more", /^More actions/],
    ];
    const inline = [];
    for (const [id, re] of BAR) {
      for (const el of document.querySelectorAll("button[aria-label]")) {
        if (el.closest("#tab-bar") || el.closest('[role="menu"]')) continue;
        if (re.test(el.getAttribute("aria-label"))) inline.push(id);
      }
    }
    const more = document.querySelector('button[aria-label^="More actions"]');
    const bell = document.querySelector('button[aria-label="Notifications"]');
    const badgeOf = (el) => (el ? el.querySelector("span")?.textContent.trim() ?? null : null);
    let dragPx = 0;
    for (let x = 0; x < innerWidth; x += 2) {
      if (document.elementFromPoint(x, 28)?.hasAttribute("data-tauri-drag-region")) dragPx += 2;
    }
    const controls = document.querySelector('button[aria-label="Close"]');
    return {
      innerWidth,
      stripWidth: strip.width,
      activeVisible: inside(active),
      closeVisible: inside(close),
      inline,
      moreCenter: more ? (({ x, y, width, height }) => [x + width / 2, y + height / 2])(r(more)) : null,
      bellBadge: inline.includes("bell") ? badgeOf(bell) : null,
      moreBadge: more ? badgeOf(more) : null,
      controlsRight: controls ? r(controls).right : null,
      dragPx,
    };
  })()`) as Promise<{
    innerWidth: number;
    stripWidth: number;
    activeVisible: boolean;
    closeVisible: boolean;
    inline: string[];
    moreCenter: [number, number] | null;
    bellBadge: string | null;
    moreBadge: string | null;
    controlsRight: number | null;
    dragPx: number;
  }>;

/** The items of More actions, mapped to the action ids they stand for. */
async function readMore(center: [number, number]) {
  await page.click(center[0], center[1]);
  await sleep(250);
  const labels = (await page.eval(`[...document.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent.trim())`)) as string[];
  await page.key("Escape", "Escape", 27);
  await sleep(200);
  const MENU: [string, string][] = [
    ["Present", "present"],
    ["Collaborate and share", "collab"],
    ["Notifications", "bell"],
    ["Export", "export"],
    ["Notebook settings", "settings"],
  ];
  return MENU.flatMap(([prefix, id]) => (labels.some((l) => l.startsWith(prefix)) ? [id] : []));
}

try {
  for (const width of WIDTHS) {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1.5, mobile: false });
    await sleep(500);
    const b = await measure();
    const menu = b.moreCenter ? await readMore(b.moreCenter) : [];
    const shown = [...b.inline.filter((id) => id !== "more"), ...menu];

    const expected = ["pages", "export", "settings", ...(presenterOn ? ["present"] : []), ...(collabOn ? ["collab"] : []), "bell"];
    const once = expected.every((id) => shown.filter((x) => x === id).length === 1);
    report.check(`${width}px: every action is shown once, inline or in More actions`, once, `inline=${b.inline} menu=${menu}`);
    report.check(`${width}px: the active tab is fully visible`, b.activeVisible, `strip ${b.stripWidth} px`);
    report.check(`${width}px: its close button is inside the strip`, b.closeVisible);

    const movable = ["collab", "present", "bell"].filter((id) => expected.includes(id));
    const allMoved = movable.every((id) => menu.includes(id));
    report.check(
      `${width}px: the strip keeps ${MIN_TAB_AREA} px, or every movable action is in More actions`,
      b.stripWidth >= MIN_TAB_AREA || allMoved,
      `strip ${b.stripWidth} px`,
    );
    report.check(
      `${width}px: the window controls end inside the window`,
      b.controlsRight !== null && b.controlsRight <= b.innerWidth,
      `right edge ${b.controlsRight}, window ${b.innerWidth}`,
    );
    report.check(`${width}px: the bar still has a drag area`, b.dragPx > 0, `${b.dragPx} px`);

    // The badge belongs where the bell is: on the bell while inline, else on More actions.
    const bellInline = b.inline.includes("bell");
    const badgeOk = bellInline ? b.bellBadge === expectedBadge && b.moreBadge === null : b.moreBadge === expectedBadge;
    report.check(`${width}px: the unread badge is on ${bellInline ? "the bell" : "More actions"}`, badgeOk, `bell=${b.bellBadge} more=${b.moreBadge}`);

    writeFileSync(resolve(OUT, `topbar-${width}.png`), Buffer.from((await page.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  }
} finally {
  await page.send("Emulation.clearDeviceMetricsOverride");
  // Close what this run opened: the newest first, so the indices stay valid.
  for (const index of [...opened].reverse()) {
    await page.eval(`T.tabs.remove(${index}, true)`).catch(() => undefined);
  }
  await page.eval(`T.popups.clearAll()`);
  const warnings = page.console.filter((c) => c.text.includes("[history]"));
  report.check("no history warning", warnings.length === 0, warnings.map((c) => c.text).join(" | "));
  page.close();
}
report.done();
