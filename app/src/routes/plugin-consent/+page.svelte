<script lang="ts">
  import { IconAlertTriangle, IconPuzzle } from "@tabler/icons-svelte";
  import { onMount } from "svelte";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { commands } from "#lib/platform/index.ts";
  import type { PluginInfo } from "#lib/tauri/bindings.ts";

  /*
   * The question `enable_plugin` asks, in a window of its own (see
   * `plugins.rs`): plugins never load here, and Rust only takes an answer
   * from this window's label.
   */
  let plugin = $state<PluginInfo | null>(null);
  let cancel = $state<HTMLButtonElement>();

  onMount(async () => {
    plugin = await commands.pluginConsentRequest();
    // Enter or Space on a fresh window must not enable anything.
    cancel?.focus();
  });

  const answer = (enable: boolean) => commands.answerPluginConsent(enable);
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape") void answer(false);
  }}
/>

<div class="h-screen flex flex-col bg-base-1 text-content-1 border border-content-1/10 select-none">
  <div data-tauri-drag-region class="flex items-center gap-3 px-5 pt-5 pb-3">
    <div class="w-11 h-11 shrink-0 grid place-items-center rounded-xl bg-primary/15 text-primary pointer-events-none">
      <IconPuzzle />
    </div>
    <div class="min-w-0 pointer-events-none">
      <h1 class="text-2xl font-display font-semibold">{t("settings.consent.title")}</h1>
      {#if plugin}
        <p class="text-sm text-content-2 truncate">
          {plugin.name}{plugin.version && ` ${plugin.version}`}{plugin.author && ` ${t("settings.consent.by", { author: plugin.author })}`}
        </p>
      {/if}
    </div>
  </div>

  <div class="flex-1 flex flex-col gap-3 px-5 overflow-y-auto">
    {#if plugin?.description}
      <p class="text-sm text-content-2">{plugin.description}</p>
    {/if}
    <div class="flex gap-3 p-3 rounded-xl bg-warning/15 border border-warning/30 text-sm">
      <IconAlertTriangle class="shrink-0 text-warning" size={20} />
      <p>{t("settings.consent.warning")}</p>
    </div>
    <p class="text-xs text-content-3">
      {t("settings.consent.only-if")}
    </p>
  </div>

  <div class="flex justify-end gap-2 p-4">
    <button
      bind:this={cancel}
      class="h-10 px-3 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all"
      onclick={() => answer(false)}
    >
      {t("settings.consent.cancel")}
    </button>
    <button
      class="h-10 px-4 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all disabled:opacity-45"
      disabled={!plugin}
      onclick={() => answer(true)}
    >
      {t("settings.consent.enable")}
    </button>
  </div>
</div>
