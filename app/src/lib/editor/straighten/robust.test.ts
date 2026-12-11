import { describe, expect, it } from "vitest";
import { median, nearestAxis, percentile, sharpestAngle, theilSen } from "./robust";

const deg = (d: number) => (d * Math.PI) / 180;

describe("median and percentile", () => {
  it("takes the middle value and interpolates between ranks", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(percentile([0, 10], 0.85)).toBe(8.5);
    expect(median([])).toBeNaN();
  });
});

describe("theilSen", () => {
  it("fits through a quarter of outliers", () => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < 40; i++) {
      xs.push(i * 2.5);
      // Every fourth point is moved by +8, as descenders would be.
      ys.push(0.05 * i * 2.5 + 3 + (i % 4 === 1 ? 8 : 0));
    }
    const fit = theilSen(xs, ys)!;
    expect(Math.abs(fit.slope - 0.05)).toBeLessThanOrEqual(0.002);
    expect(Math.abs(fit.intercept - 3)).toBeLessThanOrEqual(0.1);
  });

  it("gives null without two distinct x", () => {
    expect(theilSen([1, 1, 1], [0, 1, 2])).toBeNull();
    expect(theilSen([1], [0])).toBeNull();
  });

  it("subsamples many points the same way every time", () => {
    const xs = Array.from({ length: 500 }, (_, i) => i);
    const ys = xs.map((x) => 0.1 * x - 2 + (x % 7 === 0 ? 30 : 0));
    const a = theilSen(xs, ys)!;
    expect(a).toEqual(theilSen(xs, ys));
    expect(a.slope).toBeCloseTo(0.1, 6);
  });
});

describe("nearestAxis", () => {
  it("turns to the nearest multiple of 90°", () => {
    expect(nearestAxis(0.1)).toEqual({ axis: 0, turn: -0.1 });
    const v = nearestAxis(1.5);
    expect(v.axis).toBe(Math.PI / 2);
    expect(v.turn).toBe(Math.PI / 2 - 1.5);
    expect(nearestAxis(deg(-100)).axis).toBe(-Math.PI / 2);
    expect(nearestAxis(deg(181)).axis).toBe(Math.PI);
  });

  it("turns 45° back to 0, deterministically", () => {
    expect(nearestAxis(deg(45)).axis).toBe(0);
    expect(nearestAxis(deg(45)).turn).toBeCloseTo(deg(-45), 12);
    expect(nearestAxis(Math.PI / 4).axis).toBe(0);
  });
});

describe("sharpestAngle", () => {
  it("finds the tilt of parallel lines of dots", () => {
    const tilt = deg(4);
    const pts: { x: number; y: number }[] = [];
    for (let line = 0; line < 5; line++)
      for (let i = 0; i < 40; i++) {
        const t = i * 5;
        pts.push({ x: t * Math.cos(tilt) - line * 30 * Math.sin(tilt), y: t * Math.sin(tilt) + line * 30 * Math.cos(tilt) });
      }
    const candidates = Array.from({ length: 401 }, (_, i) => deg(-20 + i * 0.1));
    const found = sharpestAngle(pts, pts.map(() => 1), candidates, 1);
    expect(Math.abs(found - tilt)).toBeLessThanOrEqual(deg(0.1));
  });

  it("breaks a tie towards the nearest axis", () => {
    // One point scores the same at every angle.
    const found = sharpestAngle([{ x: 3, y: 4 }], [1], [deg(-3), deg(1), deg(2)], 1);
    expect(found).toBe(deg(1));
  });
});
