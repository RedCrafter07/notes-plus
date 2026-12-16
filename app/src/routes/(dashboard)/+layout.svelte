<script lang="ts">
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import { loadNotebooks } from "#lib/state/fsStore.svelte.ts";
  import { live, sidebarItems, type SidebarItem } from "#lib/slots/slots.svelte.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { onMount } from "svelte";
  import { IconLayoutSidebarLeftCollapse, IconLayoutSidebarLeftExpand } from "@tabler/icons-svelte";
  import logo from "#lib/components/notes_static.svg?raw";

  let { children } = $props();
  let scroller = $state<HTMLDivElement>();

  // Dashboard pages share this inner scroll container, so reset scroll when switching routes.
  afterNavigate(({ from, to }) => {
    if (!scroller) return;
    if (from?.url.pathname === to?.url.pathname) return;
    if (to?.url.hash) return;
    scroller.scrollTop = 0;
  });

  // Index once for every dashboard page, so the Problems badge shows anywhere.
  onMount(() => {
    loadNotebooks();
  });
</script>

{#snippet entry(item: SidebarItem)}
  {#if item.visible?.() ?? true}
    {@const badge = item.badge?.()}
    {@const collapsed = settingsStore.store.sidebar_collapsed}
    {@const active = item.active?.() ?? false}
    <button
      class={[
        "relative flex flex-row items-center px-3 py-2 rounded-xl whitespace-nowrap transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        collapsed ? "gap-0" : "gap-2",
        active
          ? "bg-primary/15 text-primary"
          : item.alert
            ? "text-destructive hover:bg-destructive/10"
            : "text-content-2 hover:text-content-1 hover:bg-overlay/30",
      ]}
      onclick={() => item.run()}
      title={live(item.title ?? item.label)}
      aria-label={collapsed ? live(item.label) : undefined}
      aria-current={active ? "page" : undefined}
    >
      <item.icon class="shrink-0" />
      <!-- Stays rendered so the label can fade and clip as the sidebar narrows. -->
      <p
        class={[
          "overflow-hidden whitespace-nowrap transition-[max-width,opacity] duration-200 motion-reduce:transition-none",
          collapsed ? "max-w-0 opacity-0" : "max-w-48 opacity-100",
        ]}
      >
        {live(item.label)}
      </p>
      {#if badge}
        <span
          class={[
            "min-w-5 h-5 px-1 rounded-full text-xs font-bold grid place-items-center tabular-nums",
            collapsed && "absolute -top-2 -right-2",
            badge.tone === "destructive"
              ? "bg-destructive text-destructive-content"
              : "bg-warning text-warning-content",
          ]}
        >
          {badge.count > 9 ? "9+" : badge.count}
        </span>
      {/if}
    </button>
  {/if}
{/snippet}

<div class="flex flex-row w-full h-full bg-base-1">
  <div
    class={[
      "bg-base-2 flex flex-col gap-8 p-4 shrink-0 overflow-hidden border-r border-content-1/10 transition-[width] duration-200 motion-reduce:transition-none",
      settingsStore.store.sidebar_collapsed ? "w-20" : "w-64",
    ]}
  >
    <div class="h-10 px-3 whitespace-nowrap">
      {#key settingsStore.store.sidebar_collapsed}
        <div
          class={[
            "font-display text-2xl font-black",
            { "w-6 h-6": settingsStore.store.sidebar_collapsed },
          ]}
        >
          {#if settingsStore.store.sidebar_collapsed}
            {@html logo}
          {:else}
            RedNotes Plus
          {/if}
        </div>
      {/key}
    </div>
    <div class="flex flex-col gap-1 h-full">
      {#each sidebarItems.items.filter((i) => !i.bottom) as item (item.id)}
        {@render entry(item)}
      {/each}
      <div class="mt-auto flex flex-col gap-1">
        {#each sidebarItems.items.filter((i) => i.bottom) as item (item.id)}
          {@render entry(item)}
        {/each}
      </div>
      <button
        class={["flex flex-row items-center px-3 py-2 rounded-xl whitespace-nowrap text-content-3 hover:text-content-1 hover:bg-overlay/30 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary", settingsStore.store.sidebar_collapsed ? "gap-0" : "gap-2"]}
        onclick={() =>
          updateSettings({ sidebar_collapsed: !settingsStore.store.sidebar_collapsed })}
        aria-label={settingsStore.store.sidebar_collapsed ? t("sidebar.expand.aria") : t("sidebar.collapse.aria")}
      >
        {#if settingsStore.store.sidebar_collapsed}
          <IconLayoutSidebarLeftExpand class="shrink-0" />
        {:else}
          <IconLayoutSidebarLeftCollapse class="shrink-0" />
        {/if}
        <p
          class={[
            "overflow-hidden transition-[max-width,opacity] duration-200 motion-reduce:transition-none",
            settingsStore.store.sidebar_collapsed ? "max-w-0 opacity-0" : "max-w-48 opacity-100",
          ]}
        >
          {t("sidebar.collapse")}
        </p>
      </button>
    </div>
  </div>
  <div bind:this={scroller} class="flex-1 p-4 overflow-y-auto h-full">
    {@render children()}
  </div>
</div>
