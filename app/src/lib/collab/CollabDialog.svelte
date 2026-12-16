<script lang="ts">
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import {
    IconCheck,
    IconCopy,
    IconDownload,
    IconEye,
    IconLogout,
    IconPencil,
    IconShare,
    IconUserOff,
  } from "@tabler/icons-svelte";
  import Overlay from "#lib/components/Overlay.svelte";
  import { libraryDialog } from "#lib/library/actions.svelte.ts";
  import { commands } from "#lib/platform/index.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { popupManager } from "#lib/state/popupManager.svelte.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import type { RoomRole } from "#lib/tauri/bindings.ts";
  import { COLLAB_OVERLAY, collabManager } from "./collabManager.svelte.ts";
  import { qrCodeSvg } from "./qr";

  const open = $derived(overlayManager.has(COLLAB_OVERLAY));
  const activeTab = $derived(tabManager.tab);

  let mode = $state<"live" | "share">("live");
  let inviteRole = $state<RoomRole>("editor");
  let joinInput = $state("");
  let receiveInput = $state("");
  /** Which ticket was just copied, to say so on its button for a moment. */
  let copied = $state<"live" | "share" | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  /** The peer whose removal is waiting for confirmation. */
  let removing = $state<string | null>(null);

  const liveQr = $derived(collabManager.session ? qrCodeSvg(collabManager.session.ticket) : null);
  // A ticket made for another notebook is not shown under this one.
  const shareShown = $derived(
    collabManager.shareTicket && collabManager.shareTicket.noteId === activeTab?.note.meta.id
      ? collabManager.shareTicket
      : null,
  );
  const shareQr = $derived(shareShown ? qrCodeSvg(shareShown.ticket) : null);

  // A timer left running after the dialog closes would reset a later copy.
  $effect(() => () => clearTimeout(copyTimer));

  function close() {
    overlayManager.close();
  }

  async function copyTicket(text: string, which: "live" | "share") {
    const res = await commands.copyText(text);
    if (res.status === "ok") {
      copied = which;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = null), 1500);
    } else {
      popupManager.add({ type: "destructive", message: t("exporting.collab.copy-failed", { error: res.error }) });
    }
  }

  async function startSession() {
    if (!activeTab) return;
    await collabManager.hostRoom(activeTab, inviteRole);
  }

  async function handleJoin() {
    if (!joinInput.trim() || collabManager.joining) return;
    const tab = await collabManager.joinRoom(joinInput);
    if (tab) {
      joinInput = "";
      close();
      await goto(resolve("/edit/[id]", { id: tab.note.meta.id }));
    }
  }

  async function handleReceive() {
    if (!receiveInput.trim() || collabManager.receiving) return;
    const tab = await collabManager.receiveNotebook(receiveInput);
    if (tab) {
      receiveInput = "";
      close();
      await goto(resolve("/edit/[id]", { id: tab.note.meta.id }));
    }
  }
</script>

<Overlay visible={open} closeCb={close} title={t("exporting.collab.title")} minHeight>
  <div class="flex flex-row gap-1 p-1 rounded-xl bg-base-2">
    <button
      type="button"
      class={[
        "flex-1 h-9 rounded-lg text-sm font-semibold transition-all active:scale-95",
        mode === "live"
          ? "bg-primary text-base-1"
          : "text-content-2 hover:text-content-1 hover:bg-overlay/30",
      ]}
      onclick={() => (mode = "live")}
    >
      {t("exporting.collab.tab.live")}
    </button>
    <button
      type="button"
      class={[
        "flex-1 h-9 rounded-lg text-sm font-semibold transition-all active:scale-95",
        mode === "share"
          ? "bg-primary text-base-1"
          : "text-content-2 hover:text-content-1 hover:bg-overlay/30",
      ]}
      onclick={() => (mode = "share")}
    >
      {t("exporting.collab.tab.share")}
    </button>
  </div>

  {#if mode === "live"}
    {#if collabManager.session}
      <div class="flex flex-col gap-3 p-4 rounded-xl bg-base-2">
        <div class="flex flex-row items-center justify-between gap-2">
          <div class="flex flex-col">
            <span class="font-semibold">
              {collabManager.disconnected
                ? t("exporting.collab.status.disconnected")
                : collabManager.session.isHost
                  ? t("exporting.collab.status.hosting")
                  : t("exporting.collab.status.connected")}
            </span>
            {#if collabManager.disconnected}
              <span class="text-xs text-warning">{t("exporting.collab.rejoin")}</span>
            {:else}
              <span class="text-xs text-content-3">
                {#if collabManager.session.isHost}
                  {collabManager.session.role === "viewer" ? t("exporting.collab.guests.view") : t("exporting.collab.guests.edit")}
                {:else}
                  {collabManager.isViewOnly ? t("exporting.collab.access.view") : t("exporting.collab.access.edit")}
                {/if}
                · {t("exporting.collab.peers-online", { n: collabManager.peerList.length })}
              </span>
            {/if}
          </div>
          <button
            type="button"
            class="h-9 px-3 flex flex-row items-center gap-1.5 rounded-xl text-sm font-semibold text-destructive hover:bg-destructive/10 active:scale-95 transition-all"
            onclick={() => collabManager.leaveRoom()}
          >
            <IconLogout size={16} /> {t("exporting.collab.leave")}
          </button>
        </div>

        {#if collabManager.session.isHost && collabManager.session.startedEditable}
          <div class="flex flex-row gap-2" role="radiogroup" aria-label={t("exporting.collab.guest-access")}>
            <button
              type="button"
              role="radio"
              aria-checked={collabManager.session.role === "editor"}
              class={[
                "flex-1 h-9 px-3 flex flex-row items-center justify-center gap-1.5 rounded-xl text-xs font-semibold active:scale-95 transition-all",
                collabManager.session.role === "editor"
                  ? "bg-primary text-base-1"
                  : "bg-base-1 text-content-2 hover:bg-overlay/30",
              ]}
              onclick={() => collabManager.setRoomRole("editor")}
            >
              <IconPencil size={14} /> {t("exporting.collab.guests-can-edit")}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={collabManager.session.role === "viewer"}
              class={[
                "flex-1 h-9 px-3 flex flex-row items-center justify-center gap-1.5 rounded-xl text-xs font-semibold active:scale-95 transition-all",
                collabManager.session.role === "viewer"
                  ? "bg-primary text-base-1"
                  : "bg-base-1 text-content-2 hover:bg-overlay/30",
              ]}
              onclick={() => collabManager.setRoomRole("viewer")}
            >
              <IconEye size={14} /> {t("exporting.collab.restrict-all")}
            </button>
          </div>
        {/if}

        {#if collabManager.peerList.length > 0}
          <div class="flex flex-col gap-1.5">
            <span class="text-xs font-semibold text-content-3 uppercase tracking-wider">
              {t("exporting.collab.peers")}
            </span>
            {#each collabManager.peerList as peer (peer.peerId)}
              {@const effRole = collabManager.peerEffectiveRole(peer.peerId)}
              <div class="flex flex-row items-center gap-2 px-3 py-2 rounded-xl bg-base-1">
                <span
                  class="w-2.5 h-2.5 rounded-full shrink-0"
                  style:background={peer.color}
                ></span>
                <span class="flex-1 min-w-0 truncate text-sm font-medium">{peer.name}</span>
                {#if removing === peer.peerId}
                  <span class="min-w-0 truncate text-sm text-content-2">{t("exporting.collab.remove-question", { name: peer.name })}</span>
                  <button
                    type="button"
                    class="h-9 px-3 rounded-xl text-sm text-content-2 hover:bg-overlay/30 active:scale-95 transition-all"
                    onclick={() => (removing = null)}
                  >
                    {t("exporting.collab.cancel")}
                  </button>
                  <button
                    type="button"
                    class="h-9 px-3 rounded-xl text-sm font-semibold border-2 border-destructive text-destructive hover:bg-destructive hover:text-destructive-content active:scale-95 transition-all"
                    onclick={() => {
                      removing = null;
                      void collabManager.kickPeer(peer.peerId);
                    }}
                  >
                    {t("exporting.collab.remove")}
                  </button>
                {:else}
                  <span class="text-xs text-content-3">
                    {effRole === "viewer" ? t("exporting.collab.role.view") : t("exporting.collab.role.editor")}
                  </span>
                  {#if collabManager.session.isHost}
                    {#if collabManager.session.startedEditable && collabManager.session.role === "editor"}
                      <button
                        type="button"
                        class="w-9 h-9 grid place-items-center rounded-lg text-content-2 hover:text-content-1 hover:bg-overlay/30 active:scale-90 transition-all"
                        title={effRole === "viewer" ? t("exporting.collab.allow-edit") : t("exporting.collab.restrict-peer")}
                        aria-label={effRole === "viewer" ? t("exporting.collab.allow-edit.named", { name: peer.name }) : t("exporting.collab.restrict-peer.named", { name: peer.name })}
                        onclick={() =>
                          collabManager.setPeerRole(
                            peer.peerId,
                            effRole === "viewer" ? "editor" : "viewer",
                          )}
                      >
                        {#if effRole === "viewer"}
                          <IconPencil size={16} />
                        {:else}
                          <IconEye size={16} />
                        {/if}
                      </button>
                    {/if}
                    <button
                      type="button"
                      class="w-9 h-9 grid place-items-center rounded-lg text-content-2 hover:text-destructive hover:bg-destructive/10 active:scale-90 transition-all"
                      title={t("exporting.collab.remove-peer")}
                      aria-label={t("exporting.collab.remove-peer.named", { name: peer.name })}
                      onclick={() => (removing = peer.peerId)}
                    >
                      <IconUserOff size={16} />
                    </button>
                  {/if}
                {/if}
              </div>
            {/each}
          </div>
        {/if}

        {#if liveQr}
          <div class="mx-auto w-48 h-48 rounded-xl overflow-hidden bg-white p-2">
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            {@html liveQr}
          </div>
        {/if}

        <div class="flex flex-row gap-2 items-center">
          <input
            type="text"
            readonly
            value={collabManager.session.ticket}
            aria-label={t("exporting.collab.ticket")}
            class="flex-1 min-w-0 h-10 px-3 rounded-xl bg-base-1 text-xs font-mono text-content-2 border border-content-1/10"
          />
          <button
            type="button"
            class="h-10 px-3 flex flex-row items-center gap-1.5 rounded-xl bg-primary text-base-1 text-sm font-semibold active:scale-95 transition-all"
            onclick={() => copyTicket(collabManager.session!.ticket, "live")}
          >
            {#if copied === "live"}<IconCheck size={16} /> {t("exporting.collab.copied")}{:else}<IconCopy size={16} /> {t("exporting.collab.copy")}{/if}
          </button>
        </div>
      </div>
    {:else}
      {#if activeTab}
        <div class="flex flex-col gap-3 p-4 rounded-xl bg-base-2">
          <span class="font-semibold">{t("exporting.collab.host", { title: activeTab.note.meta.title || t("exporting.collab.untitled") })}</span>
          <p class="text-sm text-content-2">
            {t("exporting.collab.transport")}
          </p>
          <div class="flex flex-row gap-2" role="radiogroup" aria-label={t("exporting.collab.guest-permissions")}>
            <button
              type="button"
              role="radio"
              aria-checked={inviteRole === "editor"}
              class={[
                "flex-1 h-10 px-3 flex flex-row items-center justify-center gap-2 rounded-xl text-sm font-semibold active:scale-95 transition-all",
                inviteRole === "editor"
                  ? "bg-primary text-base-1"
                  : "bg-base-1 text-content-2 hover:bg-overlay/30",
              ]}
              onclick={() => (inviteRole = "editor")}
            >
              <IconPencil size={16} /> {t("exporting.collab.can-edit")}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={inviteRole === "viewer"}
              class={[
                "flex-1 h-10 px-3 flex flex-row items-center justify-center gap-2 rounded-xl text-sm font-semibold active:scale-95 transition-all",
                inviteRole === "viewer"
                  ? "bg-primary text-base-1"
                  : "bg-base-1 text-content-2 hover:bg-overlay/30",
              ]}
              onclick={() => (inviteRole = "viewer")}
            >
              <IconEye size={16} /> {t("exporting.collab.role.view")}
            </button>
          </div>
          <button
            type="button"
            disabled={collabManager.hosting}
            class="h-10 px-4 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all disabled:opacity-45 disabled:cursor-not-allowed"
            onclick={startSession}
          >
            {collabManager.hosting ? t("exporting.collab.starting") : t("exporting.collab.start")}
          </button>
        </div>
      {/if}

      <form
        class="flex flex-col gap-3 p-4 rounded-xl bg-base-2"
        onsubmit={(e) => {
          e.preventDefault();
          void handleJoin();
        }}
      >
        <span class="font-semibold">{t("exporting.collab.join.heading")}</span>
        <div class="flex flex-row gap-2">
          <input
            type="text"
            bind:value={joinInput}
            placeholder={t("exporting.collab.join.placeholder")}
            aria-label={t("exporting.collab.join.label")}
            class="flex-1 min-w-0 h-10 px-3 rounded-xl bg-base-1 text-sm font-mono border-2 border-transparent focus:border-primary focus:outline-none"
          />
          <button
            type="submit"
            disabled={collabManager.joining || !joinInput.trim()}
            class="h-10 px-4 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {collabManager.joining ? t("exporting.collab.joining") : t("exporting.collab.join")}
          </button>
        </div>
      </form>
    {/if}
  {:else}
    <form
      class="flex flex-col gap-3 p-4 rounded-xl bg-base-2"
      onsubmit={(e) => {
        e.preventDefault();
        void handleReceive();
      }}
    >
      <span class="font-semibold">{t("exporting.collab.receive.heading")}</span>
      <div class="flex flex-row gap-2">
        <input
          type="text"
          bind:value={receiveInput}
          placeholder={t("exporting.collab.receive.placeholder")}
          aria-label={t("exporting.collab.receive.label")}
          class="flex-1 min-w-0 h-10 px-3 rounded-xl bg-base-1 text-sm font-mono border-2 border-transparent focus:border-primary focus:outline-none"
        />
        <button
          type="submit"
          disabled={collabManager.receiving || !receiveInput.trim()}
          class="h-10 px-4 flex flex-row items-center gap-1.5 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <IconDownload size={16} /> {collabManager.receiving ? t("exporting.collab.receiving") : t("exporting.collab.receive")}
        </button>
      </div>
    </form>

    {#if activeTab}
      <div class="flex flex-col gap-3 p-4 rounded-xl bg-base-2">
        <span class="font-semibold">{t("exporting.collab.send.heading", { title: activeTab.note.meta.title || t("exporting.collab.untitled") })}</span>
        <p class="text-sm text-content-2">
          {t("exporting.collab.send.hint")}
        </p>
        <button
          type="button"
          class="h-10 px-4 flex flex-row items-center justify-center gap-2 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all"
          onclick={() => {
            if (!activeTab) return;
            close();
            libraryDialog.current = { kind: "share", tab: activeTab };
          }}
        >
          <IconShare size={18} /> {t("exporting.collab.open-share")}
        </button>

        {#if shareShown}
          {#if shareQr}
            <div class="mx-auto w-48 h-48 rounded-xl overflow-hidden bg-white p-2">
              <!-- eslint-disable-next-line svelte/no-at-html-tags -->
              {@html shareQr}
            </div>
          {/if}
          <div class="flex flex-row gap-2 items-center">
            <input
              type="text"
              readonly
              value={shareShown.ticket}
              aria-label={t("exporting.collab.share-ticket")}
              class="flex-1 min-w-0 h-10 px-3 rounded-xl bg-base-1 text-xs font-mono text-content-2 border border-content-1/10"
            />
            <button
              type="button"
              class="h-10 px-3 flex flex-row items-center gap-1.5 rounded-xl bg-primary text-base-1 text-sm font-semibold active:scale-95 transition-all"
              onclick={() => copyTicket(shareShown!.ticket, "share")}
            >
              {#if copied === "share"}<IconCheck size={16} /> {t("exporting.collab.copied")}{:else}<IconCopy size={16} /> {t("exporting.collab.copy")}{/if}
            </button>
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</Overlay>
