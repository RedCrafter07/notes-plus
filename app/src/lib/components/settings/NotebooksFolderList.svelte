<script lang="ts">
  import { IconAlertTriangle, IconFolderMinus, IconFolderOpen } from "@tabler/icons-svelte";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { listTarget } from "#lib/util/gridNav.ts";
  import type { NotebooksFolderEntry } from "#lib/tauri/bindings.ts";

  /*
   * The known notebooks folders as a radio list (docs/agents/style.md, "Folder
   * list"). Only the radio part chooses; the icon buttons sit beside it, so the
   * radio holds no controls. Up and Down move the focus; Enter or Space chooses,
   * since choosing starts a change of folder that asks what to do with the
   * notebooks, so the arrow keys must not choose.
   */

  const {
    folders,
    busy,
    canOpen,
    onchoose,
    onopen,
    onremove,
  }: {
    folders: NotebooksFolderEntry[];
    /** A folder change is running: no row can be chosen, nothing can be removed. */
    busy: boolean;
    /** Whether the system file manager can show a folder. */
    canOpen: boolean;
    onchoose: (folder: NotebooksFolderEntry) => void;
    onopen: (folder: NotebooksFolderEntry) => void;
    onremove: (folder: NotebooksFolderEntry) => void;
  } = $props();

  let radios: HTMLButtonElement[] = [];

  function onkeydown(e: KeyboardEvent) {
    const from = radios.indexOf(e.target as HTMLButtonElement);
    if (from < 0 || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    radios[listTarget(radios.length, from, e.key)]?.focus();
  }

  function choose(folder: NotebooksFolderEntry) {
    if (busy || !folder.exists || folder.active) return;
    onchoose(folder);
  }
</script>

<div
  class="flex flex-col gap-2"
  role="radiogroup"
  tabindex="-1"
  aria-label={t("settings.saving.folder.list.aria")}
  {onkeydown}
>
  {#each folders as folder, i (folder.path ?? "")}
    {@const name = folder.path === null ? t("settings.saving.folder.default") : folder.label}
    {@const blocked = busy || !folder.exists}
    <div
      class={[
        "flex flex-row items-center gap-1 pr-1 rounded-xl border-2 transition-colors",
        folder.active ? "border-primary bg-primary/15" : "border-content-1/10 bg-base-1",
        !folder.exists && "opacity-60",
      ]}
    >
      <button
        bind:this={radios[i]}
        type="button"
        role="radio"
        aria-checked={folder.active}
        aria-disabled={blocked || undefined}
        class={[
          "flex flex-1 min-w-0 flex-row items-center gap-3 px-3 py-2.5 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
          blocked ? "cursor-not-allowed" : "cursor-pointer",
        ]}
        onclick={() => choose(folder)}
      >
        <span
          class={[
            "w-5 h-5 shrink-0 grid place-items-center rounded-full border-2",
            folder.active ? "border-primary" : "border-content-3",
          ]}
        >
          {#if folder.active}
            <span class="w-2.5 h-2.5 rounded-full bg-primary"></span>
          {/if}
        </span>
        <span class="flex flex-col flex-1 min-w-0">
          <span class="flex flex-row items-center gap-2 min-w-0 font-semibold">
            <span class="truncate">{name}</span>
            {#if !folder.exists}
              <IconAlertTriangle size={16} class="shrink-0 text-warning" />
              <span class="shrink-0 text-sm font-semibold text-warning">{t("settings.saving.folder.list.not-found")}</span>
            {/if}
          </span>
          <span class="text-xs text-content-3 truncate select-text">{folder.full_path}</span>
        </span>
        {#if folder.notebooks !== null}
          <span class="shrink-0 text-xs tabular-nums text-content-2">
            {t("settings.saving.folder.list.count", { n: folder.notebooks })}
          </span>
        {/if}
      </button>
      {#if canOpen && folder.exists}
        <button
          type="button"
          disabled={busy}
          title={t("settings.saving.folder.open")}
          aria-label={t("settings.saving.folder.open")}
          class="w-9 h-9 shrink-0 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 active:scale-90 transition-all disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          onclick={() => onopen(folder)}
        >
          <IconFolderOpen size={18} />
        </button>
      {/if}
      {#if folder.path !== null && !folder.active}
        <button
          type="button"
          disabled={busy}
          title={t("settings.saving.folder.list.remove-title")}
          aria-label={t("settings.saving.folder.list.remove")}
          class="w-9 h-9 shrink-0 grid place-items-center rounded-lg text-content-3 hover:text-destructive hover:bg-destructive/10 active:scale-90 transition-all disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          onclick={() => onremove(folder)}
        >
          <IconFolderMinus size={18} />
        </button>
      {/if}
    </div>
  {/each}
</div>
