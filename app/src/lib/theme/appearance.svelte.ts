import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { lookFor, THEME_TOKENS, type ThemeLook } from "./theme.ts";

/*
 * Puts the colour theme on the document of this window. Every app window runs
 * it from its app shell, so the main, presenter and linked-note windows agree.
 * The last look is also kept in localStorage: the inline script in `app.html`
 * applies it before the first paint, so a custom theme does not flash Mocha.
 * That script reads `LOOK_CACHE_KEY`, so keep the two in step.
 */

/** Where the last look is kept, for the first paint (read in `app.html`). */
export const LOOK_CACHE_KEY = "rednotes-plus.look";

/**
 * Whether this window has its settings. Until then the store holds the
 * defaults, which would replace the cached look with Mocha, so nothing is
 * applied before `settleAppearance` (called after `getSettings`).
 */
let settled = $state(false);

export function settleAppearance(): void {
  settled = true;
}

/**
 * Sets the colour scheme and the theme variables on `root`, and removes the
 * variables of the previous look, so the rest fall back to `mocha.css`.
 */
export function applyLook(look: ThemeLook, root: HTMLElement = document.documentElement): void {
  for (const token of THEME_TOKENS) root.style.removeProperty(`--${token.name}`);
  for (const [name, value] of Object.entries(look.vars)) root.style.setProperty(name, value);
  root.style.setProperty("color-scheme", look.scheme);
}

/** Keeps the stored look for the next first paint. Blocked storage is not an error. */
export function cacheLook(look: ThemeLook): void {
  try {
    localStorage.setItem(LOOK_CACHE_KEY, JSON.stringify(look));
  } catch {
    /* Storage is blocked or full: the first paint is Mocha, and the theme still applies. */
  }
}

/**
 * Follows the theme of this window's settings. The editor changes the store
 * before it saves, so a colour shows as it is picked. Returns the function
 * that stops following.
 */
export function followAppearance(): () => void {
  return $effect.root(() => {
    $effect(() => {
      if (!settled) return;
      const look = lookFor(settingsStore.store.theme, settingsStore.store.custom_themes);
      cacheLook(look);
      applyLook(look);
    });
  });
}
