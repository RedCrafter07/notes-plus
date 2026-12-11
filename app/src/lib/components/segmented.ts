/*
 * The geometry and keyboard logic of SegmentedControl.svelte, kept free of the
 * DOM so it can be tested (`segmented.test.ts`).
 */
import type { IconSearch } from "@tabler/icons-svelte";

export interface SegmentOption<T> {
  id: T;
  label: string;
  /** Drawn before the label. */
  icon?: typeof IconSearch;
  /** Hover text (and the tooltip), for an option whose name needs a hint. */
  title?: string;
  disabled?: boolean;
}

/**
 * Where the sliding highlight of option `index` sits in a track of `count`
 * options laid out in `columns` columns, as percentages of the track. One row
 * (the default) gives each option an equal share of the width.
 */
export function highlightStyle(index: number, count: number, columns = count) {
  const rows = Math.ceil(count / columns);
  return {
    left: ((index % columns) * 100) / columns,
    top: (Math.floor(index / columns) * 100) / rows,
    width: 100 / columns,
    height: 100 / rows,
  };
}

/**
 * The option that an arrow, Home or End key moves to from `index`. Left and
 * Right step along the row. Up and Down step a whole row when the options are
 * in a grid, and otherwise act like Left and Right. Disabled options are
 * skipped; the focus stays where it is when nothing lies that way.
 */
export function keyTarget(index: number, key: string, disabled: readonly boolean[], columns = disabled.length): number {
  const count = disabled.length;
  if (index < 0 || index >= count) return index;

  if (key === "Home" || key === "End") {
    const order = key === "Home" ? range(0, count - 1) : range(count - 1, 0);
    return order.find((i) => !disabled[i]) ?? index;
  }

  const vertical = columns < count ? columns : 1;
  const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -vertical, ArrowDown: vertical };
  const step = steps[key];
  if (step === undefined) return index;
  for (let i = index + step; i >= 0 && i < count; i += step) {
    if (!disabled[i]) return i;
  }
  return index;
}

/**
 * The option that takes Tab focus: the chosen one, or else the first enabled
 * one. -1 when every option is disabled.
 */
export function tabStop(index: number, disabled: readonly boolean[]): number {
  if (index >= 0 && index < disabled.length && !disabled[index]) return index;
  return disabled.findIndex((d) => !d);
}

/** `from` to `to` in steps of `step`, both ends included. */
function range(from: number, to: number): number[] {
  const out: number[] = [];
  const step = from <= to ? 1 : -1;
  for (let i = from; step > 0 ? i <= to : i >= to; i += step) out.push(i);
  return out;
}
