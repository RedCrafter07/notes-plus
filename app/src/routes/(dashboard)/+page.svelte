<script lang="ts">
  import FileBrowser from "#lib/components/FileBrowser.svelte";
  import JotNotes from "#lib/components/JotNotes.svelte";
  import NoteCard from "#lib/components/NoteCard.svelte";
  import { loadNotebooks, pinnedStore, problemsStore, recentStore } from "#lib/state/fsStore.svelte.ts";
  import { commands } from "#lib/platform/index.ts";
  import type { NotebooksLocation } from "#lib/tauri/bindings.ts";
  import { jotStore } from "#lib/state/jotStore.svelte.ts";
  import { clearRecent, openNotebook, removeRecent } from "#lib/library/actions.svelte.ts";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import {
    IconAlertTriangle,
    IconChevronRight,
    IconClock,
    IconFolder,
    IconPinFilled,
    IconRefresh,
  } from "@tabler/icons-svelte";
  import { updater } from "#lib/library/updater.svelte.ts";
  import { popupManager } from "#lib/state/popupManager.svelte.ts";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";

  const recentNotes = $derived(recentStore.store);
  const pinnedNotes = $derived(pinnedStore.store);
  let folderLocation = $state<NotebooksLocation | null>(null);
  let reconnecting = $state(false);

  $effect(() => {
    void commands.getNotebooksLocation().then((loc) => {
      folderLocation = loc;
    });
  });

  async function reconnectFolder() {
    reconnecting = true;
    try {
      const next = await commands.grantNotebooksAccess();
      if (!next) return;
      folderLocation = next;
      await loadNotebooks();
      popupManager.add({ type: "success", message: `Connected to ${next.label}.` });
    } finally {
      reconnecting = false;
    }
  }
  const grid = "grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3";

  $effect(() => {
    jotStore.load();

    return () => {
      jotStore.save();
    };
  });
</script>

<div class="container mx-auto flex flex-col gap-4 h-full">
  {#if folderLocation?.needs_permission}
    <div class="flex flex-row flex-wrap gap-3 items-center p-3 rounded-xl border-2 border-primary/50 bg-primary/10">
      <IconFolder class="text-primary shrink-0" />
      <span class="flex-1 min-w-60">
        <span class="font-semibold">Reconnect notebooks folder “{folderLocation.label}”?</span>
        <span class="text-content-2">
          Your browser needs permission again after reloading to read and save notes there.
        </span>
      </span>
      <button
        type="button"
        disabled={reconnecting}
        class="h-10 px-4 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
        onclick={reconnectFolder}
      >
        Grant access
      </button>
    </div>
  {/if}
  {#if updater.supported && settingsStore.store.update_checks === null}
    <!-- Asked once; the answer can be changed in Settings > About. -->
    <div class="flex flex-row flex-wrap gap-3 items-center p-3 rounded-xl border-2 border-primary/50 bg-primary/10">
      <IconRefresh class="text-primary shrink-0" />
      <span class="flex-1 min-w-60">
        <span class="font-semibold">Check for updates when the app starts?</span>
        <span class="text-content-2">
          One small request to GitHub; nothing is installed without you. You can change this in Settings > About.
        </span>
      </span>
      <button
        class="h-10 px-4 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all"
        onclick={async () => {
          await updateSettings({ update_checks: true });
          updater.check(false);
        }}
      >
        Check automatically
      </button>
      <button
        class="h-10 px-4 rounded-xl text-content-2 hover:bg-overlay/30 font-semibold active:scale-95 transition-all"
        onclick={() => updateSettings({ update_checks: false })}
      >
        Don't check
      </button>
    </div>
  {:else if updater.status === "available" && updater.update}
    <button
      class="flex flex-row gap-3 items-center p-3 rounded-xl border-2 border-primary/50 bg-primary/10 text-left hover:bg-primary/20 active:scale-[0.99] transition-all"
      onclick={() => goto(`${resolve("/(dashboard)/settings")}#about`)}
    >
      <IconRefresh class="text-primary shrink-0" />
      <span class="flex-1">
        <span class="font-semibold">RedNotes Plus {updater.update.version} is available.</span>
        <span class="text-content-2">See what's new and install it.</span>
      </span>
      <IconChevronRight class="text-content-3 shrink-0" />
    </button>
  {/if}
  {#if pinnedNotes.length > 0}
    <div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
      <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
        <IconPinFilled /> Pinned
      </h3>
      <div class={grid}>
        {#each pinnedNotes as e (e.file.path)}
          <NoteCard file={e.file} external={e.external} onclick={() => openNotebook(e.file)} />
        {/each}
      </div>
    </div>
  {/if}

  <div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
    <div class="flex flex-row items-center gap-2">
      <h3 class="text-xl flex flex-row gap-2 items-center font-semibold flex-1">
        <IconClock /> Recent files
      </h3>
      {#if recentNotes.length > 0}
        <button
          class="h-10 px-3 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all"
          onclick={clearRecent}
          title="Clear the list (the notebooks stay)"
        >
          Clear recent
        </button>
      {/if}
    </div>
    {#if recentNotes.length > 0}
      <div class={grid}>
        {#each recentNotes as e (e.file.path)}
          <NoteCard
            file={e.file}
            external={e.external}
            onclick={() => openNotebook(e.file)}
            onremove={() => removeRecent(e.file.path)}
          />
        {/each}
      </div>
    {:else}
      <p class="text-content-2">
        Notebooks you open show up here.
      </p>
    {/if}
  </div>

  <JotNotes />

  <div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
    {#if problemsStore.store.length > 0}
      {@const n = problemsStore.store.length}
      <button
        class="flex flex-row gap-3 items-center p-3 rounded-xl border-2 border-destructive/60 bg-destructive/10 text-left hover:bg-destructive/20 active:scale-[0.99] transition-all"
        onclick={() => goto(resolve("/(dashboard)/problems"))}
      >
        <IconAlertTriangle class="text-destructive shrink-0" />
        <span class="flex-1">
          <span class="font-semibold">{n} {n === 1 ? "note can't" : "notes can't"} be opened.</span>
          <span class="text-content-2">See what's wrong and what you can do.</span>
        </span>
        <IconChevronRight class="text-content-3 shrink-0" />
      </button>
    {/if}
    <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
      <IconFolder /> Browse files
    </h3>
    <FileBrowser />
  </div>
</div>
