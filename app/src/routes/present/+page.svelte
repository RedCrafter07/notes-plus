<script lang="ts">
  import { channel, platformWindow } from "#lib/platform/index.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { onMount } from "svelte";
  import { endlessBounds, isEndless, pageRect } from "#lib/editor/pageFormats.ts";
  import { pageDateLabel } from "#lib/editor/pageDate.ts";
  import { hasPatternLayer, hasPdfLayer, isPatternLayer, isPdfLayer } from "#lib/editor/layers.ts";
  import { drawLayer, drawPaperBase, drawPaperPattern, drawPaperPdf, drawTapes } from "#lib/editor/render/draw.ts";
  import { pageTapes } from "#lib/editor/tape.ts";
  import { adaptInk, isDarkPaper } from "#lib/editor/inkColor.ts";
  import { getImage, loadImage } from "#lib/editor/render/images.ts";
  import { loadMath, mathSourcesOfPage } from "#lib/editor/render/math.ts";
  import { mathEpoch } from "#lib/editor/render/mathEpoch.svelte.ts";
  import { prunePaths } from "#lib/editor/render/strokes.ts";
  import { sessionAssets, type Assets } from "#lib/editor/assets.ts";
  import { clearTextBounds, usedAssets } from "#lib/editor/blocks.ts";
  import { clearTextLayouts } from "#lib/editor/text.ts";
  import { pageArea } from "#lib/editor/render/page.ts";
  import { inputToPath, smoothedToPath } from "#lib/editor/svg.ts";
  import { applyPatch } from "#lib/present/delta.ts";
  import {
    PRESENT_EVENT,
    READY_EVENT,
    type LaserStroke,
    type PresentMessage,
    type ViewMode,
  } from "#lib/present/protocol.ts";
  import type { Page, Point } from "#lib/tauri/bindings.ts";
  import { boundsFromRect, type ContentBounds } from "#lib/util/canvasBounds.ts";

  /*
   * The audience view: only the page, drawn with the same renderer as the
   * editor, no UI and no cursor. It keeps no note of its own; everything comes
   * from the editor as messages (see present/protocol.ts). Escape closes it.
   */

  const MARGIN = 32;
  const LASER_WIDTH = 6; // screen pixels

  /** How the page is placed on this canvas: its area, scale and sheet. */
  type Layout = {
    area: ContentBounds;
    k: number;
    sheet: ContentBounds | null;
    paperArea: ContentBounds;
  };

  let canvas = $state<HTMLCanvasElement>();
  let page: Page | undefined;
  let assets: Assets = () => undefined;
  let view = { zoom: 1, panX: 0, panY: 0, width: 1, height: 1 };
  let ink:
    | { strokes: Point[][]; color: string; thickness: number; opacity: number; thinning: number; shape: boolean }
    | undefined;
  let laser: LaserStroke[] = [];
  let mode: ViewMode = "fit";
  let blank = $state(false);
  let pageDates = false;
  let spotlight = false;
  /** Card ids of the revealed tapes (see `tapes` in present/protocol.ts). */
  let revealed = new Set<string>();

  /** Seq of the last page or patch applied (see `PresentMessage`). */
  let lastSeq = 0;
  /** A resend was asked for and no page has come since. */
  let askedResend = false;

  /*
   * The page without ink or laser is drawn once into `backdrop` and reused
   * for each ink or laser frame. `stale` says it must be drawn again;
   * `backdropKey` is the size and scale it was drawn at.
   */
  let backdrop: HTMLCanvasElement | undefined;
  let stale = true;
  let backdropKey = "";
  /** Laser outlines by stroke id, rebuilt when the stroke grows or the width changes. */
  const laserPaths = new Map<string, { len: number; width: number; path: Path2D }>();

  let frame = 0;
  function redraw() {
    if (!frame) frame = requestAnimationFrame(paint);
  }

  /** The content area to show: the page (fit) or what the presenter sees (follow). */
  function shownArea(p: Page): ContentBounds | null {
    if (mode === "follow") {
      const w = view.width / view.zoom;
      const h = view.height / view.zoom;
      return boundsFromRect(-view.panX - w / 2, -view.panY - h / 2, w, h);
    }
    return pageArea(p);
  }

  function layoutFor(p: Page, W: number, H: number): Layout {
    const area = shownArea(p) ?? boundsFromRect(-400, -300, 800, 600);
    const margin = mode === "fit" ? MARGIN : 0;
    const k = Math.min((W - 2 * margin) / area.width, (H - 2 * margin) / area.height);

    const cx = area.min.x + area.width / 2;
    const cy = area.min.y + area.height / 2;
    const visible = boundsFromRect(cx - W / k / 2, cy - H / k / 2, W / k, H / k);
    // Paper only on the sheet (or everywhere on a 2D infinite canvas).
    const sheet = isEndless(p)
      ? boundsFromRect(0, 0, p.width, Math.max(visible.max.y, endlessBounds(p, 24).max.y))
      : pageRect(p);
    return { area, k, sheet, paperArea: sheet ?? visible };
  }

  /** The transform the page is drawn with; backdrop and overlay use the same one. */
  function applyLayout(ctx: CanvasRenderingContext2D, l: Layout, W: number, H: number, dpr: number) {
    ctx.resetTransform();
    ctx.scale(dpr, dpr);
    ctx.translate(W / 2, H / 2);
    ctx.scale(l.k, l.k);
    ctx.translate(-(l.area.min.x + l.area.width / 2), -(l.area.min.y + l.area.height / 2));
  }

  function clipToSheet(ctx: CanvasRenderingContext2D, sheet: ContentBounds | null) {
    if (!sheet) return;
    ctx.beginPath();
    ctx.rect(sheet.min.x, sheet.min.y, sheet.width, sheet.height);
    ctx.clip();
  }

  /** Background, paper and committed layers, at the size of the canvas. */
  function drawBackdrop(c: HTMLCanvasElement, p: Page, W: number, H: number, dpr: number): HTMLCanvasElement {
    const b = (backdrop ??= document.createElement("canvas"));
    if (b.width !== c.width) b.width = c.width;
    if (b.height !== c.height) b.height = c.height;
    // A CPU canvas, like the editor's ink cache: filling a dense page on a GPU
    // canvas lost the context on Intel graphics, and every restart of the GPU
    // process flashes both windows.
    const ctx = b.getContext("2d", { willReadFrequently: true });
    if (!ctx) return b;

    // The context keeps the last draw's transform while the size stays.
    ctx.resetTransform();
    ctx.fillStyle = getComputedStyle(c).getPropertyValue("--base-3") || "#11111b";
    ctx.fillRect(0, 0, b.width, b.height);

    const l = layoutFor(p, W, H);
    applyLayout(ctx, l, W, H, dpr);
    const dateLabel = pageDates ? pageDateLabel(p) : undefined;
    drawPaperBase(ctx, p, l.paperArea, dateLabel);
    if (!hasPdfLayer(p.layers)) drawPaperPdf(ctx, p, assets);
    if (!hasPatternLayer(p.layers)) drawPaperPattern(ctx, p, l.paperArea, l.k);

    ctx.save();
    clipToSheet(ctx, l.sheet);
    const paper = p.background_color;
    const adapt = (color: string) => adaptInk(color, paper);
    const darkPaper = isDarkPaper(paper);
    for (const layer of p.layers) {
      if (!layer.visible) continue;
      if (isPdfLayer(layer)) drawPaperPdf(ctx, p, assets);
      else if (isPatternLayer(layer)) drawPaperPattern(ctx, p, l.paperArea, l.k);
      else drawLayer(ctx, layer.blocks, assets, adapt, darkPaper);
    }
    // Tape lies above all the ink of the page, covered or open as the editor shows it.
    drawTapes(ctx, pageTapes(p), (t) => (revealed.has(t.card_id) ? "revealed" : "cover"));
    ctx.restore();
    return b;
  }

  function laserPath(s: LaserStroke, width: number): Path2D {
    const cached = laserPaths.get(s.id);
    if (cached && cached.len === s.points.length && cached.width === width) return cached.path;
    const path = new Path2D(inputToPath(s.points, width, false));
    laserPaths.set(s.id, { len: s.points.length, width, path });
    return path;
  }

  /** Live ink and laser, over the backdrop, with the page's transform and sheet clip. */
  function drawOverlay(ctx: CanvasRenderingContext2D, p: Page, l: Layout, W: number, H: number, dpr: number, c: HTMLCanvasElement) {
    const red = getComputedStyle(c).getPropertyValue("--destructive") || "#f38ba8";
    ctx.save();
    applyLayout(ctx, l, W, H, dpr);
    clipToSheet(ctx, l.sheet);

    // Not blended while drawn, as in the editor: committed, it blends only
    // within its layer.
    if (ink) {
      const adapt = (color: string) => adaptInk(color, p.background_color);
      ctx.globalAlpha = ink.opacity;
      ctx.fillStyle = adapt(ink.color);
      for (const points of ink.strokes)
        if (points.length)
          ctx.fill(
            new Path2D(
              ink.shape
                ? smoothedToPath(points, ink.thickness)
                : inputToPath(points, ink.thickness, true, ink.thinning),
            ),
          );
      ctx.globalAlpha = 1;
    }

    // Page-only laser trails (clipped to the sheet when fixed/endless).
    const width = LASER_WIDTH / l.k;
    for (const s of laser) {
      ctx.globalAlpha = s.opacity;
      ctx.shadowColor = red;
      ctx.shadowBlur = 12;
      ctx.fillStyle = red;
      ctx.fill(laserPath(s, width));
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  function paint() {
    frame = 0;
    const c = canvas;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;

    const dpr = window.devicePixelRatio;
    const W = c.clientWidth;
    const H = c.clientHeight;
    if (c.width !== Math.round(W * dpr)) c.width = Math.round(W * dpr);
    if (c.height !== Math.round(H * dpr)) c.height = Math.round(H * dpr);

    const key = `${W}x${H}@${dpr}`;
    if (key !== backdropKey) stale = true;

    ctx.resetTransform();
    ctx.fillStyle = getComputedStyle(c).getPropertyValue("--base-3") || "#11111b";
    ctx.fillRect(0, 0, c.width, c.height);
    const p = page;
    if (blank || !p) {
      ctx.fillStyle = "#000000";
      if (blank) ctx.fillRect(0, 0, c.width, c.height);
      return;
    }

    if (stale) {
      backdrop = drawBackdrop(c, p, W, H, dpr);
      backdropKey = key;
      stale = false;
    }
    ctx.resetTransform();
    if (backdrop) ctx.drawImage(backdrop, 0, 0);

    const l = layoutFor(p, W, H);
    drawOverlay(ctx, p, l, W, H, dpr, c);

    // Spotlight: dim the audience view except a soft circle around the laser tip.
    if (spotlight && laser.length > 0) {
      const latest = laser[laser.length - 1];
      const tip = latest.points[latest.points.length - 1];
      if (tip) {
        const sx = ((tip.x - (l.area.min.x + l.area.width / 2)) * l.k + W / 2) * dpr;
        const sy = ((tip.y - (l.area.min.y + l.area.height / 2)) * l.k + H / 2) * dpr;
        const r = 140 * dpr;
        ctx.save();
        ctx.resetTransform();
        const grad = ctx.createRadialGradient(sx, sy, r * 0.65, sx, sy, r);
        grad.addColorStop(0, "rgba(0, 0, 0, 0)");
        grad.addColorStop(1, "rgba(0, 0, 0, 0.65)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.restore();
      }
    }
  }

  function blockIds(p: Page): Set<string> {
    const ids = new Set<string>();
    for (const layer of p.layers) for (const b of layer.blocks) ids.add(b.id);
    return ids;
  }

  // A formula that finished typesetting repaints the backdrop: this window has no
  // editor scheduler to do it. The first run only draws what is already there.
  $effect(() => {
    mathEpoch();
    stale = true;
    redraw();
  });

  /** Makes `p` the page on screen, with its images loaded from `session`. */
  function show(p: Page, session: string) {
    assets = sessionAssets(session);
    stale = true;
    // The audience typesets its own formulas; they repaint through `mathEpoch` above.
    void loadMath(mathSourcesOfPage(p));
    // The editor's scheduler doesn't run here, so repaint once the images
    // not yet decoded are. Ready ones need no wait, so a patch does not
    // draw the page twice. allSettled: one broken image must not block the rest.
    const pending = [...usedAssets([p])].filter((id) => !getImage(assets(id)));
    if (pending.length)
      Promise.allSettled(pending.map((id) => loadImage(assets(id)))).then(() => {
        stale = true;
        redraw();
      });
  }

  /** Asks the editor to send the page again; once, until a page arrives. */
  function askResend() {
    if (askedResend) return;
    askedResend = true;
    channel.emit(READY_EVENT).catch(() => (askedResend = false));
  }

  function receive(msg: PresentMessage) {
    switch (msg.kind) {
      case "page": {
        if (page?.id !== msg.page.id) {
          laser = [];
          prunePaths(blockIds(msg.page));
        }
        lastSeq = msg.seq;
        askedResend = false;
        page = msg.page;
        show(msg.page, msg.assets);
        break;
      }
      case "patch": {
        if (msg.seq <= lastSeq) return;
        const next = page && applyPatch(page, msg.patch);
        if (!next) {
          askResend();
          return;
        }
        lastSeq = msg.seq;
        page = next;
        show(next, msg.assets);
        break;
      }
      case "view":
        view = msg;
        // Fit shows the whole page, so a moved view changes nothing on screen.
        if (mode !== "follow") return;
        stale = true;
        break;
      case "ink":
        ink = msg;
        break;
      case "tapes":
        revealed = new Set(msg.revealed);
        stale = true;
        break;
      case "laser": {
        laser = msg.strokes;
        const live = new Set(laser.map((s) => s.id));
        for (const id of laserPaths.keys()) if (!live.has(id)) laserPaths.delete(id);
        break;
      }
      case "state":
        mode = msg.mode;
        blank = msg.blank;
        pageDates = msg.pageDates;
        spotlight = msg.spotlight;
        stale = true;
        break;
    }
    redraw();
  }

  onMount(() => {
    let unlisten: (() => void) | undefined;
    (async () => {
      unlisten = await channel.listen<PresentMessage>(PRESENT_EVENT, (payload) => receive(payload));
      // Ask whichever editor window is presenting for everything now that we can hear it.
      await channel.emit(READY_EVENT);
    })();

    const resize = new ResizeObserver(redraw);
    if (canvas) resize.observe(canvas);

    // A change of display scale (dpr) moves no size, so it is watched with a
    // media query for the current scale, which must be queried again after each change.
    let scale: MediaQueryList | undefined;
    const onScale = () => {
      watchScale();
      redraw();
    };
    const watchScale = () => {
      scale?.removeEventListener("change", onScale);
      scale = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      scale.addEventListener("change", onScale);
    };
    watchScale();

    // Text is measured again once its font has loaded (the editor does this in AppShell).
    const fonts = () => {
      clearTextLayouts();
      clearTextBounds();
      stale = true;
      redraw();
    };
    document.fonts?.addEventListener("loadingdone", fonts);

    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") platformWindow.close();
    };
    window.addEventListener("keydown", key);

    return () => {
      unlisten?.();
      resize.disconnect();
      scale?.removeEventListener("change", onScale);
      document.fonts?.removeEventListener("loadingdone", fonts);
      window.removeEventListener("keydown", key);
    };
  });
</script>

<svelte:head><title>RedNotes Plus — {t("common.present.title")}</title></svelte:head>

<div class={["fixed inset-0 cursor-none", blank ? "bg-black" : "bg-base-3"]}>
  <canvas bind:this={canvas} class="w-full h-full block"></canvas>
</div>
