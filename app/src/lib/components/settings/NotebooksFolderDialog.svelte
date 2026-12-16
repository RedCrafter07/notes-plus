<script module lang="ts">
  import type { NotebooksFolderSummary } from "#lib/tauri/bindings.ts";

  /** Its `overlayManager` name. */
  export const NOTEBOOKS_FOLDER_OVERLAY = "notebooks-folder";

  /** A folder change that waits for the user to choose what happens to the notebooks. */
  export interface FolderChangeRequest {
    /** The folder to switch to, or `null` for the default one. */
    target: string | null;
    summary: NotebooksFolderSummary;
  }
</script>

<script lang="ts">
  import { IconLoader2 } from "@tabler/icons-svelte";
  import Overlay from "#lib/components/Overlay.svelte";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import type { NotebooksTransfer } from "#lib/tauri/bindings.ts";

  /*
   * Shown when the notebooks folder changes and the old folder holds notebooks.
   * Settings owns the change; this only asks what to do with the notebooks.
   */

  const {
    request,
    busy,
    onchoose,
    oncancel,
  }: {
    request: FolderChangeRequest | null;
    /** The choice being carried out, while the change runs. */
    busy: NotebooksTransfer | null;
    onchoose: (transfer: NotebooksTransfer) => void;
    oncancel: () => void;
  } = $props();

  const visible = $derived(overlayManager.open === NOTEBOOKS_FOLDER_OVERLAY && request !== null);
  // Moving closes the originals, so an open notebook would save the old file back.
  const blockedMove = $derived((request?.summary.open_count ?? 0) > 0);

  const choices = $derived<{ transfer: NotebooksTransfer; label: string; hint: string; working: string }[]>([
    {
      transfer: "Move",
      label: t("settings.saving.folder.transfer.move"),
      hint: t("settings.saving.folder.transfer.move-hint"),
      working: t("settings.saving.folder.transfer.moving"),
    },
    {
      transfer: "Copy",
      label: t("settings.saving.folder.transfer.copy"),
      hint: t("settings.saving.folder.transfer.copy-hint"),
      working: t("settings.saving.folder.transfer.copying"),
    },
    {
      transfer: "Keep",
      label: t("settings.saving.folder.transfer.keep"),
      hint: t("settings.saving.folder.transfer.keep-hint"),
      working: t("settings.saving.folder.transfer.switching"),
    },
  ]);
</script>

<Overlay
  {visible}
  title={t("settings.saving.folder.transfer.title")}
  closeCb={() => {
    if (busy === null) oncancel();
  }}
  minHeight
>
  {#if request}
    <div class="flex flex-col gap-4">
      <p>{t("settings.saving.folder.transfer.body", { n: request.summary.current_count })}</p>
      {#if request.summary.target_count > 0}
        <p class="text-sm text-content-2">
          {t("settings.saving.folder.transfer.target-has", { n: request.summary.target_count })}
        </p>
      {/if}

      <div class="flex flex-col gap-2">
        {#each choices as choice (choice.transfer)}
          <button
            type="button"
            disabled={busy !== null || (choice.transfer === "Move" && blockedMove)}
            class="flex flex-col items-start gap-0.5 w-full p-3 rounded-xl border-2 border-content-1/10 text-left hover:bg-overlay/30 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100"
            onclick={() => onchoose(choice.transfer)}
          >
            <span class="flex flex-row items-center gap-2 font-semibold">
              {#if busy === choice.transfer}
                <IconLoader2 size={18} class="animate-spin motion-reduce:animate-none" />
                {choice.working}
              {:else}
                {choice.label}
              {/if}
            </span>
            <span class="text-sm text-content-2">{choice.hint}</span>
          </button>
        {/each}
      </div>

      {#if blockedMove}
        <p class="text-sm text-content-2">{t("settings.saving.folder.transfer.move-blocked")}</p>
      {/if}

      <div class="flex flex-row justify-end">
        <button
          type="button"
          disabled={busy !== null}
          class="h-10 px-3 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 font-semibold active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-45 disabled:cursor-not-allowed"
          onclick={oncancel}
        >
          {t("settings.saving.folder.transfer.cancel")}
        </button>
      </div>
    </div>
  {/if}
</Overlay>
