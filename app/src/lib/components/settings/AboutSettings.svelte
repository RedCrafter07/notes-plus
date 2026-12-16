<script lang="ts">
  import { capabilities, shell } from "#lib/platform/index.ts";
  import {
    IconBrandGithub,
    IconCheck,
    IconCopy,
    IconDownload,
    IconInfoCircle,
    IconLicense,
    IconRefresh,
  } from "@tabler/icons-svelte";
  import Switch from "#lib/components/Switch.svelte";
  import LicencesOverlay, { LICENCES_OVERLAY } from "#lib/components/settings/LicencesOverlay.svelte";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { searchTerms } from "#lib/i18n/searchTerms.ts";
  import { matchesSetting } from "#lib/library/settingsSearch.ts";
  import { updater } from "#lib/library/updater.svelte.ts";
  import { parseReleaseNotes } from "#lib/library/releaseNotes.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import type { UpdateSupport } from "#lib/tauri/bindings.ts";
  import { appVersion, COMMIT, debugInfo, DEV_BUILD } from "#lib/util/buildInfo.ts";

  let {
    query = "",
    hasMatch = $bindable(true),
  }: {
    query?: string;
    hasMatch?: boolean;
  } = $props();

  const UNSUPPORTED = $derived<Record<Exclude<UpdateSupport, "supported">, string>>({
    dev_build: t("settings.about.updates.unsupported.dev"),
    package_manager: t("settings.about.updates.unsupported.package"),
    portable: t("settings.about.updates.unsupported.portable"),
    unsupported: t("settings.about.updates.unsupported.other"),
  });

  const REPO = "https://github.com/RedCrafter07/notes-plus";
  const cleanCommit = COMMIT.replace(/-dirty$/, "");

  let copied = $state(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(await debugInfo());
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      /* clipboard not available */
    }
  }

  // Search matches the English and the current-language text (`searchTerms`).
  const showAbout = $derived(
    matchesSetting(
      query,
      ...searchTerms(
        "settings.category.about",
        "settings.about.version",
        "settings.about.commit",
        "settings.about.build",
        "settings.about.debug",
        "settings.about.source",
        "settings.about.licences",
      ),
      "RedNotes Plus",
      "GitHub",
      "Licenses",
    ),
  );
  const showUpdates = $derived(
    capabilities.updater &&
      matchesSetting(
        query,
        ...searchTerms(
          "settings.category.about",
          "settings.about.updates",
          "settings.about.updates.auto.label",
          "settings.about.updates.auto.description",
        ),
      ),
  );
  const visible = $derived(showAbout || showUpdates);
  $effect(() => {
    hasMatch = visible;
  });
</script>

{#if visible}
  <section id="about" class="scroll-mt-4 flex flex-col gap-6">
    {#if showAbout}
      <div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconInfoCircle /> {t("settings.category.about")}
        </h3>
        <div class="flex flex-col gap-1">
          <span class="text-2xl font-semibold">RedNotes Plus</span>
          <span class="text-content-2">{t("settings.about.tagline")}</span>
        </div>
        <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 w-fit select-text">
          <dt class="text-content-3">{t("settings.about.version")}</dt>
          <dd class="font-mono">{#await appVersion() then v}{v}{/await}</dd>
          <dt class="text-content-3">{t("settings.about.commit")}</dt>
          <dd class="font-mono">
            {#if cleanCommit === "unknown"}
              {t("settings.about.commit-unknown")}
            {:else}
              <button
                class="text-primary hover:underline"
                title={t("settings.about.commit-link")}
                onclick={() => shell.openUrl(`${REPO}/commit/${cleanCommit}`)}
              >
                {COMMIT}
              </button>
            {/if}
          </dd>
          <dt class="text-content-3">{t("settings.about.build")}</dt>
          <dd>
            {DEV_BUILD
              ? t("settings.about.build.dev")
              : updater.support === "portable"
                ? t("settings.about.build.portable")
                : t("settings.about.build.release")}
          </dd>
        </dl>
        <div class="flex flex-row flex-wrap gap-2">
          <button
            class="h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 border-primary text-primary hover:bg-primary hover:text-base-1 font-semibold active:scale-95 transition-all"
            title={t("settings.about.debug.title")}
            onclick={copy}
          >
            {#if copied}<IconCheck size={20} /> {t("settings.about.copied")}{:else}<IconCopy size={20} /> {t("settings.about.debug")}{/if}
          </button>
          <button
            class="h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 border-content-1/15 text-content-1 hover:bg-overlay/30 active:scale-95 transition-all"
            onclick={() => shell.openUrl(REPO)}
          >
            <IconBrandGithub size={20} /> {t("settings.about.source")}
          </button>
          <button
            class="h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 border-content-1/15 text-content-1 hover:bg-overlay/30 active:scale-95 transition-all"
            onclick={() => overlayManager.push(LICENCES_OVERLAY)}
          >
            <IconLicense size={20} /> {t("settings.about.licences")}
          </button>
        </div>
      </div>
    {/if}

    {#if showUpdates}
      <div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconRefresh /> {t("settings.about.updates")}
        </h3>
        {#if updater.support === undefined}
          <p class="text-content-2">…</p>
        {:else if updater.support !== "supported"}
          <p class="text-content-2">{UNSUPPORTED[updater.support]}</p>
        {:else}
          <Switch
            id="update-checks"
            label={t("settings.about.updates.auto.label")}
            description={t("settings.about.updates.auto.description")}
            checked={settingsStore.store.update_checks === true}
            onChange={(v) => updateSettings({ update_checks: v })}
          />
          <div class="flex flex-col gap-3">
            {#if updater.status === "available" || updater.status === "downloading" || updater.status === "installing"}
              {@const u = updater.update!}
              <div class="flex flex-col gap-2 p-3 rounded-xl border-2 border-primary/50 bg-primary/10">
                <span class="font-semibold">{t("settings.about.update.available", { version: u.version })}</span>
                {#if u.body?.trim()}
                  {@const notes = parseReleaseNotes(u.body)}
                  <details open class="text-sm text-content-2">
                    <summary class="cursor-pointer select-none font-semibold text-content-1">{t("settings.about.update.notes")}</summary>
                    <div class="mt-2 flex flex-col gap-2 max-h-64 overflow-y-auto pr-1 select-text">
                      {#each notes as block}
                        {#if block.kind === "heading"}
                          <p class="text-xs font-semibold uppercase tracking-wide text-content-3 pt-1">
                            {block.text}
                          </p>
                        {:else if block.kind === "list"}
                          <ul class="list-disc pl-5 flex flex-col gap-1">
                            {#each block.items as item}
                              <li>
                                {#each item as part}
                                  {#if part.kind === "bold"}
                                    <strong class="font-semibold text-content-1">{part.text}</strong>
                                  {:else if part.kind === "code"}
                                    <code class="px-1 py-0.5 rounded bg-base-2 text-xs font-mono text-content-1">{part.text}</code>
                                  {:else}
                                    {part.text}
                                  {/if}
                                {/each}
                              </li>
                            {/each}
                          </ul>
                        {:else}
                          <p>
                            {#each block.parts as part}
                              {#if part.kind === "bold"}
                                <strong class="font-semibold text-content-1">{part.text}</strong>
                              {:else if part.kind === "code"}
                                <code class="px-1 py-0.5 rounded bg-base-2 text-xs font-mono text-content-1">{part.text}</code>
                              {:else}
                                {part.text}
                              {/if}
                            {/each}
                          </p>
                        {/if}
                      {/each}
                    </div>
                  </details>
                {/if}
                {#if updater.status === "available"}
                  <button
                    class="h-11 px-4 w-fit flex flex-row gap-2 items-center rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all"
                    onclick={() => updater.install()}
                  >
                    <IconDownload size={20} /> {t("settings.about.update.install")}
                  </button>
                  <span class="text-sm text-content-3">{t("settings.about.update.saved")}</span>
                {:else}
                  <div class="h-2 rounded-full bg-base-3 overflow-hidden" role="progressbar" aria-label={t("settings.about.update.progress")}>
                    <div
                      class={["h-full bg-primary transition-all", updater.progress === undefined && "animate-pulse w-full"]}
                      style:width={updater.progress === undefined ? undefined : `${updater.progress * 100}%`}
                    ></div>
                  </div>
                  <span class="text-sm text-content-2">
                    {updater.status === "downloading"
                      ? t("settings.about.update.downloading")
                      : t("settings.about.update.installing")}
                  </span>
                {/if}
              </div>
            {/if}
            <div class="flex flex-row flex-wrap gap-3 items-center">
              <button
                class="h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 border-primary text-primary hover:bg-primary hover:text-base-1 font-semibold active:scale-95 transition-all disabled:opacity-50 disabled:pointer-events-none"
                disabled={updater.status === "checking" || updater.status === "downloading" || updater.status === "installing"}
                onclick={() => updater.check(true)}
              >
                <IconRefresh size={20} class={updater.status === "checking" ? "animate-spin" : undefined} />
                {t("settings.about.update.check")}
              </button>
              {#if updater.status === "up-to-date"}
                <span class="flex flex-row gap-1 items-center text-content-2"><IconCheck size={18} /> {t("settings.about.update.latest")}</span>
              {:else if updater.status === "error"}
                <span class="text-destructive text-sm select-text" title={updater.error}>
                  {t("settings.about.update.error")}
                </span>
              {/if}
            </div>
            <p class="text-sm text-content-3">
              {t("settings.about.update.privacy")}
            </p>
          </div>
        {/if}
      </div>
    {/if}
  </section>
{/if}

<LicencesOverlay />
