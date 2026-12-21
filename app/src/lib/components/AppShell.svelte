<script lang="ts">
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { page } from "$app/state";
  import { hold, motionMs } from "#lib/util/motion.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { updater } from "#lib/library/updater.svelte.ts";
  import { capabilities, commands, events, platformWindow } from "#lib/platform/index.ts";
  import type { OpenData, PluginInstalled } from "#lib/tauri/bindings.ts";
  import { timeout } from "#lib/util/timeout.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import Modals from "./Modals.svelte";
  import PageOverview from "./PageOverview.svelte";
  import { popupManager } from "#lib/state/popupManager.svelte.ts";
  import ErrorPanel from "./ErrorPanel.svelte";
  import NotebookDialogs from "./NotebookDialogs.svelte";
  import VersionHistory from "./VersionHistory.svelte";
  import CropDialog from "./CropDialog.svelte";
  import StudyReview from "../study/StudyReview.svelte";
  import RemoveNotebookTape from "../study/RemoveNotebookTape.svelte";
  import CollabDialog from "#lib/collab/CollabDialog.svelte";
  import { cropDialog } from "#lib/editor/state/cropDialog.svelte.ts";
  import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
  import { setStylus } from "#lib/editor/stylus.ts";
  import { dispatchPinch } from "#lib/editor/pinchWheel.ts";
  import ContextMenu from "./ContextMenu.svelte";
  import Tooltip from "./Tooltip.svelte";
  import Tabs from "#lib/components/Tabs.svelte";
  import { closeWindow, tabManager } from "#lib/state/tabManager.svelte.ts";
  import { goToPage, openNotes } from "#lib/util/notes.svelte.ts";
  import Popups from "#lib/components/Popups.svelte";
  import NotificationCenter from "#lib/components/NotificationCenter.svelte";
  import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
  import { titleBar } from "#lib/state/titleBar.svelte.ts";
  import { defaultsStore } from "#lib/state/defaultsStore.svelte.ts";
  import { listenAll } from "#lib/util/listeners.ts";
  import { jotStore } from "#lib/state/jotStore.svelte.ts";
  import { linkedNotes } from "#lib/state/linkedNotes.svelte.ts";
  import { handleDialog } from "#lib/util/dialog.ts";
  import QuickOpen from "#lib/palette/QuickOpen.svelte";
  import { palette } from "#lib/palette/palette.svelte.ts";
  import { commandRegistry } from "#lib/commands/registry.svelte.ts";
  import { openSettingsSection, registerBuiltinCommands } from "#lib/commands/builtin.ts";
  import { registerBuiltinSlots } from "#lib/slots/builtin.ts";
  import { pluginsLoaded, startPlugins } from "#lib/plugins/plugins.ts";
  import { installNotice } from "#lib/plugins/installNotice.ts";
  import DropOverlay from "#lib/components/DropOverlay.svelte";
  import { handleDroppedFiles } from "#lib/editor/import/drop.ts";
  import { useAutosave } from "#lib/editor/autosave.svelte.ts";
  import { saveTab } from "#lib/editor/handleSave.svelte.ts";
  import { clearTextLayouts } from "#lib/editor/text.ts";
  import { clearTextBounds } from "#lib/editor/blocks.ts";
  import { textEditor } from "#lib/editor/state/textEditor.svelte.ts";
  import { mathEditor } from "#lib/editor/state/mathEditor.svelte.ts";
  import { invalidateInk } from "#lib/editor/render/scheduler.ts";
  import { enablePenWindowDrag } from "#lib/util/penWindowDrag.ts";
  import { installUnloadGuard } from "#lib/editor/unloadGuard.ts";
  import { followAppearance, settleAppearance } from "#lib/theme/appearance.svelte.ts";

  const { children } = $props();

  useAutosave();

  // Web: closing or reloading the page skips the close request below, so the
  // guard saves on hide and asks before leaving with unsaved work.
  $effect(() => {
    if (!capabilities.unloadGuard) return;
    return installUnloadGuard(window, {
      tabs: () => tabManager.tabs,
      autosave: () => settingsStore.store.autosave,
      save: (tab) => {
        void saveTab(tab, { silent: true, quick: true });
      },
    });
  });

  // Errors outside rendering (e.g. a failed async action behind a button)
  // never reach a <svelte:boundary>. Say so instead of failing silently.
  onMount(() => {
    let last = "";
    let lastAt = 0;
    const report = (reason: unknown) => {
      console.error(reason);
      const message = reason instanceof Error ? reason.message : String(reason);
      // The same error in a burst (e.g. per pointer move) is shown once.
      if (message === last && Date.now() - lastAt < 3000) return;
      last = message;
      lastAt = Date.now();
      popupManager.add({ type: "destructive", message: t("shell.app.error-toast", { message }) });
    };
    const onRejection = (e: PromiseRejectionEvent) => report(e.reason);
    const onError = (e: ErrorEvent) => report(e.error ?? e.message);
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("error", onError);
    return () => {
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("error", onError);
    };
  });

  /*
   * Single unified keyboard dispatcher through `commandRegistry`, replacing
   * the former split listeners in AppShell and editor/shortcuts.
   */
  onMount(() => {
    const unregister = registerBuiltinCommands({ quit });
    const unregisterSlots = registerBuiltinSlots();
    // After the built-ins, so they are there for plugins to sit beside.
    const stopPlugins = startPlugins();
    const onKeydown = (e: KeyboardEvent) => {
      const scope = page.route.id?.startsWith("/edit") && tabManager.tab ? "editor" : "dashboard";
      const modalOpen =
        palette.open ||
        popupManager.centerOpen ||
        !!cropDialog.current ||
        overlayManager.open !== undefined;
      commandRegistry.handleKeydown(e, { scope, modalOpen });
    };
    window.addEventListener("keydown", onKeydown);
    return () => {
      window.removeEventListener("keydown", onKeydown);
      unregister();
      unregisterSlots();
      stopPlugins();
    };
  });

  // Text is measured with the note font; re-measure once it has loaded.
  onMount(() => {
    document.fonts?.ready.then(() => {
      clearTextLayouts();
      clearTextBounds();
      invalidateInk();
    });
  });

  onMount(() => {
    // Window-scoped: a plain `listen` also hears events Rust sends to other
    // windows (`emit_to`), so a file dropped on one would open in every one.
    const listeners = listenAll(
      events.open((payload) => openNote(payload)),
      // Registered before ready(): a window only owns a file once it has opened one.
      events.goToPage((payload) => goToPage(payload.path, payload.page_id)),
      events.stylusState(setStylus),
      events.pinchZoom(dispatchPinch),
      events.droppedFiles((payload) => handleDroppedFiles(payload)),
      events.pluginInstalled((payload) => announcePluginInstall(payload)),
      events.settingsUpdate((payload) => {
        settingsStore.store = payload;
      }),
      linkedNotes.init(),
      jotStore.listen(),
    );

    (async () => {
      // Listening first: ready() emits the files passed on the command line.
      await listeners.ready;
      await timeout(50);
      // Settings first, so the tab bar matches the window's title bar (which
      // the backend created from the same setting) before ready() shows it.
      settingsStore.store = await commands.getSettings();
      settleAppearance();
      titleBar.init();
      // ready() also emits files from "Open with"; a plugin's file type needs
      // its importer registered by then, or it is refused as unknown.
      await pluginsLoaded(3000);
      await commands.ready();
      defaultsStore.store = await commands.getDefaults();
      await jotStore.load();
      await updater.init();
    })();

    return listeners.stop;
  });

  // The colour theme of this window follows the settings (see `theme/appearance.svelte.ts`).
  onMount(() => followAppearance());

  // Follow the title bar setting when it is changed at runtime.
  $effect(() => {
    titleBar.follow(settingsStore.store.system_title_bar);
  });

  $effect(() => {
    const contextMenuEvent = (e: PointerEvent) => e.preventDefault();

    // We use capture: true to ensure it catches the event before anything else
    document.addEventListener("contextmenu", contextMenuEvent, {
      capture: true,
    });
    const stopPenDrag = enablePenWindowDrag();

    const listeners = listenAll(
      platformWindow.onCloseRequested(async (preventDefault) => {
        preventDefault();
        await quit();
      }),
      events.dialogEvent((payload) => handleDialog(payload)),
    );

    return () => {
      stopPenDrag();
      document.removeEventListener("contextmenu", contextMenuEvent, {
        capture: true,
      });
      listeners.stop();
    };
  });

  async function quit() {
    mathEditor.commit(true);
    await mathEditor.settled();
    textEditor.commit();
    await jotStore.save();

    // Wait for any saves already in flight so we don't drop them or exit mid-write.
    await Promise.all(tabManager.tabs.map((t) => t.savePromise).filter(Boolean));

    if (settingsStore.store.autosave)
      await Promise.all(
        tabManager.tabs.filter((t) => t.unsaved && !t.unfiled).map((t) => saveTab(t, { silent: true })),
      );

    if (tabManager.tabs.some((t) => t.unsaved)) {
      overlayManager.setOpen("close-unsaved");
      return;
    }

    await closeWindow();
  }

  /** A file dropped on the window or passed on the command line. */
  function openNote(data: OpenData) {
    openNotes([data]);
  }

  /** A `.rnpp` this window was given (double-click, drop, "Open with") was installed or failed. */
  function announcePluginInstall(payload: PluginInstalled) {
    popupManager.add({
      ...installNotice(payload),
      action: { label: t("shell.app.open-settings"), onClick: () => openSettingsSection("plugins") },
    });
  }
  const hideChrome = $derived(canvasManager.focusMode && !!page.route.id?.startsWith("/edit"));

  // Leaving the editor always brings the chrome back.
  $effect(() => {
    if (!page.route.id?.startsWith("/edit") && canvasManager.focusMode) {
      canvasManager.focusMode = false;
    }
  });
</script>

<!-- Capture phase: the canvas and popups may stop these events. -->
<svelte:window
  onkeydowncapture={(e) => {
    if (e.key === "Tab") document.documentElement.dataset.tabbing = "";
  }}
  onpointerdowncapture={() => delete document.documentElement.dataset.tabbing}
/>

<div class="h-screen bg-base-3 text-content-1">
  <DropOverlay />
  <QuickOpen />
  <Modals />
  <NotebookDialogs />
  <VersionHistory />
  <CropDialog />
  <StudyReview />
  <RemoveNotebookTape />
  <CollabDialog />
  <ContextMenu />
  <Tooltip />
  <div class="flex flex-col h-full">
    {#if !hideChrome}
      <Tabs />
    {/if}
    <div class={["flex-1 relative min-h-0", !hideChrome && "border-t border-content-1/10"]}>
      <!--
        One grid cell, so the page being replaced and the new one lie on top of
        each other while the new one fades in. Keyed on the route id, not the
        path, so moving between notebooks keeps the editor mounted.
        `isolate` gives each page its own stacking context, so the z-index of an
        old page's toolbars cannot rise above the new page.
      -->
      <div class="h-full grid grid-cols-1 grid-rows-1 overflow-hidden">
        {#key page.route.id}
          <div
            class="col-start-1 row-start-1 h-full min-h-0 overflow-y-auto isolate"
            in:fade={{ duration: motionMs(180) }}
            out:hold={{ duration: motionMs(180) }}
          >
            <svelte:boundary onerror={(e) => console.error(e)}>
              {@render children()}
              {#snippet failed(error, reset)}
                <ErrorPanel {error} {reset} where={t("shell.error.where-page")} />
              {/snippet}
            </svelte:boundary>
          </div>
        {/key}
      </div>
      {#if tabManager.activeTab !== -1}
        <PageOverview />
      {/if}
      <Popups />
      <NotificationCenter />
    </div>
  </div>
</div>
