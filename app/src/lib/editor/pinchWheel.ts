import type { PinchZoom } from "#lib/tauri/bindings.ts";

/*
 * Pinch zoom as a ctrl+wheel event. A touchpad pinch reaches the page that
 * way on Windows (`util/pinch.rs`) and in browsers, and `canvasController`'s
 * `onWheel` zooms the note with it. On Linux the backend takes the pinch from
 * WebKitGTK, which would zoom the whole page, and sends `PinchZoom`;
 * `dispatchPinch` turns it back into the wheel event the editor already handles.
 */

/** Zoom per wheel notch (and per ten units of a pinch's small deltas). */
export const ZOOM_STEP = 1.1;

/** Zoom factor of a ctrl+wheel event: small deltas are pinch steps, large ones wheel notches. */
export function wheelZoomFactor(deltaY: number): number {
  return Math.pow(ZOOM_STEP, -deltaY / (Math.abs(deltaY) > 20 ? 100 : 10));
}

/** The `deltaY` for which `wheelZoomFactor` gives `factor`. */
export function pinchWheelDelta(factor: number): number {
  const steps = Math.log(factor) / Math.log(ZOOM_STEP);
  const small = -10 * steps;
  return Math.abs(small) <= 20 ? small : -100 * steps;
}

/** Zooms what is under the pinch, as a ctrl+wheel at that point would. */
export function dispatchPinch({ factor, x, y }: PinchZoom) {
  document.elementFromPoint(x, y)?.dispatchEvent(
    new WheelEvent("wheel", {
      ctrlKey: true,
      deltaY: pinchWheelDelta(factor),
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
    }),
  );
}
