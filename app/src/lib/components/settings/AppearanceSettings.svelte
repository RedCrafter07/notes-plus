<script lang="ts">
  import { IconFileImport, IconPalette, IconPlus } from "@tabler/icons-svelte";
  import ThemeEditor from "./ThemeEditor.svelte";
  import { pickFiles } from "#lib/editor/import/image.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { searchTerms } from "#lib/i18n/searchTerms.ts";
  import { matchesSetting } from "#lib/library/settingsSearch.ts";
  import { commands } from "#lib/platform/index.ts";
  import { popupManager } from "#lib/state/popupManager.svelte.ts";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import {
    BUILT_IN_THEMES,
    duplicateTheme,
    effectiveColors,
    MAX_CUSTOM_THEMES,
    MOCHA_NAME,
    MOCHA_THEME_ID,
    newThemeId,
    takenThemeIds,
    themeFromJson,
    themeToJson,
  } from "#lib/theme/theme.ts";
  import type { CustomTheme } from "#lib/tauri/bindings.ts";

  let {
    query = "",
    hasMatch = $bindable(true),
  }: {
    query?: string;
    hasMatch?: boolean;
  } = $props();

  /** The colours shown on each card, as a strip: surfaces, text and accents. */
  const SWATCHES = ["base-1", "base-3", "content-1", "primary", "info", "destructive"];

  const btn =
    "h-10 px-3 flex items-center gap-2 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-45 disabled:cursor-not-allowed disabled:pointer-events-none";
  const groupHeading = "text-xs font-semibold uppercase tracking-wide text-content-3";
  const cardGrid = "grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2";

  const themes = $derived(settingsStore.store.custom_themes);
  const active = $derived(settingsStore.store.theme);
  /** The custom theme in use; `undefined` while a built-in one is. */
  const activeTheme = $derived(themes.find((theme) => theme.id === active));
  /** The theme in use, built in or custom: what the editor shows. */
  const shown = $derived(activeTheme ?? BUILT_IN_THEMES.find((theme) => theme.id === active));
  const full = $derived(themes.length >= MAX_CUSTOM_THEMES);

  /** The built-in themes, Mocha first, grouped by scheme as the list shows them. */
  const builtInDark = BUILT_IN_THEMES.filter((theme) => theme.scheme === "dark");
  const builtInLight = BUILT_IN_THEMES.filter((theme) => theme.scheme === "light");

  // Search matches the English and the current-language text (`searchTerms`).
  const visible = $derived(
    matchesSetting(
      query,
      ...searchTerms(
        "settings.category.appearance",
        "settings.appearance.theme.label",
        "settings.appearance.theme.description",
      ),
      "colour color theme dark light nord dracula gruvbox tokyo latte macchiato frappe rose pine dawn solarized",
    ),
  );
  $effect(() => {
    hasMatch = visible;
  });

  /** Writes the themes (and the one in use). Settings are one object, so the rest is kept. */
  function save(customThemes: CustomTheme[], theme: string = active) {
    void updateSettings({ custom_themes: $state.snapshot(customThemes) as CustomTheme[], theme });
  }

  function limitReached() {
    popupManager.add({ type: "warning", message: t("settings.appearance.limit", { n: MAX_CUSTOM_THEMES }) });
  }

  function select(id: string) {
    if (id !== active) void updateSettings({ theme: id });
  }

  /** A copy of `source` under a new name, in use; Mocha (`null`) copies to a theme with no colours of its own. */
  function copy(source: CustomTheme | null) {
    if (full) return limitReached();
    const id = newThemeId(takenThemeIds(themes));
    const name = t("settings.appearance.copy-of", { name: source?.name ?? MOCHA_NAME });
    save([...themes, duplicateTheme(source, id, name)], id);
  }

  function remove(id: string) {
    save(
      themes.filter((theme) => theme.id !== id),
      active === id ? MOCHA_THEME_ID : active,
    );
  }

  async function importTheme() {
    if (full) return limitReached();
    const [file] = await pickFiles(".json,application/json");
    if (!file) return;
    let parsed: ReturnType<typeof themeFromJson>;
    try {
      parsed = themeFromJson(await file.text());
    } catch (e) {
      popupManager.add({ type: "destructive", message: t("settings.appearance.import-failed", { reason: String(e) }) });
      return;
    }
    if (!parsed) {
      popupManager.add({ type: "destructive", message: t("settings.appearance.import-invalid") });
      return;
    }
    const id = newThemeId(takenThemeIds(themes));
    save([...themes, { id, ...parsed }], id);
    popupManager.add({ type: "success", message: t("settings.appearance.imported", { name: parsed.name }) });
  }

  /** The theme file as base64 UTF-8, which the platform's export command takes. */
  function base64Utf8(text: string): string {
    let binary = "";
    for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
    return btoa(binary);
  }

  async function exportTheme(theme: CustomTheme) {
    const base = theme.name.replace(/[\\/:*?"<>|]/g, "-").trim() || "theme";
    await commands.exportFile(base64Utf8(themeToJson(theme)), `${base}.json`, t("settings.appearance.file-type"), "json");
  }
</script>

{#snippet themeCard(card: CustomTheme, builtIn: boolean)}
  {@const on = active === card.id}
  {@const colors = effectiveColors(card.colors)}
  <button
    type="button"
    role="radio"
    aria-checked={on}
    onclick={() => select(card.id)}
    class={[
      "flex flex-col gap-2 p-2 rounded-xl border-2 text-left text-content-1 transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
      on ? "border-primary bg-primary/15" : "border-content-1/10 bg-base-1 hover:bg-overlay/20",
    ]}
  >
    <span class="flex h-8 overflow-hidden rounded-lg border border-content-1/10" aria-hidden="true">
      {#each SWATCHES as name (name)}
        <span class="flex-1" style:background={colors[name]}></span>
      {/each}
    </span>
    <span class="flex flex-row items-baseline gap-2 min-w-0 px-0.5">
      <span class="min-w-0 truncate text-sm font-semibold">{card.name}</span>
      {#if builtIn}
        <span class="shrink-0 text-xs text-content-3">{t("settings.appearance.built-in")}</span>
      {/if}
    </span>
  </button>
{/snippet}

{#if visible}
  <section id="appearance" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
    <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
      <IconPalette /> {t("settings.category.appearance")}
    </h3>

    <div class="flex flex-col gap-2">
      <span class="text-sm font-semibold text-content-2">{t("settings.appearance.theme.label")}</span>
      <div role="radiogroup" aria-label={t("settings.appearance.theme.label")} class="flex flex-col gap-4">
        <div class="flex flex-col gap-2">
          <h4 class={groupHeading}>{t("settings.appearance.scheme.dark")}</h4>
          <div class={cardGrid}>
            {#each builtInDark as theme (theme.id)}
              {@render themeCard(theme, true)}
            {/each}
          </div>
        </div>
        <div class="flex flex-col gap-2">
          <h4 class={groupHeading}>{t("settings.appearance.scheme.light")}</h4>
          <div class={cardGrid}>
            {#each builtInLight as theme (theme.id)}
              {@render themeCard(theme, true)}
            {/each}
          </div>
        </div>
        <div class="flex flex-col gap-2">
          <h4 class={groupHeading}>{t("settings.appearance.your-themes")}</h4>
          {#if themes.length > 0}
            <div class={cardGrid}>
              {#each themes as theme (theme.id)}
                {@render themeCard(theme, false)}
              {/each}
            </div>
          {:else}
            <p class="text-sm text-content-3">{t("settings.appearance.your-themes.empty")}</p>
          {/if}
        </div>
      </div>
    </div>

    <div class="flex flex-row flex-wrap gap-2">
      <button type="button" class={btn} disabled={full} onclick={() => copy(shown ?? null)}>
        <IconPlus size={18} />{t("settings.appearance.new")}
      </button>
      <button type="button" class={btn} disabled={full} onclick={importTheme}>
        <IconFileImport size={18} />{t("settings.appearance.import")}
      </button>
    </div>

    {#if shown}
      {#key shown.id}
        <ThemeEditor
          theme={shown}
          readonly={!activeTheme}
          onduplicate={() => copy(shown)}
          onexport={activeTheme ? () => exportTheme(activeTheme) : undefined}
          ondelete={activeTheme ? () => remove(activeTheme.id) : undefined}
        />
      {/key}
    {/if}
  </section>
{/if}
