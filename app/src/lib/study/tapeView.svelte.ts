import { SvelteSet } from "svelte/reactivity";

/*
 * Which tapes are revealed, per open note tab. This is view state: it is
 * never saved, so reopening a note covers every tape again. Tapes are named
 * by card id, the identity the presenter and the review overlay share.
 */

const revealed = new WeakMap<object, SvelteSet<string>>();

/*
 * Created on first read, not only on write: a $derived that read a tab with
 * nothing revealed yet must still hear the first reveal.
 */
function setFor(tab: object): SvelteSet<string> {
  let set = revealed.get(tab);
  if (!set) {
    set = new SvelteSet();
    revealed.set(tab, set);
  }
  return set;
}

export const tapeView = {
  isRevealed(tab: object | undefined, cardId: string): boolean {
    return !!tab && setFor(tab).has(cardId);
  },

  toggle(tab: object, cardId: string) {
    const set = setFor(tab);
    if (set.has(cardId)) set.delete(cardId);
    else set.add(cardId);
  },

  revealAll(tab: object, cardIds: Iterable<string>) {
    const set = setFor(tab);
    for (const id of cardIds) set.add(id);
  },

  hideAll(tab: object) {
    setFor(tab).clear();
  },

  /** The revealed card ids, in the order they were revealed. */
  revealedIds(tab: object | undefined): string[] {
    return tab ? [...setFor(tab)] : [];
  },
};
