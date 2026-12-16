<script lang="ts">
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { closeWindow } from "#lib/state/tabManager.svelte.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import Overlay from "./Overlay.svelte";

  let visible = $derived(overlayManager.open === "close-unsaved");
</script>

<Overlay
  {visible}
  title={t("common.unsaved-close.title")}
  closeCb={() => {
    overlayManager.close();
  }}
  minHeight
>
  <p>{t("common.unsaved-close.body")}</p>

  <div class="flex flex-row gap-2 w-full">
    <button
      class="bg-transparent border-2 focus:not-hover:bg-success/10 border-success text-success hover:text-success-content hover:bg-success p-2 rounded-xl flex-1 transition-all focus:outline-none"
      tabindex="0"
      onclick={() => {
        overlayManager.close();
      }}
    >
      {t("common.unsaved-close.return")}
    </button>
    <button
      class="bg-transparent hover:bg-destructive border-2 focus:not-hover:bg-destructive/10 border-destructive text-destructive hover:text-destructive-content p-2 rounded-xl flex-1 transition-all focus:outline-none"
      onclick={async () => {
        await closeWindow();
      }}
    >
      {t("common.unsaved-close.close-anyway")}
    </button>
  </div>
</Overlay>
