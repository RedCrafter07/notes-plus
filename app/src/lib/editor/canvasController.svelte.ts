import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { collabManager } from "#lib/collab/collabManager.svelte.ts";
import { toolDef, type Tool } from "./tools/registry";
import type { ToolHandlers } from "./tools/types";
import { BarrelDoublePressDetector, BUTTON_PRIMARY, penOverride } from "./penButtons";
import { penInfo, pressureOf } from "./stylus";
import { wheelZoomFactor } from "./pinchWheel";
import { lassoManager } from "./state/lassoManager.svelte";
import { rulerManager } from "./state/rulerManager.svelte";
import type { Similarity } from "./blocks";
import type { Point2D } from "#lib/util/canvasBounds.ts";
import { isSelectionTap } from "./selectionTap";
import { plainPage } from "./plain.svelte";
import { isRevealTap, REVEAL_TAP_MOVE, toggleRevealAt } from "#lib/study/reveal.ts";

/** A multi-finger touch counts as a tap if it ends this quickly... */
const TAP_MAX_MS = 300;
/** ...and no finger moved further than this (screen px). */
const TAP_MAX_MOVE = 12;
/**
 * Drawing with a finger (`touch_draw`): a second finger this soon after the
 * first turns the first one's stroke into a pan, pinch or tap. Later, it is
 * a resting palm and ignored, so a long stroke is not lost to it.
 */
const FINGER_JOIN_MS = 250;
/** Fingers report no real pressure; draw them at the pen's mid pressure. */
const FINGER_PRESSURE = 0.5;

export function canvasController(
  element: HTMLElement,
  {
    updateCursor,
  }: {
    updateCursor: (visible: boolean, x?: number, y?: number) => void;
  },
) {
  let elementRect = element.getBoundingClientRect();
  let initialPinchDistance: number | undefined;
  let prevCenter: Record<"x" | "y", number> | undefined;
  let activeTool: Tool | undefined = undefined;
  /** Pointer currently drawing; other touches are ignored meanwhile (palm rejection). */
  let inkPointer: number | undefined;
  /** Set while `inkPointer` is a finger (`touch_draw`): when it landed. */
  let fingerInk: { id: number; start: number } | undefined;
  const activeTouch = new Map<number, { x: number; y: number }>();

  /** Tracks one multi-finger touch sequence, to detect undo/redo taps. */
  let tap: { start: number; fingers: number; origin: Map<number, { x: number; y: number }>; travel: number } | undefined;

  const obs = new ResizeObserver(() => {
    elementRect = element.getBoundingClientRect();
  });
  obs.observe(element);

  const isUIEvent = (e: Event) =>
    e.target instanceof Element && e.target.closest('[data-ui="true"]') !== null;

  // ------------------------------------------------------------------ touch

  /*
   * "Move selections from anywhere" (setting): while something is selected
   * with the lasso, one finger moves the selection and two fingers move,
   * scale and rotate it, instead of panning and zooming the view. Finger
   * positions are remembered in page coordinates whenever the set of
   * fingers changes (`baseline`); each move turns baseline-to-now into one
   * `Similarity` for lassoManager to preview. Once a touch sequence starts
   * in this mode it stays in it until every finger is up.
   *
   * The ruler is moved the same way: a touch sequence that starts on it
   * moves (one finger) and turns (two) the ruler instead of the view.
   */
  let gestureTarget: "selection" | "ruler" | undefined;
  let baseline: Map<number, Point2D> | undefined;

  const transformMode = () =>
    settingsStore.store.transform_anywhere &&
    canvasManager.tool === "lasso" &&
    !!lassoManager.selection &&
    !lassoManager.isSelecting;

  const pageAt = (p: { x: number; y: number }): Point2D =>
    canvasManager.translateToRelative(p.x - elementRect.left, p.y - elementRect.top);

  /** Applies the gesture so far and starts measuring from the current fingers. */
  function rebaseline() {
    if (gestureTarget === "ruler") rulerManager.begin();
    else lassoManager.applyGesture();
    baseline = new Map([...activeTouch].map(([id, p]) => [id, pageAt(p)]));
  }

  function gestureNow(lockRotation: boolean): Similarity | undefined {
    if (!baseline) return;
    const ids = [...activeTouch.keys()].filter((id) => baseline!.has(id));
    const before = ids.map((id) => baseline!.get(id)!);
    const now = ids.map((id) => pageAt(activeTouch.get(id)!));
    if (ids.length === 1) return { from: before[0], to: now[0], scale: 1, angle: 0 };
    if (ids.length !== 2) return;
    const mid = (a: Point2D, b: Point2D) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const d0 = Math.hypot(before[1].x - before[0].x, before[1].y - before[0].y) || 1;
    const d1 = Math.hypot(now[1].x - now[0].x, now[1].y - now[0].y);
    const a0 = Math.atan2(before[1].y - before[0].y, before[1].x - before[0].x);
    const a1 = Math.atan2(now[1].y - now[0].y, now[1].x - now[0].x);
    const angle = lockRotation ? 0 : a1 - a0;
    return { from: mid(before[0], before[1]), to: mid(now[0], now[1]), scale: d1 / d0, angle };
  }

  function touchDown(e: PointerEvent) {
    if (fingerInk && e.timeStamp - fingerInk.start <= FINGER_JOIN_MS) {
      // Two fingers at once: not a stroke after all. The first finger stays
      // in `activeTouch` and joins the gesture.
      cancelInk();
    } else if (inkPointer !== undefined) return; // palm while writing
    activeTouch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Keep this finger's events here even if the element it landed on goes
    // away (scroll mode replaces the layer canvases when the page switches):
    // a lost lift left a phantom finger, which turned every later drag into
    // a pinch that zoomed out to the minimum and never panned.
    try {
      element.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone.
    }

    if (!tap) tap = { start: e.timeStamp, fingers: 0, origin: new Map(), travel: 0 };
    tap.origin.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tap.fingers = Math.max(tap.fingers, activeTouch.size);
    // Pinch math restarts whenever the finger count changes.
    initialPinchDistance = undefined;
    prevCenter = undefined;

    // A view-only guest's fingers pan and zoom; they never change the note.
    const viewOnly = collabManager.isViewOnlyTab(tabManager.tab);
    if (!gestureTarget && activeTouch.size === 1) {
      if (rulerManager.hit(pageAt(e))) gestureTarget = "ruler";
      else if (!viewOnly && transformMode()) {
        lassoManager.beginGestures();
        gestureTarget = "selection";
      }
    }
    if (gestureTarget) rebaseline();
    // The ruler and "move from anywhere" keep their one-finger gestures.
    else if (activeTouch.size === 1 && settingsStore.store.touch_draw && !viewOnly) {
      fingerInk = { id: e.pointerId, start: e.timeStamp };
      startInk(e);
    }
  }

  function touchMove(e: PointerEvent) {
    const prev = activeTouch.get(e.pointerId);
    if (!prev) return;
    activeTouch.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const o = tap?.origin.get(e.pointerId);
    if (tap && o) tap.travel = Math.max(tap.travel, Math.hypot(e.clientX - o.x, e.clientY - o.y));

    if (fingerInk?.id === e.pointerId) return inkMove(e);

    if (gestureTarget === "ruler") {
      rulerManager.move(gestureNow(false));
      return;
    }
    if (gestureTarget) {
      lassoManager.gesture = gestureNow(lassoManager.rotationLock);
      return;
    }

    if (activeTouch.size === 1) {
      canvasManager.panBy(e.clientX - prev.x, e.clientY - prev.y);
    } else if (activeTouch.size === 2) {
      const [t0, t1] = [...activeTouch.values()];
      const d = Math.hypot(t0.x - t1.x, t0.y - t1.y) || 1;
      const center = {
        x: (t0.x + t1.x) / 2 - elementRect.left,
        y: (t0.y + t1.y) / 2 - elementRect.top,
      };

      if (initialPinchDistance !== undefined && prevCenter) {
        canvasManager.zoomAround(center.x, center.y, d / initialPinchDistance);
        canvasManager.panBy(center.x - prevCenter.x, center.y - prevCenter.y);
      }

      initialPinchDistance = d;
      prevCenter = center;
    }
  }

  function touchUp(e: PointerEvent) {
    // Read before the lift changes them: a finger that drew, or took part in
    // a gesture, never reveals a tape with its tap.
    const drewStroke = fingerInk?.id === e.pointerId;
    const inGesture = gestureTarget !== undefined;
    if (drewStroke) {
      if (e.type === "pointercancel") cancelInk();
      else endInk(e);
    }
    if (!activeTouch.delete(e.pointerId)) return;
    initialPinchDistance = undefined;
    prevCenter = undefined;

    if (gestureTarget) {
      // A touch that was only a tap is dropped rather than turned into a move
      // (two fingers = undo, so a multi-finger tap keeps its jitter out too).
      if (gestureTarget === "selection" && tap) {
        const tapped =
          tap.fingers === 1
            ? isSelectionTap(tap.travel, e.timeStamp - tap.start)
            : tap.travel <= TAP_MAX_MOVE;
        if (tapped) lassoManager.gesture = undefined;
      }
      if (activeTouch.size > 0) rebaseline();
      else {
        if (gestureTarget === "selection") lassoManager.endGestures();
        else rulerManager.end();
        gestureTarget = undefined;
        baseline = undefined;
      }
    }

    if (activeTouch.size > 0 || !tap) return;

    // All fingers lifted: was it a quick multi-finger tap?
    const duration = e.timeStamp - tap.start;
    const quick = duration < TAP_MAX_MS && tap.travel <= TAP_MAX_MOVE;
    if (quick && tap.fingers === 2) tabManager.undo();
    else if (quick && tap.fingers === 3) tabManager.redo();
    // A quick one-finger tap reveals the tape under it, in any tool, unless
    // the finger drew (touch_draw) or moved the ruler or a selection.
    else if (
      tap.fingers === 1 &&
      e.type === "pointerup" &&
      !drewStroke &&
      !inGesture &&
      isRevealTap(tap.travel, duration)
    ) {
      const at = tap.origin.get(e.pointerId);
      if (at) {
        // In scroll mode a tap on another page makes it current first, as a pen does (startInk).
        const landed = canvasManager.pageAt(pageAt(at));
        if (landed !== undefined && landed !== contentManager.currentPage) canvasManager.switchToPage(landed);
        // A switch waits for a formula that is still typesetting: the tap is not for that page until it lands.
        if (landed === undefined || landed === contentManager.currentPage) {
          toggleRevealAt(
            tabManager.tab,
            plainPage(contentManager.page),
            pageAt(at),
            REVEAL_TAP_MOVE / contentManager.zoom,
          );
        }
      }
    }
    tap = undefined;
  }

  // ------------------------------------------------------------ pen / mouse

  /** A mouse dragging the ruler (a pen on it draws along it instead). */
  let rulerDrag: { id: number; from: Point2D } | undefined;
  const barrelDouble = new BarrelDoublePressDetector();
  /** On Linux, a stylus tip is down and its stroke has been started (see `penInfo`). */
  let nativeTip = false;

  function runBarrelDoublePress() {
    if (settingsStore.store.disable_tool_switch) return;
    switch (settingsStore.store.barrel_double_press) {
      case "last_tool":
        canvasManager.switchToLastTool();
        break;
      case "two_tools":
        canvasManager.toggleTwoTools(settingsStore.store.barrel_tool_a, settingsStore.store.barrel_tool_b);
        break;
      case "cycle_presets":
        canvasManager.cyclePenPresets();
        break;
      case "undo":
        tabManager.undo();
        break;
      case "focus_mode":
        canvasManager.toggleFocusMode();
        break;
      case "off":
        break;
    }
  }

  const onPointerDown = (e: PointerEvent) => {
    if (isUIEvent(e)) return;
    elementRect = element.getBoundingClientRect();

    const pen = penInfo(e);
    if (pen.pen) {
      if (pen.native) {
        // The barrel button pressed in the air is a pointerdown of its own,
        // and a tip touching with it held comes as a pointermove instead.
        if (!(pen.buttons & BUTTON_PRIMARY)) {
          e.preventDefault();
          if (!rulerDrag && barrelDouble.feed(pen.buttons, e.timeStamp)) runBarrelDoublePress();
          return;
        }
        nativeTip = true;
      }
      if (
        !rulerDrag &&
        barrelDouble.onTipDown(pen.buttons, e.clientX, e.clientY, e.timeStamp)
      ) {
        e.preventDefault();
        runBarrelDoublePress();
        return;
      }
    }

    if (e.pointerType === "touch") return touchDown(e);

    // Suppress the compatibility mousedown, whose default action would move
    // focus to <body> and immediately blur a text box this tap just opened.
    e.preventDefault();

    // A pen or mouse takes over from a finger stroke, which the palm or the
    // hand holding the pen may have started.
    if (fingerInk) cancelInk();

    if (!pen.pen && e.pointerType === "mouse" && e.button === 0 && rulerManager.hit(pageAt(e))) {
      element.setPointerCapture(e.pointerId);
      rulerDrag = { id: e.pointerId, from: pageAt(e) };
      rulerManager.begin();
      return;
    }

    let held: Tool | undefined;
    if (pen.pen) {
      const o = penOverride(pen.buttons, canvasManager.tool, {
        disabled: canvasManager.lockTool || settingsStore.store.disable_tool_switch,
        barrel: settingsStore.store.barrel_button,
      });
      if (o?.mode === "sticky") canvasManager.switchTemporarily(o.tool);
      else if (o?.mode === "hold") held = o.tool;
      // A pen landing cancels any pan/pinch or touch gesture the palm may have started.
      if (gestureTarget === "selection") {
        lassoManager.gesture = undefined;
        lassoManager.endGestures();
      } else if (gestureTarget === "ruler") {
        rulerManager.end();
      }
      gestureTarget = undefined;
      baseline = undefined;
      activeTouch.clear();
      tap = undefined;
    }

    startInk(e, held);
  };

  /** A pen, mouse or drawing finger starts a gesture with the tool. */
  function startInk(e: PointerEvent, held?: Tool) {
    // A view-only guest changes nothing, so only study mode (which reveals
    // tape, a view change) may start here.
    if (collabManager.isViewOnlyTab(tabManager.tab) && (held ?? canvasManager.tool) !== "study") return;
    // Scroll mode: landing on another page in the column makes that page
    // current first, so the stroke goes onto it.
    const landed = canvasManager.pageAt(pageAt(e));
    if (landed !== undefined && landed !== contentManager.currentPage) canvasManager.switchToPage(landed);

    canvasManager.gesture = true;
    try {
      element.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone.
    }
    inkPointer = e.pointerId;
    // A held tool (eraser end) is used for this gesture only.
    activeTool = held ?? canvasManager.tool;
    canvasManager.heldTool = held;

    tabManager.tab?.history.begin(toolDef(activeTool).action);
    callHandler(activeTool, "down", e);
  }

  function endInk(e: PointerEvent) {
    const tool = activeTool ?? canvasManager.tool;
    callHandler(tool, "up", e);
    tabManager.tab?.history.commit();
    inkDone();
  }

  /** Ends the gesture without changing the note (see `ToolHandlers.cancel`). */
  function cancelInk() {
    toolDef(activeTool ?? canvasManager.tool).handlers.cancel?.();
    tabManager.tab?.history.abort();
    inkDone();
  }

  function inkDone() {
    activeTool = undefined;
    inkPointer = undefined;
    fingerInk = undefined;
    canvasManager.heldTool = undefined;
    canvasManager.gesture = false;
    canvasManager.returnFromTemporaryTool();
  }

  function inkMove(e: PointerEvent) {
    if (e.buttons === 0) return; // hovering
    const tool = activeTool ?? canvasManager.tool;

    // Coalesced events give the full pen sample rate; drawing needs it, and
    // so does the lasso: a quick loop got too few points and was dropped.
    const events =
      tool === "pen" || tool === "highlighter" || tool === "laser" || tool === "lasso"
        ? (e.getCoalescedEvents?.() ?? [e])
        : [e];
    for (const s of events.length ? events : [e]) callHandler(tool, "move", s);
  }

  const onPointerUp = (e: PointerEvent) => {
    if (e.pointerType === "touch") return touchUp(e);
    const pen = penInfo(e);
    if (pen.pen) {
      // Releasing the barrel button with the tip still down also ends the
      // mouse button WebKitGTK tracks; the tip's own release ends the stroke.
      if (pen.native && (pen.buttons & BUTTON_PRIMARY) !== 0 && e.type !== "pointercancel") return;
      nativeTip = false;
      if (e.type === "pointercancel") barrelDouble.onLeave();
      else {
        barrelDouble.onTipUp(e.timeStamp);
        barrelDouble.feed(pen.buttons, e.timeStamp);
      }
    }
    if (rulerDrag?.id === e.pointerId) {
      rulerDrag = undefined;
      rulerManager.end();
      return;
    }
    if (e.pointerId === inkPointer) endInk(e);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === "touch") return touchMove(e);
    const pen = penInfo(e);
    if (pen.pen) {
      // The tip came down with the barrel button held: no pointerdown for it.
      const tipDown = pen.native && (pen.buttons & BUTTON_PRIMARY) !== 0;
      if (tipDown && !nativeTip && inkPointer === undefined) return onPointerDown(e);
      if (e.pointerId === inkPointer) barrelDouble.onTipMove(e.clientX, e.clientY);
      else if (!isUIEvent(e) && !rulerDrag && barrelDouble.feed(pen.buttons, e.timeStamp)) {
        runBarrelDoublePress();
      }
    }

    if (rulerDrag?.id === e.pointerId) {
      updateCursor(true, e.clientX - elementRect.left, e.clientY - elementRect.top);
      rulerManager.move({ from: rulerDrag.from, to: pageAt(e), scale: 1, angle: 0 });
      return;
    }
    if (e.pointerId === inkPointer) {
      updateCursor(true, e.clientX - elementRect.left, e.clientY - elementRect.top);
      inkMove(e);
      return;
    }
    if (isUIEvent(e)) {
      updateCursor(false);
      return;
    }
    updateCursor(true, e.clientX - elementRect.left, e.clientY - elementRect.top);
  };

  const onPointerEnter = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    elementRect = element.getBoundingClientRect();
    if (isUIEvent(e)) {
      updateCursor(false);
      return;
    }
    updateCursor(true, e.clientX - elementRect.left, e.clientY - elementRect.top);
  };

  const onPointerLeave = (e: PointerEvent) => {
    if (penInfo(e).pen) barrelDouble.onLeave();
    if (e.pointerType !== "touch") updateCursor(false);
  };

  const onWheel = (e: WheelEvent) => {
    if (isUIEvent(e)) return;
    e.preventDefault();

    const x = e.clientX - elementRect.left;
    const y = e.clientY - elementRect.top;

    // Over the ruler, the wheel turns it: 2° a notch, 15° with Shift.
    if (!e.ctrlKey && rulerManager.hit(pageAt(e))) {
      const degrees = (e.deltaY / 100) * (e.shiftKey ? 15 : 2);
      rulerManager.rotateBy((degrees * Math.PI) / 180, pageAt(e));
      return;
    }

    if (e.ctrlKey) {
      // Trackpad pinches arrive as ctrl+wheel with small deltas; scale with them.
      const factor = wheelZoomFactor(e.deltaY);
      canvasManager.zoomAround(x, y, factor);
    } else {
      const swap = e.shiftKey && settingsStore.store.shift_swaps_scroll_axes;
      const dx = swap ? e.deltaY : e.deltaX;
      const dy = swap ? e.deltaX : e.deltaY;
      canvasManager.panBy(-dx, -dy);
    }
  };

  const cleanups: (() => void)[] = [];

  on("pointerenter", onPointerEnter);
  on("pointerleave", onPointerLeave);
  on("pointerdown", onPointerDown);
  on("pointermove", onPointerMove);
  on("pointerup", onPointerUp);
  on("pointercancel", onPointerUp);

  // And should a lift still miss this element, notice it anyway: a finger
  // that is up must not stay in `activeTouch`. (touchUp ignores ids it does
  // not know, so a lift seen twice is harmless.)
  const touchLifted = (e: PointerEvent) => {
    if (e.pointerType === "touch") touchUp(e);
  };
  window.addEventListener("pointerup", touchLifted, true);
  window.addEventListener("pointercancel", touchLifted, true);
  cleanups.push(() => {
    window.removeEventListener("pointerup", touchLifted, true);
    window.removeEventListener("pointercancel", touchLifted, true);
  });
  on("wheel", onWheel, { passive: false });

  // WebKitGTK acts on a touch itself unless the page handles it: two fingers
  // zoom the whole page, and a drag becomes wheel events (with momentum after
  // the lift) that `onWheel` would pan with on top of the pointer pan.
  // `touch-action` reaches it too late to stop either. Handling a touch's
  // start is enough, WebKit remembers it for the rest of the gesture; the
  // moves are left alone, as WebKit waits for a reply to each handled one,
  // which made panning stutter. Pointer events are not affected, so the
  // editor's own pan and pinch keep working. Taps on `data-ui` controls keep
  // their default, since cancelling a touch also cancels its click.
  on(
    "touchstart",
    (e) => {
      if (!isUIEvent(e)) e.preventDefault();
    },
    { passive: false },
  );

  function on<K extends keyof HTMLElementEventMap>(
    type: K,
    handler: (e: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ) {
    element.addEventListener(type, handler, options);
    cleanups.push(() => element.removeEventListener(type, handler, options));
  }

  return {
    destroy() {
      cleanups.forEach((c) => c());
      obs.disconnect();
    },
  };

  function callHandler(tool: Tool, action: keyof ToolHandlers, e: PointerEvent) {
    const point = canvasManager.translateToRelative(
      e.clientX - elementRect.x,
      e.clientY - elementRect.y,
      e.pointerType === "touch" ? FINGER_PRESSURE : pressureOf(e),
    );

    toolDef(tool).handlers[action]?.(point, e);
  }
}
