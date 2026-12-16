import { prefersReducedMotion } from "svelte/motion";

/**
 * A duration for a Svelte transition (`in:fly={{ duration: motionMs(160) }}`).
 * Zero when the user asks for reduced motion, as `motion-reduce:` does for CSS
 * transitions (docs/agents/style.md).
 */
export function motionMs(ms: number): number {
  return prefersReducedMotion.current ? 0 : ms;
}

/**
 * An `out:` transition that changes nothing and only keeps the element for
 * `duration` ms. A page that is replaced stays fully opaque under the new one,
 * which fades in above it, so the two never both go see-through (no dip to the
 * background).
 */
export function hold(_node: Element, { duration }: { duration: number }) {
  return { duration };
}
