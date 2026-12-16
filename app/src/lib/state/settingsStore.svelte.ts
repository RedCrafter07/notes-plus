import { commands } from "#lib/platform/index.ts";
import { settingsStore } from "./settingsState.svelte.ts";
import type { Settings } from "#lib/tauri/bindings.ts";

export { settingsStore };

/**
 * Changes some settings and persists them. The backend stores the whole
 * object and broadcasts it back via `settingsUpdate`, which keeps every
 * window in sync.
 */
export async function updateSettings(patch: Partial<Settings>) {
  const next = { ...$state.snapshot(settingsStore.store), ...patch };
  settingsStore.store = next;
  await commands.setSettings(next);
}
