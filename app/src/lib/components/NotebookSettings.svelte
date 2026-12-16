<script lang="ts">
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { IconBooks, IconFileExport, IconHistory, IconPalette, IconPin, IconPinFilled, IconShare } from "@tabler/icons-svelte";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { collabManager } from "#lib/collab/collabManager.svelte.ts";
  import { capabilities } from "#lib/platform/index.ts";
  import { isPinned, libraryDialog, openNoteFile, setPinned } from "#lib/library/actions.svelte.ts";
  import { showVersionHistory } from "#lib/library/versions.svelte.ts";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import Input from "./Input.svelte";
  import Overlay from "./Overlay.svelte";
  import { t } from "#lib/i18n/index.svelte.ts";
  import FolderPicker from "./FolderPicker.svelte";
  import TagInput from "./TagInput.svelte";
  import { allTags, normalizeTags } from "#lib/library/tags.ts";
  import { fsStore } from "#lib/state/fsStore.svelte.ts";

  let visible = $derived(overlayManager.open === "notebook-settings");
  const tab = $derived(tabManager.tab);
  // Title, folder and tags are the note's own data; a view-only guest cannot change them.
  const editable = $derived(!collabManager.isViewOnlyTab(tab));
  const pinned = $derived(!!tab?.path && isPinned(tab.path));
  const secondary =
    "border-2 flex flex-row gap-2 items-center justify-center w-full border-content-1/10 text-content-2 hover:bg-overlay/30 hover:text-content-1 p-3 rounded-xl font-semibold transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none";

  function openDialog(kind: "saveToLibrary" | "share") {
    if (!tab) return;
    overlayManager.close();
    libraryDialog.current = { kind, tab };
  }

  function chooseCover() {
    const file = tab && openNoteFile(tab);
    if (!file) return;
    overlayManager.close();
    libraryDialog.current = { kind: "cover", file };
  }

  let titleSnapshot = $state(contentManager.title);

  $effect(() => {
    contentManager.id;

    titleSnapshot = contentManager.title;
  });

  function handleTitleBlur() {
    titleSnapshot = titleSnapshot.trim();

    if (titleSnapshot.length > 0) {
      contentManager.title = titleSnapshot;
      // tabManager.current = contentManager.export();
    } else {
      titleSnapshot = contentManager.title;
    }
  }
</script>

<Overlay
  closeCb={() => {
    overlayManager.close();
  }}
  {visible}
  title={t("pages.notebook-settings.title")}
>
  <div class={["flex flex-col gap-2 transition-opacity", !editable && "opacity-45"]} inert={!editable}>
    <Input
      label={t("pages.notebook-settings.title-label")}
      id="notebook-title"
      bind:value={titleSnapshot}
      onBlur={handleTitleBlur}
      placeholder={t("pages.notebook-settings.title-placeholder")}
    />
  </div>

  {#if tab?.external}
    <!-- The folder only means something inside the library. -->
    <div class="flex flex-col gap-2 p-3 rounded-xl bg-base-3">
      <p class="text-sm text-content-2">
        {t("pages.notebook-settings.external")}
      </p>
      <button class={secondary} onclick={() => openDialog("saveToLibrary")}>
        <IconBooks /> {t("pages.notebook-settings.save-to-library")}
      </button>
    </div>
  {:else}
    <div class={["transition-opacity", !editable && "opacity-45"]} inert={!editable}>
      <FolderPicker
        id="folder-picker-notebook"
        bind:value={contentManager.folder}
      />
    </div>
  {/if}

  <div class={["transition-opacity", !editable && "opacity-45"]} inert={!editable}>
    <TagInput
      id="notebook-settings-tags"
      tags={contentManager.tags}
      suggestions={allTags(fsStore.store.allFiles)}
      onChange={(t) => (contentManager.tags = normalizeTags(t))}
    />
  </div>

  <button
    class="border-2 flex flex-row gap-2 items-center justify-center w-full border-primary text-primary hover:bg-primary hover:text-base-1 p-3 rounded-xl font-bold tracking-wider transition-all active:scale-95"
    onclick={() => {
      overlayManager.close();
      goto(resolve("/export/[id]", { id: contentManager.id }));
    }}
  >
    <IconFileExport /> {t("pages.notebook-settings.export")}
  </button>
  <div class="grid grid-cols-2 gap-2">
    <button class={secondary} onclick={() => openDialog("share")}>
      <IconShare /> {t("pages.notebook-settings.share")}
    </button>
    <button
      class={secondary}
      disabled={!tab?.path}
      title={tab?.path ? undefined : t("pages.save-first")}
      onclick={() => tab?.path && setPinned(tab.path, !pinned)}
    >
      {#if pinned}<IconPinFilled /> {t("pages.notebook-settings.unpin")}{:else}<IconPin /> {t("pages.notebook-settings.pin")}{/if}
    </button>
    <button
      class={[secondary, !capabilities.versionHistory && "col-span-2"]}
      disabled={!tab?.path || !editable}
      title={tab?.path ? undefined : t("pages.save-first")}
      onclick={chooseCover}
    >
      <IconPalette /> {t("pages.notebook-settings.cover")}
    </button>
    {#if capabilities.versionHistory}
      <button
        class={secondary}
        disabled={!tab?.path}
        title={tab?.path ? undefined : t("pages.save-first")}
        onclick={() => {
          if (!tab?.path) return;
          overlayManager.close();
          showVersionHistory(tab.path, tab.note.meta.title);
        }}
      >
        <IconHistory /> {t("pages.notebook-settings.version-history")}
      </button>
    {/if}
  </div>
</Overlay>
