import { flushSync } from "svelte";
import { expect, test } from "vitest";
import { tapeView } from "./tapeView.svelte";

/*
 * Runs in the reactive project (vitest.config.ts): Svelte's client build, so
 * effects and deriveds run. TapeOverlay reads `tapeView.isRevealed` in a
 * per-tape `{@const}` derived; the first read of a tab must still hear the
 * first reveal, which a set created during that read would not.
 */
function watch(tab: object, cardId: string) {
  const seen: boolean[] = [];
  const stop = $effect.root(() => {
    const revealed = $derived(tapeView.isRevealed(tab, cardId));
    $effect(() => {
      seen.push(revealed);
    });
  });
  flushSync();
  return { seen, stop };
}

test("the first reader of a tab hears the first reveal", () => {
  const tab = {};
  const { seen, stop } = watch(tab, "first");
  tapeView.toggle(tab, "first");
  flushSync();
  stop();
  expect(seen).toEqual([false, true]);
});

test("the first reader of a tab hears a reveal of several cards at once", () => {
  const tab = {};
  const { seen, stop } = watch(tab, "b");
  tapeView.revealAll(tab, ["a", "b"]);
  flushSync();
  stop();
  expect(seen).toEqual([false, true]);
});

test("a second reader of the same tab hears it (control)", () => {
  const tab = {};
  const a = watch(tab, "a");
  const b = watch(tab, "b");
  tapeView.toggle(tab, "b");
  flushSync();
  a.stop();
  b.stop();
  expect(b.seen).toEqual([false, true]);
});
