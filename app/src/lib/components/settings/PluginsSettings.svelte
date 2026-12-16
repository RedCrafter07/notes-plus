<script lang="ts">
  import {
    IconAlertTriangle,
    IconChevronDown,
    IconChevronUp,
    IconDownload,
    IconFolderOpen,
    IconPuzzle,
    IconRefresh,
  } from "@tabler/icons-svelte";
  import { commands, events, shell } from "#lib/platform/index.ts";
  import { onMount } from "svelte";
  import Overlay from "#lib/components/Overlay.svelte";
  import Switch from "#lib/components/Switch.svelte";
  import { matchesSetting } from "#lib/library/settingsSearch.ts";
  import { installFailedNotice, installNotice } from "#lib/plugins/installNotice.ts";
  import { pluginRegistrations } from "#lib/plugins/plugins.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { popupManager } from "#lib/state/popupManager.svelte.ts";
  import type { PluginDetails, PluginInfo } from "#lib/tauri/bindings.ts";
  import { formatBytes } from "#lib/util/format.ts";

  let {
    query = "",
    hasMatch = $bindable(true),
  }: {
    query?: string;
    hasMatch?: boolean;
  } = $props();

  // The overlay that asks before a change nothing can undo (see AppShell's close-unsaved).
  const CONFIRM = "plugin-confirm";

  let plugins = $state<PluginInfo[]>([]);
  let safeMode = $state(false);
  let busy = $state<string | null>(null);
  let expanded = $state<Record<string, boolean>>({});
  // Sizes are read when a card's details open; null when the backend has none.
  let details = $state<Record<string, PluginDetails | null | undefined>>({});
  let asking = $state<{ kind: "uninstall" | "clear"; plugin: PluginInfo } | null>(null);

  async function refresh() {
    plugins = await commands.listPlugins();
  }

  async function loadDetails(id: string) {
    details[id] = await commands.pluginDetails(id);
  }

  onMount(() => {
    void refresh();
    void commands.safeMode().then((v) => (safeMode = v));
    // Another window may enable or disable one.
    const stop = events.pluginsChanged(() => void refresh());
    return () => void stop.then((u) => u());
  });

  async function toggle(p: PluginInfo, on: boolean) {
    busy = p.id;
    try {
      // Enabling asks in a window of its own (plugins.rs); this page cannot answer for the user.
      if (on) await commands.enablePlugin(p.id);
      else await commands.disablePlugin(p.id);
    } finally {
      busy = null;
      await refresh();
    }
  }

  function toggleDetails(p: PluginInfo) {
    expanded[p.id] = !expanded[p.id];
    if (expanded[p.id]) void loadDetails(p.id);
  }

  async function installPackage() {
    busy = "__install__";
    try {
      const res = await commands.installPluginDialog();
      if (res.status === "error") {
        popupManager.add(installFailedNotice(res.error));
        return;
      }
      if (res.data) {
        const o = res.data;
        popupManager.add(
          installNotice({
            name: o.info.name,
            version: o.info.version,
            upgraded: o.upgraded,
            previous_version: o.previous_version,
            enabled: o.info.enabled,
            error: null,
          }),
        );
        await refresh();
      }
    } finally {
      busy = null;
    }
  }

  async function uninstall(p: PluginInfo) {
    busy = p.id;
    try {
      // Turning it off first is the backend's job (uninstall_plugin); this page only reports.
      const res = await commands.uninstallPlugin(p.id);
      if (res.status === "error") {
        popupManager.add({ type: "destructive", message: `Could not uninstall plugin: ${res.error}` });
      } else {
        popupManager.add({ type: "success", message: `Uninstalled "${p.name}".` });
      }
    } finally {
      busy = null;
      delete details[p.id];
      await refresh();
    }
  }

  async function clearData(p: PluginInfo) {
    busy = p.id;
    try {
      const res = await commands.clearPluginData(p.id);
      if (res.status === "error") {
        popupManager.add({ type: "destructive", message: `Could not delete the saved data: ${res.error}` });
      } else {
        popupManager.add({ type: "success", message: `Deleted the saved data of "${p.name}".` });
      }
      await loadDetails(p.id);
    } finally {
      busy = null;
    }
  }

  function ask(kind: "uninstall" | "clear", plugin: PluginInfo) {
    asking = { kind, plugin };
    overlayManager.push(CONFIRM);
  }

  async function confirmAsk() {
    const a = asking;
    if (!a) return;
    overlayManager.close();
    if (a.kind === "uninstall") await uninstall(a.plugin);
    else await clearData(a.plugin);
  }

  async function openFolder() {
    const dir = await commands.pluginsFolder();
    if (!dir) return;
    try {
      await shell.revealItemInDir(dir);
    } catch (e) {
      popupManager.add({ type: "destructive", message: `Could not open the folder: ${e}` });
    }
  }

  const sectionMatches = $derived(
    matchesSetting(query, "Plugins", "Install plugin", "rnpp", "Open plugins folder", "safe mode", "extensions"),
  );
  const matchingPlugins = $derived(
    sectionMatches
      ? plugins
      : plugins.filter((p) => matchesSetting(query, "Plugins", p.name, p.author, p.description, p.id)),
  );
  const visible = $derived(sectionMatches || matchingPlugins.length > 0);
  $effect(() => {
    hasMatch = visible;
  });

  const confirmOpen = $derived(overlayManager.open === CONFIRM && asking !== null);
  const question = $derived.by(() => {
    if (!asking) return { title: "", body: "", action: "" };
    const { kind, plugin } = asking;
    return kind === "uninstall"
      ? {
          title: `Uninstall "${plugin.name}"?`,
          body: "Its code and saved data are deleted from the plugins folder. This cannot be undone.",
          action: "Uninstall",
        }
      : {
          title: `Clear the data of "${plugin.name}"?`,
          body: "Delete the data this plugin saved? The plugin itself stays installed. A running plugin may write it again.",
          action: "Clear data",
        };
  });

  const btn =
    "h-10 px-3 flex items-center gap-2 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  const btnDanger =
    "h-10 px-3 flex items-center gap-2 rounded-xl text-content-2 hover:text-destructive hover:bg-destructive/10 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-45 disabled:pointer-events-none";
  const btnConfirm =
    "h-10 px-4 rounded-xl bg-destructive text-destructive-content font-semibold active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  const chip = "h-8 px-2.5 flex items-center rounded-lg text-sm font-semibold shrink-0";

  /** The status chip: an error wins; otherwise on or off. */
  function statusOf(p: PluginInfo): { label: string; cls: string } {
    if (p.error) return { label: "Error", cls: "bg-destructive/15 text-destructive" };
    return p.enabled
      ? { label: "On", cls: "bg-primary/15 text-primary" }
      : { label: "Off", cls: "bg-overlay/30 text-content-2" };
  }

  const listOrNone = (names: string[]) => (names.length > 0 ? names.join(", ") : "None");
</script>

{#if visible}
  <section id="plugins" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
    <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
      <IconPuzzle /> Plugins
    </h3>

    <div class="flex gap-3 p-3 rounded-xl bg-warning/15 text-sm">
      <IconAlertTriangle class="shrink-0 text-warning" />
      <p>
        A plugin runs inside RedNotes Plus with the same access as the app: it can read, change and
        delete your notebooks. Only enable plugins from people you trust. Plugins are always off until
        you turn them on here and confirm.
      </p>
    </div>

    {#if safeMode}
      <p class="text-sm text-content-2">
        Started in safe mode (<code>--safe-mode</code>): no plugins are loaded. Restart normally to load
        the enabled ones.
      </p>
    {/if}

    <div class="flex flex-col gap-2">
      <div class="flex flex-row flex-wrap gap-2">
        <button
          class={btn}
          onclick={installPackage}
          disabled={busy !== null}
          title="Install a .rnpp plugin package"
        >
          <IconDownload size={18} /> Install plugin (.rnpp)…
        </button>
        <button class={btn} onclick={openFolder} title="Each plugin is a folder with a manifest.json">
          <IconFolderOpen size={18} /> Open plugins folder
        </button>
        <button class={btn} onclick={refresh} title="Look for added or changed plugins">
          <IconRefresh size={18} /> Refresh
        </button>
      </div>
      <p class="text-sm text-content-3">You can also double-click a .rnpp file or drop it on the window.</p>
    </div>

    {#if matchingPlugins.length === 0}
      <p class="text-sm text-content-3">No plugins installed.</p>
    {:else}
      <div class="flex flex-col gap-3">
        {#each matchingPlugins as p (p.id)}
          {@const status = statusOf(p)}
          {@const regs = pluginRegistrations(p.id)}
          {@const isOpen = !!expanded[p.id]}
          <article class="flex flex-col gap-3 p-4 rounded-xl bg-base-1">
            <div class="flex flex-row gap-3 items-start">
              <div class="flex flex-col gap-1 min-w-0 flex-1">
                <h4 class="font-semibold break-words">
                  {p.name}{#if p.version}
                    <span class="ml-1.5 font-normal text-content-3">{p.version}</span>{/if}
                </h4>
                {#if p.author}
                  <p class="text-xs text-content-3">By {p.author}</p>
                {/if}
                {#if p.description}
                  <p class="text-sm text-content-2">{p.description}</p>
                {/if}
              </div>
              <span class={[chip, status.cls]}>{status.label}</span>
            </div>

            {#if p.error}
              <p class="text-sm text-destructive">{p.error}</p>
            {/if}

            <div class="flex flex-row flex-wrap items-center gap-3">
              <Switch
                id={`plugin-${p.id}`}
                label="Enabled"
                checked={p.enabled}
                disabled={!!p.error || busy !== null}
                onChange={(on) => toggle(p, on)}
              />
              <div class="flex flex-row flex-wrap gap-2 ml-auto">
                <button
                  type="button"
                  class={btn}
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? `plugin-details-${p.id}` : undefined}
                  onclick={() => toggleDetails(p)}
                >
                  {#if isOpen}<IconChevronUp size={18} />{:else}<IconChevronDown size={18} />{/if}
                  Details
                </button>
                <button type="button" class={btnDanger} disabled={busy !== null} onclick={() => ask("uninstall", p)}>
                  Uninstall…
                </button>
              </div>
            </div>

            {#if isOpen}
              {@const d = details[p.id]}
              <div id={`plugin-details-${p.id}`} class="flex flex-col gap-4 pt-3 border-t border-content-1/10 text-sm">
                <dl class="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2">
                  <dt class="text-content-3">ID</dt>
                  <dd class="break-all">{p.id}</dd>
                  <dt class="text-content-3">Data</dt>
                  <dd class="tabular-nums">
                    {d === undefined ? "Loading…" : d === null ? "Unknown" : formatBytes(d.storage_bytes)}
                  </dd>
                  <dt class="text-content-3">Files</dt>
                  <dd class="tabular-nums">
                    {d === undefined ? "Loading…" : d === null ? "Unknown" : formatBytes(d.files_bytes)}
                  </dd>
                  {#if p.file_handlers.length > 0}
                    <dt class="text-content-3">Files it opens</dt>
                    <dd>
                      {p.file_handlers
                        .map((h) => `${h.label} (${h.extensions.map((e) => `.${e}`).join(", ")})`)
                        .join("; ")}
                    </dd>
                  {/if}
                </dl>

                <div class="flex flex-col gap-2">
                  <h5 class="text-xs font-semibold uppercase tracking-wide text-content-3">Adds</h5>
                  {#if regs}
                    <dl class="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2">
                      <dt class="text-content-3">Commands</dt>
                      <dd>{listOrNone(regs.commands)}</dd>
                      <dt class="text-content-3">Sidebar</dt>
                      <dd>{listOrNone(regs.sidebarItems)}</dd>
                      <dt class="text-content-3">Toolbar</dt>
                      <dd>{listOrNone(regs.toolbarItems)}</dd>
                      <dt class="text-content-3">Importers</dt>
                      <dd>{listOrNone(regs.importers)}</dd>
                    </dl>
                  {:else}
                    <p class="text-content-3">Turn the plugin on to see what it adds.</p>
                  {/if}
                </div>

                <div class="flex flex-row">
                  <button type="button" class={btnDanger} disabled={busy !== null} onclick={() => ask("clear", p)}>
                    Clear data…
                  </button>
                </div>
              </div>
            {/if}
          </article>
        {/each}
      </div>
    {/if}

    <Overlay visible={confirmOpen} closeCb={() => overlayManager.close()} title={question.title}>
      <p>{question.body}</p>
      <div class="flex flex-row justify-end gap-2">
        <button type="button" class={btn} onclick={() => overlayManager.close()}>Cancel</button>
        <button type="button" class={btnConfirm} onclick={confirmAsk}>{question.action}</button>
      </div>
    </Overlay>
  </section>
{/if}
