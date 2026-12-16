<script lang="ts">
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import {
    IconAngle,
    IconArrowsDiagonal,
    IconBaseline,
    IconBandage,
    IconCopy,
    IconClipboard,
    IconColorPicker,
    IconCrop,
    IconPlus,
    IconScissors,
    IconFileArrowRight,
    IconArrowLeft,
    IconArrowRight,
    IconFilePlus,
    IconFlipHorizontal,
    IconExternalLink,
    IconFlipVertical,
    IconLineHeight,
    IconLink,
    IconLinkOff,
    IconLock,
    IconRotate2,
    IconStack2,
    IconStackBack,
    IconStackBackward,
    IconStackForward,
    IconStackFront,
    IconTrash,
  } from "@tabler/icons-svelte";
  import type { Arrange } from "./arrange";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import Slider from "#lib/components/Slider.svelte";
  import { formatSize } from "#lib/util/format.ts";
  import { toolDef } from "./tools/registry";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { lassoManager } from "./state/lassoManager.svelte";
  import { fade } from "svelte/transition";
  import ColorPicker from "#lib/components/ColorPicker.svelte";
  import { onDestroy, untrack } from "svelte";
  import { blockClipboard } from "#lib/state/blockClipboard.svelte.ts";
  import { collabManager } from "#lib/collab/collabManager.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { TAPE_COLORS } from "./tape";
  import FillPicker from "./FillPicker.svelte";
  import { IconBucketDroplet, IconCode, IconMathFunction, IconPhoto } from "@tabler/icons-svelte";
  import { copySelectionImage } from "./export/export";
  import { cropDialog } from "./state/cropDialog.svelte";
  import { mathEditor } from "./state/mathEditor.svelte";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { LINK_PAGE_PICKER } from "#lib/components/LinkPicker.svelte";
  import { followLink } from "#lib/util/notes.svelte.ts";
  import { linkMenuOffer } from "./links";
  import { LEVEL_MIN_TURN } from "./straighten/level";
  import type { Strengths } from "./straighten/session";
  import { besideBox, overlaps } from "./popoverPlace";
  import { t } from "#lib/i18n/index.svelte.ts";


  let height = $state(0);
  let width = $state(0);

  /** Distance kept from the edges of the view. */
  const GAP = 8;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  /** The selection's box on screen. */
  const box = $derived.by(() => {
    const b = lassoManager.boundingBox;
    if (!b) return { x: 0, y: 0, w: 0, h: 0 };
    const p = canvasManager.translateToAbsolute({ x: b.x, y: b.y });
    return { x: p.x, y: p.y, w: b.width * contentManager.zoom, h: b.height * contentManager.zoom };
  });
  /** How far down the menu and its popovers may reach: not over the zoom
   *  and page controls. */
  const floor = $derived(canvasManager.height - canvasManager.bottomInset);

  /*
   * The menu sits above the selection, centred on it; where that leaves the
   * view, below it; where neither fits (a selection taller than the view,
   * or one scrolled half out of it), over the selection at the nearest edge
   * of the view. Whatever the case it stays inside the view (a selection
   * scrolled out of sight keeps its menu at the edge it went past), and it
   * wraps into rows when the view is narrower than the menu.
   */
  /** The menu keeps clear of the handles outside the frame: the rotate
   *  handle below, and on a narrow frame the top edge handle above. */
  const handleRoom = $derived(lassoManager.rotateOffsetPx + 12);
  const topRoom = $derived(lassoManager.topHandleRoomPx);
  const position = $derived.by((): "top" | "bottom" | "over" => {
    if (box.y - topRoom - height >= GAP) return "top";
    if (box.y + box.h + handleRoom + height <= floor) return "bottom";
    return "over";
  });
  const topOffset = $derived(
    clamp(
      position === "top"
        ? box.y - topRoom - height
        : position === "bottom"
          ? box.y + box.h + handleRoom
          : box.y - height,
      GAP,
      Math.max(GAP, floor - height),
    ),
  );
  const leftOffset = $derived(
    clamp(box.x + (box.w - width) / 2, GAP, Math.max(GAP, canvasManager.width - width - GAP)),
  );

  /*
   * Colour: the same swatches as the toolbar (the highlighter's when only
   * highlighter ink is selected), and a custom picker under them. A swatch
   * is one undo step; so is one drag in the custom picker, which recolours
   * live.
   */
  const color = $derived(lassoManager.selectionColor);
  const paletteKey = $derived.by(() => {
    const blocks = Object.values(lassoManager.selection ?? {}).flatMap((e) => e.map(({ block }) => block));
    const highlighter = blocks.length > 0 && blocks.every((b) => b.type === "Stroke" && b.opacity < 1);
    return highlighter ? "highlighter_colors" : "colors";
  });
  const palette = $derived(settingsStore.store[paletteKey] ?? []);
  let colorOpen = $state(false);
  let customOpen = $state(false);
  let custom = $state("#000000");

  function openColor() {
    colorOpen = !colorOpen;
    widthOpen = arrangeOpen = moveOpen = fillOpen = straightenOpen = false;
  }

  // Fill of the closed shapes in the selection (fills.ts).
  let fillOpen = $state(false);
  function openFill() {
    fillOpen = !fillOpen;
    widthOpen = arrangeOpen = moveOpen = colorOpen = straightenOpen = false;
  }
  $effect(() => {
    if (!fillOpen) untrack(() => lassoManager.endRecolor());
  });
  function openCustom() {
    customOpen = !customOpen;
    if (customOpen) custom = color ?? "#000000";
  }
  function pickCustom(c: string) {
    custom = c;
    lassoManager.previewColor(c);
  }
  function saveCustom() {
    if (!palette.includes(custom)) updateSettings({ [paletteKey]: [...palette, custom] });
  }
  // Closing the popover ends a custom pick that is still open.
  $effect(() => {
    if (colorOpen) return;
    customOpen = false;
    untrack(() => lassoManager.endRecolor());
  });

  /*
   * Width of the selected ink. If every stroke has the same width, the
   * slider shows that width (half steps, like the pen); with mixed widths it
   * scales them all by a percentage, keeping their proportions. Either way
   * it works relative to the widths when the drag began, and one drag is
   * one undo step (`scaleWidth` / `endWidthChange`).
   */
  const PEN = toolDef("pen").size!;
  let widthOpen = $state(false);
  const widths = $derived(lassoManager.strokeWidths);
  const hasInk = $derived(widths.length > 0);
  /** The width all selected strokes share, or null if they differ. Always
   *  read from the strokes, so it is right after an undo, too. */
  const commonWidth = $derived(widths.every((w) => w === widths[0]) ? widths[0] : null);

  // During a drag the slider shows the dragged value, and scaling is
  // relative to the widths when the drag began; between drags it shows the
  // strokes' current width (or 100 % for mixed widths).
  let dragBase: number | null = null;
  let dragValue = $state<number>();
  const sliderValue = $derived(dragValue ?? commonWidth ?? 100);

  function openWidth() {
    widthOpen = !widthOpen;
    arrangeOpen = moveOpen = colorOpen = fillOpen = straightenOpen = false;
  }

  // Drawing order within the layer (see arrange.ts).
  let arrangeOpen = $state(false);
  /** A view-only guest of a live session cannot change the note, so no new tape either. */
  const viewOnly = $derived(collabManager.isViewOnlyTab(tabManager.tab));

  /** The one formula selected, if the selection is exactly one formula. */
  const formula = $derived.by(() => {
    const all = Object.entries(lassoManager.selection ?? {}).flatMap(([layerId, es]) =>
      es.map(({ block }) => ({ layerId, block })),
    );
    const only = all.length === 1 ? all[0] : undefined;
    return only?.block.type === "Math" ? { layerId: only.layerId, block: only.block } : undefined;
  });

  /** Clearing the selection is the tool switch's job: leaving the lasso resets it, and `formula` with it. */
  function editFormula() {
    const target = formula;
    if (!target) return;
    canvasManager.tool = "math";
    mathEditor.edit(target.layerId, target.block);
  }

  // A function, not a constant: the labels are read at render, so they follow the language.
  function arrangeItems(): { how: Arrange; label: string; icon: typeof IconStackFront }[] {
    return [
      { how: "front", label: t("editor.lasso.arrange.front"), icon: IconStackFront },
      { how: "forward", label: t("editor.lasso.arrange.forward"), icon: IconStackForward },
      { how: "backward", label: t("editor.lasso.arrange.backward"), icon: IconStackBackward },
      { how: "back", label: t("editor.lasso.arrange.back"), icon: IconStackBack },
    ];
  }
  function openArrange() {
    arrangeOpen = !arrangeOpen;
    widthOpen = moveOpen = colorOpen = fillOpen = straightenOpen = false;
  }

  // Links from the selection (links.ts): "Link…" opens the page picker
  // (LinkPicker), which links the selection when a page or notebook is picked.
  const link = $derived(lassoManager.selectionLink);
  const linkOffer = $derived(linkMenuOffer({ canLink: lassoManager.canLink, link, viewOnly }));
  function openLinkPicker() {
    overlayManager.push(LINK_PAGE_PICKER);
  }

  // Moving the selection to another page (see movePage.ts).
  let moveOpen = $state(false);
  const pageCount = $derived(contentManager.pages.length);
  const here = $derived(contentManager.currentPage);
  function openMove() {
    moveOpen = !moveOpen;
    widthOpen = arrangeOpen = colorOpen = fillOpen = straightenOpen = false;
  }
  function moveTo(to: number | "new") {
    moveOpen = false;
    lassoManager.moveSelectionToPage(to);
  }

  /*
   * Straighten: Level turns the whole selection on to the nearest page axis
   * in one tap (one undo step, `lassoManager.levelSelection`). Offered for
   * ink, which may be tilted, and for blocks that have a rotation. The
   * sliders preview on the selection canvas while held and write one undo
   * step on release (`lassoManager.commitStraighten`); Escape drops the
   * preview.
   */
  let straightenOpen = $state(false);
  const canStraighten = $derived(
    !viewOnly &&
      (hasInk ||
        Object.values(lassoManager.selection ?? {}).some((e) =>
          e.some(({ block }) => block.type !== "Stroke" && !!block.rotation),
        )),
  );
  /** Measured only while the popover is open (`levelTurn` is derived). */
  const level = $derived(straightenOpen ? lassoManager.levelTurn : null);
  const levelDegrees = $derived(level ? Math.abs((level.turn * 180) / Math.PI) : 0);
  const levelReady = $derived(!!level && Math.abs(level.turn) >= LEVEL_MIN_TURN);
  function openStraighten() {
    straightenOpen = !straightenOpen;
    widthOpen = arrangeOpen = moveOpen = colorOpen = fillOpen = false;
    if (straightenOpen) lassoManager.openStraighten();
  }
  // The session lives while the popover is open, and starts again on a
  // selection it does not know (a move, Level, an edit from elsewhere).
  $effect(() => {
    if (!straightenOpen) {
      untrack(() => lassoManager.closeStraighten());
      return;
    }
    void lassoManager.selectedIds;
    untrack(() => lassoManager.syncStraighten());
  });
  // Not an effect cleanup: that would run on every selection change too.
  onDestroy(() => lassoManager.closeStraighten());
  const writing = $derived(lassoManager.straighten?.plan.writing);
  /** Part 2 has wobbly strokes to smooth; the row is shown only then. */
  const smoothable = $derived((lassoManager.straighten?.plan.smooth.size ?? 0) > 0);
  /** The slider positions: the held one's preview, else what the note holds. */
  const straightenValues = $derived(lassoManager.straightenDrag ?? lassoManager.straightenShown);
  /** The writing slider is held: the rest of the popover steps aside if it covers the ink. */
  let straightenHeld = $state<"writing" | "smooth" | null>(null);
  const hasFrames = $derived(
    Object.values(lassoManager.selection ?? {}).some((e) => e.some(({ block }) => block.type !== "Stroke")),
  );
  /** The strengths with the writing slider at `v` % (a whole number): words move as the toggle says. */
  const withWriting = (v: number): Strengths => ({
    ...lassoManager.straightenShown,
    writing: Math.round(v) / 100,
    snap: lassoManager.straightenSnap,
  });
  function dragWriting(v: number) {
    straightenHeld = "writing";
    lassoManager.previewStraighten(withWriting(v));
  }
  function commitWriting(v: number) {
    straightenHeld = null;
    lassoManager.commitStraighten(withWriting(v), t("editor.lasso.writing"));
  }
  /** The strengths with the smoothing slider at `v` %: the note's other settings stay. */
  const withSmooth = (v: number): Strengths => ({ ...lassoManager.straightenShown, smooth: Math.round(v) / 100 });
  function dragSmooth(v: number) {
    straightenHeld = "smooth";
    lassoManager.previewStraighten(withSmooth(v));
  }
  function commitSmooth(v: number) {
    straightenHeld = null;
    lassoManager.commitStraighten(withSmooth(v), t("editor.lasso.smooth"));
  }
  function cancelStraighten() {
    straightenHeld = null;
    lassoManager.cancelStraightenPreview();
  }
  /** A tap re-applies the writing slider with words moved, or not, as one undo step. */
  function toggleSnap() {
    lassoManager.straightenSnap = !lassoManager.straightenSnap;
    const shown = lassoManager.straightenShown;
    if (shown.writing > 0) lassoManager.commitStraighten({ ...shown, snap: lassoManager.straightenSnap }, t("editor.lasso.writing"));
  }

  function changeWidth(v: number) {
    if (dragValue === undefined) dragBase = commonWidth;
    dragValue = v;
    lassoManager.scaleWidth(dragBase !== null ? v / dragBase : v / 100);
  }

  function endWidth() {
    lassoManager.endWidthChange();
    dragValue = undefined;
  }

  // The popover never covers the ink it changes, nor sits under the main
  // toolbar: with the menu above the selection it goes below the selection,
  // with the menu below it, below the menu.
  const below = $derived(position === "top" ? height + box.h + GAP : height + GAP);
  // Where that runs past the page controls at the bottom, it opens above
  // the menu instead, and failing that it is kept on screen (scrolling if
  // the view is too short for it). Sideways it is centred under the menu
  // and kept inside the view.
  /** Size of the open popover (only one is open at a time). */
  let popoverHeight = $state(0);
  let popoverWidth = $state(0);
  const maxPopover = $derived(Math.max(120, floor - 2 * GAP));
  const popoverTop = $derived.by(() => {
    if (topOffset + below + popoverHeight <= floor) return below;
    const above = -popoverHeight - GAP;
    if (topOffset + above >= GAP) return above;
    return Math.max(GAP - topOffset, floor - popoverHeight - topOffset);
  });
  const popoverLeft = $derived(
    clamp(
      (width - popoverWidth) / 2,
      GAP - leftOffset,
      Math.max(GAP - leftOffset, canvasManager.width - GAP - popoverWidth - leftOffset),
    ),
  );

  /*
   * The Straighten popover previews on the selection, so it must not hide
   * it. Where the shared spot would cover the selection it goes beside it;
   * where neither side has room, everything but the held slider fades
   * while it is held (as does a menu bar that sits over the selection).
   */
  const STRAIGHTEN_CLEAR = 24;
  const straightenSpot = $derived.by(() => {
    const shared = { x: leftOffset + popoverLeft, y: topOffset + popoverTop, w: popoverWidth, h: popoverHeight };
    if (!straightenOpen || !overlaps(shared, box)) return null;
    const bar = { x: leftOffset, y: topOffset, w: width, h: height };
    const view = { width: canvasManager.width, floor };
    const size = { w: popoverWidth, h: popoverHeight };
    return besideBox(box, size, view, GAP, STRAIGHTEN_CLEAR, bar);
  });
  const straightenTop = $derived(straightenSpot ? straightenSpot.y - topOffset : popoverTop);
  const straightenLeft = $derived(straightenSpot ? straightenSpot.x - leftOffset : popoverLeft);
  const straightenCovers = $derived(
    overlaps(
      { x: leftOffset + straightenLeft, y: topOffset + straightenTop, w: popoverWidth, h: popoverHeight },
      box,
    ),
  );
  /** The menu bar covers the selection (the "over" position, a selection taller than the view). */
  const barCovers = $derived(overlaps({ x: leftOffset, y: topOffset, w: width, h: height }, box));
  /** A slider is held and the popover covers the selection (no side had room): the rest steps aside. */
  const straightenFade = $derived(!!lassoManager.straightenDrag && straightenHeld !== null && straightenCovers);
  /** The held slider's preview is under the menu bar: the bar steps aside too. */
  const barFade = $derived(!!lassoManager.straightenDrag && straightenHeld !== null && barCovers);

  // Close the popovers with the selection.
  $effect(() => {
    if (!lassoManager.selection) widthOpen = arrangeOpen = moveOpen = colorOpen = fillOpen = straightenOpen = false;
  });
</script>

{#snippet sep()}
  <div class="w-px self-stretch my-1 bg-content-1/10 shrink-0"></div>
{/snippet}

{#if !lassoManager.isSelecting && !lassoManager.isDraggingSelection && !lassoManager.scaling && !lassoManager.gesture && canvasManager.tool === "lasso"}
  <!--
    The bar and its popovers are siblings inside an unblurred wrapper: a
    backdrop-filter on a parent creates a backdrop root that prevents child
    popovers from blurring the canvas behind them.
  -->
  <div
    data-ui="true"
    transition:fade={{ duration: 100 }}
    class="absolute z-40 pointer-events-none"
    style="top: {topOffset}px; left: {leftOffset}px"
  >
    <div
      bind:clientHeight={height}
      bind:clientWidth={width}
      style:max-width="{Math.max(0, canvasManager.width - 2 * GAP)}px"
      class={[
        "p-2 rounded-xl bg-base-1/80 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto flex flex-row flex-wrap gap-1 items-center w-max",
        barFade && "opacity-30",
      ]}
      role="group"
    >
    <!--
      Grouped by what they do, most used first: copies of the selection,
      then how it looks, where it sits, how gestures treat it, and Delete.
    -->
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
      onpointerdown={(e) => e.stopPropagation()}
      onclick={() => blockClipboard.cut()}
      aria-label={t("editor.lasso.cut")}
      title={t("editor.lasso.cut.title")}
    >
      <IconScissors />
    </button>
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
      onpointerdown={(e) => e.stopPropagation()}
      onclick={() => blockClipboard.copy()}
      aria-label={t("editor.lasso.copy")}
      title={t("editor.lasso.copy.title")}
    >
      <IconClipboard />
    </button>
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
      onpointerdown={(e) => e.stopPropagation()}
      onclick={() => copySelectionImage()}
      aria-label={t("editor.lasso.copy-image")}
      title={t("editor.lasso.copy-image.title")}
    >
      <IconPhoto />
    </button>
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
      onpointerdown={(e) => {
        e.stopPropagation();
        lassoManager.duplicateSelection();
      }}
      aria-label={t("editor.lasso.duplicate")}
      title={t("editor.lasso.duplicate.title")}
    >
      <IconCopy />
    </button>
    {#if formula}
      {#if !viewOnly}
        <button
          class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
          onpointerdown={(e) => e.stopPropagation()}
          onclick={editFormula}
          aria-label={t("editor.lasso.formula.edit")}
          title={t("editor.lasso.formula.edit")}
        >
          <IconMathFunction />
        </button>
      {/if}
      <button
        class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
        onpointerdown={(e) => e.stopPropagation()}
        onclick={() => void navigator.clipboard?.writeText(formula.block.latex)}
        aria-label={t("editor.lasso.latex.copy")}
        title={t("editor.lasso.latex.copy")}
      >
        <IconCode />
      </button>
    {/if}
    {#if !viewOnly}
      <button
        class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
        onpointerdown={(e) => e.stopPropagation()}
        onclick={() => lassoManager.coverWithTape(canvasManager.colors.tape ?? TAPE_COLORS[0])}
        aria-label={t("editor.lasso.tape.cover")}
        title={t("editor.lasso.tape.cover.title")}
      >
        <IconBandage />
      </button>
    {/if}
    {@render sep()}
    <button
      class={[
        "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
        colorOpen ? "bg-primary/20" : "hover:bg-overlay/30",
      ]}
      onpointerdown={(e) => e.stopPropagation()}
      onclick={openColor}
      aria-label={t("editor.lasso.colour")}
      aria-expanded={colorOpen}
      title={t("editor.lasso.colour")}
    >
      <span
        class="block w-6 h-6 rounded-full border-2 border-content-3"
        style:background={color ?? "conic-gradient(#f38ba8, #f9e2af, #a6e3a1, #89b4fa, #cba6f7, #f38ba8)"}
      ></span>
    </button>
    {#if lassoManager.canFill}
      <button
        class={[
          "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
          fillOpen ? "bg-primary text-base-1" : "hover:bg-overlay/30",
        ]}
        onpointerdown={(e) => e.stopPropagation()}
        onclick={openFill}
        aria-label={t("editor.fill.group")}
        aria-expanded={fillOpen}
        title={t("editor.toolbar.shape-fill.title")}
      >
        <IconBucketDroplet />
      </button>
    {/if}
    {#if hasInk}
      <button
        class={[
          "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
          widthOpen ? "bg-primary text-base-1" : "hover:bg-overlay/30",
        ]}
        onpointerdown={(e) => e.stopPropagation()}
        onclick={openWidth}
        aria-label={t("editor.lasso.width")}
        aria-expanded={widthOpen}
        title={t("editor.lasso.width")}
      >
        <IconLineHeight />
      </button>
    {/if}
    {#if canStraighten}
      <button
        class={[
          "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
          straightenOpen ? "bg-primary text-base-1" : "hover:bg-overlay/30",
        ]}
        onpointerdown={(e) => e.stopPropagation()}
        onclick={openStraighten}
        aria-label={t("editor.lasso.straighten")}
        aria-expanded={straightenOpen}
        title={t("editor.lasso.straighten.title")}
      >
        <IconBaseline />
      </button>
    {/if}
    {@render sep()}
    {#if lassoManager.selectedImage}
      {@const img = lassoManager.selectedImage}
      <button
        class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
        onpointerdown={(e) => e.stopPropagation()}
        onclick={() => {
          const src = contentManager.assets(img.asset);
          if (!src) return;
          cropDialog.open({
            title: t("editor.lasso.crop"),
            src,
            initial: img.crop ?? null,
            onApply: (next) => lassoManager.cropSelectedImage(next),
          });
        }}
        aria-label={t("editor.lasso.crop")}
        title={t("editor.lasso.crop")}
      >
        <IconCrop />
      </button>
    {/if}
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
      onpointerdown={(e) => e.stopPropagation()}
      onclick={() => lassoManager.mirrorSelection("x")}
      aria-label={t("editor.lasso.flip-horizontal")}
      title={t("editor.lasso.flip-horizontal")}
    >
      <IconFlipHorizontal />
    </button>
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
      onpointerdown={(e) => e.stopPropagation()}
      onclick={() => lassoManager.mirrorSelection("y")}
      aria-label={t("editor.lasso.flip-vertical")}
      title={t("editor.lasso.flip-vertical")}
    >
      <IconFlipVertical />
    </button>
    <button
      class={[
        "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
        arrangeOpen ? "bg-primary text-base-1" : "hover:bg-overlay/30",
      ]}
      onpointerdown={(e) => e.stopPropagation()}
      onclick={openArrange}
      aria-label={t("editor.lasso.arrange")}
      aria-expanded={arrangeOpen}
      title={t("editor.lasso.arrange.title")}
    >
      <IconStack2 />
    </button>
    <button
      class={[
        "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
        moveOpen ? "bg-primary text-base-1" : "hover:bg-overlay/30",
      ]}
      onpointerdown={(e) => e.stopPropagation()}
      onclick={openMove}
      aria-label={t("editor.lasso.move")}
      aria-expanded={moveOpen}
      title={t("editor.lasso.move.title")}
    >
      <IconFileArrowRight />
    </button>
    {#if linkOffer.link || linkOffer.open}
      {@render sep()}
      {#if link}
        <button
          class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
          onpointerdown={(e) => e.stopPropagation()}
          onclick={() => followLink(link)}
          aria-label={t("editor.lasso.link.open")}
          title={t("editor.lasso.link.open.title", { label: link.label })}
        >
          <IconExternalLink />
        </button>
      {/if}
      {#if linkOffer.link}
        <button
          class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
          onpointerdown={(e) => e.stopPropagation()}
          onclick={openLinkPicker}
          aria-label={t("editor.lasso.link")}
          title={link ? t("editor.lasso.link.change.title") : t("editor.lasso.link.add.title")}
        >
          <IconLink />
        </button>
      {/if}
      {#if linkOffer.remove}
        <button
          class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
          onpointerdown={(e) => e.stopPropagation()}
          onclick={() => lassoManager.unlinkSelection()}
          aria-label={t("editor.lasso.link.remove")}
          title={t("editor.lasso.link.remove.title")}
        >
          <IconLinkOff />
        </button>
      {/if}
    {/if}
    {@render sep()}
    <!-- What the corner handles do with line widths and font sizes. -->
    <button
      class={[
        "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
        lassoManager.scaleWidths ? "bg-primary/20 text-primary" : "hover:bg-overlay/30",
      ]}
      onpointerdown={(e) => e.stopPropagation()}
      onclick={() => (lassoManager.scaleWidths = !lassoManager.scaleWidths)}
      aria-pressed={lassoManager.scaleWidths}
      aria-label={t("editor.lasso.scale-widths")}
      title={lassoManager.scaleWidths
        ? t("editor.lasso.scale-widths.on")
        : t("editor.lasso.scale-widths.off")}
    >
      <IconArrowsDiagonal />
    </button>
    {#if settingsStore.store.transform_anywhere}
      <!-- Two-finger gestures: move and scale only, no accidental tilt. -->
      <button
        class={[
          "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
          lassoManager.rotationLock ? "bg-primary/20 text-primary" : "hover:bg-overlay/30",
        ]}
        onpointerdown={(e) => e.stopPropagation()}
        onclick={() => (lassoManager.rotationLock = !lassoManager.rotationLock)}
        aria-pressed={lassoManager.rotationLock}
        aria-label={t("editor.lasso.rotation-lock")}
        title={lassoManager.rotationLock
          ? t("editor.lasso.rotation-lock.on")
          : t("editor.lasso.rotation-lock.off")}
      >
        {#if lassoManager.rotationLock}<IconLock />{:else}<IconRotate2 />{/if}
      </button>
    {/if}
    <!-- Destructive, so last and apart from the rest. -->
    {@render sep()}
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-destructive/15 hover:text-destructive active:scale-90 transition-all"
      onpointerdown={(e) => {
        e.stopPropagation();
        lassoManager.deleteSelection();
      }}
      aria-label={t("editor.lasso.delete")}
      title={t("editor.lasso.delete.title")}
    >
      <IconTrash />
    </button>
    </div>
    {#if moveOpen}
      {@const row =
        "flex flex-row items-center gap-3 px-3 h-11 rounded-lg text-left hover:bg-overlay/30 active:scale-95 transition-all disabled:opacity-30 disabled:pointer-events-none"}
      <div
        class="absolute w-64 p-1 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto flex flex-col overflow-y-auto"
        style:top="{popoverTop}px"
        style:left="{popoverLeft}px"
        style:max-height="{maxPopover}px"
        bind:clientHeight={popoverHeight}
        bind:clientWidth={popoverWidth}
        role="group"
        aria-label={t("editor.lasso.move")}
        onpointerdown={(e) => e.stopPropagation()}
      >
        <button class={row} disabled={here === 0} onclick={() => moveTo(here - 1)}>
          <IconArrowLeft size={20} /> <span>{t("editor.view.prev-page")}</span>
        </button>
        <button class={row} disabled={here >= pageCount - 1} onclick={() => moveTo(here + 1)}>
          <IconArrowRight size={20} /> <span>{t("editor.view.next-page")}</span>
        </button>
        <button class={row} onclick={() => moveTo("new")}>
          <IconFilePlus size={20} /> <span>{t("editor.lasso.move.new")}</span>
        </button>
        {#if pageCount > 2}
          <div class="mx-2 my-1 border-t border-content-1/10"></div>
          <span class="px-3 pt-1 text-sm text-content-3">{t("editor.lasso.move.page")}</span>
          <div class="grid grid-cols-5 gap-1 p-1 max-h-48 overflow-y-auto">
            {#each contentManager.pages as p, i (p.id)}
              <button
                class="h-10 rounded-lg tabular-nums hover:bg-overlay/30 active:scale-95 transition-all disabled:bg-primary/15 disabled:text-primary"
                disabled={i === here}
                title={i === here ? t("editor.lasso.move.this-page") : p.name}
                aria-label={t("editor.lasso.move.page-n", { n: i + 1 })}
                onclick={() => moveTo(i)}
              >
                {i + 1}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
    {#if colorOpen}
      {@const swatch = "w-11 h-11 shrink-0 grid place-items-center rounded-xl hover:bg-overlay/30 active:scale-90 transition-all"}
      <div
        class="absolute w-72 p-2 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto flex flex-col gap-2 overflow-y-auto"
        style:top="{popoverTop}px"
        style:left="{popoverLeft}px"
        style:max-height="{maxPopover}px"
        bind:clientHeight={popoverHeight}
        bind:clientWidth={popoverWidth}
        role="group"
        aria-label={t("editor.lasso.colour")}
        onpointerdown={(e) => e.stopPropagation()}
      >
        <div class="flex flex-row flex-wrap gap-1">
          {#each palette as c, i (i)}
            {@const active = c === color}
            <button class={swatch} onclick={() => lassoManager.colorSelection(c)} aria-label={t("editor.toolbar.colour", { color: c })} aria-pressed={active} title={c}>
              <span
                class={[
                  "rounded-full transition-all border border-content-1/30",
                  active ? "w-7 h-7 ring-2 ring-primary ring-offset-2 ring-offset-base-1" : "w-6 h-6",
                ]}
                style="background-color: {c};"
              ></span>
            </button>
          {/each}
          <button
            class={[swatch, customOpen && "bg-primary/20 text-primary"]}
            onclick={openCustom}
            aria-label={t("editor.lasso.colour.custom")}
            aria-expanded={customOpen}
            title={t("editor.lasso.colour.custom")}
          >
            <IconColorPicker />
          </button>
        </div>
        {#if customOpen}
          <!-- One drag is one undo step: the pick ends when the pen lifts. -->
          <div
            class="flex flex-col gap-2 p-1"
            onpointerup={() => lassoManager.endRecolor()}
            onpointercancel={() => lassoManager.endRecolor()}
            role="presentation"
          >
            <ColorPicker compact bind:value={() => custom, pickCustom} />
            <button
              class="flex flex-row items-center justify-center gap-2 h-11 rounded-xl border-2 border-content-1/10 bg-base-2 text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all disabled:opacity-30 disabled:pointer-events-none"
              disabled={palette.includes(custom)}
              onclick={saveCustom}
            >
              <IconPlus size={20} /> <span>{t("editor.lasso.palette-add")}</span>
            </button>
          </div>
        {/if}
      </div>
    {/if}
    {#if fillOpen && lassoManager.canFill}
      <div
        class="absolute w-64 p-2 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto flex flex-col gap-2 overflow-y-auto"
        style:top="{popoverTop}px"
        style:left="{popoverLeft}px"
        style:max-height="{maxPopover}px"
        bind:clientHeight={popoverHeight}
        bind:clientWidth={popoverWidth}
        role="group"
        aria-label={t("editor.fill.group")}
        onpointerdown={(e) => e.stopPropagation()}
        onpointerup={() => lassoManager.endRecolor()}
        onpointercancel={() => lassoManager.endRecolor()}
      >
        <FillPicker
          value={lassoManager.selectionFill}
          palette={settingsStore.store.colors ?? []}
          ink={color ?? "#000000"}
          onchange={(f) => lassoManager.fillSelection(f, false)}
          oncommit={(f) => lassoManager.fillSelection(f, true)}
        />
      </div>
    {/if}
    {#if arrangeOpen}
      <div
        class="absolute w-56 p-1 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto flex flex-col overflow-y-auto"
        style:top="{popoverTop}px"
        style:left="{popoverLeft}px"
        style:max-height="{maxPopover}px"
        bind:clientHeight={popoverHeight}
        bind:clientWidth={popoverWidth}
        role="group"
        aria-label={t("editor.lasso.arrange")}
        onpointerdown={(e) => e.stopPropagation()}
      >
        {#each arrangeItems() as a (a.how)}
          <button
            class="flex flex-row items-center gap-3 px-3 h-11 rounded-lg text-left hover:bg-overlay/30 active:scale-95 transition-all"
            onclick={() => lassoManager.arrangeSelection(a.how)}
          >
            <a.icon size={20} />
            <span>{a.label}</span>
          </button>
        {/each}
      </div>
    {/if}
    {#if straightenOpen && canStraighten}
      <div
        class={[
          "absolute w-72 p-3 rounded-xl pointer-events-auto flex flex-col gap-3 overflow-y-auto",
          straightenFade
            ? "bg-transparent border border-transparent"
            : "bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10",
        ]}
        style:top="{straightenTop}px"
        style:left="{straightenLeft}px"
        style:max-height="{maxPopover}px"
        bind:clientHeight={popoverHeight}
        bind:clientWidth={popoverWidth}
        role="group"
        aria-label={t("editor.lasso.straighten")}
        onpointerdown={(e) => e.stopPropagation()}
      >
        <!-- One undo step; the popover stays open on the levelled selection. -->
        <button
          class={[
            "h-11 px-3 rounded-xl flex items-center gap-3 text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all disabled:opacity-30 disabled:pointer-events-none focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
            straightenFade && "opacity-30",
          ]}
          disabled={!levelReady}
          onclick={() => lassoManager.levelSelection()}
          title={levelReady
            ? t("editor.lasso.level.title", { degrees: levelDegrees.toFixed(1) })
            : level
              ? t("editor.lasso.level.done")
              : t("editor.lasso.level.none")}
        >
          <IconAngle size={20} />
          <span>{t("editor.lasso.level")}</span>
          {#if levelReady}
            <span class="ml-auto tabular-nums text-content-3">{levelDegrees.toFixed(1)}°</span>
          {/if}
        </button>
        <div class="border-t border-content-1/10"></div>
        {#if writing && writing.lines.length > 0}
          <div class={["flex flex-col gap-3", straightenFade && straightenHeld !== "writing" && "opacity-30"]}>
            <div class="flex flex-row justify-between text-sm text-content-2">
              <span>{t("editor.lasso.writing")}</span>
              <span class="tabular-nums">{Math.round(straightenValues.writing * 100)} %</span>
            </div>
            <Slider
              label={t("editor.lasso.writing.slider")}
              min={0}
              max={100}
              step={5}
              value={Math.round(straightenValues.writing * 100)}
              onchange={dragWriting}
              oncommit={commitWriting}
              oncancel={cancelStraighten}
            />
            <button
              class={[
                "h-11 px-3 rounded-xl text-sm font-semibold active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                lassoManager.straightenSnap ? "bg-primary/15 text-primary" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
                straightenFade && "opacity-30",
              ]}
              aria-pressed={lassoManager.straightenSnap}
              title={t("editor.lasso.snap.title")}
              onclick={toggleSnap}
            >
              {t("editor.lasso.snap")}
            </button>
          </div>
        {:else if lassoManager.straighten}
          <p class="text-xs text-content-3">{t("editor.lasso.writing.none")}</p>
        {/if}
        {#if smoothable}
          <div class={["flex flex-col gap-3", straightenFade && straightenHeld !== "smooth" && "opacity-30"]}>
            <div class="flex flex-row justify-between text-sm text-content-2">
              <span>{t("editor.lasso.smooth")}</span>
              <span class="tabular-nums">{Math.round(straightenValues.smooth * 100)} %</span>
            </div>
            <Slider
              label={t("editor.lasso.smooth.slider")}
              min={0}
              max={100}
              step={5}
              value={Math.round(straightenValues.smooth * 100)}
              onchange={dragSmooth}
              oncommit={commitSmooth}
              oncancel={cancelStraighten}
            />
          </div>
        {:else if lassoManager.straighten}
          <p class="text-xs text-content-3">{t("editor.lasso.smooth.none")}</p>
        {/if}
        {#if hasFrames}
          <p class={["text-xs text-content-3", straightenFade && "opacity-30"]}>
            {t("editor.lasso.frames-note")}
          </p>
        {/if}
      </div>
    {/if}
    {#if widthOpen && hasInk}
      <div
        class="absolute w-64 p-3 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto flex flex-col gap-1 overflow-y-auto"
        style:top="{popoverTop}px"
        style:left="{popoverLeft}px"
        style:max-height="{maxPopover}px"
        bind:clientHeight={popoverHeight}
        bind:clientWidth={popoverWidth}
        role="group"
        aria-label={t("editor.lasso.width")}
        onpointerdown={(e) => e.stopPropagation()}
      >
        <div class="flex flex-row justify-between text-sm text-content-2">
          <span>{commonWidth !== null ? t("editor.lasso.width") : t("editor.lasso.width.mixed")}</span>
          <span class="tabular-nums">
            {commonWidth !== null ? formatSize(sliderValue) : `${sliderValue} %`}
          </span>
        </div>
        {#if commonWidth !== null}
          <Slider
            label={t("editor.lasso.width")}
            min={PEN.min}
            max={PEN.max}
            step={PEN.step ?? 1}
            value={sliderValue}
            onchange={changeWidth}
            oncommit={endWidth}
          />
        {:else}
          <Slider
            label={t("editor.lasso.width.percent")}
            min={25}
            max={400}
            step={5}
            value={sliderValue}
            onchange={changeWidth}
            oncommit={endWidth}
          />
        {/if}
      </div>
    {/if}
  </div>
{/if}
