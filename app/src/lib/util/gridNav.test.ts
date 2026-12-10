import { describe, expect, it } from "vitest";
import { gridTarget, listTarget, type Cell } from "./gridNav";

// Three columns, two rows; the second row is a little lower and offset,
// as a grid with uneven cards would place it.
const grid: Cell[] = [
  { x: 10, y: 10 }, // 0
  { x: 60, y: 10 }, // 1
  { x: 110, y: 10 }, // 2
  { x: 10, y: 80 }, // 3
  { x: 60, y: 81 }, // 4
  { x: 110, y: 80 }, // 5
];

describe("gridTarget", () => {
  it("steps left and right through the cells in reading order and stops at the ends", () => {
    expect(gridTarget(grid, 1, "ArrowRight")).toBe(2);
    // The end of one row leads on to the start of the next.
    expect(gridTarget(grid, 2, "ArrowRight")).toBe(3);
    expect(gridTarget(grid, 5, "ArrowRight")).toBe(5);
    expect(gridTarget(grid, 1, "ArrowLeft")).toBe(0);
    expect(gridTarget(grid, 0, "ArrowLeft")).toBe(0);
  });

  it("moves down to the cell in the next row nearest in x", () => {
    expect(gridTarget(grid, 0, "ArrowDown")).toBe(3);
    expect(gridTarget(grid, 1, "ArrowDown")).toBe(4);
    expect(gridTarget(grid, 2, "ArrowDown")).toBe(5);
  });

  it("moves up to the row above", () => {
    expect(gridTarget(grid, 4, "ArrowUp")).toBe(1);
    expect(gridTarget(grid, 5, "ArrowUp")).toBe(2);
  });

  it("stays put when no row lies that way", () => {
    expect(gridTarget(grid, 0, "ArrowUp")).toBe(0);
    expect(gridTarget(grid, 5, "ArrowDown")).toBe(5);
  });

  it("finds the nearest row when the last row is short", () => {
    // Two cells in the bottom row: from the third column, Down lands on the
    // nearest cell below (none sits directly under it), and Up from there
    // reaches the cell straight above.
    const short: Cell[] = [
      { x: 10, y: 10 },
      { x: 60, y: 10 },
      { x: 110, y: 10 },
      { x: 10, y: 80 },
      { x: 60, y: 80 },
    ];
    expect(gridTarget(short, 2, "ArrowDown")).toBe(4);
    expect(gridTarget(short, 4, "ArrowUp")).toBe(1);
  });

  it("ignores other keys and bad indexes", () => {
    expect(gridTarget(grid, 1, "Enter")).toBe(1);
    expect(gridTarget(grid, -1, "ArrowDown")).toBe(-1);
    expect(gridTarget(grid, 6, "ArrowDown")).toBe(6);
    expect(gridTarget([], 0, "ArrowRight")).toBe(0);
  });
});

describe("listTarget", () => {
  it("moves one item up or down and clamps at both ends", () => {
    expect(listTarget(3, 0, "ArrowDown")).toBe(1);
    expect(listTarget(3, 1, "ArrowUp")).toBe(0);
    expect(listTarget(3, 0, "ArrowUp")).toBe(0);
    expect(listTarget(3, 2, "ArrowDown")).toBe(2);
  });

  it("leaves the index alone for other keys, empty lists and bad indexes", () => {
    expect(listTarget(3, 1, "Tab")).toBe(1);
    expect(listTarget(0, 0, "ArrowDown")).toBe(0);
    expect(listTarget(3, -1, "ArrowDown")).toBe(-1);
  });
});
