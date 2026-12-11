/*
 * Fades the ends of a scroll strip where more of it is hidden. app.css's
 * `.scroll-fade-x` and `.scroll-fade-y` masks read the two variables this sets.
 */

const FADE = 16;

export function updateScrollFade(strip: HTMLElement, vertical = false) {
  const pos = vertical ? strip.scrollTop : strip.scrollLeft;
  const max = vertical ? strip.scrollHeight - strip.clientHeight : strip.scrollWidth - strip.clientWidth;
  strip.style.setProperty("--fade-start", pos > 1 ? `${FADE}px` : "0px");
  strip.style.setProperty("--fade-end", pos < max - 1 ? `${FADE}px` : "0px");
}
