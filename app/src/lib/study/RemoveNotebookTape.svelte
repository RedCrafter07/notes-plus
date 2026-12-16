<script lang="ts">
  import Overlay from "../components/Overlay.svelte";
  import { removeTapesFromPages } from "#lib/editor/tape.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { confirmRemoveNotebookTape, REMOVE_NOTEBOOK_TAPE } from "./removeTape.ts";

  let visible = $derived(overlayManager.open === REMOVE_NOTEBOOK_TAPE);
  // Counted while the dialog is open, so the question matches what the confirm removes.
  let removal = $derived(visible ? removeTapesFromPages(contentManager.pages) : undefined);
  let count = $derived(removal?.cardIds.length ?? 0);

  const btn =
    "h-10 px-3 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  const btnConfirm =
    "h-10 px-4 rounded-xl bg-destructive text-destructive-content font-semibold active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
</script>

<Overlay
  {visible}
  title={t("pages.remove-tape.title", { n: count })}
  closeCb={() => overlayManager.close()}
  minHeight
>
  <p>
    {#if removal && removal.kept > 0}
      {t("pages.remove-tape.kept", { n: removal.kept })}
    {/if}
    {t("pages.remove-tape.undo")}
  </p>

  <div class="flex flex-row justify-end gap-2 w-full">
    <button class={btn} onclick={() => overlayManager.close()}>{t("pages.remove-tape.cancel")}</button>
    <button class={btnConfirm} onclick={confirmRemoveNotebookTape}>{t("pages.remove-tape.confirm")}</button>
  </div>
</Overlay>
