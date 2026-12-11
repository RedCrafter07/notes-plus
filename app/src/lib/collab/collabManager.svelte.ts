import { channel, commands } from "#lib/platform/index.ts";
import { bumpAsset } from "#lib/editor/assetRevisions.svelte.ts";
import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
import { invalidateInk } from "#lib/editor/render/scheduler.ts";
import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";
import { textEditor } from "#lib/editor/state/textEditor.svelte.ts";
import { mathEditor } from "#lib/editor/state/mathEditor.svelte.ts";
import { zoomBoxManager } from "#lib/editor/state/zoomBoxManager.svelte.ts";
import { plainBlocks, snapshotNote } from "#lib/editor/plain.svelte.ts";
import type {
  CollabChange,
  NoteData,
  PeerPresence,
  RoomRole,
} from "#lib/tauri/bindings.ts";
import type { HistoryChange } from "#lib/state/historyManager.svelte.ts";
import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import type { Tab } from "#lib/state/tab.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { withoutActiveLayers } from "#lib/library/share.ts";
import { mergeNotePages } from "./mergeContent.ts";
import { PendingIds } from "./pendingIds.ts";
import { viewerRoles } from "./viewerRoles.ts";

export const COLLAB_OVERLAY = "collab";

const COLLAB_UPDATE_EVENT = "collab-update";
const COLLAB_PRESENCE_EVENT = "collab-presence";
const COLLAB_PEER_LEFT_EVENT = "collab-peer-left";
const COLLAB_KICKED_EVENT = "collab-kicked";
const COLLAB_ROLE_CHANGED_EVENT = "collab-role-changed";
/** The gossip stream ended: nothing more arrives, so the session is dead here. */
const COLLAB_DISCONNECTED_EVENT = "collab-disconnected";
/** A guest could not catch up with the room, so the session has to be left. */
const COLLAB_RESYNC_NEEDED_EVENT = "collab-resync-needed";
/** The host could not catch up with some peers. It stays in the session. */
const COLLAB_SYNC_WARNING_EVENT = "collab-sync-warning";
/** The host replaced the invite, so the ticket it shows is the new one. */
const COLLAB_TICKET_CHANGED_EVENT = "collab-ticket-changed";
/** A guest's attachment arrived from the room, so anything drawing it must load it again. */
const COLLAB_ASSET_READY_EVENT = "collab-asset-ready";
/** The host repeats its sync warning about once a minute; the toast waits as long. */
const SYNC_WARNING_TOAST_MS = 60_000;
const PRESENCE_TTL_MS = 10_000;
/** Presence sends that fail in a row before the user is told (about 9 s). */
const PRESENCE_FAILURES_BEFORE_WARNING = 3;

interface RemoteUpdatePayload {
  sender: string;
  noteData: NoteData;
}

interface RoleChangedPayload {
  role: RoomRole;
  peerId: string | null;
}

interface TicketChangedPayload {
  ticket: string;
}

interface AssetReadyPayload {
  assetId: string;
}

/**
 * The live session of this window. Which tab it runs in is not stored here:
 * the manager keeps the tab itself, because Save As and "Save to library"
 * give the note a new id while the session goes on.
 */
export interface ActiveCollabSession {
  ticket: string;
  peerId: string;
  role: RoomRole;
  /** True when the room was started as an editor room. A room started view-only never lets guests edit. */
  startedEditable: boolean;
  isHost: boolean;
  title: string;
}

/** A ticket made for sharing a notebook, with the notebook it is for. */
export interface ShareTicket {
  noteId: string;
  title: string;
  ticket: string;
}

interface TrackedPeer extends PeerPresence {
  lastSeen: number;
}

const PEER_COLORS = ["#cba6f7", "#89b4fa", "#a6e3a1", "#fab387", "#f38ba8", "#94e2d5"];

function colorForPeer(peerId: string): string {
  let h = 0;
  for (let i = 0; i < peerId.length; i++) h = (h * 31 + peerId.charCodeAt(i)) | 0;
  return PEER_COLORS[Math.abs(h) % PEER_COLORS.length];
}

class CollabManager {
  session = $state<ActiveCollabSession | null>(null);
  peers = $state<Record<string, TrackedPeer>>({});
  /** Per-peer role overrides set by the host (only populated when restricted to viewer). */
  peerRoles = $state<Record<string, RoomRole>>({});
  /* One flag per operation, so each button shows only its own progress. */
  hosting = $state(false);
  joining = $state(false);
  receiving = $state(false);
  sharing = $state(false);
  shareTicket = $state<ShareTicket | null>(null);
  /**
   * The session's stream ended. The session stays until the user leaves it:
   * edits go on in the tab but are not sent, and nothing arrives any more.
   */
  disconnected = $state(false);

  #tab: Tab | null = null;
  /**
   * Bumped by every host, join and leave. A host or join that finds the count
   * moved on was left while it ran: it takes its backend session down again
   * instead of starting one here. Queued edits of a session check it too.
   */
  #epoch = 0;
  #presenceFailures = 0;
  #unlistenUpdate: (() => void) | null = null;
  #unlistenPresence: (() => void) | null = null;
  #unlistenPeerLeft: (() => void) | null = null;
  #unlistenKicked: (() => void) | null = null;
  #unlistenRoleChanged: (() => void) | null = null;
  #unlistenDisconnected: (() => void) | null = null;
  #unlistenResync: (() => void) | null = null;
  #unlistenSyncWarning: (() => void) | null = null;
  #unlistenTicketChanged: (() => void) | null = null;
  #unlistenAssetReady: (() => void) | null = null;
  /** When the sync warning toast last showed, so repeats within a minute stay quiet. */
  #lastSyncWarningAt = 0;
  #pruneTimer: ReturnType<typeof setInterval> | null = null;
  /** Stops the presence effect (`#startPresence`), or null when none runs. */
  #presenceStop: (() => void) | null = null;
  #applyingRemote = false;
  #sendQueue: Promise<void> = Promise.resolve();
  /** Blocks and pages changed here whose send is queued or running: a snapshot does not know them yet. */
  #pendingBlocks = new PendingIds();
  #pendingPages = new PendingIds();

  get active(): boolean {
    return this.session !== null;
  }

  get peerList(): PeerPresence[] {
    return Object.values(this.peers);
  }

  get isViewOnly(): boolean {
    if (!this.session || this.session.isHost) return false;
    return (
      this.session.role === "viewer" ||
      this.peerRoles[this.session.peerId] === "viewer"
    );
  }

  /** Whether `tab` is the tab this window's session runs in. */
  ownsTab(tab: Tab | undefined): boolean {
    return tab !== undefined && tab === this.#tab;
  }

  isViewOnlyTab(tab: Tab | undefined): boolean {
    return this.isViewOnly && this.ownsTab(tab);
  }

  peerEffectiveRole(peerId: string): RoomRole {
    if (!this.session) return "viewer";
    if (this.session.role === "viewer") return "viewer";
    return this.peerRoles[peerId] ?? "editor";
  }

  async #ensureListeners() {
    if (!this.#unlistenUpdate) {
      this.#unlistenUpdate = await channel.listen<RemoteUpdatePayload>(
        COLLAB_UPDATE_EVENT,
        (payload) => this.#onRemoteUpdate(payload),
      );
    }
    if (!this.#unlistenPresence) {
      this.#unlistenPresence = await channel.listen<PeerPresence>(
        COLLAB_PRESENCE_EVENT,
        (presence) => this.#onRemotePresence(presence),
      );
    }
    if (!this.#unlistenPeerLeft) {
      this.#unlistenPeerLeft = await channel.listen<string>(
        COLLAB_PEER_LEFT_EVENT,
        (peerId) => this.#removePeer(peerId),
      );
    }
    if (!this.#unlistenKicked) {
      this.#unlistenKicked = await channel.listen<void>(
        COLLAB_KICKED_EVENT,
        () => {
          void this.leaveRoom();
          popupManager.add({
            type: "warning",
            message: "You were removed from the session by the host.",
          });
        },
      );
    }
    if (!this.#unlistenRoleChanged) {
      this.#unlistenRoleChanged = await channel.listen<RoleChangedPayload>(
        COLLAB_ROLE_CHANGED_EVENT,
        (payload) => this.#onRoleChanged(payload),
      );
    }
    if (!this.#unlistenDisconnected) {
      this.#unlistenDisconnected = await channel.listen<void>(
        COLLAB_DISCONNECTED_EVENT,
        () => this.#onDisconnected(),
      );
    }
    if (!this.#unlistenResync) {
      this.#unlistenResync = await channel.listen<void>(
        COLLAB_RESYNC_NEEDED_EVENT,
        () => this.#onResyncNeeded(),
      );
    }
    if (!this.#unlistenSyncWarning) {
      this.#unlistenSyncWarning = await channel.listen<void>(
        COLLAB_SYNC_WARNING_EVENT,
        () => this.#onSyncWarning(),
      );
    }
    if (!this.#unlistenTicketChanged) {
      this.#unlistenTicketChanged = await channel.listen<TicketChangedPayload>(
        COLLAB_TICKET_CHANGED_EVENT,
        (payload) => this.#onTicketChanged(payload),
      );
    }
    if (!this.#unlistenAssetReady) {
      this.#unlistenAssetReady = await channel.listen<AssetReadyPayload>(
        COLLAB_ASSET_READY_EVENT,
        (payload) => {
          bumpAsset(payload.assetId);
          invalidateInk();
        },
      );
    }
    if (!this.#pruneTimer) {
      this.#pruneTimer = setInterval(() => {
        const cutoff = Date.now() - PRESENCE_TTL_MS;
        let changed = false;
        const next: Record<string, TrackedPeer> = {};
        for (const [id, p] of Object.entries(this.peers)) {
          if (p.lastSeen >= cutoff) next[id] = p;
          else changed = true;
        }
        if (changed) this.peers = next;
      }, 2_000);
    }
  }

  /**
   * Sends this window's presence on join and whenever its page or name changes.
   * The node repeats the last one every few seconds (`PRESENCE_RESEND_MS` in
   * `collab/src/driver.rs`), so a window the system throttles stays present, and
   * no timer runs here. `derived` keeps a stroke, which replaces the page
   * object, from sending presence: only a changed id or name does.
   */
  #startPresence() {
    this.#stopPresence();
    const sess = this.session;
    const tab = this.#tab;
    if (!sess || !tab) return;
    this.#presenceStop = $effect.root(() => {
      const pageId = $derived(tab.note.content.pages[tab.note.state.current_page]?.id ?? "");
      const name = $derived(settingsStore.store.collab_name.trim() || "Guest");
      // Reads only the two deriveds, so it runs on join and when either changes.
      $effect(() => {
        this.#sendPresence(sess.peerId, name, pageId);
      });
    });
  }

  #sendPresence(peerId: string, name: string, pageId: string) {
    void commands
      .collabSendPresence({
        peerId,
        name,
        color: colorForPeer(peerId),
        pageId,
        cursor: null,
        laser: null,
      })
      .then(
        (res) => this.#notePresence(res.status === "error" ? res.error : null),
        (err) => this.#notePresence(String(err)),
      );
  }

  /**
   * Counts failed presence sends in a row. Peers stop seeing this user's
   * cursor, which is worth one message, not one per heartbeat.
   */
  #notePresence(error: string | null) {
    if (error === null) {
      this.#presenceFailures = 0;
      return;
    }
    if (++this.#presenceFailures === PRESENCE_FAILURES_BEFORE_WARNING) {
      popupManager.add({
        type: "warning",
        message: "Peers may not see you: sending presence to the session keeps failing.",
      });
    }
  }

  #stopPresence() {
    this.#presenceStop?.();
    this.#presenceStop = null;
  }

  #stopListeners() {
    this.#stopPresence();
    this.#unlistenUpdate?.();
    this.#unlistenUpdate = null;
    this.#unlistenPresence?.();
    this.#unlistenPresence = null;
    this.#unlistenPeerLeft?.();
    this.#unlistenPeerLeft = null;
    this.#unlistenKicked?.();
    this.#unlistenKicked = null;
    this.#unlistenRoleChanged?.();
    this.#unlistenRoleChanged = null;
    this.#unlistenDisconnected?.();
    this.#unlistenDisconnected = null;
    this.#unlistenResync?.();
    this.#unlistenResync = null;
    this.#unlistenSyncWarning?.();
    this.#unlistenSyncWarning = null;
    this.#lastSyncWarningAt = 0;
    this.#unlistenTicketChanged?.();
    this.#unlistenTicketChanged = null;
    this.#unlistenAssetReady?.();
    this.#unlistenAssetReady = null;
    if (this.#pruneTimer) {
      clearInterval(this.#pruneTimer);
      this.#pruneTimer = null;
    }
  }

  /**
   * The events carry no session id. They are heard only while the listeners
   * exist, and `leaveRoom` removes them, so a session that was left does not
   * hear its own late events.
   */
  #onDisconnected() {
    if (!this.session || this.disconnected) return;
    this.disconnected = true;
    this.#stopPresence();
    this.peers = {};
    popupManager.add({
      type: "warning",
      message: "The live session was disconnected. Leave and rejoin to continue.",
    });
  }

  /** The room could not be followed even after pulling it again, so the guest leaves. */
  #onResyncNeeded() {
    if (!this.session) return;
    popupManager.add({
      type: "warning",
      message: "The live session could not catch up, so it was left. Join again to continue.",
    });
    void this.leaveRoom();
  }

  /** The host could not catch up with some peers. It stays, and says so at most once a minute. */
  #onSyncWarning() {
    if (!this.session) return;
    const now = Date.now();
    if (now - this.#lastSyncWarningAt < SYNC_WARNING_TOAST_MS) return;
    this.#lastSyncWarningAt = now;
    popupManager.add({
      type: "warning",
      message: "The live session is out of sync with some peers. It will keep trying.",
    });
  }

  #removePeer(peerId: string) {
    if (!(peerId in this.peers)) return;
    const next = { ...this.peers };
    delete next[peerId];
    this.peers = next;
  }

  #onRoleChanged(payload: RoleChangedPayload) {
    const sess = this.session;
    if (!sess) return;
    if (payload.peerId === null) {
      this.session = { ...sess, role: payload.role };
      if (!sess.isHost) {
        popupManager.add({
          type: "info",
          message:
            payload.role === "viewer"
              ? "The host switched this session to view-only."
              : "The host re-enabled editing in this session.",
        });
      }
    } else {
      const next = { ...this.peerRoles };
      if (payload.role === "viewer") next[payload.peerId] = "viewer";
      else delete next[payload.peerId];
      this.peerRoles = next;
      if (!sess.isHost && payload.peerId === sess.peerId) {
        popupManager.add({
          type: "info",
          message:
            payload.role === "viewer"
              ? "The host restricted your access to view-only."
              : "The host restored your editing access.",
        });
      }
    }
    this.#guestRoleChanged();
  }

  /**
   * The host replaced the invite (a kick, or a peer demoted to view-only). The
   * ticket on screen is the new one; a ticket made before no longer admits anyone.
   */
  #onTicketChanged(payload: TicketChangedPayload) {
    const sess = this.session;
    if (!sess?.isHost) return;
    this.session = { ...sess, ticket: payload.ticket };
    popupManager.add({
      type: "info",
      message: "The invite was reset. Share the new one with anyone who has not joined yet.",
    });
  }

  /**
   * Keeps the session tab's flag in step with the role. A view-only guest has
   * nothing to save here (`Tab.unsaved`), and a change to view-only drops what
   * this window was doing to the notebook: the host's copy wins from now on.
   */
  #guestRoleChanged() {
    const tab = this.#tab;
    if (!tab) return;
    tab.viewOnlyGuest = this.isViewOnly;
    if (!this.isViewOnly || tabManager.tab !== tab) return;
    textEditor.cancel();
    mathEditor.cancel();
    lassoManager.reset();
    zoomBoxManager.close();
    if (overlayManager.open?.startsWith("pagesettings-")) overlayManager.close();
  }

  /**
   * Folds a snapshot of the notebook into `tab`, keeping every page, layer and
   * block that did not change (`mergeContent.ts`). The tab's own title, folder
   * and tags stay: a remote change only moves the edit time.
   */
  #applyNoteContent(tab: Tab, incoming: NoteData, markEdited: boolean) {
    this.#applyingRemote = true;
    try {
      const note = tab.note;
      const currentPageId = note.content.pages[note.state.current_page]?.id;
      const merged = mergeNotePages(note.content.pages, incoming.content.pages, {
        pendingBlocks: this.#pendingBlocks.ids,
        pendingPages: this.#pendingPages.ids,
        plain: plainBlocks,
      });

      // A kept layer changes in place, so its page keeps its identity.
      for (const u of merged.layers) if (u.layer.blocks !== u.blocks) u.layer.blocks = u.blocks;
      if (merged.pagesChanged) note.content.pages = merged.pages;

      // Keep the user on the same page by ID, or clamp to valid bounds.
      const pages = note.content.pages;
      if (pages.length > 0) {
        const keptIdx = currentPageId ? pages.findIndex((p) => p.id === currentPageId) : -1;
        const nextPage =
          keptIdx !== -1
            ? keptIdx
            : Math.min(Math.max(0, note.state.current_page), pages.length - 1);
        // The layer shown is chosen by page id (`State.active_layers`), so a
        // remote change to this page's layers needs no index fix here.
        note.state.current_page = nextPage;
      }

      note.meta.edited_at = Math.floor(Date.now() / 1000).toString();
      if (markEdited) tab.markEdited();
      // The change is another window's (or peer's) step, not this window's undo.
      tab.history.forget();
      tab.history.rebaseGesture(
        merged.layers.map((u) => u.diff),
        merged.pagesChanged,
      );
      // Only removals and page changes leave pruned caches behind; additions
      // are drawn into the ink cache as they come.
      if (merged.pagesChanged || merged.layers.some((u) => u.diff.removed.length > 0)) {
        canvasManager.cleanCache();
      }
    } finally {
      this.#applyingRemote = false;
    }
  }

  #onRemoteUpdate(payload: RemoteUpdatePayload) {
    const tab = this.#tab;
    if (!this.session || !tab) return;
    this.#applyNoteContent(tab, payload.noteData, !this.isViewOnly);
  }

  #onRemotePresence(presence: PeerPresence) {
    this.peers = {
      ...this.peers,
      [presence.peerId]: { ...presence, lastSeen: Date.now() },
    };
  }

  /** Forward a committed local gesture (`HistoryManager.onCommit`) to peers in order. */
  onLocalCommit(tab: Tab, change: HistoryChange) {
    if (this.#applyingRemote) return;
    if (!this.session || !this.ownsTab(tab)) return;
    if (this.isViewOnly || this.disconnected) return;

    // Copied now: `change` holds the note's live proxies, and the queue sends later.
    const wire = $state.snapshot({
      pageId: change.pageId,
      layers: change.layers,
      pages: change.pages ?? null,
    }) as CollabChange;
    // Until the send finishes, a remote snapshot does not know these ids; the
    // merge keeps them here (`mergeContent.ts`).
    const releaseBlocks = this.#pendingBlocks.hold(
      wire.layers.flatMap((d) => [...d.added.map((b) => b.id), ...d.removed]),
    );
    const releasePages = this.#pendingPages.hold([
      ...(wire.pages ?? []).map((p) => p.id),
      ...(change.removedPages ?? []),
    ]);
    const epoch = this.#epoch;
    this.#sendQueue = this.#sendQueue
      .then(async () => {
        try {
          if (epoch !== this.#epoch || !this.session) return;
          const res = await commands.collabSendChange(wire);
          if (res.status === "error") {
            popupManager.add({ type: "warning", message: res.error });
          }
        } finally {
          releaseBlocks();
          releasePages();
        }
      })
      .catch(() => {});
  }

  /** Drops what a host or join left behind when it did not start a session here. */
  #abandonStart() {
    if (!this.session) this.#stopListeners();
  }

  async hostRoom(tab: Tab, role: RoomRole): Promise<boolean> {
    if (this.hosting || this.joining) return false;
    // Another window's edits would not reach the session's peers.
    if (tab.isLinked) {
      popupManager.add({
        type: "info",
        message: "This notebook is open in another window too, so it cannot start a live session. Close the other window first.",
      });
      return false;
    }
    const epoch = ++this.#epoch;
    this.hosting = true;
    try {
      // Listeners first: the backend can send updates as soon as the room exists.
      await this.#ensureListeners();
      const relay = settingsStore.store.collab_relay_url ?? null;
      const res = await commands.collabHostRoom(snapshotNote(tab.note), role, relay, tab.assets);
      if (res.status === "error") {
        popupManager.add({ type: "destructive", message: res.error });
        this.#abandonStart();
        return false;
      }
      if (epoch !== this.#epoch) {
        // Left while the room was being made.
        await commands.collabLeaveRoom();
        this.#abandonStart();
        return false;
      }
      this.#tab = tab;
      this.session = {
        ticket: res.data.ticket,
        peerId: res.data.peerId,
        role: res.data.role,
        startedEditable: role === "editor",
        isHost: true,
        title: res.data.title,
      };
      this.peers = {};
      this.peerRoles = {};
      this.disconnected = false;
      this.#presenceFailures = 0;
      this.#startPresence();
      popupManager.add({ type: "success", message: "Live collaboration session started." });
      return true;
    } finally {
      this.hosting = false;
    }
  }

  async joinRoom(ticket: string): Promise<Tab | null> {
    if (this.hosting || this.joining) return null;
    const epoch = ++this.#epoch;
    this.joining = true;
    try {
      // Listeners first: the backend can send updates as soon as the room is joined.
      await this.#ensureListeners();
      const relay = settingsStore.store.collab_relay_url ?? null;
      const res = await commands.collabJoinRoom(ticket.trim(), relay);
      if (res.status === "error") {
        popupManager.add({ type: "destructive", message: res.error });
        this.#abandonStart();
        return null;
      }
      if (epoch !== this.#epoch) {
        // Left while the room was being joined. No tab will own the session.
        await commands.collabLeaveRoom();
        await commands.closeAssetSession(res.data.assets);
        this.#abandonStart();
        return null;
      }
      // The host's id may already be open here or be a library note, and the
      // id names the file a save writes: the joined copy gets its own.
      const noteData: NoteData = {
        ...res.data.noteData,
        meta: { ...res.data.noteData.meta, id: crypto.randomUUID() },
      };
      // Opened as external/unfiled so autosave never writes it into the library.
      // The tab reads the attachments the room serves into this session.
      const tab = tabManager.add(noteData, true, undefined, res.data.assets, true);
      // Without a tab, `add` has already closed the session it was given.
      if (!tab) {
        await commands.collabLeaveRoom();
        this.#abandonStart();
        return null;
      }
      this.#tab = tab;
      this.session = {
        ticket: res.data.ticket,
        peerId: res.data.peerId,
        role: res.data.role,
        startedEditable: res.data.role === "editor",
        isHost: false,
        title: res.data.title,
      };
      this.peers = {};
      // The room's policy names its viewers; every other peer is an editor.
      this.peerRoles = viewerRoles(res.data.viewerPeers);
      this.disconnected = false;
      this.#presenceFailures = 0;
      tab.viewOnlyGuest = this.isViewOnly;
      this.#startPresence();
      popupManager.add({
        type: "success",
        message:
          res.data.role === "viewer"
            ? `Joined "${res.data.title || "notebook"}" (view-only).`
            : `Joined "${res.data.title || "notebook"}".`,
      });
      // The ticket named its own relay, which replaces the user's setting.
      if (res.data.relayWarning) {
        popupManager.add({ type: "warning", message: res.data.relayWarning });
      }
      return tab;
    } finally {
      this.joining = false;
    }
  }

  async kickPeer(peerId: string): Promise<void> {
    const res = await commands.collabKickPeer(peerId);
    if (res.status === "error") {
      popupManager.add({ type: "destructive", message: res.error });
      return;
    }
    this.#removePeer(peerId);
    const next = { ...this.peerRoles };
    delete next[peerId];
    this.peerRoles = next;
  }

  async setRoomRole(role: RoomRole): Promise<void> {
    const res = await commands.collabSetRoomRole(role);
    if (res.status === "error") {
      popupManager.add({ type: "destructive", message: res.error });
      return;
    }
    if (this.session) {
      this.session = { ...this.session, role };
    }
  }

  async setPeerRole(peerId: string, role: RoomRole): Promise<void> {
    const res = await commands.collabSetPeerRole(peerId, role);
    if (res.status === "error") {
      popupManager.add({ type: "destructive", message: res.error });
      return;
    }
    const next = { ...this.peerRoles };
    if (role === "viewer") next[peerId] = "viewer";
    else delete next[peerId];
    this.peerRoles = next;
  }

  async leaveRoom() {
    this.#epoch++;
    const tab = this.#tab;
    this.session = null;
    this.peers = {};
    this.peerRoles = {};
    this.disconnected = false;
    this.#tab = null;
    if (tab) tab.viewOnlyGuest = false;
    this.#stopListeners();
    await commands.collabLeaveRoom();
  }

  /**
   * Shares a prepared copy of `tab`'s notebook. The ticket is shown under the
   * notebook it was made for (`shareTicket.noteId`).
   */
  async sharePreparedNotebook(
    tab: Tab,
    noteData: NoteData,
    fileName: string,
  ): Promise<string | null> {
    this.sharing = true;
    try {
      const relay = settingsStore.store.collab_relay_url ?? null;
      const noteId = tab.note.meta.id;
      const res = await commands.collabShareNotebook(tab.assets, noteData, fileName, relay);
      if (res.status === "error") {
        popupManager.add({ type: "destructive", message: res.error });
        return null;
      }
      this.shareTicket = { noteId, title: noteData.meta.title, ticket: res.data };
      return res.data;
    } finally {
      this.sharing = false;
    }
  }

  async shareNotebook(tab: Tab): Promise<string | null> {
    const fileName = `${tab.note.meta.title.trim() || "Notebook"}.rnpf`;
    return this.sharePreparedNotebook(tab, withoutActiveLayers(snapshotNote(tab.note)), fileName);
  }

  async receiveNotebook(ticket: string): Promise<Tab | null> {
    if (this.receiving) return null;
    this.receiving = true;
    try {
      const relay = settingsStore.store.collab_relay_url ?? null;
      const res = await commands.collabReceiveNotebook(ticket.trim(), relay);
      if (res.status === "error") {
        popupManager.add({ type: "destructive", message: res.error });
        return null;
      }
      const tab =
        tabManager.add(
          res.data.note_data,
          true,
          undefined,
          res.data.assets,
          res.data.is_external,
        ) ?? tabManager.tabs.find((t) => t.note.meta.id === res.data.note_data.meta.id);
      if (!tab) return null;
      popupManager.add({
        type: "success",
        message: `Received "${res.data.note_data.meta.title || "notebook"}".`,
      });
      return tab;
    } finally {
      this.receiving = false;
    }
  }
}

export const collabManager = new CollabManager();
