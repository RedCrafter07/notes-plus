<script module lang="ts">
  /** Its `overlayManager` name. */
  export const LICENCES_OVERLAY = "licences";
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { IconChevronDown, IconExternalLink, IconSearch } from "@tabler/icons-svelte";
  import Overlay from "#lib/components/Overlay.svelte";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { matchesLicence, type LicenceData } from "#lib/licenses/licenseList.ts";
  import { shell } from "#lib/platform/index.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { gridArrowKey } from "#lib/util/gridNav.ts";

  /*
   * The third-party licence list, from `licenses.json` (`bun run licenses`).
   * About opens it through overlayManager. The JSON is read when it first
   * opens, and each row opens its own licence texts.
   */

  const visible = $derived(overlayManager.open === LICENCES_OVERLAY);
  const WEB_URL = /^https?:\/\//;

  // Raw text, parsed here: TypeScript does not have to infer the JSON's type.
  let data = $state.raw<LicenceData>();
  let query = $state("");
  /** Expanded rows, by `ecosystem:name@version`. */
  let expanded = $state.raw(new Set<string>());
  let search = $state<HTMLInputElement>();
  let rows = $state<HTMLElement>();
  /** The control that opened the overlay; focus goes back there on closing. */
  let opener: HTMLElement | null = null;

  const shown = $derived.by(() => {
    if (!data) return [];
    const q = query.trim();
    return q ? data.packages.filter((p) => matchesLicence(p, q)) : data.packages;
  });

  async function load() {
    const text = (await import("#lib/licenses/licenses.json?raw")).default;
    data = JSON.parse(text) as LicenceData;
  }

  function toggle(key: string) {
    const next = new Set(expanded);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    expanded = next;
  }

  function close() {
    if (overlayManager.open === LICENCES_OVERLAY) overlayManager.close();
  }

  // Opening starts with an empty search and the list collapsed; closing hands
  // focus back to whatever opened the overlay.
  $effect(() => {
    const shownNow = visible;
    untrack(() => {
      if (!shownNow) {
        const returnTo = opener;
        opener = null;
        if (returnTo?.isConnected) returnTo.focus();
        return;
      }
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      query = "";
      expanded = new Set();
      if (!data) void load();
      queueMicrotask(() => search?.focus());
    });
  });
</script>

<Overlay title={t("settings.licences.title")} closeCb={close} {visible}>
  <!-- Stays at the top while the list scrolls under it. -->
  <div class="sticky -top-4 z-10 shrink-0 -mx-4 -mt-4 px-4 pt-4 pb-1 bg-base-1 flex flex-col gap-1">
    <label
      class="flex flex-row items-center gap-3 px-4 h-11 rounded-xl bg-base-2 border border-content-1/10 focus-within:ring-2 focus-within:ring-primary"
    >
      <IconSearch size={20} class="text-content-3 shrink-0" />
      <input
        bind:this={search}
        bind:value={query}
        class="flex-1 min-w-0 h-full bg-transparent text-base focus:outline-none"
        placeholder={t("settings.licences.search")}
        aria-label={t("settings.licences.search")}
        onkeydown={(e) => {
          if (e.key !== "ArrowDown") return;
          e.preventDefault();
          rows?.querySelector<HTMLElement>("[data-cell]")?.focus();
        }}
      />
    </label>
    <p class="px-1 text-xs text-content-3 tabular-nums" aria-live="polite">
      {#if data}
        {shown.length === data.packages.length
          ? t("settings.licences.count", { n: data.packages.length })
          : t("settings.licences.count-of", { shown: shown.length, total: data.packages.length })}
      {:else}
        {t("settings.licences.loading")}
      {/if}
    </p>
  </div>

  {#if data}
    {@const texts = data.texts}
    <!-- Up and Down move between the rows (`gridArrowKey`); the rows are the buttons. -->
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <ul bind:this={rows} class="flex flex-col gap-1" onkeydown={gridArrowKey}>
      {#each shown as p (`${p.ecosystem}:${p.name}@${p.version}`)}
        {@const key = `${p.ecosystem}:${p.name}@${p.version}`}
        {@const isOpen = expanded.has(key)}
        <li class={["rounded-xl", isOpen && "bg-base-2"]}>
          <button
            type="button"
            data-cell
            aria-expanded={isOpen}
            onclick={() => toggle(key)}
            class="w-full min-h-11 flex flex-row items-center gap-3 px-3 py-2 rounded-xl text-left hover:bg-overlay/30 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span class="flex-1 min-w-0 flex flex-col">
              <span class="truncate text-sm font-semibold">{p.name}</span>
              <span class="text-xs text-content-3 tabular-nums">{p.version}</span>
            </span>
            <span class="max-w-[45%] truncate text-sm text-content-2">{p.licence ?? t("settings.licences.no-licence")}</span>
            <IconChevronDown size={18} class={`shrink-0 text-content-3 transition-transform ${isOpen ? "rotate-180" : ""}`} />
          </button>

          {#if isOpen}
            <div class="px-3 pb-3 flex flex-col gap-3 text-sm select-text">
              {#if p.authors.length}
                <p class="text-content-2"><span class="text-content-3">{t("settings.licences.authors")}</span> {p.authors.join(", ")}</p>
              {/if}
              {#if p.repository && WEB_URL.test(p.repository)}
                {@const repository = p.repository}
                <button
                  type="button"
                  class="h-10 px-3 w-fit flex flex-row items-center gap-2 rounded-xl text-content-2 hover:text-content-1 hover:bg-overlay/30 active:scale-95 transition-all"
                  onclick={() => shell.openUrl(repository)}
                >
                  <IconExternalLink size={18} /> {t("settings.licences.repository")}
                </button>
              {/if}
              {#if p.note}
                <p class="text-content-2">{p.note}</p>
              {/if}
              {#each p.files as file (file.name)}
                <div class="flex flex-col gap-1">
                  <span class="text-xs font-semibold text-content-3">{file.name}</span>
                  <pre
                    class="max-h-64 overflow-y-auto p-3 rounded-xl bg-base-1 font-mono text-xs whitespace-pre-wrap break-words select-text">{texts[file.text]}</pre>
                </div>
              {/each}
              {#if p.files.length === 0}
                <p class="text-content-3">{t("settings.licences.no-file")}</p>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if shown.length === 0}
      <p class="text-sm text-content-3">{t("settings.licences.none-match")}</p>
    {/if}
  {:else}
    <p class="text-sm text-content-3">{t("settings.licences.loading")}</p>
  {/if}
</Overlay>
