/*
 * What a running plugin registered, told apart from the app's own items by
 * the `plugin:<id>:` prefix `makeApi` (plugins.ts) gives every id. Pure, so
 * Settings → Plugins can list them and tests can check the prefix rule.
 */

export function pluginIdPrefix(pluginId: string): string {
  return `plugin:${pluginId}:`;
}

/** The items whose id belongs to `pluginId`; built-ins and other plugins are left out. */
export function ownedBy<T extends { id: string }>(items: readonly T[], pluginId: string): T[] {
  const prefix = pluginIdPrefix(pluginId);
  return items.filter((item) => item.id.startsWith(prefix));
}

/**
 * What Settings shows for an item: its label (a getter is read now), or its id
 * without the prefix when it has none.
 */
export function registrationName(
  item: { id: string; label?: string | (() => string) },
  pluginId: string,
): string {
  const label = typeof item.label === "function" ? item.label() : item.label;
  return label || item.id.slice(pluginIdPrefix(pluginId).length);
}
