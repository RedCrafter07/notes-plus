import { prefersReducedMotion } from "svelte/motion";

/**
 * A duration for a Svelte transition (`in:fly={{ duration: motionMs(160) }}`).
 * Zero when the user asks for reduced motion, as `motion-reduce:` does for CSS
 * transitions (docs/agents/style.md).
 */
export function motionMs(ms: number): number {
  return prefersReducedMotion.current ? 0 : ms;
}
