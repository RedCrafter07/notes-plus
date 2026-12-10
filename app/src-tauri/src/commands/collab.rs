use std::{
    collections::{BTreeSet, HashMap},
    future::Future,
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};

use collab::{
    CollabChange, CollabDoc, CollabMessage, PeerPresence, PresenceUpdate, RoomRole, RoomTicket,
    ShareTicket,
    driver::{self, DriverCmd, Link, Notice, SessionIo},
    iroh_net::{GossipTransport, IrohCollabNode},
    policy::{PolicySnapshot, canonical_peer_id},
    room::{JoinedRoom, OpenedRoom, RoomShared},
    validate_relay_url,
};
use common::{
    io::archive::Rnpf,
    structs::data::{NoteData, State},
};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tokio::sync::{Mutex, mpsc};

use crate::{
    assets::AssetStore,
    collab_assets::{AssetFetcher, SessionAssets, assets_in_change, describe_held_in},
    structs::OpenData,
    util::paths,
};

pub const COLLAB_UPDATE_EVENT: &str = "collab-update";
pub const COLLAB_PRESENCE_EVENT: &str = "collab-presence";
pub const COLLAB_PEER_LEFT_EVENT: &str = "collab-peer-left";
pub const COLLAB_KICKED_EVENT: &str = "collab-kicked";
pub const COLLAB_ROLE_CHANGED_EVENT: &str = "collab-role-changed";
/// The gossip stream ended or failed: the session is dead and the UI should leave it.
pub const COLLAB_DISCONNECTED_EVENT: &str = "collab-disconnected";
/// A guest could not catch up with the room and has to leave it. This is the last
/// resort: the driver first pulls the room's state again.
pub const COLLAB_RESYNC_NEEDED_EVENT: &str = "collab-resync-needed";
/// The host could not catch up with some peers. The host stays in the session,
/// and the window is told at most once a minute.
pub const COLLAB_SYNC_WARNING_EVENT: &str = "collab-sync-warning";
/// The host replaced the invite (a kick, or an editor demoted in an editor room). The
/// ticket it shows is out of date, and only the new one admits anyone.
pub const COLLAB_TICKET_CHANGED_EVENT: &str = "collab-ticket-changed";

/// How long a departing peer waits for its Leave to go out. Teardown must not
/// wait on a stuck network.
const LEAVE_TIMEOUT: Duration = Duration::from_secs(3);
/// The collab crate's transfer limit. Checked here before a staged notebook is
/// read into memory.
const TRANSFER_LIMIT_BYTES: u64 = 128 * 1024 * 1024;

/// Limits on what one peer may show in presence (see `sanitize_presence`).
const MAX_PRESENCE_NAME_CHARS: usize = 64;
const MAX_PRESENCE_ID_BYTES: usize = 128;
const MAX_LASER_POINTS: usize = 512;
/// Distinct peers whose presence is shown at once. Endpoint keys are free to
/// make, so without a cap one room could be flooded with cursors. A peer silent
/// for `driver::PRESENCE_TTL_MS` frees its place.
const MAX_PRESENCE_PEERS: usize = 64;
const DEFAULT_PRESENCE_COLOR: &str = "#888888";

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CollabSessionInfo {
    pub ticket: String,
    pub peer_id: String,
    pub role: RoomRole,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JoinedRoomData {
    pub note_data: NoteData,
    pub ticket: String,
    pub peer_id: String,
    pub role: RoomRole,
    pub title: String,
    /// Set when the ticket names its own relay, which replaces the user's setting.
    pub relay_warning: Option<String>,
    /// The peers the room's policy admits as viewers. Every other admitted peer is an editor.
    pub viewer_peers: Vec<String>,
    /// The session that holds this window's attachments for the room. It is the
    /// note's `assets`, as the new tab's attachments are read from it.
    pub assets: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteUpdatePayload {
    sender: String,
    note_data: NoteData,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RoleChangedPayload {
    role: RoomRole,
    peer_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TicketChangedPayload {
    ticket: String,
}

/// This window's presence as the session sends it: the number of the node's last
/// presence (`driver::presence_message`), and the update the window last sent,
/// which `spawn_presence_resend` repeats.
#[derive(Default)]
struct PresenceState {
    seq: AtomicU64,
    last: Mutex<Option<PresenceUpdate>>,
}

struct ActiveSession {
    id: u64,
    /// Label of the window that hosts or joined the session. Its events go there alone.
    owner: String,
    node: Arc<IrohCollabNode>,
    room: Arc<RoomShared>,
    /// The role the room was started with (the host's choice, or the ticket's).
    /// A room started as view-only never grants editing.
    start_role: RoomRole,
    /// The room's gossip sender, which follows the room to a new topic, and whether
    /// the room is moving.
    link: Arc<Link>,
    presence: Arc<PresenceState>,
    /// Work for the session's driver, such as a change that must be announced again.
    commands: mpsc::UnboundedSender<DriverCmd>,
    /// The session's attachments: the note's `assets`, read to serve the room and
    /// the place fetched ones are stored.
    assets: String,
    /// Fetches the attachments the room lists that this window lacks.
    fetcher: Arc<AssetFetcher>,
    task: tauri::async_runtime::JoinHandle<()>,
    presence_task: tauri::async_runtime::JoinHandle<()>,
}

impl ActiveSession {
    /// Stops the gossip task, the attachment fetches and serving the room. With
    /// `announce`, the room first hears this peer leave (bounded by `LEAVE_TIMEOUT`).
    async fn end(self, announce: bool) {
        self.fetcher.stop();
        if announce {
            let leave = CollabMessage::Leave {
                peer_id: self.node.endpoint_id(),
                sig: self.node.sign_leave(&self.room),
            };
            let _ = tokio::time::timeout(LEAVE_TIMEOUT, self.link.sender().broadcast_async(&leave)).await;
        }
        self.task.abort();
        self.presence_task.abort();
        self.node.close_room(&self.room);
    }
}

/// Repeats the window's last presence every `driver::PRESENCE_RESEND_MS`, with a
/// fresh number. A minimised or hidden window throttles its own timers, so the
/// node keeps it present. The task ends with its session (`ActiveSession::end`).
fn spawn_presence_resend(
    node: Arc<IrohCollabNode>,
    room: Arc<RoomShared>,
    link: Arc<Link>,
    presence: Arc<PresenceState>,
) -> tauri::async_runtime::JoinHandle<()> {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_millis(driver::PRESENCE_RESEND_MS)).await;
            let Some(update) = presence.last.lock().await.clone() else {
                continue;
            };
            match driver::presence_message(&node, &room, &presence.seq, update) {
                Ok(msg) => {
                    if let Err(e) = link.sender().broadcast_async(&msg).await {
                        eprintln!("Collaboration: presence could not be repeated: {e}");
                    }
                }
                Err(e) => eprintln!("Collaboration: presence could not be repeated: {e}"),
            }
        }
    })
}

/// Takes the value out of `slot` when `matches` says so, and leaves it otherwise.
fn take_if<T>(slot: &mut Option<T>, matches: impl FnOnce(&T) -> bool) -> Option<T> {
    if slot.as_ref().is_some_and(matches) {
        slot.take()
    } else {
        None
    }
}

const OTHER_WINDOW_SESSION: &str =
    "A collaboration session is running in another window. End it there first.";

/// Refuses `caller` while a live session belongs to another window. With no
/// live session, or one `caller` owns, `caller` may go on. A session belongs to
/// the window that started it, and only that window may send into it or end it.
fn check_window_may_use(live_owner: Option<&str>, caller: &str) -> Result<(), String> {
    match live_owner {
        Some(owner) if owner != caller => Err(OTHER_WINDOW_SESSION.into()),
        _ => Ok(()),
    }
}

/// Every host, join, leave, share and receive that changes the node or the
/// session holds this lock across its awaits, so two of them cannot interleave.
#[derive(Default)]
pub struct CollabRuntime {
    lifecycle: Mutex<()>,
    node: Mutex<Option<Arc<IrohCollabNode>>>,
    session: Mutex<Option<ActiveSession>>,
    next_session_id: AtomicU64,
    /// Held from reading a change's attachments to applying it, so changes are
    /// applied in the order they were made.
    send_order: Mutex<()>,
}

impl CollabRuntime {
    fn next_session_id(&self) -> u64 {
        self.next_session_id.fetch_add(1, Ordering::Relaxed)
    }

    async fn ensure_node(&self, relay_url: Option<String>) -> Result<Arc<IrohCollabNode>, String> {
        let mut guard = self.node.lock().await;
        if let Some(existing) = guard.as_ref()
            && existing.relay_url() == relay_url.as_deref()
        {
            return Ok(Arc::clone(existing));
        }
        let node = Arc::new(
            IrohCollabNode::start(relay_url)
                .await
                .map_err(|e| e.to_string())?,
        );
        if let Some(old) = guard.replace(Arc::clone(&node)) {
            // A clone of the old node may still be alive, so it is shut down
            // through `&self` rather than by taking ownership of the `Arc`.
            tauri::async_runtime::spawn(async move { old.shutdown().await });
        }
        Ok(node)
    }

    /// Refuses `caller` while a live session belongs to another window.
    async fn check_may_use(&self, caller: &str) -> Result<(), String> {
        let slot = self.session.lock().await;
        check_window_may_use(slot.as_ref().map(|s| s.owner.as_str()), caller)
    }

    /// Ends the session `owner` holds, if it holds one, announcing the departure.
    async fn clear_session_of(&self, owner: &str) {
        self.end_sessions_where(|s| s.owner == owner, true).await;
    }

    async fn end_session(&self, id: u64, announce: bool) {
        self.end_sessions_where(move |s| s.id == id, announce).await;
    }

    async fn end_sessions_where(
        &self,
        matches: impl FnOnce(&ActiveSession) -> bool,
        announce: bool,
    ) {
        // The session leaves the slot first, so no command can use it while it
        // ends, and it ends without holding the lock.
        let ended = {
            let mut slot = self.session.lock().await;
            take_if(&mut slot, matches)
        };
        if let Some(session) = ended {
            session.end(announce).await;
        }
    }
}

/// The peers a room's policy admits as viewers. A joiner starts from this list,
/// because a peer the policy does not name counts as an editor.
fn viewer_peers(snapshot: &PolicySnapshot) -> Vec<String> {
    snapshot
        .peers
        .iter()
        .filter(|(_, role)| **role == RoomRole::Viewer)
        .map(|(id, _)| id.clone())
        .collect()
}

/// Tells the window that owns the session that the invite was replaced.
fn emit_ticket_changed(app: &AppHandle, owner: &str, ticket: &RoomTicket) -> Result<(), String> {
    let ticket = ticket.encode().map_err(|e| e.to_string())?;
    let _ = app.emit_to(owner, COLLAB_TICKET_CHANGED_EVENT, TicketChangedPayload { ticket });
    Ok(())
}

/// Runs the driver of a session (`driver::run`) on the async runtime. What the
/// driver tells the window goes to the owning window through `forward_notice`.
fn spawn_session(
    app: AppHandle,
    owner: String,
    session_id: u64,
    io: SessionIo,
    fetcher: Arc<AssetFetcher>,
) -> tauri::async_runtime::JoinHandle<()> {
    let mut presence_peers = HashMap::new();
    tauri::async_runtime::spawn(driver::run(io, move |notice| {
        forward_notice(&app, &owner, session_id, &mut presence_peers, &fetcher, notice);
    }))
}

/// Shows one notice from a session's driver to the window that owns the session.
/// A removal ends the session too, from a task of its own, which takes it out of
/// the runtime's slot.
fn forward_notice(
    app: &AppHandle,
    owner: &str,
    session_id: u64,
    presence_peers: &mut HashMap<String, Instant>,
    fetcher: &Arc<AssetFetcher>,
    notice: Notice,
) {
    match notice {
        Notice::Update { sender, note } => {
            // The change may use attachments this window lacks: those are fetched.
            let used = note.used_assets();
            emit_to_owner(
                app,
                owner,
                COLLAB_UPDATE_EVENT,
                RemoteUpdatePayload {
                    sender,
                    note_data: *note,
                },
            );
            // The refresh probes the store on a blocking thread, so it runs as a task of its own.
            let fetcher = Arc::clone(fetcher);
            tauri::async_runtime::spawn(async move { fetcher.refresh(&used).await });
        }
        // Presence is shown only within the cap on peers, and only once it is cleaned.
        // A peer silent for the TTL frees its place under the cap as well.
        Notice::Presence(presence) => {
            let Some(presence) = sanitize_presence(presence) else {
                return;
            };
            if admit_presence_peer(presence_peers, &presence.peer_id, Instant::now()) {
                emit_to_owner(app, owner, COLLAB_PRESENCE_EVENT, presence);
            }
        }
        // A peer that left frees its place under the presence cap.
        Notice::PeerLeft(peer) => {
            presence_peers.remove(&peer);
            emit_to_owner(app, owner, COLLAB_PEER_LEFT_EVENT, peer);
        }
        Notice::RoleChanged { peer_id, role } => emit_to_owner(
            app,
            owner,
            COLLAB_ROLE_CHANGED_EVENT,
            RoleChangedPayload { role, peer_id },
        ),
        Notice::Kicked => {
            emit_to_owner(app, owner, COLLAB_KICKED_EVENT, ());
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                app.state::<CollabRuntime>()
                    .end_session(session_id, false)
                    .await;
            });
        }
        // The room moved to a new topic after a kick: the old invite admits nobody now.
        Notice::TicketChanged(ticket) => {
            if let Err(e) = emit_ticket_changed(app, owner, &ticket) {
                eprintln!("Collaboration: the new invite could not be shown: {e}");
            }
        }
        Notice::ResyncNeeded => emit_to_owner(app, owner, COLLAB_RESYNC_NEEDED_EVENT, ()),
        Notice::SyncWarning => emit_to_owner(app, owner, COLLAB_SYNC_WARNING_EVENT, ()),
        Notice::Disconnected => emit_to_owner(app, owner, COLLAB_DISCONNECTED_EVENT, ()),
    }
}

fn emit_to_owner<S: Serialize + Clone>(app: &AppHandle, owner: &str, event: &str, payload: S) {
    let _ = app.emit_to(owner, event, payload);
}

#[tauri::command]
#[specta::specta]
pub async fn collab_host_room(
    app: AppHandle,
    window: WebviewWindow,
    note_data: NoteData,
    role: RoomRole,
    relay_url: Option<String>,
    assets: String,
) -> Result<CollabSessionInfo, String> {
    let relay_url = checked_relay(relay_url)?;
    // Hashing reads every attachment, so it runs before the lifecycle lock is taken.
    let held = describe_held_in(&app, assets.clone(), note_data.used_assets()).await?;
    let runtime = app.state::<CollabRuntime>();
    let _lifecycle = runtime.lifecycle.lock().await;
    runtime.check_may_use(window.label()).await?;
    runtime.clear_session_of(window.label()).await;

    let node = runtime.ensure_node(relay_url).await?;
    // The room lists the attachments this window holds, with this window as their origin.
    let origin = node.endpoint_id();
    let listed: Vec<_> = held
        .into_iter()
        .filter_map(|h| h.manifest_entry(&origin))
        .collect();
    let doc = Arc::new(CollabDoc::from_note(&note_data).map_err(|e| e.to_string())?);
    doc.register_assets(&listed).map_err(|e| e.to_string())?;
    let title = note_data.meta.title.clone();
    let source = SessionAssets::source(app.clone(), assets.clone());
    let OpenedRoom {
        room,
        events,
        ticket,
    } = node
        .open_room(doc, role, title.clone(), Some(source))
        .map_err(|e| e.to_string())?;
    let encoded = match ticket.encode() {
        Ok(encoded) => encoded,
        Err(e) => {
            node.close_room(&room);
            return Err(e.to_string());
        }
    };
    // The host has no bootstrap peers: the others find it through the ticket.
    let topic = match node.subscribe_topic(&room, &[]).await {
        Ok(topic) => topic,
        Err(e) => {
            node.close_room(&room);
            return Err(e.to_string());
        }
    };

    let peer_id = node.endpoint_id();
    let owner = window.label().to_string();
    let session_id = runtime.next_session_id();
    // Guests add attachments through their changes, and this fetches them.
    let fetcher = AssetFetcher::new(
        app.clone(),
        owner.clone(),
        Arc::clone(&node),
        Arc::clone(&room),
        assets.clone(),
    );
    let (sender, receiver) = topic.split();
    let link = Arc::new(Link::new(GossipTransport::new(
        sender,
        tokio::runtime::Handle::current(),
    )));
    let (command_tx, commands) = mpsc::unbounded_channel();
    let task = spawn_session(
        app.clone(),
        owner.clone(),
        session_id,
        SessionIo {
            node: Arc::clone(&node),
            room: Arc::clone(&room),
            link: Arc::clone(&link),
            receiver,
            events,
            commands,
            command_tx: command_tx.clone(),
        },
        Arc::clone(&fetcher),
    );

    let presence = Arc::new(PresenceState::default());
    let presence_task = spawn_presence_resend(
        Arc::clone(&node),
        Arc::clone(&room),
        Arc::clone(&link),
        Arc::clone(&presence),
    );

    *runtime.session.lock().await = Some(ActiveSession {
        id: session_id,
        owner,
        node,
        room,
        start_role: role,
        link,
        presence,
        commands: command_tx,
        assets,
        fetcher,
        task,
        presence_task,
    });

    Ok(CollabSessionInfo {
        ticket: encoded,
        peer_id,
        role,
        title,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn collab_join_room(
    app: AppHandle,
    window: WebviewWindow,
    ticket: String,
    relay_url: Option<String>,
) -> Result<JoinedRoomData, String> {
    let parsed = RoomTicket::decode(&ticket).map_err(|e| e.to_string())?;
    let ticket_relay = checked_relay(parsed.relay_url.clone())?;
    let user_relay = checked_relay(relay_url)?;
    // The ticket's relay replaces the user's setting, so the UI is told when they differ.
    let relay_warning = ticket_relay
        .as_ref()
        .filter(|url| user_relay.as_deref() != Some(url.as_str()))
        .map(|url| format!("This room uses its own relay, {url}, instead of your relay setting."));
    let effective_relay = ticket_relay.or(user_relay);

    let runtime = app.state::<CollabRuntime>();
    let _lifecycle = runtime.lifecycle.lock().await;
    runtime.check_may_use(window.label()).await?;
    runtime.clear_session_of(window.label()).await;

    let node = runtime.ensure_node(effective_relay).await?;
    // The room serves this window's attachments, and the ones it fetches are stored
    // in this session.
    let store = app.state::<AssetStore>();
    let assets = store.create_session();
    let serve = SessionAssets::source(app.clone(), assets.clone());
    let doc = Arc::new(CollabDoc::new());
    // enter_room has applied the catch-up to the room's document already, so the
    // note is read from it.
    let JoinedRoom {
        room,
        events,
        topic,
    } = match node.enter_room(&parsed, doc, Some(serve)).await {
        Ok(joined) => joined,
        Err(e) => {
            store.close(&assets);
            return Err(e.to_string());
        }
    };
    let note_data = match room.doc().to_note(&State::default()) {
        Ok(note_data) => note_data,
        Err(e) => {
            node.close_room(&room);
            store.close(&assets);
            return Err(e.to_string());
        }
    };

    let peer_id = node.endpoint_id();
    let snapshot = room.snapshot();
    // enter_room admitted this peer, so it is listed. A viewer is the safe default if not.
    let role = snapshot
        .peers
        .get(&peer_id)
        .copied()
        .unwrap_or(RoomRole::Viewer);
    let viewers = viewer_peers(&snapshot);
    let owner = window.label().to_string();
    let session_id = runtime.next_session_id();
    let fetcher = AssetFetcher::new(
        app.clone(),
        owner.clone(),
        Arc::clone(&node),
        Arc::clone(&room),
        assets.clone(),
    );

    let (sender, receiver) = topic.split();
    let link = Arc::new(Link::new(GossipTransport::new(
        sender,
        tokio::runtime::Handle::current(),
    )));
    let (command_tx, commands) = mpsc::unbounded_channel();
    let task = spawn_session(
        app.clone(),
        owner.clone(),
        session_id,
        SessionIo {
            node: Arc::clone(&node),
            room: Arc::clone(&room),
            link: Arc::clone(&link),
            receiver,
            events,
            commands,
            command_tx: command_tx.clone(),
        },
        Arc::clone(&fetcher),
    );

    let presence = Arc::new(PresenceState::default());
    let presence_task = spawn_presence_resend(
        Arc::clone(&node),
        Arc::clone(&room),
        Arc::clone(&link),
        Arc::clone(&presence),
    );

    *runtime.session.lock().await = Some(ActiveSession {
        id: session_id,
        owner,
        node,
        room,
        start_role: parsed.role,
        link,
        presence,
        commands: command_tx,
        assets: assets.clone(),
        fetcher: Arc::clone(&fetcher),
        task,
        presence_task,
    });
    // The attachments the note uses that the room lists and this window lacks start to arrive now.
    fetcher.refresh(&note_data.used_assets()).await;

    Ok(JoinedRoomData {
        note_data,
        ticket,
        peer_id,
        role,
        title: parsed.title,
        relay_warning,
        viewer_peers: viewers,
        assets,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn collab_send_change(
    app: AppHandle,
    window: WebviewWindow,
    change: CollabChange,
) -> Result<(), String> {
    let runtime = app.state::<CollabRuntime>();
    // One change at a time: a change that brings attachments waits while they are
    // read, and the change after it must not be applied first.
    let _order = runtime.send_order.lock().await;
    let (session_id, room, node, assets) = {
        let guard = runtime.session.lock().await;
        let Some(session) = guard.as_ref() else {
            return Ok(());
        };
        check_window_may_use(Some(session.owner.as_str()), window.label())?;
        if !session.room.may_write(&session.node.endpoint_id()) {
            return Err("View-only session cannot send edits.".into());
        }
        (
            session.id,
            Arc::clone(&session.room),
            Arc::clone(&session.node),
            session.assets.clone(),
        )
    };
    // The attachments the change brings that the room does not list yet are read
    // first, and registered in the same update as the change.
    let mut fresh = assets_in_change(&change);
    if !fresh.is_empty() {
        let listed: BTreeSet<String> = room
            .doc()
            .asset_manifest()
            .into_iter()
            .map(|(id, _)| id)
            .collect();
        fresh.retain(|id| !listed.contains(id));
    }
    let origin = node.endpoint_id();
    let entries: Vec<_> = if fresh.is_empty() {
        Vec::new()
    } else {
        describe_held_in(&app, assets, fresh)
            .await?
            .into_iter()
            .filter_map(|h| h.manifest_entry(&origin))
            .collect()
    };
    // The change enters the document under the lock, so changes stay in order.
    // The send happens after the lock is released.
    let (node, room, link, commands, update) = {
        let guard = runtime.session.lock().await;
        // The session may have ended while the attachments were read.
        let Some(session) = guard.as_ref().filter(|s| s.id == session_id) else {
            return Ok(());
        };
        check_window_may_use(Some(session.owner.as_str()), window.label())?;
        let update = session
            .room
            .doc()
            .apply_local_change_with_assets(&change, &entries)
            .map_err(|e| e.to_string())?;
        if update.is_empty() {
            return Ok(());
        }
        (
            Arc::clone(&session.node),
            Arc::clone(&session.room),
            Arc::clone(&session.link),
            session.commands.clone(),
            update,
        )
    };
    // The change is in this window's copy already. `send_local` sends it to the room,
    // or announces it so the others pull it, and holds it while the room moves to a
    // new topic. So a send that reaches nobody yet is not an error here.
    driver::send_local(&node, &room, &link, &commands, &update).await;
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn collab_send_presence(
    app: AppHandle,
    window: WebviewWindow,
    presence: PresenceUpdate,
) -> Result<(), String> {
    let runtime = app.state::<CollabRuntime>();
    let (sender, msg) = {
        let guard = runtime.session.lock().await;
        let Some(session) = guard.as_ref() else {
            return Ok(());
        };
        check_window_may_use(Some(session.owner.as_str()), window.label())?;
        // Numbers and signs the presence. Refuses one that names another peer.
        let msg = driver::presence_message(&session.node, &session.room, &session.presence.seq, presence.clone())
            .map_err(|e| e.to_string())?;
        // From now on the session repeats this one until the window sends another.
        *session.presence.last.lock().await = Some(presence);
        (session.link.sender(), msg)
    };
    sender
        .broadcast_async(&msg)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn collab_kick_peer(
    app: AppHandle,
    window: WebviewWindow,
    peer_id: String,
) -> Result<(), String> {
    let runtime = app.state::<CollabRuntime>();
    let guard = runtime.session.lock().await;
    let Some(session) = guard.as_ref() else {
        return Err("No active collaboration session.".into());
    };
    check_window_may_use(Some(session.owner.as_str()), window.label())?;
    if !session.room.is_host() {
        return Err("Only the host can remove peers.".into());
    }
    let peer_id = canonical_peer_id(&peer_id).ok_or_else(|| "Unknown peer.".to_string())?;
    if peer_id == session.node.endpoint_id() {
        return Err("The host cannot remove itself.".into());
    }
    // A kicked peer holds the invite it was given, so the invite is replaced first:
    // no policy may take effect while the old ticket still admits. The kick's policy
    // moves the room to a new topic, and the driver shows the new invite once the
    // move is done (`Notice::TicketChanged`).
    let ticket = session
        .room
        .rotate_invite()
        .ok_or_else(|| "Only the host can change the invite.".to_string())?;
    if session
        .node
        .update_policy(&session.room, |policy| policy.kick(&peer_id))
        .is_none()
    {
        // No policy changed, so no move is under way to report the invite with.
        emit_ticket_changed(&app, &session.owner, &ticket)?;
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn collab_set_room_role(
    app: AppHandle,
    window: WebviewWindow,
    role: RoomRole,
) -> Result<(), String> {
    let runtime = app.state::<CollabRuntime>();
    let guard = runtime.session.lock().await;
    let Some(session) = guard.as_ref() else {
        return Err("No active collaboration session.".into());
    };
    check_window_may_use(Some(session.owner.as_str()), window.label())?;
    if !session.room.is_host() {
        return Err("Only the host can change session permissions.".into());
    }
    if role == RoomRole::Editor && session.start_role == RoomRole::Viewer {
        return Err(
            "This session was started as view-only. Start a new editable session to let guests edit."
                .into(),
        );
    }
    session
        .node
        .update_policy(&session.room, |policy| policy.set_room_role(role));
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn collab_set_peer_role(
    app: AppHandle,
    window: WebviewWindow,
    peer_id: String,
    role: RoomRole,
) -> Result<(), String> {
    let runtime = app.state::<CollabRuntime>();
    let guard = runtime.session.lock().await;
    let Some(session) = guard.as_ref() else {
        return Err("No active collaboration session.".into());
    };
    check_window_may_use(Some(session.owner.as_str()), window.label())?;
    if !session.room.is_host() {
        return Err("Only the host can change peer permissions.".into());
    }
    if role == RoomRole::Editor && session.start_role == RoomRole::Viewer {
        return Err("This session was started as view-only.".into());
    }
    let peer_id = canonical_peer_id(&peer_id).ok_or_else(|| "Unknown peer.".to_string())?;
    // The decision is read from the policy the change is made on, under its lock.
    let mut replaces_invite = false;
    let changed = session
        .node
        .update_policy(&session.room, |policy| {
            replaces_invite = policy.demotion_replaces_invite(&peer_id, role);
            policy.set_peer_role(&peer_id, role);
        })
        .is_some();
    // An editor demoted in an editor room holds an invite that admits editors, so the
    // invite is replaced. Other changes leave it alone (`PolicySnapshot::demotion_replaces_invite`).
    if changed && replaces_invite {
        let ticket = session
            .room
            .rotate_invite()
            .ok_or_else(|| "Only the host can change the invite.".to_string())?;
        emit_ticket_changed(&app, &session.owner, &ticket)?;
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn collab_leave_room(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let runtime = app.state::<CollabRuntime>();
    let _lifecycle = runtime.lifecycle.lock().await;
    runtime.check_may_use(window.label()).await?;
    runtime.clear_session_of(window.label()).await;
    Ok(())
}

/// Publishes a notebook as an `.rnpf` blob over `iroh-blobs` and returns a
/// shareable `rnp-share:...` ticket for P2P transfer. The shared copy carries
/// no study progress.
#[tauri::command]
#[specta::specta]
pub async fn collab_share_notebook(
    app: AppHandle,
    window: WebviewWindow,
    assets: String,
    mut note_data: NoteData,
    file_name: String,
    relay_url: Option<String>,
) -> Result<String, String> {
    let relay_url = checked_relay(relay_url)?;
    note_data.state.cards.clear();
    let staging = paths::cache_dir(&app)
        .map_err(|e| format!("Could not pack notebook for sharing: {e}"))?
        .join("share");
    let app_clone = app.clone();
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        pack_for_sharing(&app_clone, &staging, &assets, &note_data)
    })
    .await
    .map_err(|e| format!("Notebook packing task failed: {e}"))??;

    let runtime = app.state::<CollabRuntime>();
    let node = {
        let _lifecycle = runtime.lifecycle.lock().await;
        runtime.check_may_use(window.label()).await?;
        // A live session keeps the node it was started on, so sharing through
        // another relay would end that session.
        let live = runtime.session.lock().await.is_some();
        let on_other_relay = live
            && runtime
                .node
                .lock()
                .await
                .as_ref()
                .is_some_and(|n| n.relay_url() != relay_url.as_deref());
        if on_other_relay {
            return Err(
                "Your live session uses another relay. End the session before sharing through a different relay."
                    .into(),
            );
        }
        runtime.ensure_node(relay_url).await?
    };
    let ticket = node
        .share_notebook(bytes, file_name)
        .await
        .map_err(|e| e.to_string())?;
    ticket.encode().map_err(|e| e.to_string())
}

/// Receives a P2P-shared `.rnpf` notebook from a `rnp-share:...` ticket via
/// `iroh-blobs` and opens it as an unsaved editable notebook.
#[tauri::command]
#[specta::specta]
pub async fn collab_receive_notebook(
    app: AppHandle,
    ticket: String,
    relay_url: Option<String>,
) -> Result<OpenData, String> {
    let parsed = ShareTicket::decode(&ticket).map_err(|e| e.to_string())?;
    let ticket_relay = checked_relay(parsed.relay_url.clone())?;
    let user_relay = checked_relay(relay_url)?;
    if let Some(url) = ticket_relay
        .as_ref()
        .filter(|url| user_relay.as_deref() != Some(url.as_str()))
    {
        eprintln!("Collaboration: a shared notebook uses its own relay, {url}.");
    }
    let effective_relay = ticket_relay.or(user_relay);

    let runtime = app.state::<CollabRuntime>();
    // Choosing the node holds the lifecycle lock, so a session cannot start on
    // a node that this would replace. The download runs without the lock.
    let (node, ephemeral) = {
        let _lifecycle = runtime.lifecycle.lock().await;
        let existing = runtime.node.lock().await.clone();
        let has_session = runtime.session.lock().await.is_some();
        match existing {
            Some(node) if node.relay_url() == effective_relay.as_deref() => (node, false),
            // A live session keeps its node, so this fetch gets a node of its own.
            _ if has_session => (
                Arc::new(
                    IrohCollabNode::start(effective_relay.clone())
                        .await
                        .map_err(|e| e.to_string())?,
                ),
                true,
            ),
            _ => (runtime.ensure_node(effective_relay.clone()).await?, false),
        }
    };

    let fetched = node.receive_notebook(&parsed).await.map_err(|e| e.to_string());
    if ephemeral {
        node.shutdown().await;
    }
    let bytes = fetched?;

    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || stage_received(&app_clone, bytes))
        .await
        .map_err(|e| format!("Receive task failed: {e}"))?
}

/// Closes the sessions a closing window owns. Called when a window is destroyed.
pub fn close_collab_for_window(app: &AppHandle, label: &str) {
    let app = app.clone();
    let label = label.to_string();
    tauri::async_runtime::spawn(async move {
        app.state::<CollabRuntime>()
            .end_sessions_where(move |s| s.owner == label, true)
            .await;
    });
}

/// Ends any live session as the app quits. Bounded, so a stuck network cannot hold the exit.
pub fn close_collab_on_exit(app: &AppHandle) {
    let runtime = app.state::<CollabRuntime>();
    block_on_bounded(LEAVE_TIMEOUT, runtime.end_sessions_where(|_| true, true));
}

/// Runs `fut` to its end on Tauri's runtime, or gives up after `limit`. The
/// timeout is created inside the runtime: the exit handler runs outside one, and
/// a tokio timer made there panics, which aborts the release build.
fn block_on_bounded<F: Future<Output = ()>>(limit: Duration, fut: F) {
    tauri::async_runtime::block_on(async {
        let _ = tokio::time::timeout(limit, fut).await;
    });
}

/// Packs the notebook into a private staging file under the cache and returns its bytes.
fn pack_for_sharing(
    app: &AppHandle,
    staging: &Path,
    assets: &str,
    note_data: &NoteData,
) -> Result<Vec<u8>, String> {
    std::fs::create_dir_all(staging)
        .map_err(|e| format!("Could not pack notebook for sharing: {e}"))?;
    let tmp = staging.join(format!("{}.rnpf", uuid::Uuid::new_v4()));
    let res = app
        .state::<AssetStore>()
        .write_copy(assets, &tmp, note_data, None)
        .map_err(|e| e.to_string())
        .and_then(|()| read_within_transfer_limit(&tmp));
    let _ = std::fs::remove_file(&tmp);
    res.map_err(|e| format!("Could not pack notebook for sharing: {e}"))
}

/// Reads a staged file, refusing one over the transfer limit before it is read.
fn read_within_transfer_limit(path: &Path) -> Result<Vec<u8>, String> {
    let len = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
    ensure_within_transfer_limit(len)?;
    std::fs::read(path).map_err(|e| e.to_string())
}

fn ensure_within_transfer_limit(len: u64) -> Result<(), String> {
    if len > TRANSFER_LIMIT_BYTES {
        return Err("The notebook is larger than the 128 MB transfer limit.".into());
    }
    Ok(())
}

/// Writes a received notebook under the cache and opens it. The file stays
/// while the note is open, because its attachments are read from it. A failure
/// removes it.
fn stage_received(app: &AppHandle, bytes: Vec<u8>) -> Result<OpenData, String> {
    let dir = paths::cache_dir(app)
        .map_err(|e| format!("Could not stage received notebook: {e}"))?
        .join("received");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not stage received notebook: {e}"))?;
    let tmp = dir.join(format!("{}.rnpf", uuid::Uuid::new_v4()));
    let opened = std::fs::write(&tmp, bytes)
        .map_err(|e| format!("Could not stage received notebook: {e}"))
        .and_then(|()| open_received(app, &tmp));
    if opened.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    opened
}

/// Opens a received notebook without upgrading it in place. The bytes are
/// untrusted, and `Rnpf::new` would rewrite an alpha.3 file on disk.
fn open_received(app: &AppHandle, path: &Path) -> Result<OpenData, String> {
    let file =
        std::fs::File::open(path).map_err(|e| format!("Could not stage received notebook: {e}"))?;
    let archive = Rnpf::from_reader(file)
        .map_err(|e| format!("Received file is not a valid notebook: {e}"))?;
    let mut data = archive
        .build_data()
        .map_err(|e| format!("Could not read received notebook: {e}"))?;
    let assets = app
        .state::<AssetStore>()
        .open(path, &archive)
        .map_err(|e| format!("Could not open notebook assets: {e}"))?;
    data.meta.id = uuid::Uuid::new_v4().to_string();
    Ok(OpenData {
        is_external: true,
        path: String::new(),
        note_data: data,
        assets,
    })
}

/// The relay URL a setting or a command passes in, checked and trimmed. Blank
/// means n0's public relays.
fn checked_relay(raw: Option<String>) -> Result<Option<String>, String> {
    let Some(raw) = raw
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    else {
        return Ok(None);
    };
    validate_relay_url(&raw)
        .map(Some)
        .map_err(|e| e.to_string())
}

/// Makes a presence safe to show. The name is cleaned and capped, a colour that
/// is not `#rrggbb` gets a default, non-finite points are dropped, and the
/// laser keeps its newest points. A presence with no usable page is refused.
fn sanitize_presence(mut presence: PeerPresence) -> Option<PeerPresence> {
    if presence.page_id.is_empty() || presence.page_id.len() > MAX_PRESENCE_ID_BYTES {
        return None;
    }
    let cleaned: String = presence
        .name
        .chars()
        .filter(|c| !c.is_control())
        .collect();
    presence.name = cleaned
        .trim()
        .chars()
        .take(MAX_PRESENCE_NAME_CHARS)
        .collect();
    if !is_hex_colour(&presence.color) {
        presence.color = DEFAULT_PRESENCE_COLOR.into();
    }
    presence.cursor = presence.cursor.filter(is_finite_point);
    presence.laser = presence.laser.map(|points| {
        let mut kept: Vec<[f32; 2]> = points.into_iter().filter(is_finite_point).collect();
        let excess = kept.len().saturating_sub(MAX_LASER_POINTS);
        kept.drain(..excess);
        kept
    });
    Some(presence)
}

fn is_finite_point(point: &[f32; 2]) -> bool {
    point[0].is_finite() && point[1].is_finite()
}

fn is_hex_colour(colour: &str) -> bool {
    colour.len() == 7
        && colour.starts_with('#')
        && colour.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
}

/// Whether presence from `peer`, heard at `now`, is shown. `seen` holds when each
/// shown peer was last heard. A peer silent for `driver::PRESENCE_TTL_MS` is
/// forgotten first, so it frees its place. A peer still known stays shown and
/// its time is refreshed; a new one needs a free place among `MAX_PRESENCE_PEERS`.
fn admit_presence_peer(seen: &mut HashMap<String, Instant>, peer: &str, now: Instant) -> bool {
    let ttl = Duration::from_millis(driver::PRESENCE_TTL_MS);
    seen.retain(|_, heard| now.saturating_duration_since(*heard) < ttl);
    if let Some(heard) = seen.get_mut(peer) {
        *heard = now;
        return true;
    }
    if seen.len() >= MAX_PRESENCE_PEERS {
        return false;
    }
    seen.insert(peer.to_string(), now);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn presence() -> PeerPresence {
        PeerPresence {
            peer_id: "peer".into(),
            name: "Ada".into(),
            color: "#89b4fa".into(),
            page_id: "page-1".into(),
            cursor: Some([1.0, 2.0]),
            laser: None,
            seq: 1,
        }
    }

    #[test]
    fn a_well_formed_presence_passes_unchanged() {
        assert_eq!(sanitize_presence(presence()), Some(presence()));
    }

    #[test]
    fn the_name_is_cleaned_and_capped() {
        let mut p = presence();
        p.name = format!("  {}\u{7}  ", "x".repeat(200));
        let name = sanitize_presence(p).unwrap().name;
        assert_eq!(name.chars().count(), MAX_PRESENCE_NAME_CHARS);
        assert!(name.chars().all(|c| c == 'x'));
    }

    #[test]
    fn a_bad_colour_falls_back_to_the_default() {
        for bad in ["red", "#12345", "#12345g", "#1234567", "rgb(1,2,3)"] {
            let mut p = presence();
            p.color = bad.into();
            assert_eq!(
                sanitize_presence(p).unwrap().color,
                DEFAULT_PRESENCE_COLOR,
                "{bad} should not be a colour"
            );
        }
        let mut p = presence();
        p.color = "#A1b2C3".into();
        assert_eq!(sanitize_presence(p).unwrap().color, "#A1b2C3");
    }

    #[test]
    fn non_finite_points_are_dropped() {
        let mut p = presence();
        p.cursor = Some([f32::NAN, 1.0]);
        p.laser = Some(vec![[0.0, 0.0], [f32::INFINITY, 1.0], [3.0, 4.0]]);
        let s = sanitize_presence(p).unwrap();
        assert_eq!(s.cursor, None);
        assert_eq!(s.laser, Some(vec![[0.0, 0.0], [3.0, 4.0]]));
    }

    #[test]
    fn the_laser_keeps_its_newest_points() {
        let mut p = presence();
        p.laser = Some((0..MAX_LASER_POINTS + 10).map(|i| [i as f32, 0.0]).collect());
        let laser = sanitize_presence(p).unwrap().laser.unwrap();
        assert_eq!(laser.len(), MAX_LASER_POINTS);
        assert_eq!(laser.first(), Some(&[10.0, 0.0]));
        assert_eq!(laser.last(), Some(&[(MAX_LASER_POINTS + 9) as f32, 0.0]));
    }

    #[test]
    fn a_presence_needs_a_usable_page() {
        let mut p = presence();
        p.page_id = String::new();
        assert_eq!(sanitize_presence(p), None);
        let mut p = presence();
        p.page_id = "x".repeat(MAX_PRESENCE_ID_BYTES + 1);
        assert_eq!(sanitize_presence(p), None);
    }

    #[test]
    fn presence_peers_are_capped_and_a_leaving_peer_frees_its_place() {
        let t0 = Instant::now();
        let mut seen = HashMap::new();
        for i in 0..MAX_PRESENCE_PEERS {
            assert!(admit_presence_peer(&mut seen, &format!("peer-{i}"), t0));
        }
        assert!(!admit_presence_peer(&mut seen, "one-too-many", t0));
        assert!(
            admit_presence_peer(&mut seen, "peer-0", t0),
            "a peer already shown stays shown"
        );
        seen.remove("peer-0");
        assert!(admit_presence_peer(&mut seen, "one-too-many", t0));
    }

    #[test]
    fn a_full_set_of_live_peers_refuses_a_new_one_until_the_ttl_passes() {
        let t0 = Instant::now();
        let ttl = Duration::from_millis(driver::PRESENCE_TTL_MS);
        let mut seen = HashMap::new();
        for i in 0..MAX_PRESENCE_PEERS {
            assert!(admit_presence_peer(&mut seen, &format!("peer-{i}"), t0));
        }
        let just_before = t0 + ttl - Duration::from_millis(1);
        assert!(!admit_presence_peer(&mut seen, "newcomer", just_before));
        assert_eq!(seen.len(), MAX_PRESENCE_PEERS, "a refusal changes nothing");
        assert!(admit_presence_peer(&mut seen, "newcomer", t0 + ttl));
    }

    #[test]
    fn silent_peers_free_their_places_after_the_ttl() {
        let t0 = Instant::now();
        let ttl = Duration::from_millis(driver::PRESENCE_TTL_MS);
        let mut seen = HashMap::new();
        for i in 0..MAX_PRESENCE_PEERS {
            assert!(admit_presence_peer(&mut seen, &format!("ghost-{i}"), t0));
        }
        // Each ghost sent once and went silent (a crash, a lost network).
        assert!(admit_presence_peer(&mut seen, "fresh", t0 + ttl));
        assert_eq!(seen.len(), 1, "the silent peers were forgotten");
    }

    #[test]
    fn a_known_peer_is_refreshed_and_keeps_its_place() {
        let t0 = Instant::now();
        let ttl = Duration::from_millis(driver::PRESENCE_TTL_MS);
        let mut seen = HashMap::new();
        for i in 0..MAX_PRESENCE_PEERS {
            assert!(admit_presence_peer(&mut seen, &format!("peer-{i}"), t0));
        }
        // Only peer-0 repeats, late in the TTL; every other peer goes silent.
        let late = t0 + ttl - Duration::from_millis(500);
        assert!(admit_presence_peer(&mut seen, "peer-0", late));
        // Past the TTL of the others but within peer-0's refreshed one: the silent
        // peers' places go to newcomers, and peer-0 keeps its own, so the set fills
        // up to the cap and no more.
        let later = t0 + ttl + Duration::from_millis(100);
        for i in 0..MAX_PRESENCE_PEERS - 1 {
            assert!(admit_presence_peer(&mut seen, &format!("new-{i}"), later));
        }
        assert!(seen.contains_key("peer-0"), "the refreshed peer is still known");
        assert!(
            !admit_presence_peer(&mut seen, "one-too-many", later),
            "peer-0 still holds its place"
        );
    }

    #[test]
    fn a_settings_relay_is_trimmed_and_must_be_https() {
        assert_eq!(checked_relay(None), Ok(None));
        assert_eq!(checked_relay(Some("  ".into())), Ok(None));
        assert_eq!(
            checked_relay(Some(" https://relay.school.edu ".into())),
            Ok(Some("https://relay.school.edu".into()))
        );
        assert!(checked_relay(Some("http://relay.school.edu".into())).is_err());
    }

    #[test]
    fn the_transfer_limit_is_inclusive() {
        assert!(ensure_within_transfer_limit(TRANSFER_LIMIT_BYTES).is_ok());
        assert!(ensure_within_transfer_limit(TRANSFER_LIMIT_BYTES + 1).is_err());
    }

    #[test]
    fn only_the_matching_session_is_taken() {
        let mut slot = Some(("main", 1));
        assert_eq!(take_if(&mut slot, |s| s.0 == "win-2"), None);
        assert!(slot.is_some());
        assert_eq!(take_if(&mut slot, |s| s.0 == "main"), Some(("main", 1)));
        assert!(slot.is_none());
    }

    #[test]
    fn a_peer_id_that_is_not_a_key_has_no_canonical_form() {
        assert_eq!(canonical_peer_id("not-an-endpoint-id"), None);
    }

    #[test]
    fn viewer_peers_lists_only_the_admitted_viewers() {
        let mut snapshot = PolicySnapshot::new(RoomRole::Editor);
        snapshot.admit("ann", RoomRole::Viewer).unwrap();
        snapshot.admit("bob", RoomRole::Editor).unwrap();
        assert_eq!(viewer_peers(&snapshot), vec!["ann".to_string()]);
    }

    #[test]
    fn only_the_owning_window_may_use_a_live_session() {
        // No live session: anyone may host, join or leave.
        assert_eq!(check_window_may_use(None, "main"), Ok(()));
        // The owner may go on with its own session.
        assert_eq!(check_window_may_use(Some("main"), "main"), Ok(()));
        // Another window is refused, so it cannot end or write into the session.
        assert_eq!(
            check_window_may_use(Some("main"), "win-2"),
            Err(OTHER_WINDOW_SESSION.to_string())
        );
    }

    /// The exit handler runs outside any runtime. Building the timeout there
    /// used to panic; the bounded wait has to work from a plain thread.
    #[test]
    fn exit_wait_is_bounded_outside_any_runtime() {
        block_on_bounded(Duration::from_millis(20), std::future::pending::<()>());
        let mut ran = false;
        block_on_bounded(Duration::from_secs(5), async { ran = true });
        assert!(ran, "a future that finishes in time runs to its end");
    }
}
