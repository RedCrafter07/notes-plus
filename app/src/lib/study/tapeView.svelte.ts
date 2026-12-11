import { SvelteSet } from "svelte/reactivity";

/*
 * Which tapes are revealed, per open note tab. This is view state: it is
 * never saved, so reopening a note covers every tape again. Tapes are named
 * by card id, the identity the presenter and the review overlay share.
 */

const revealed = new WeakMap<object, SvelteSet<string>>();

/*
 * Bumped when a tab first gets its set. A read of a tab with nothing revealed
 * yet subscribes to this instead of creating the set: a set created inside a
 * $derived is not tracked by that derived, which then missed the first reveal
 * (the first tape of a tab stayed covered in the overlay).
 */
let created = $state(0);

/** The tab's set, if it has one. Without one, the read depends on `created`. */
function setFor(tab: object): SvelteSet<string> | undefined {
  const set = revealed.get(tab);
  if (!set) void created;
  return set;
}

/** The tab's set, made on the first write. Writes happen in handlers and effects, never in a derived. */
function writableSet(tab: object): SvelteSet<string> {
  let set = revealed.get(tab);
  if (!set) {
    set = new SvelteSet();
    revealed.set(tab, set);
    created++;
  }
  return set;
}

export const tapeView = {
  isRevealed(tab: object | undefined, cardId: string): boolean {
    return !!tab && !!setFor(tab)?.has(cardId);
  },

  toggle(tab: object, cardId: string) {
    const set = writableSet(tab);
    if (set.has(cardId)) set.delete(cardId);
    else set.add(cardId);
  },

  revealAll(tab: object, cardIds: Iterable<string>) {
    const set = writableSet(tab);
    for (const id of cardIds) set.add(id);
  },

  hideAll(tab: object) {
    revealed.get(tab)?.clear();
  },

  /** Drops the reveal of cards that no longer exist (their tape was removed). */
  forget(tab: object, cardIds: Iterable<string>) {
    const set = revealed.get(tab);
    if (!set) return;
    for (const id of cardIds) set.delete(id);
  },

  /** The revealed card ids, in the order they were revealed. */
  revealedIds(tab: object | undefined): string[] {
    return tab ? [...(setFor(tab) ?? [])] : [];
  },
};
