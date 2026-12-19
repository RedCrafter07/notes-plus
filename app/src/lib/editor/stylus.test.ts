import { describe, expect, test } from "vitest";
import { BUTTON_ERASER, BUTTON_PRIMARY, BUTTON_SECONDARY } from "./penButtons";
import { penInfo, pressureOf } from "./stylus";

const state = { active: true, eraser: false, barrel: false, tip: false, pressure: 0 };

describe("penInfo", () => {
  test("a pen event is taken as it is", () => {
    expect(penInfo({ pointerType: "pen", buttons: 3 }, state)).toEqual({ pen: true, buttons: 3, native: false });
  });

  test("a mouse event with no stylus around stays a mouse", () => {
    expect(penInfo({ pointerType: "mouse", buttons: 1 }, undefined)).toEqual({ pen: false, buttons: 1, native: false });
  });

  test("a touch is never a stylus", () => {
    expect(penInfo({ pointerType: "touch", buttons: 1 }, { ...state, tip: true }).pen).toBe(false);
  });

  test("the tip alone is the primary button, whatever the mouse event says", () => {
    expect(penInfo({ pointerType: "mouse", buttons: 1 }, { ...state, tip: true })).toEqual({
      pen: true,
      buttons: BUTTON_PRIMARY,
      native: true,
    });
  });

  test("a barrel press while hovering has no tip", () => {
    const info = penInfo({ pointerType: "mouse", buttons: 4 }, { ...state, barrel: true });
    expect(info.buttons).toBe(BUTTON_SECONDARY);
  });

  test("the eraser end shows as the eraser button, with its tip when touching", () => {
    expect(penInfo({ pointerType: "mouse", buttons: 1 }, { ...state, eraser: true, tip: true }).buttons).toBe(
      BUTTON_ERASER | BUTTON_PRIMARY,
    );
  });
});

describe("pressureOf", () => {
  test("a pen reports its own pressure", () => {
    expect(pressureOf({ pointerType: "pen", pressure: 0.3 }, { ...state, pressure: 0.9 })).toBe(0.3);
  });

  test("a stylus seen as a mouse takes the backend's pressure, not the constant 0.5", () => {
    expect(pressureOf({ pointerType: "mouse", pressure: 0.5 }, { ...state, tip: true, pressure: 0.9 })).toBe(0.9);
  });

  test("a mouse with no stylus around keeps its own", () => {
    expect(pressureOf({ pointerType: "mouse", pressure: 0.5 }, undefined)).toBe(0.5);
  });
});
