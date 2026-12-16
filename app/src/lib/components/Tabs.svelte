<script lang="ts">
  import { titleBar } from "#lib/state/titleBar.svelte.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { handleSave, saveTab } from "#lib/editor/handleSave.svelte.ts";
  import { contextMenu, contextMenuState, type MenuItem } from "#lib/state/contextMenu.svelte.ts";
  import { linkedNotes } from "#lib/state/linkedNotes.svelte.ts";
  import { capabilities, commands } from "#lib/platform/index.ts";
  import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";
  import { textEditor } from "#lib/editor/state/textEditor.svelte.ts";
  import { mathEditor } from "#lib/editor/state/mathEditor.svelte.ts";
  import { editorComponents } from "#lib/state/editorComponents.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import type { Tab } from "#lib/state/tab.svelte.ts";
  import { popupManager } from "#lib/state/popupManager.svelte.ts";
  import WindowControls from "./WindowControls.svelte";
  import { presenter } from "#lib/present/presenter.svelte.ts";
  import { COLLAB_OVERLAY, collabManager } from "#lib/collab/collabManager.svelte.ts";
  import {
    IconDeviceFloppy,
    IconFileExport,
    IconPresentation,
    IconPresentationOff,
    IconUsers,
    IconHome,
    IconNotebook,
    IconNotebookOff,
    IconSettings,
    IconX,
    IconSearch,
    IconExternalLink,
    IconCopy,
    IconLink,
    IconBell,
    IconDots,
  } from "@tabler/icons-svelte";
  import { palette } from "#lib/palette/palette.svelte.ts";
  import { barChromeWidth, planBar, revealOffset } from "./tabBarLayout.ts";
  import { scrollFade, updateScrollFade } from "#lib/util/scrollFade.ts";

  let tabs = $state<Record<string, HTMLDivElement>>({});
  /** The strip of tabs (`#tab-bar`), which is the only thing that scrolls. */
  let strip = $state<HTMLElement>();

  function assignTab(element: HTMLDivElement, id: string) {
    tabs[id] = element;
    return {
      destroy() {
        if (tabs[id] === element) delete tabs[id];
      },
    };
  }

  function horizontalWheel(node: HTMLElement) {
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      node.scrollLeft += e.deltaY + e.deltaX;
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return {
      destroy() {
        node.removeEventListener("wheel", onWheel);
      },
    };
  }

  /*
   * Scrolls the strip so the active tab is visible. Not scrollIntoView: it
   * would also scroll the title bar's ancestors when the window is small.
   */
  function revealActive() {
    const id = tabManager.tab?.note.meta.id;
    const el = id ? tabs[id] : undefined;
    if (!strip || !el) return;
    strip.scrollLeft = revealOffset(el.offsetLeft, el.offsetWidth, strip.scrollLeft, strip.clientWidth);
  }

  $effect(() => {
    revealActive();
  });

  // Adding or removing a tab changes how far the strip scrolls, which no event reports.
  $effect(() => {
    void tabManager.tabs.length;
    if (strip) updateScrollFade(strip);
  });

  // A narrower window would otherwise leave the active tab scrolled out of view.
  function revealOnResize(node: HTMLElement) {
    const observer = new ResizeObserver(() => revealActive());
    observer.observe(node);
    return {
      destroy() {
        observer.disconnect();
      },
    };
  }

  /** Tabs share the bar with the window controls unless the OS draws them. */
  const merged = $derived(capabilities.nativeTitleBar && !titleBar.system);
  const hasTabs = $derived(tabManager.tabs.length > 0);
  const hasActiveTab = $derived(tabManager.activeTab !== -1);

  function updateTab(index: number) {
    textEditor.commit();
    mathEditor.leaveThen(() => {
      lassoManager.reset();
      tabManager.activeTab = index;
    });
  }

  /**
   * Moves `tab` into a new editor window. It is saved first: the new window
   * opens the file, so anything unsaved would be lost.
   */
  async function moveToNewWindow(tab: Tab) {
    if (tab.isLinked) {
      popupManager.add({ type: "info", message: t("shell.tabs.move-linked") });
      return;
    }
    // The session's peers follow this window's tab; a new window would not.
    if (collabManager.ownsTab(tab)) {
      popupManager.add({
        type: "info",
        message: t("shell.tabs.move-live"),
      });
      return;
    }
    textEditor.commit();
    mathEditor.commit(true);
    await mathEditor.settled();
    if (tab.savePromise) await tab.savePromise;
    if ((tab.unsaved || !tab.path) && !(await saveTab(tab, { silent: true }))) {
      popupManager.add({ type: "destructive", message: t("shell.tabs.move-failed") });
      return;
    }
    const index = tabManager.tabs.indexOf(tab);
    const path = tab.path;
    // Edited while saving: the file on disk is behind.
    if (index === -1 || !path || tab.unsaved) return;
    tabManager.remove(index, true);
    await commands.openInNewWindow(path);
  }

  function tabMenu(tab: Tab): MenuItem[] {
    const items: MenuItem[] = [];
    if (capabilities.multiWindow) {
      items.push(
        {
          label: t("shell.tabs.duplicate-window"),
          icon: IconCopy,
          disabled: collabManager.ownsTab(tab),
          onSelect: () => linkedNotes.duplicateInNewWindow(tab),
        },
        {
          label: t("shell.tabs.move-window"),
          icon: IconExternalLink,
          disabled: tab.isLinked,
          onSelect: () => moveToNewWindow(tab),
        },
      );
    }
    items.push({
      label: t("shell.tabs.close-tab"),
      icon: IconX,
      onSelect: () => {
        const i = tabManager.tabs.indexOf(tab);
        if (i !== -1) tabManager.remove(i);
      },
    });
    return items;
  }

  /** Icon size for every button in the bar, the same as the notification bell. */
  const BAR_ICON = 20;

  /** The bar's width, measured below. What fits in it decides the layout (`planBar`). */
  let barWidth = $state(0);
  let moreButton = $state<HTMLButtonElement>();
  const compact = $derived(barWidth < 640);

  /*
   * Which actions are bar buttons and which are in More actions. The order
   * here is the order they leave in when space runs out. Until the bar is
   * measured, everything stays inline.
   */
  const plan = $derived(
    planBar(barWidth || Infinity, { compact, fixed: barChromeWidth({ compact, merged }) }, [
      { id: "pages", available: hasActiveTab, pinned: false, always: "inline" },
      { id: "settings", available: hasActiveTab, pinned: false, always: "menu" },
      // Collaborate lives in More actions, except while a session is live.
      {
        id: "collab",
        available: hasTabs && capabilities.collab,
        pinned: collabManager.active,
        always: collabManager.active ? "auto" : "menu",
      },
      { id: "present", available: hasActiveTab && capabilities.presenter, pinned: presenter.active, always: "auto" },
      { id: "bell", available: hasTabs, pinned: false, always: "auto" },
      // Last in line, so it is the last action to leave the bar.
      { id: "export", available: hasActiveTab, pinned: false, always: "auto" },
    ]),
  );
  const inBar = (id: string) => plan.inline.includes(id);
  const inMore = (id: string) => plan.menu.includes(id);

  const unread = $derived(popupManager.unreadPermanentCount);
  const unreadTone = $derived(popupManager.hasUnreadDestructive ? "destructive" : "warning");
  const moreOpen = $derived(contextMenuState.menu?.opener === moreButton);
  const moreLabel = $derived(
    inMore("bell") && unread > 0
      ? t("shell.tabs.more-unread", { n: unread })
      : t("shell.tabs.more"),
  );

  function exportTab() {
    if (tabManager.tab) goto(resolve("/export/[id]", { id: tabManager.tab.note.meta.id }));
  }

  /** Present, from the bar or from More actions. The notebook opens first. */
  async function togglePresenting() {
    if (!presenter.active && tabManager.tab)
      await goto(resolve("/edit/[id]", { id: tabManager.tab.note.meta.id }));
    await presenter.toggle();
  }

  /** The actions that left the bar, then Notebook settings, which always lives here. */
  function moreItems(): MenuItem[] {
    const items: MenuItem[] = [];
    if (inMore("present")) {
      items.push({ label: t("shell.tabs.present-menu"), icon: IconPresentation, onSelect: togglePresenting });
    }
    if (inMore("collab")) {
      items.push({
        label: t("shell.tabs.collab-menu"),
        icon: IconUsers,
        onSelect: () => overlayManager.setOpen(COLLAB_OVERLAY),
      });
    }
    if (inMore("bell")) {
      items.push({
        label: t("shell.tabs.notifications"),
        icon: IconBell,
        badge: unread > 0 ? { count: unread, tone: unreadTone } : undefined,
        onSelect: () => popupManager.toggleCenter(),
      });
    }
    if (inMore("export")) {
      items.push({ label: t("shell.tabs.export-menu"), icon: IconFileExport, onSelect: exportTab });
    }
    if (hasActiveTab) {
      items.push({
        label: t("shell.tabs.settings-menu"),
        icon: IconSettings,
        separator: items.length > 0,
        onSelect: () => overlayManager.setOpen("notebook-settings"),
      });
    }
    return items;
  }

  function openMore() {
    if (!moreButton) return;
    const r = moreButton.getBoundingClientRect();
    contextMenuState.show(r.left, r.bottom + 4, moreItems(), undefined, moreButton);
  }

  /** Pixels a tab is dragged down, out of the bar, to move it into a new window. */
  const TEAR_OFF = 48;

  function onTabPointerDown(tab: Tab, e: PointerEvent) {
    if (!capabilities.multiWindow || e.button !== 0 || tab.isLinked) return;
    if (e.target instanceof HTMLElement && e.target.closest("[data-no-tear]")) return;
    const startY = e.clientY;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId || ev.clientY - startY <= TEAR_OFF) return;
      cleanup();
      moveToNewWindow(tab);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  }
</script>

<!-- The unread count on the bell, or on More actions when the bell is in it. -->
{#snippet unreadBadge()}
  <span
    class={[
      "absolute -top-1 -right-1 min-w-4.5 h-4.5 px-1 rounded-full text-[10px] font-bold grid place-items-center tabular-nums",
      unreadTone === "destructive" ? "bg-destructive text-destructive-content" : "bg-warning text-warning-content",
    ]}
  >
    {unread > 9 ? "9+" : unread}
  </span>
{/snippet}

<!--
  data-tauri-drag-region makes empty parts of the bar move the window (and
  double-click maximise) when the title bar is merged. It only applies to the
  element itself, not its children, so buttons and tabs keep working.
-->
<div
  data-tauri-drag-region={merged ? true : undefined}
  bind:clientWidth={barWidth}
  class={[
    "flex gap-1 sm:gap-2 flex-row w-full bg-base-2 overflow-hidden px-1.5 sm:px-2 transition-all shrink-0",
    hasTabs || merged ? "h-14 py-2.5 sm:py-2" : "h-0 py-0",
  ]}
>
  <div
    data-tauri-drag-region={merged ? true : undefined}
    class="flex flex-1 min-w-0 gap-1 sm:gap-2 flex-row items-center h-[calc(100%+0.75rem)] -my-1.5 py-1.5 pr-1 overflow-hidden"
  >
  {#if hasTabs}
  <button
    class={[
      "aspect-square h-full shrink-0 transition-all cursor-pointer flex items-center justify-center text-content-2 hover:text-content-1 rounded-xl active:scale-90 border-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
      {
        "bg-overlay/5 hover:bg-overlay/30 border-content-1/10":
          tabManager.activeTab !== -1,
        "bg-overlay/20 hover:bg-overlay/30 border-content-1/25":
          tabManager.activeTab === -1,
      },
    ]}
    onclick={() => {
      updateTab(-1);
      goto(resolve("/(dashboard)"));
    }}
    title={t("shell.tabs.home")}
    aria-label={t("shell.tabs.home")}
  >
    <IconHome size={BAR_ICON} />
  </button>
  <button
    class="aspect-square h-full shrink-0 transition-all cursor-pointer flex items-center justify-center text-content-2 hover:text-content-1 rounded-xl active:scale-90 border-2 bg-overlay/5 hover:bg-overlay/30 border-content-1/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    onclick={() => palette.toggle()}
    aria-label={t("shell.tabs.quick-open")}
    title={t("shell.tabs.quick-open-title")}
  >
    <IconSearch size={BAR_ICON} />
  </button>
  <div
    id="tab-bar"
    bind:this={strip}
    data-tauri-drag-region={merged ? true : undefined}
    class="flex gap-2 flex-row flex-1 min-w-0 h-full bg-base-2 overflow-y-hidden transition-all overflow-x-auto relative scroll-fade-x"
    use:horizontalWheel
    use:revealOnResize
    use:scrollFade
  >
    {#each tabManager.tabs as tab, i (`tabs-${tab.note.meta.id}`)}
      {@const active = tabManager.activeTab === i}
      <div
        class={[
          "h-full shrink-0 max-w-[min(18rem,100%)] transition-all rounded-xl p-2 flex flex-row gap-2 z-0 group border-2 items-center font-semibold group",
          {
            "bg-overlay/5 hover:bg-overlay/30 text-content-2 hover:text-content-1 border-content-1/10":
              !active,
            "bg-overlay/20 hover:bg-overlay/30 text-content-2 hover:text-content-1 border-content-1/25":
              active,
          },
        ]}
        role="tab"
        tabindex={-1}
        use:assignTab={tab.note.meta.id}
        use:contextMenu={() => ({ title: tab.note.meta.title, items: tabMenu(tab) })}
        onpointerdown={(e) => onTabPointerDown(tab, e)}
      >
        <button
          class="flex-1 flex items-center w-full h-full min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
          onpointerdown={(e) => {
            if (e.button !== 1) return;
            e.preventDefault();
            tabManager.remove(i, e.shiftKey);
          }}
          onclick={() => {
            updateTab(i);
            goto(
              resolve("/edit/[id]", { id: tabManager.tabs[i].note.meta.id }),
            );
          }}
        >
          <p class="truncate flex items-center gap-1.5" title={tab.note.meta.title}>
            {#if tab.isLinked}
              <IconLink
                size={14}
                class="text-primary shrink-0"
                aria-label={t("shell.tabs.synced")}
              />
            {/if}
            <span class="truncate">{`${tab.note.meta.title}${tab.unsaved ? " *" : ""}`}</span>
          </p>
        </button>
        {#if active && tab.unsaved}
          <button
            data-no-tear
            class="w-9 h-9 -my-1 grid place-items-center rounded-lg opacity-50 hover:opacity-100 hover:text-success hover:bg-overlay/30 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label={t("shell.tabs.save")}
            title={t("shell.tabs.save-title")}
            onclick={async () => {
              await handleSave(false);
            }}
          >
            <IconDeviceFloppy size={BAR_ICON} />
          </button>
        {/if}
        <button
          data-no-tear
          class="w-9 h-9 -my-1 -mr-1 grid place-items-center rounded-lg opacity-50 hover:opacity-100 hover:text-destructive hover:bg-overlay/30 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          title={t("shell.tabs.close-named", { name: tab.note.meta.title })}
          aria-label={t("shell.tabs.close-named", { name: tab.note.meta.title })}
          onclick={() => {
            tabManager.remove(i);
          }}
        >
          <IconX size={BAR_ICON} />
        </button>
      </div>
    {/each}
  </div>
  {#if hasActiveTab}
  <button
    class="aspect-square h-full shrink-0 transition-all cursor-pointer flex items-center justify-center text-content-2 hover:text-content-1 rounded-xl bg-overlay/5 hover:bg-overlay/30 active:scale-90 border-2 border-content-1/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    onclick={() => {
      editorComponents.toggleRightBar();
    }}
    aria-label={editorComponents.rightBarOpen ? t("shell.tabs.pages-hide") : t("shell.tabs.pages-show")}
    title={t("shell.tabs.pages-layers")}
  >
    {#if editorComponents.rightBarOpen}
      <IconNotebookOff size={BAR_ICON} />
    {:else}
      <IconNotebook size={BAR_ICON} />
    {/if}
  </button>
  {#if inBar("export")}
  <button
    class="aspect-square h-full shrink-0 transition-all cursor-pointer flex items-center justify-center text-content-2 hover:text-content-1 rounded-xl bg-overlay/5 hover:bg-overlay/30 active:scale-90 border-2 border-content-1/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    onclick={exportTab}
    aria-label={t("shell.tabs.export")}
    title={t("shell.tabs.export-title")}
  >
    <IconFileExport size={BAR_ICON} />
  </button>
  {/if}
  {#if inBar("present")}
  <button
    class={[
      "aspect-square h-full shrink-0 transition-all cursor-pointer flex items-center justify-center rounded-xl active:scale-90 border-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
      presenter.active
        ? "bg-destructive/20 text-destructive border-destructive/50 hover:bg-destructive/30"
        : "text-content-2 hover:text-content-1 bg-overlay/5 hover:bg-overlay/30 border-content-1/10",
    ]}
    onclick={togglePresenting}
    aria-label={presenter.active ? t("shell.tabs.present-stop") : t("shell.tabs.present")}
    title={presenter.active ? t("shell.tabs.present-stop-title") : t("shell.tabs.present-title")}
  >
    {#if presenter.active}<IconPresentationOff size={BAR_ICON} />{:else}<IconPresentation size={BAR_ICON} />{/if}
  </button>
  {/if}
  {/if}
  {/if}
  <!-- With no tabs collaborate & bell live in the dashboard sidebar instead (slots/builtin.ts). -->
  {#if hasTabs}
    {#if inBar("collab")}
    <button
      class={[
        "relative aspect-square h-full shrink-0 transition-all cursor-pointer flex items-center justify-center rounded-xl active:scale-90 border-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        collabManager.active
          ? "bg-primary/20 text-primary border-primary/50 hover:bg-primary/30"
          : "text-content-2 hover:text-content-1 bg-overlay/5 hover:bg-overlay/30 border-content-1/10",
      ]}
      onclick={() => overlayManager.setOpen(COLLAB_OVERLAY)}
      aria-label={collabManager.active ? t("shell.tabs.collab-manage") : t("shell.tabs.collab")}
      title={collabManager.active ? t("shell.tabs.collab-manage") : t("shell.tabs.collab")}
    >
      <IconUsers size={BAR_ICON} />
      {#if collabManager.active && collabManager.peerList.length > 0}
        <span
          class="absolute -top-1 -right-1 min-w-4.5 h-4.5 px-1 rounded-full text-[10px] font-bold grid place-items-center tabular-nums bg-primary text-base-1"
        >
          {collabManager.peerList.length}
        </span>
      {/if}
    </button>
    {/if}
    {#if inBar("bell")}
    <button
      class={[
        "relative aspect-square h-full transition-all cursor-pointer flex items-center justify-center rounded-xl active:scale-90 border-2 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        popupManager.centerOpen
          ? "bg-primary/15 text-primary border-primary/40"
          : "text-content-2 hover:text-content-1 bg-overlay/5 hover:bg-overlay/30 border-content-1/10",
      ]}
      onclick={() => popupManager.toggleCenter()}
      aria-label={t("shell.tabs.notifications")}
      title={t("shell.tabs.notifications")}
    >
      <IconBell size={BAR_ICON} />
      {#if unread > 0}{@render unreadBadge()}{/if}
    </button>
    {/if}
    {#if plan.menu.length > 0}
    <button
      bind:this={moreButton}
      class={[
        "relative aspect-square h-full transition-all cursor-pointer flex items-center justify-center rounded-xl active:scale-90 border-2 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        moreOpen
          ? "bg-primary/15 text-primary border-primary/40"
          : "text-content-2 hover:text-content-1 bg-overlay/5 hover:bg-overlay/30 border-content-1/10",
      ]}
      onclick={openMore}
      aria-haspopup="menu"
      aria-expanded={moreOpen}
      aria-label={moreLabel}
      title={t("shell.tabs.more")}
    >
      <IconDots size={BAR_ICON} />
      {#if inMore("bell") && unread > 0}{@render unreadBadge()}{/if}
    </button>
    {/if}
  {/if}
  {#if merged && hasTabs}
    <!-- Always-free strip to grab the window, even when tabs fill the bar. 24 px is the least a pen or finger can hit. -->
    <div
      data-tauri-drag-region
      class="h-full w-6 sm:w-14 shrink-0"
      aria-hidden="true"
    ></div>
  {/if}
  </div>
  {#if merged}
    <WindowControls />
  {/if}
</div>
