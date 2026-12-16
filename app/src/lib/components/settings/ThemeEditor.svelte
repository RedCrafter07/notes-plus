<script lang="ts">
  import {
    IconAlertTriangle,
    IconArrowBackUp,
    IconChevronDown,
    IconChevronRight,
    IconCopy,
    IconFileExport,
    IconTrash,
  } from "@tabler/icons-svelte";
  import { onDestroy } from "svelte";
  import ColorPicker from "#lib/components/ColorPicker.svelte";
  import Input from "#lib/components/Input.svelte";
  import Overlay from "#lib/components/Overlay.svelte";
  import SegmentedControl from "#lib/components/SegmentedControl.svelte";
  import type { SegmentOption } from "#lib/components/segmented.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import type { MessageKey } from "#lib/i18n/en.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import {
    cleanThemeName,
    contrastWarnings,
    effectiveColors,
    THEME_GROUPS,
    THEME_TOKENS,
    tokenLabel,
    withColor,
  } from "#lib/theme/theme.ts";
  import type { CustomTheme, ThemeScheme } from "#lib/tauri/bindings.ts";

  /*
   * The editor of a theme: its name, dark or light, the warnings about
   * contrast, and every colour. Changes show at once, because the store is
   * set before the file is written; the write waits for a pause, so a colour
   * dragged through the picker is saved once. A built-in theme is read-only:
   * its colours are shown, and "Duplicate to edit" makes a custom copy.
   */

  let {
    theme,
    readonly = false,
    onduplicate,
    onexport,
    ondelete,
  }: {
    theme: CustomTheme;
    readonly?: boolean;
    onduplicate: () => void;
    onexport?: () => void;
    ondelete?: () => void;
  } = $props();

  const CONFIRM = "appearance-delete-theme";
  /** How long the file waits after the last change before it is written. */
  const SAVE_PAUSE_MS = 400;

  const btn =
    "h-10 px-3 flex items-center gap-2 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  const btnDanger =
    "h-10 px-3 flex items-center gap-2 rounded-xl text-content-2 hover:text-destructive hover:bg-destructive/10 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  const btnConfirm =
    "h-10 px-4 rounded-xl bg-destructive text-destructive-content font-semibold active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  const btnPrimary =
    "h-10 px-4 flex items-center gap-2 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";

  /** The token being edited (its picker is open), or `null`. */
  let open = $state<string | null>(null);
  // The colour list is long and rarely needed, so it starts folded.
  let coloursOpen = $state(false);
  const changedCount = $derived(Object.keys(theme.colors).length);
  let nameDraft = $state(theme.name);
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const colors = $derived(effectiveColors(theme.colors));
  const warnings = $derived(contrastWarnings(theme.colors));

  const SCHEME_OPTIONS = $derived<SegmentOption<ThemeScheme>[]>([
    { id: "dark", label: t("settings.appearance.scheme.dark") },
    { id: "light", label: t("settings.appearance.scheme.light") },
  ]);

  /** Shows the change in the settings store now, and writes the file after a pause. */
  function change(next: Partial<CustomTheme>) {
    const current = settingsStore.store.custom_themes.find((t) => t.id === theme.id);
    if (!current) return;
    const updated = { ...$state.snapshot(current), ...next };
    settingsStore.store = {
      ...$state.snapshot(settingsStore.store),
      custom_themes: settingsStore.store.custom_themes.map((t) => (t.id === theme.id ? updated : t)),
    };
    pending = true;
    clearTimeout(timer);
    timer = setTimeout(write, SAVE_PAUSE_MS);
  }

  /** Writes the themes held in the store, if a change is waiting. */
  function write() {
    clearTimeout(timer);
    timer = undefined;
    if (!pending) return;
    pending = false;
    void updateSettings({ custom_themes: $state.snapshot(settingsStore.store).custom_themes });
  }

  // A theme that is replaced or closed must not keep a change waiting.
  onDestroy(write);

  function setColor(name: string, hex: string | null) {
    change({ colors: withColor(theme.colors, name, hex) });
  }

  function commitName() {
    const name = cleanThemeName(nameDraft);
    nameDraft = name;
    if (name !== theme.name) change({ name });
  }

  function askDelete() {
    overlayManager.push(CONFIRM);
  }

  function confirmDelete() {
    clearTimeout(timer);
    pending = false;
    overlayManager.close();
    ondelete?.();
  }

  /** The label key of a contrast warning's token. */
  function label(name: string): MessageKey {
    return tokenLabel(name);
  }

  /** A ratio rounded down, so a value shown as 4.5 is never below it. */
  function ratioText(ratio: number): string {
    return (Math.floor(ratio * 10) / 10).toFixed(1);
  }

  const rowBtn =
    "min-h-11 min-w-0 flex-1 flex flex-row items-center gap-3 px-3 py-2 rounded-xl text-left text-sm hover:bg-overlay/20 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  const rowStatic = "min-h-11 min-w-0 flex-1 flex flex-row items-center gap-3 px-3 py-2 text-sm";
</script>

{#snippet swatchRow(label: MessageKey, hex: string)}
  <span class="w-6 h-6 shrink-0 rounded-full border border-content-1/20" style:background={hex}></span>
  <span class="min-w-0 flex-1 truncate text-content-1">{t(label)}</span>
  <span class="text-xs tabular-nums text-content-3">{hex}</span>
{/snippet}

<div class="flex flex-col gap-4 pt-4 border-t border-content-1/10">
  {#if readonly}
    <div class="flex flex-row flex-wrap items-start gap-6">
      <div class="flex min-w-0 flex-col gap-1">
        <span class="text-sm font-semibold text-content-2">{t("settings.appearance.name")}</span>
        <span class="px-3 py-2 text-content-1">{theme.name}</span>
      </div>
      <div class="flex flex-col gap-1">
        <span class="text-sm font-semibold text-content-2">{t("settings.appearance.scheme.label")}</span>
        <span class="px-3 py-2 text-content-1">
          {theme.scheme === "light" ? t("settings.appearance.scheme.light") : t("settings.appearance.scheme.dark")}
        </span>
      </div>
    </div>
    <p class="text-sm text-content-2">{t("settings.appearance.built-in.hint")}</p>
    <div class="flex flex-row flex-wrap gap-2">
      <button type="button" class={btnPrimary} onclick={onduplicate}>
        <IconCopy size={18} />{t("settings.appearance.duplicate-to-edit")}
      </button>
    </div>
  {:else}
    <div class="flex flex-row flex-wrap items-end gap-3">
      <div class="flex min-w-48 flex-1 flex-col gap-1">
        <label for="appearance-theme-name" class="text-sm font-semibold text-content-2">
          {t("settings.appearance.name")}
        </label>
        <Input
          id="appearance-theme-name"
          bind:value={nameDraft}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </div>
      <div class="flex flex-col gap-1">
        <span class="text-sm font-semibold text-content-2">{t("settings.appearance.scheme.label")}</span>
        <SegmentedControl
          kind="radio"
          label={t("settings.appearance.scheme.label")}
          class="w-fit bg-base-1"
          options={SCHEME_OPTIONS}
          value={theme.scheme}
          onchange={(scheme) => change({ scheme })}
        />
      </div>
    </div>

    <div class="flex flex-row flex-wrap gap-2">
      <button type="button" class={btn} onclick={onduplicate}>
        <IconCopy size={18} />{t("settings.appearance.duplicate")}
      </button>
      <button type="button" class={btn} onclick={onexport}>
        <IconFileExport size={18} />{t("settings.appearance.export")}
      </button>
      <button type="button" class={btnDanger} onclick={askDelete}>
        <IconTrash size={18} />{t("settings.appearance.delete")}
      </button>
    </div>

  {/if}

  {#if warnings.length > 0}
    <div class="flex flex-col gap-2 p-3 rounded-xl bg-warning/15">
      <span class="flex flex-row items-center gap-2 text-sm font-semibold text-warning">
        <IconAlertTriangle size={18} />{t("settings.appearance.contrast.heading")}
      </span>
      <ul class="flex flex-col gap-1 text-sm text-content-1">
        {#each warnings as w (w.text + w.background)}
          <li>
            {t("settings.appearance.contrast", {
              text: t(label(w.text)),
              background: t(label(w.background)),
              ratio: ratioText(w.ratio),
              min: w.min,
            })}
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  <button
    type="button"
    class="flex flex-row items-center gap-2 h-9 px-1 rounded-lg text-sm font-semibold text-content-2 hover:text-content-1 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    aria-expanded={coloursOpen}
    onclick={() => (coloursOpen = !coloursOpen)}
  >
    {#if coloursOpen}<IconChevronDown size={18} />{:else}<IconChevronRight size={18} />{/if}
    {t("settings.appearance.colors")}
    {#if !readonly && changedCount > 0}
      <span class="text-xs font-normal text-content-3">{t("settings.appearance.colors.changed", { count: changedCount })}</span>
    {/if}
  </button>

  {#if coloursOpen}
  {#each THEME_GROUPS as group (group.id)}
    <div class="flex flex-col gap-2">
      <h4 class="text-xs font-semibold uppercase tracking-wide text-content-3">{t(group.label)}</h4>
      <div class="flex flex-col rounded-xl bg-base-2 p-1">
        {#each THEME_TOKENS.filter((token) => token.group === group.id) as token (token.name)}
          {@const hex = colors[token.name]}
          {@const changed = token.name in theme.colors}
          {@const expanded = open === token.name}
          <div class="flex flex-col">
            <div class="flex flex-row items-center gap-1">
              {#if readonly}
                <div class={rowStatic}>{@render swatchRow(token.label, hex)}</div>
              {:else}
                <button
                  type="button"
                  class={rowBtn}
                  aria-expanded={expanded}
                  onclick={() => (open = expanded ? null : token.name)}
                >
                  {@render swatchRow(token.label, hex)}
                </button>
                {#if changed}
                  <button
                    type="button"
                    class="w-9 h-9 shrink-0 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 active:scale-90 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    title={t("settings.appearance.reset")}
                    aria-label={t("settings.appearance.reset")}
                    onclick={() => setColor(token.name, null)}
                  >
                    <IconArrowBackUp size={18} />
                  </button>
                {/if}
              {/if}
            </div>
            {#if expanded}
              <div class="px-3 pb-3 pt-1">
                <ColorPicker bind:value={() => hex, (v) => setColor(token.name, v)} />
              </div>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  {/each}
  {/if}
</div>

<Overlay
  visible={overlayManager.open === CONFIRM}
  closeCb={() => overlayManager.close()}
  title={t("settings.appearance.delete-ask.title", { name: theme.name })}
>
  <p>{t("settings.appearance.delete-ask.body")}</p>
  <div class="flex flex-row justify-end gap-2">
    <button type="button" class={btn} onclick={() => overlayManager.close()}>
      {t("settings.appearance.cancel")}
    </button>
    <button type="button" class={btnConfirm} onclick={confirmDelete}>
      {t("settings.appearance.delete-ask.action")}
    </button>
  </div>
</Overlay>
