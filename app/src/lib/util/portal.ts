/*
 * Moves an element to the end of <body>, so a `position: fixed` panel is
 * placed by the window and not clipped by an ancestor with a transform or a
 * filter (an Overlay's panel has a `drop-shadow`). Svelte still routes the
 * events of a moved element to its handlers.
 */
export function portal(node: HTMLElement) {
  document.body.append(node);
  return {
    destroy() {
      node.remove();
    },
  };
}
