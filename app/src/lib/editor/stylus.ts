import type { StylusState } from "#lib/tauri/bindings.ts";
import { BUTTON_ERASER, BUTTON_PRIMARY, BUTTON_SECONDARY } from "./penButtons";

/*
 * WebKitGTK (Linux) reports a stylus as a mouse: the eraser end looks like the
 * tip and the barrel button is a middle-button press. The backend watches the
 * GDK events instead (`util/stylus.rs`) and sends what the stylus is doing,
 * which this turns back into what a pen event would say elsewhere: its
 * buttons, and its pressure, which WebKitGTK reports as a constant 0.5.
 */

let stylus: StylusState | undefined;

/** Called with each `StylusState` event; the page has none anywhere but Linux. */
export function setStylus(state: StylusState) {
  stylus = state.active ? state : undefined;
}

/** `PointerEvent.pressure`, or the stylus's own where WebKitGTK reports a constant 0.5. */
export function pressureOf(
  e: { pointerType: string; pressure: number },
  state: StylusState | undefined = stylus,
): number {
  return e.pointerType === "mouse" && state ? state.pressure : e.pressure;
}

export type PenInfo = {
  /** A pen, in the browser's words or the backend's. */
  pen: boolean;
  /** `PointerEvent.buttons` as a pen reports it elsewhere (tip, barrel, eraser end). */
  buttons: number;
  /** Told by the backend, so a barrel press arrives as an event of its own and a tip with the barrel held as a move. */
  native: boolean;
};

export function penInfo(
  e: { pointerType: string; buttons: number },
  state: StylusState | undefined = stylus,
): PenInfo {
  if (e.pointerType === "pen") return { pen: true, buttons: e.buttons, native: false };
  if (e.pointerType === "mouse" && state) {
    const buttons =
      (state.tip ? BUTTON_PRIMARY : 0) | (state.barrel ? BUTTON_SECONDARY : 0) | (state.eraser ? BUTTON_ERASER : 0);
    return { pen: true, buttons, native: true };
  }
  return { pen: false, buttons: e.buttons, native: false };
}
