<script lang="ts">
  import { capabilities, commands, shell } from "#lib/platform/index.ts";
  import {
    IconAlertTriangle,
    IconCircleCheck,
    IconFileAlert,
    IconFileBroken,
    IconFileUnknown,
    IconFolderOpen,
    IconLock,
    IconRefresh,
    IconTrash,
    IconVersions,
  } from "@tabler/icons-svelte";
  import { loadNotebooks, problemsStore } from "#lib/state/fsStore.svelte.ts";
  import { popupManager } from "#lib/state/popupManager.svelte.ts";
  import type { FileProblem, ProblemKind } from "#lib/tauri/bindings.ts";
  import { t } from "#lib/i18n/index.svelte.ts";

  /*
   * Note files in the notebooks folder that could not be opened, each with a
   * plain explanation, the technical detail folded away, and what can be done:
   * show the file in the system file manager, or move it to the trash.
   */

  const KINDS: Record<
    ProblemKind,
    { title: string; advice: string; icon: typeof IconFileAlert; keep?: boolean }
  > = {
    newer_version: {
      get title() {
        return t("library.problem.newer-version.title");
      },
      get advice() {
        return t("library.problem.newer-version.advice");
      },
      icon: IconVersions,
      keep: true,
    },
    unknown_version: {
      get title() {
        return t("library.problem.unknown-version.title");
      },
      get advice() {
        return t("library.problem.unknown-version.advice");
      },
      icon: IconFileUnknown,
    },
    damaged: {
      get title() {
        return t("library.problem.damaged.title");
      },
      get advice() {
        return t("library.problem.damaged.advice");
      },
      icon: IconFileBroken,
    },
    not_a_note: {
      get title() {
        return t("library.problem.not-a-note.title");
      },
      get advice() {
        return t("library.problem.not-a-note.advice");
      },
      icon: IconFileAlert,
    },
    unreadable: {
      get title() {
        return t("library.problem.unreadable.title");
      },
      get advice() {
        return t("library.problem.unreadable.advice");
      },
      icon: IconLock,
    },
  };

  let busy = $state(false);
  /** The card whose "Move to trash" has been pressed once; it asks again. */
  let confirming = $state<string>();
  let confirmTimer: ReturnType<typeof setTimeout> | undefined;

  async function refresh() {
    busy = true;
    try {
      await loadNotebooks();
    } finally {
      busy = false;
    }
  }

  async function reveal(p: FileProblem) {
    try {
      await shell.revealItemInDir(p.path);
    } catch (e) {
      popupManager.add({ type: "destructive", message: t("library.reveal.failed", { error: String(e) }) });
    }
  }

  async function trash(p: FileProblem) {
    // Two taps instead of a dialog: quick with a pen, still hard to hit by accident.
    if (confirming !== p.path) {
      confirming = p.path;
      clearTimeout(confirmTimer);
      confirmTimer = setTimeout(() => (confirming = undefined), 4000);
      return;
    }
    confirming = undefined;
    if (await commands.trashNoteFile(p.path)) {
      popupManager.add({
        type: "success",
        message: capabilities.systemTrash
          ? t("library.trash.done", { title: p.name })
          : t("library.trash.deleted", { title: p.name }),
      });
      await refresh();
    }
  }
</script>

<div class="container mx-auto flex flex-col gap-4">
  <div class="flex flex-row items-start gap-4 p-4 rounded-xl bg-base-2">
    <div class="flex-1 flex flex-col gap-1">
      <h1 class="text-xl flex flex-row gap-2 items-center font-semibold">
        <IconAlertTriangle class="text-destructive" /> {t("library.problems.title")}
      </h1>
      <p class="text-content-2">
        {t("library.problems.intro")}
        {#if capabilities.systemTrash}
          {t("library.problems.trash-restorable")}
        {:else}
          {t("library.problems.trash-final")}
        {/if}
      </p>
    </div>
    <button
      class="h-11 px-4 shrink-0 flex flex-row gap-2 items-center rounded-xl border-2 border-content-1/15 text-content-2 hover:text-content-1 hover:bg-overlay/30 active:scale-95 transition-all disabled:opacity-50"
      onclick={refresh}
      disabled={busy}
    >
      <IconRefresh size={20} class={busy ? "animate-spin" : ""} /> {t("library.problems.check")}
    </button>
  </div>

  {#each problemsStore.store as p (p.path)}
    {@const kind = KINDS[p.kind]}
    {@const Icon = kind.icon}
    <article
      class="flex flex-col gap-3 p-4 rounded-xl border-2 border-destructive/60 bg-destructive/10"
      aria-label="{kind.title}: {p.name}"
    >
      <div class="flex flex-row gap-3 items-start">
        <div class="w-11 h-11 shrink-0 grid place-items-center rounded-xl bg-destructive/20 text-destructive">
          <Icon />
        </div>
        <div class="flex-1 min-w-0 flex flex-col">
          <span class="text-sm font-semibold text-destructive">{kind.title}</span>
          <span class="text-lg font-semibold truncate" title={p.name}>{p.name}</span>
          <span class="text-sm text-content-3 font-mono truncate" title={p.path}>{p.path}</span>
        </div>
      </div>

      <p class="text-content-2">{kind.advice}</p>

      <details class="group rounded-lg bg-base-3/60 px-3 py-2">
        <summary class="cursor-pointer text-sm text-content-3 select-none">{t("library.problems.details")}</summary>
        <p class="mt-2 text-sm font-mono text-content-2 break-words select-text">{p.detail}</p>
      </details>

      <div class="flex flex-row flex-wrap gap-2">
        {#if capabilities.revealInFolder}
          <button
            class="h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 border-content-1/15 text-content-1 hover:bg-overlay/30 active:scale-95 transition-all"
            onclick={() => reveal(p)}
          >
            <IconFolderOpen size={20} /> {t("library.problems.show")}
          </button>
        {/if}
        <button
          class={[
            "h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 active:scale-95 transition-all",
            confirming === p.path
              ? "bg-destructive border-destructive text-destructive-content"
              : "border-destructive/60 text-destructive hover:bg-destructive/20",
          ]}
          onclick={() => trash(p)}
          title={kind.keep ? t("library.problem.newer-version.hint") : undefined}
        >
          <IconTrash size={20} />
          {#if capabilities.systemTrash}
            {confirming === p.path ? t("library.problems.confirm-trash") : t("library.menu.trash")}
          {:else}
            {confirming === p.path ? t("library.problems.confirm-delete") : t("library.problems.delete")}
          {/if}
        </button>
      </div>
    </article>
  {:else}
    <div class="flex flex-col items-center gap-2 p-10 rounded-xl bg-base-2 text-center">
      <IconCircleCheck size={40} class="text-success" />
      <p class="text-lg font-semibold">{t("library.problems.none-title")}</p>
      <p class="text-content-3">{t("library.problems.none-text")}</p>
    </div>
  {/each}
</div>
