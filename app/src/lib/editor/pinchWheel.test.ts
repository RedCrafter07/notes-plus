import { describe, expect, test } from "vitest";
import { pinchWheelDelta, wheelZoomFactor } from "./pinchWheel";

describe("pinchWheelDelta", () => {
  test.each([0.5, 0.9, 0.99, 1.01, 1.05, 1.3, 2, 4])("round-trips a factor of %f", (factor) => {
    expect(wheelZoomFactor(pinchWheelDelta(factor))).toBeCloseTo(factor, 9);
  });

  test("spreading the fingers zooms in, like scrolling up with ctrl", () => {
    expect(pinchWheelDelta(1.05)).toBeLessThan(0);
    expect(pinchWheelDelta(0.95)).toBeGreaterThan(0);
  });
});
