<script lang="ts">
  import { untrack } from "svelte";
  import {
    IconArrowAutofitRight,
    IconChevronLeft,
    IconChevronRight,
    IconCornerDownLeft,
    IconX,
  } from "@tabler/icons-svelte";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import type { Point } from "#lib/tauri/bindings.ts";
  import { boundsFromRect } from "#lib/util/canvasBounds.ts";
  import { sessionAssets } from "./assets";
  import { penInfo, pressureOf } from "./stylus";
  import { adaptInk, displayPaper, isDarkPaper } from "./inkColor";
  import { hasPatternLayer, hasPdfLayer, isPatternLayer, isPdfLayer } from "./layers";
  import { plainBlocks, plainPage } from "./plain.svelte";
  import { drawLayer, drawPaperBase, drawPaperPattern, drawPaperPdf, drawTapes } from "./render/draw";
  import { pageTapes } from "./tape";
  import { tapeView } from "#lib/study/tapeView.svelte.ts";
  import { inputToPath, smoothedToPath } from "./svg";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { zoomBoxManager } from "./state/zoomBoxManager.svelte";
  import { toolDef, type Tool } from "./tools/registry";
  import { ADVANCE_ZONE, advanceThreshold } from "./zoomBox";
  import { t } from "#lib/i18n/index.svelte.ts";

  let { part }: { part: "target" | "strip" } = $props();

  const open = $derived(zoomBoxManager.open);
  const box = $derived(zoomBoxManager.box);

  // Keep the zoom box valid on page switch or resize (strip instance only).
  $effect(() => {
    if (part !== "strip") return;
    void contentManager.page.id;
    void contentManager.page.width;
    void contentManager.page.height;
    untrack(() => zoomBoxManager.syncPage());
  });

  // --- Target rectangle dragging (on the main canvas SVG) ---
  let drag: { id: number; dx: number; dy: number } | null = null;

  function toPage(e: PointerEvent): { x: number; y: number } {
    const svg = (e.currentTarget as SVGGraphicsElement).ownerSVGElement;
    const r = svg?.getBoundingClientRect();
    return canvasManager.translateToRelative(
      e.clientX - (r?.left ?? 0),
      e.clientY - (r?.top ?? 0),
    );
  }

  function targetDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = toPage(e);
    drag = { id: e.pointerId, dx: p.x - box.x, dy: p.y - box.y };
  }

  function targetMove(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    e.stopPropagation();
    const p = toPage(e);
    zoomBoxManager.moveTo(p.x - drag.dx, p.y - drag.dy);
  }

  function targetUp(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    e.stopPropagation();
    drag = null;
  }

  // --- Magnified writing strip (docked at the bottom) ---
  let canvas = $state<HTMLCanvasElement>();
  let stripW = $state(0);
  let stripH = $state(0);

  /** Content units -> strip CSS pixels, uniformly fitted with box height/width. */
  const scale = $derived(
    stripW > 0 && stripH > 0 ? Math.min(stripW / box.width, stripH / box.height) : 1,
  );
  const viewW = $derived(scale > 0 ? stripW / scale : box.width);
  const viewH = $derived(scale > 0 ? stripH / scale : box.height);
  const viewX = $derived(box.x + (box.width - viewW) / 2);
  const viewY = $derived(box.y + (box.height - viewH) / 2);
  /** Where the auto-advance zone starts in the strip, as a percentage of its width. */
  const advanceLeft = $derived(
    Math.max(0, Math.min(100, ((advanceThreshold(box) - viewX) / viewW) * 100)),
  );

  const preview = $derived(
    canvasManager.shapes
      ? canvasManager.liveStrokes().map((s) => smoothedToPath(s, canvasManager.thickness))
      : [
          inputToPath(
            canvasManager.points,
            canvasManager.thickness,
            canvasManager.drawing,
            canvasManager.thinning,
          ),
        ],
  );

  // Repaint the magnified canvas whenever the page, layers, box or theme change.
  $effect(() => {
    if (part !== "strip" || !open || !canvas || stripW <= 0 || stripH <= 0) return;
    const page = contentManager.page;
    const darkUi = settingsStore.store.dark_pages;
    const dpr = canvasManager.dpr;
    // Touch layer visibility & block arrays so Svelte tracks every edit.
    const layers = page.layers.map((l) => ({
      layer: l,
      visible: l.visible,
      blocks: l.blocks,
    }));
    const currentBox = { x: viewX, y: viewY, w: viewW, h: viewH };
    const s = scale;
    const tab = tabManager.tab;
    if (!tab) return;

    const w = Math.max(1, Math.round(stripW * dpr));
    const h = Math.max(1, Math.round(stripH * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const assets = sessionAssets(tab.assets);
    const paper = displayPaper(page.background_color, page.pattern_color, darkUi);
    const dark = isDarkPaper(paper.background);
    const ink = (c: string) => adaptInk(c, paper.background);
    const area = boundsFromRect(currentBox.x, currentBox.y, currentBox.w, currentBox.h);
    const displayPage = { ...page, background_color: paper.background, pattern_color: paper.pattern };
    const invertPdf = paper.inverted;

    ctx.resetTransform();
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(s * dpr, 0, 0, s * dpr, -currentBox.x * s * dpr, -currentBox.y * s * dpr);

    drawPaperBase(ctx, displayPage, area);
    if (!hasPdfLayer(page.layers)) drawPaperPdf(ctx, displayPage, assets, invertPdf);
    if (!hasPatternLayer(page.layers)) drawPaperPattern(ctx, displayPage, area, s);

    for (const { layer, visible, blocks } of layers) {
      if (!visible) continue;
      if (isPdfLayer(layer)) drawPaperPdf(ctx, displayPage, assets, invertPdf);
      else if (isPatternLayer(layer)) drawPaperPattern(ctx, displayPage, area, s);
      else drawLayer(ctx, plainBlocks(blocks), assets, ink, dark);
    }
    // Tape covers the strip as it covers the page (see TapeOverlay).
    drawTapes(ctx, pageTapes(plainPage(page)), (t) =>
      tapeView.isRevealed(tab, t.card_id) ? "revealed" : "cover",
    );
  });

  // --- Pointer drawing inside the strip ---
  let activePointer: number | null = null;
  let strokePoints: Point[] = [];
  let advanceTimer = 0;
  /** The tool of the stroke being drawn, fixed at pen-down. */
  let stripTool: Tool | undefined;

  function stripPoint(e: PointerEvent): Point {
    const rect = canvas!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    return {
      x: viewX + sx / scale,
      y: viewY + sy / scale,
      pressure: penInfo(e).pen ? pressureOf(e) : 0.5,
    };
  }

  function stripDown(e: PointerEvent) {
    if (!canvas) return;
    if (e.button !== 0) return;
    // Allow pen, mouse, or touch when touch_draw is enabled.
    if (e.pointerType === "touch" && !settingsStore.store.touch_draw) return;
    // The strip only writes: other tools (eraser, lasso, text, shapes) would
    // otherwise leave an ink stroke in their colour and size.
    const tool = canvasManager.effectiveTool;
    if (tool !== "pen" && tool !== "highlighter") return;
    e.preventDefault();
    clearTimeout(advanceTimer);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    activePointer = e.pointerId;
    strokePoints = [];
    const p = stripPoint(e);
    strokePoints.push(p);
    stripTool = tool;
    // One undo step per stroke, as canvasController does for the page.
    tabManager.tab?.history.begin(toolDef(tool).action);
    canvasManager.drawing = true;
    canvasManager.addPoint(p);
  }

  function stripMove(e: PointerEvent) {
    if (activePointer !== e.pointerId || !canvasManager.drawing) return;
    e.preventDefault();
    const events = e.getCoalescedEvents?.();
    const list = events?.length ? events : [e];
    for (const ev of list) {
      const p = stripPoint(ev);
      strokePoints.push(p);
      canvasManager.addPoint(p);
    }
  }

  function stripUp(e: PointerEvent) {
    if (activePointer !== e.pointerId) return;
    e.preventDefault();
    activePointer = null;
    canvasManager.drawing = false;
    canvasManager.finishStroke();
    if (stripTool) tabManager.tab?.history.commit();
    stripTool = undefined;
    const finished = strokePoints;
    strokePoints = [];
    // Brief pause before auto-advancing so dotting an 'i' or crossing a 't' stays in place.
    advanceTimer = window.setTimeout(() => {
      zoomBoxManager.maybeAdvance(finished);
    }, 450);
  }

  function stripCancel(e: PointerEvent) {
    if (activePointer !== e.pointerId) return;
    activePointer = null;
    strokePoints = [];
    canvasManager.drawing = false;
    canvasManager.cancelStroke();
    if (stripTool) tabManager.tab?.history.abort();
    stripTool = undefined;
  }

  const btn =
    "h-9 px-2.5 flex items-center gap-1.5 rounded-lg text-sm font-semibold text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all";
</script>

{#if part === "target" && open}
  <!-- Draggable target frame on the main page (`data-ui` keeps canvasController from drawing/panning). -->
  <g
    data-ui="true"
    class="cursor-move touch-none"
    style="pointer-events: all;"
    role="button"
    tabindex="-1"
    aria-label={t("editor.zoom-box.target")}
    onpointerdown={targetDown}
    onpointermove={targetMove}
    onpointerup={targetUp}
    onpointercancel={targetUp}
  >
    <rect
      x={box.x}
      y={box.y}
      width={box.width}
      height={box.height}
      fill="var(--primary)"
      fill-opacity="0.08"
      stroke="var(--primary)"
      stroke-width={2 / contentManager.zoom}
      stroke-dasharray="{8 / contentManager.zoom} {5 / contentManager.zoom}"
      rx={4 / contentManager.zoom}
      style="pointer-events: all;"
    />
    {#if zoomBoxManager.autoAdvance}
      <rect
        x={advanceThreshold(box)}
        y={box.y}
        width={box.width * ADVANCE_ZONE}
        height={box.height}
        fill="var(--info)"
        fill-opacity="0.1"
        pointer-events="none"
      />
    {/if}
  </g>
{:else if part === "strip" && open}
  <div
    data-ui="true"
    class="fixed bottom-0 left-0 right-0 z-30 flex flex-col bg-base-1/95 backdrop-blur-md border-t-2 border-primary/40 shadow-2xl select-none"
    style="height: clamp(210px, 32vh, 340px);"
    role="region"
    aria-label={t("editor.zoom-box.title")}
  >
    <div class="flex flex-row items-center justify-between gap-2 px-3 py-1.5 border-b border-content-1/10 bg-base-2/80">
      <div class="flex flex-row items-center gap-1">
        <button class={btn} onclick={() => zoomBoxManager.stepLeft()} aria-label={t("editor.zoom-box.left")} title={t("editor.zoom-box.left")}>
          <IconChevronLeft size={18} />
        </button>
        <button class={btn} onclick={() => zoomBoxManager.stepRight()} aria-label={t("editor.zoom-box.right")} title={t("editor.zoom-box.right")}>
          <IconChevronRight size={18} />
        </button>
        <button class={btn} onclick={() => zoomBoxManager.newline()} aria-label={t("editor.zoom-box.next-line")} title={t("editor.zoom-box.next-line")}>
          <IconCornerDownLeft size={18} /> {t("editor.zoom-box.next-line")}
        </button>
      </div>
      <div class="flex flex-row items-center gap-1">
        <button
          class={[btn, zoomBoxManager.autoAdvance && "bg-primary/15 text-primary"]}
          onclick={() => (zoomBoxManager.autoAdvance = !zoomBoxManager.autoAdvance)}
          aria-pressed={zoomBoxManager.autoAdvance}
          title={t("editor.zoom-box.auto-advance.title")}
        >
          <IconArrowAutofitRight size={18} /> {t("editor.zoom-box.auto-advance")}
        </button>
        <button
          class={btn}
          onclick={() => zoomBoxManager.close()}
          aria-label={t("editor.zoom-box.close")}
          title={t("editor.zoom-box.close")}
        >
          <IconX size={18} />
        </button>
      </div>
    </div>

    <div
      class="relative flex-1 min-h-0 overflow-hidden touch-none cursor-crosshair"
      role="application"
      aria-label={t("editor.zoom-box.canvas")}
      bind:clientWidth={stripW}
      bind:clientHeight={stripH}
      onpointerdown={stripDown}
      onpointermove={stripMove}
      onpointerup={stripUp}
      onpointercancel={stripCancel}
    >
      <canvas
        bind:this={canvas}
        class="w-full h-full block pointer-events-none"
      ></canvas>

      {#if zoomBoxManager.autoAdvance}
        <div
          class="absolute top-0 bottom-0 right-0 pointer-events-none bg-info/10 border-l border-dashed border-info/40"
          style="left: {advanceLeft}%;"
        ></div>
      {/if}

      <svg
        class="absolute inset-0 w-full h-full pointer-events-none"
        viewBox="{viewX} {viewY} {viewW} {viewH}"
        preserveAspectRatio="none"
      >
        <g
          fill={canvasManager.inkShown(canvasManager.inkColor)}
          fill-opacity={canvasManager.opacity}
        >
          {#each preview as d, i (i)}
            <path {d} />
          {/each}
        </g>
      </svg>
    </div>
  </div>
{/if}
