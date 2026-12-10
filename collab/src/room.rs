//! Room protocol v2 over `iroh` (design §2.1–§2.3).
//!
//! A room is hosted by one node. The host signs the room's policy as a numbered
//! `PolicySnapshot` and hands it out with every admission and every state reply.
//! A peer joins with the invite from a ticket: `enter_room` sends a `Join` signed
//! with the invite key over `ROOM_SYNC_ALPN`, the host admits it, and the joiner
//! pulls the CRDT state from the host. Admitted peers pull from each other the
//! same way. Every policy a peer takes is checked against the host's key.
//!
//! Nothing here reads the app's state. The session driver (`driver.rs`) owns the
//! gossip topic and the events; this module only checks and signs.

use std::{
    collections::HashMap,
    str::FromStr,
    sync::{Arc, Mutex, RwLock},
    time::Duration,
};

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use common::io::archive::is_valid_asset_id;
use iroh::{
    EndpointId, SecretKey, Signature,
    endpoint::{Connection, ReadToEndError, RecvStream, SendStream},
    protocol::{AcceptError, ProtocolHandler},
};
use iroh_gossip::{GossipTopic, JoinOptions, TopicId};
use serde::{Serialize, de::DeserializeOwned};
use tokio::{
    io::AsyncReadExt,
    sync::{Semaphore, mpsc},
};

use crate::{
    doc::CollabDoc,
    iroh_net::{IrohCollabNode, asset_hash},
    policy::{
        AdmitError, PolicyChange, PolicySnapshot, WriteCheck, accept_policy_for_host,
        canonical_peer_id,
    },
    protocol::{AssetInfo, CollabError, PeerPresence, RoomRole},
    wire::{self, AssetRequest, AssetResponse, RefuseReason, SignedPolicy, SyncRequest, SyncResponse},
};

/// ALPN of the room protocol (admission and state pulls).
pub const ROOM_SYNC_ALPN: &[u8] = b"rednotes/sync/3";
/// ALPN of the attachment protocol: one attachment per connection, served only to
/// admitted peers of the room. Desktop only: the web build has no node to serve it.
pub const ASSET_ALPN: &[u8] = b"rednotes/asset/1";
/// Requests a node serves at once. The rest get `Busy`, and a joiner retries.
const MAX_CONCURRENT_REQUESTS: usize = 8;
/// Attachments a node sends at once. Each one is up to `MAX_ASSET_BYTES`, so
/// this is kept well below `MAX_CONCURRENT_REQUESTS`.
pub(crate) const MAX_CONCURRENT_ASSET_SERVES: usize = 4;
/// Largest state vector a node reads from a peer. Real ones are a few hundred bytes.
const MAX_STATE_VECTOR_BYTES: usize = 1024 * 1024;
/// Waits before a joiner retries a join the host refused as `Busy`, one per retry.
const BUSY_RETRY_DELAYS: [Duration; 3] = [
    Duration::from_secs(1),
    Duration::from_secs(2),
    Duration::from_secs(4),
];
/// Admitted peers an admission reply adds to the host as gossip bootstrap peers.
const MAX_BOOTSTRAP_EXTRA: usize = 3;
/// How long a request, or a reply header, may take to move.
const SYNC_TIMEOUT: Duration = Duration::from_secs(15);
/// How long a body of up to `MAX_UPDATE_BYTES` may take to move.
const TRANSFER_TIMEOUT: Duration = Duration::from_secs(60);
/// The time an attachment body may take before its size is counted: the set-up of
/// the transfer, whatever its size.
const ASSET_BASE_TIMEOUT: Duration = Duration::from_secs(30);
/// The slowest link an attachment body is expected to move over, in bytes a second
/// (about 2 Mbit/s). A body gets its size divided by this, on top of the base.
const ASSET_MIN_RATE: u64 = 256 * 1024;
/// The longest any attachment body may take, however large.
const ASSET_MAX_TRANSFER_TIMEOUT: Duration = Duration::from_secs(300);
/// Gossip events a room's subscription buffers while its window is busy. The
/// default (2048) lagged in a long session; a `Lagged` event costs a pull.
const GOSSIP_SUBSCRIPTION_CAPACITY: usize = 4096;

/// Where a room's attachments come from when a peer asks for one over `ASSET_ALPN`.
/// The host's app reads its open notes; a joined peer reads what it has fetched. It
/// is called on a blocking thread, after the server has checked the requester and the id.
pub trait AssetSource: Send + Sync {
    /// The mime type and bytes of attachment `id`, or `None` when it is not here.
    fn read_asset(&self, id: &str) -> Option<(String, Vec<u8>)>;
}

/// The host's signed policy, with the bytes it was signed as, and the room's gossip
/// topic. The topic is kept with the policy so that a reply carries both from one
/// state: a kick rises the epoch and moves the topic in the same step.
#[derive(Debug, Clone)]
struct PolicyState {
    snapshot: PolicySnapshot,
    signed: SignedPolicy,
    topic: [u8; 32],
}

/// What only the host of a room keeps: the invite secret and what a ticket needs.
struct HostSecrets {
    /// The invite secret. A joiner signs its endpoint id with it. A kick or a
    /// demotion replaces it (`rotate_invite`).
    invite: [u8; 32],
    /// The role the room started with. An invite grants it.
    invite_role: RoomRole,
    title: String,
    relay_url: Option<String>,
}

/// Something a room tells its driver.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RoomEvent {
    /// The host's policy changed, by an admission or by `update_policy`. The
    /// driver sends it to the room's gossip topic as `CollabMessage::Policy`,
    /// where peers take it with `RoomShared::accept_policy`. Only the host emits
    /// this event, so a peer that takes a policy does not echo it.
    PolicyChanged(SignedPolicy),
}

/// One room as this node knows it: the room it hosts, or one it joined.
pub struct RoomShared {
    room_id: [u8; 32],
    /// The host's endpoint id, in canonical form.
    host_id: String,
    doc: Arc<CollabDoc>,
    /// The policy and the gossip topic. The topic is random at start and at every
    /// kick. Only admitted peers learn it, from replies over `ROOM_SYNC_ALPN`.
    policy: RwLock<PolicyState>,
    /// Set on the host only.
    host: Option<Mutex<HostSecrets>>,
    /// Where this node's attachments of the room come from, for `ASSET_ALPN`.
    assets: Option<Arc<dyn AssetSource>>,
    events: mpsc::UnboundedSender<RoomEvent>,
}

/// A room this node has just opened as its host.
pub struct OpenedRoom {
    pub room: Arc<RoomShared>,
    /// Policy changes for the driver to send over gossip.
    pub events: mpsc::UnboundedReceiver<RoomEvent>,
    /// The ticket that invites peers, with the current invite.
    pub ticket: wire::RoomTicket,
}

/// A room this node has joined.
pub struct JoinedRoom {
    pub room: Arc<RoomShared>,
    pub events: mpsc::UnboundedReceiver<RoomEvent>,
    /// The gossip subscription to the room's topic. The driver reads and sends on it.
    pub topic: GossipTopic,
}

/// A state reply, checked as far as this module can check it: the policy is
/// signed by the host and valid for the room. The caller still decides what to
/// do with `topic`.
#[derive(Debug, Clone)]
pub struct Pulled {
    /// The room's topic as the replying peer gave it.
    pub topic: [u8; 32],
    pub policy: SignedPolicy,
    /// The CRDT update, to apply to the room's document.
    pub update: Vec<u8>,
    /// Whether the reply came from the room's host. Only the host may move the
    /// topic, so a peer's topic is ignored unless this is set.
    pub from_host: bool,
}

/// Why a delta may not be applied.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeltaRefusal {
    /// The author signature does not verify for the author it names.
    BadSignature,
    /// The author may not write under this policy.
    Denied,
    /// The author saw a newer policy. Pull it from the host, then check again.
    Behind,
}

/// The host's answer to a join: the role admitted and the policy and topic, and
/// the peers to bootstrap gossip with.
struct Admission {
    role: RoomRole,
    topic: [u8; 32],
    policy: SignedPolicy,
    bootstrap: Vec<EndpointId>,
}

impl RoomShared {
    pub fn room_id(&self) -> [u8; 32] {
        self.room_id
    }

    /// The host's endpoint id, in canonical form.
    pub fn host_id(&self) -> &str {
        &self.host_id
    }

    pub fn doc(&self) -> &Arc<CollabDoc> {
        &self.doc
    }

    pub fn is_host(&self) -> bool {
        self.host.is_some()
    }

    /// The gossip topic this node is on.
    pub fn topic(&self) -> [u8; 32] {
        self.policy_read().topic
    }

    pub fn snapshot(&self) -> PolicySnapshot {
        self.policy_read().snapshot.clone()
    }

    /// The policy as the host signed it, for a peer that asks or joins.
    pub fn signed_policy(&self) -> SignedPolicy {
        self.policy_read().signed.clone()
    }

    /// The signed policy and the topic together, from one state, so that a reply
    /// never pairs a policy with the topic of another.
    fn policy_and_topic(&self) -> (SignedPolicy, [u8; 32]) {
        let state = self.policy_read();
        (state.signed.clone(), state.topic)
    }

    /// The current ticket, with the current invite. `None` on a peer that is not the host:
    /// only the host holds the invite secret.
    pub fn ticket(&self) -> Option<wire::RoomTicket> {
        let secrets = self
            .host
            .as_ref()?
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        Some(make_ticket(&self.room_id, &self.host_id, &secrets))
    }

    /// Replaces the invite, so every ticket made before fails to join. Called on a
    /// kick, and on a demotion in an editor room. Returns the new ticket, or
    /// `None` on a peer that is not the host.
    pub fn rotate_invite(&self) -> Option<wire::RoomTicket> {
        let mut secrets = self
            .host
            .as_ref()?
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        secrets.invite = random_32();
        Some(make_ticket(&self.room_id, &self.host_id, &secrets))
    }

    /// Takes a policy the host signed, if it is newer than the one held. Returns
    /// the changes to show, or `None` when the policy is refused: not signed by
    /// the host, not for this room, not valid, not newer, or this node is the
    /// host, whose own snapshot is the source.
    pub fn accept_policy(&self, signed: &SignedPolicy) -> Option<Vec<PolicyChange>> {
        if self.is_host() {
            return None;
        }
        let snapshot = verify_policy(&self.room_id, &self.host_id, signed).ok()?;
        let mut state = self.policy.write().unwrap_or_else(|e| e.into_inner());
        let changes = accept_policy_for_host(&state.snapshot, &snapshot, &self.host_id).ok()?;
        state.snapshot = snapshot;
        state.signed = signed.clone();
        Some(changes)
    }

    /// The policy sequence number as this node holds it. A delta carries it, so a
    /// receiver can tell whether the author saw a newer policy.
    pub fn policy_seq(&self) -> u64 {
        self.policy_read().snapshot.seq
    }

    /// Whether `peer` may receive this room's presence: the host, or an admitted,
    /// unbanned peer (`PolicySnapshot::may_read`).
    pub fn may_read(&self, peer: &str) -> bool {
        self.policy_read().snapshot.may_read(&self.host_id, peer)
    }

    /// Whether `peer` may write under the current policy (`PolicySnapshot::may_write`).
    pub fn may_write(&self, peer: &str) -> bool {
        self.policy_read().snapshot.may_write(&self.host_id, peer)
    }

    /// Decides whether a delta from `sender` may be applied under the current
    /// policy: the author's signature first, then the policy (`authorize_delta`).
    /// A `Behind` delta is not applied; the caller pulls the policy, then checks again.
    pub fn check_delta(
        &self,
        sender: &str,
        policy_seq: u64,
        update: &[u8],
        author_sig: &str,
    ) -> Result<(), DeltaRefusal> {
        let state = self.policy_read();
        authorize_delta(
            &state.snapshot,
            &self.host_id,
            &self.room_id,
            sender,
            policy_seq,
            update,
            author_sig,
        )
    }

    fn policy_read(&self) -> std::sync::RwLockReadGuard<'_, PolicyState> {
        self.policy.read().unwrap_or_else(|e| e.into_inner())
    }

    /// Makes `topic` this node's topic. A guest does this once it has subscribed to
    /// the topic a move named. The host's topic changes only with a kick
    /// (`change_policy`).
    pub fn set_topic(&self, topic: [u8; 32]) {
        self.policy.write().unwrap_or_else(|e| e.into_inner()).topic = topic;
    }

    /// Applies `change` to the host's snapshot. A change that raises `seq` is
    /// validated, signed, kept and announced. A change that raises the epoch (a
    /// kick) also moves the room to a new random topic, in the same step as the
    /// policy. Returns the closure's value, the policy as it now stands, and whether
    /// it changed. Refused on a peer that is not the host, or whose key is not this
    /// room's host key.
    fn change_policy<T>(
        &self,
        key: &SecretKey,
        change: impl FnOnce(&mut PolicySnapshot) -> T,
    ) -> Result<(T, SignedPolicy, bool), CollabError> {
        if self.host.is_none() || id_of(key) != self.host_id {
            return Err(CollabError::Unauthorized(
                "only the host can change the room's policy".into(),
            ));
        }
        let (value, signed, rose) = {
            let mut state = self.policy.write().unwrap_or_else(|e| e.into_inner());
            let mut next = state.snapshot.clone();
            let value = change(&mut next);
            if next.seq == state.snapshot.seq {
                return Ok((value, state.signed.clone(), false));
            }
            next.validate_for_host(&self.host_id)?;
            let json = serde_json::to_string(&next)?;
            let signed = SignedPolicy {
                sig: sign_policy(key, &self.room_id, &json),
                json,
            };
            // A kick rises the epoch, and the topic moves with it: no reply can pair
            // the new policy with the old topic.
            if next.epoch != state.snapshot.epoch {
                state.topic = random_32();
            }
            state.snapshot = next;
            state.signed = signed.clone();
            (value, signed, true)
        };
        // A driver that dropped its receiver misses the event, which is harmless.
        let _ = self.events.send(RoomEvent::PolicyChanged(signed.clone()));
        Ok((value, signed, rose))
    }

    /// The gossip bootstrap for a joiner: the host, then a few admitted peers.
    fn bootstrap_for(&self, joiner: &str) -> Vec<String> {
        let state = self.policy_read();
        let peers = state
            .snapshot
            .peers
            .keys()
            .filter(|id| id.as_str() != joiner)
            .take(MAX_BOOTSTRAP_EXTRA)
            .cloned();
        std::iter::once(self.host_id.clone()).chain(peers).collect()
    }
}

/// The room's registry on one node, and the limit on requests it serves at once.
pub(crate) struct RoomRegistry {
    rooms: RwLock<HashMap<[u8; 32], Arc<RoomShared>>>,
    permits: Arc<Semaphore>,
}

impl Default for RoomRegistry {
    fn default() -> Self {
        Self {
            rooms: RwLock::new(HashMap::new()),
            permits: Arc::new(Semaphore::new(MAX_CONCURRENT_REQUESTS)),
        }
    }
}

impl RoomRegistry {
    fn get(&self, room_id: &[u8; 32]) -> Option<Arc<RoomShared>> {
        self.rooms
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .get(room_id)
            .cloned()
    }

    fn insert(&self, room: Arc<RoomShared>) {
        self.rooms
            .write()
            .unwrap_or_else(|e| e.into_inner())
            .insert(room.room_id, room);
    }

    fn remove(&self, room_id: &[u8; 32]) {
        self.rooms
            .write()
            .unwrap_or_else(|e| e.into_inner())
            .remove(room_id);
    }

    pub(crate) fn clear(&self) {
        self.rooms
            .write()
            .unwrap_or_else(|e| e.into_inner())
            .clear();
    }
}

/// The SYNC protocol of the room version: admission, and state pulls. Runs on
/// every node, so the rooms a node hosts or has joined answer over it.
#[derive(Clone)]
pub(crate) struct RoomSyncProtocol {
    /// The node's endpoint key, which signs policies for the rooms it hosts.
    secret: SecretKey,
    rooms: Arc<RoomRegistry>,
}

impl std::fmt::Debug for RoomSyncProtocol {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RoomSyncProtocol").finish()
    }
}

impl RoomSyncProtocol {
    pub(crate) fn new(secret: SecretKey, rooms: Arc<RoomRegistry>) -> Self {
        Self { secret, rooms }
    }

    /// Answers one request. An error closes the connection without a reply.
    async fn handle(&self, peer: &str, request: SyncRequest) -> Result<Reply, CollabError> {
        let room_id = match &request {
            SyncRequest::Join { room, .. } | SyncRequest::Pull { room, .. } => parse_id(room),
        };
        let Some(room) = room_id.and_then(|id| self.rooms.get(&id)) else {
            return Ok(Reply::refused(RefuseReason::UnknownRoom));
        };
        match request {
            SyncRequest::Join { invite_sig, .. } => {
                Ok(Reply::header(self.join(&room, peer, &invite_sig)?))
            }
            SyncRequest::Pull {
                state_vector_b64, ..
            } => self.pull(&room, peer, &state_vector_b64).await,
        }
    }

    /// Admits `peer` with the invite it signed. Only the host admits, and only
    /// with the current invite. A peer already admitted keeps its role.
    fn join(
        &self,
        room: &RoomShared,
        peer: &str,
        invite_sig: &str,
    ) -> Result<SyncResponse, CollabError> {
        let Some(secrets) = room.host.as_ref() else {
            return Ok(refuse(RefuseReason::NotHost));
        };
        // The host is never admitted to its own room. A self-connection is refused here.
        if peer == room.host_id {
            return Ok(refuse(RefuseReason::NotHost));
        }
        let (invite, role) = {
            let secrets = secrets.lock().unwrap_or_else(|e| e.into_inner());
            (secrets.invite, secrets.invite_role)
        };
        if !verify_invite(&invite, &room.room_id, peer, invite_sig) {
            return Ok(refuse(RefuseReason::BadInvite));
        }
        let (admitted, _signed, _changed) =
            room.change_policy(&self.secret, |snapshot| snapshot.admit(peer, role))?;
        let held = match admitted {
            Ok(held) => held,
            Err(AdmitError::Banned) => return Ok(refuse(RefuseReason::Removed)),
            Err(AdmitError::Full) => return Ok(refuse(RefuseReason::Full)),
        };
        let (policy, topic) = room.policy_and_topic();
        Ok(SyncResponse::Admitted {
            role: held,
            topic: hex_encode(&topic),
            policy,
            bootstrap: room.bootstrap_for(peer),
        })
    }

    /// Sends the state `peer` lacks, if it is admitted or the host. The reply
    /// carries the current topic and policy, so a peer that missed a move learns it.
    async fn pull(
        &self,
        room: &RoomShared,
        peer: &str,
        state_vector_b64: &str,
    ) -> Result<Reply, CollabError> {
        let (signed, topic, refusal) = {
            let state = room.policy_read();
            let refusal = read_refusal(&state.snapshot, &room.host_id, peer);
            (state.signed.clone(), state.topic, refusal)
        };
        if let Some(reason) = refusal {
            return Ok(Reply::refused(reason));
        }

        let state_vector = URL_SAFE_NO_PAD
            .decode(state_vector_b64)
            .map_err(|_| CollabError::Transport("The state vector is not valid base64.".into()))?;
        if state_vector.len() > MAX_STATE_VECTOR_BYTES {
            return Err(CollabError::Transport(
                "The state vector is too large.".into(),
            ));
        }
        let doc = Arc::clone(&room.doc);
        // Encoding is CPU work, so it runs off the async workers.
        let update = tokio::task::spawn_blocking(move || {
            if state_vector.is_empty() {
                doc.encode_full_state()
            } else {
                doc.encode_diff(&state_vector)
                    .unwrap_or_else(|_| doc.encode_full_state())
            }
        })
        .await
        .map_err(|e| CollabError::Transport(format!("Encoding the room state failed: {e}")))?;
        if update.len() > wire::MAX_UPDATE_BYTES {
            return Ok(Reply::refused(RefuseReason::TooLarge));
        }
        Ok(Reply {
            header: SyncResponse::State {
                topic: hex_encode(&topic),
                policy: signed,
            },
            body: Some(update),
        })
    }
}

/// What a node sends back: a header frame, then for a state reply the raw update.
struct Reply {
    header: SyncResponse,
    body: Option<Vec<u8>>,
}

impl Reply {
    fn header(header: SyncResponse) -> Self {
        Self { header, body: None }
    }

    fn refused(reason: RefuseReason) -> Self {
        Self::header(refuse(reason))
    }

    async fn send(&self, send: &mut SendStream) -> Result<(), CollabError> {
        send_message(send, &self.header).await?;
        if let Some(body) = &self.body {
            write_timed(send, body, TRANSFER_TIMEOUT).await?;
        }
        finish_stream(send)
    }
}

impl ProtocolHandler for RoomSyncProtocol {
    async fn accept(&self, conn: Connection) -> Result<(), AcceptError> {
        let peer = conn.remote_id().to_string();
        let (mut send, mut recv) = tokio::time::timeout(SYNC_TIMEOUT, conn.accept_bi())
            .await
            .map_err(|_| {
                AcceptError::from_err(std::io::Error::new(
                    std::io::ErrorKind::TimedOut,
                    "sync accept timed out",
                ))
            })??;

        // The request is read first, and its length is checked before it is allocated.
        let request = read_request(&mut recv)
            .await
            .map_err(AcceptError::from_err)?;
        let reply = match Arc::clone(&self.rooms.permits).try_acquire_owned() {
            Ok(_permit) => self.handle(&peer, request).await,
            // Too many requests at once: say so, and the joiner retries.
            Err(_) => Ok(Reply::refused(RefuseReason::Busy)),
        }
        .map_err(AcceptError::from_err)?;
        reply.send(&mut send).await.map_err(AcceptError::from_err)?;

        // Keep the connection until the peer has read the reply and closes it.
        // Returning first lets the router drop it before the peer gets the end of the stream.
        let _ = tokio::time::timeout(SYNC_TIMEOUT, conn.closed()).await;
        Ok(())
    }
}

/// The attachment protocol (`ASSET_ALPN`): one attachment per connection, to a peer
/// the room's policy lets read it. It runs on every node, so a joined peer serves
/// what it has fetched as well as the host.
#[derive(Clone)]
pub(crate) struct RoomAssetProtocol {
    rooms: Arc<RoomRegistry>,
    /// Attachments sent at once. A request over the limit gets `Busy`.
    permits: Arc<Semaphore>,
}

impl std::fmt::Debug for RoomAssetProtocol {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RoomAssetProtocol").finish()
    }
}

impl RoomAssetProtocol {
    pub(crate) fn new(rooms: Arc<RoomRegistry>, permits: Arc<Semaphore>) -> Self {
        Self { rooms, permits }
    }

    /// What to send for one request: the header, and the bytes for `Found`. The
    /// requester is checked first, then the id, and nothing is read before both pass.
    async fn serve(&self, peer: &str, request: &AssetRequest) -> (AssetResponse, Option<Vec<u8>>) {
        let Some(room) = parse_id(&request.room).and_then(|id| self.rooms.get(&id)) else {
            return (
                AssetResponse::Refused {
                    reason: RefuseReason::UnknownRoom,
                },
                None,
            );
        };
        let refusal = {
            let state = room.policy_read();
            read_refusal(&state.snapshot, &room.host_id, peer)
        };
        if let Some(reason) = refusal {
            return (AssetResponse::Refused { reason }, None);
        }
        // The id names a file in the app's store, so it is checked before anything reads it.
        if !is_valid_asset_id(&request.id) {
            return (AssetResponse::Missing, None);
        }
        let Some(source) = room.assets.clone() else {
            return (AssetResponse::Missing, None);
        };
        let id = request.id.clone();
        let found = tokio::task::spawn_blocking(move || source.read_asset(&id))
            .await
            .ok()
            .flatten();
        match found {
            None => (AssetResponse::Missing, None),
            Some((_, bytes)) if bytes.len() as u64 > wire::MAX_ASSET_BYTES => (
                AssetResponse::Refused {
                    reason: RefuseReason::TooLarge,
                },
                None,
            ),
            Some((mime, bytes)) => (
                AssetResponse::Found {
                    mime,
                    size: bytes.len() as u64,
                },
                Some(bytes),
            ),
        }
    }
}

impl ProtocolHandler for RoomAssetProtocol {
    async fn accept(&self, conn: Connection) -> Result<(), AcceptError> {
        let peer = conn.remote_id().to_string();
        let (mut send, mut recv) = tokio::time::timeout(SYNC_TIMEOUT, conn.accept_bi())
            .await
            .map_err(|_| {
                AcceptError::from_err(std::io::Error::new(
                    std::io::ErrorKind::TimedOut,
                    "asset accept timed out",
                ))
            })??;
        let request: AssetRequest = read_message(&mut recv, wire::MAX_REQUEST_BYTES)
            .await
            .map_err(AcceptError::from_err)?;
        // The permit is held until the bytes are sent, so the limit counts transfers.
        let permit = Arc::clone(&self.permits).try_acquire_owned().ok();
        let (header, body) = match &permit {
            Some(_) => self.serve(&peer, &request).await,
            // Too many transfers at once: the requester retries later.
            None => (
                AssetResponse::Refused {
                    reason: RefuseReason::Busy,
                },
                None,
            ),
        };
        send_message(&mut send, &header)
            .await
            .map_err(AcceptError::from_err)?;
        if let Some(body) = &body {
            write_timed(&mut send, body, transfer_timeout(body.len() as u64))
                .await
                .map_err(AcceptError::from_err)?;
        }
        finish_stream(&mut send).map_err(AcceptError::from_err)?;

        // As the sync protocol does: the peer closes once it has read the reply.
        let _ = tokio::time::timeout(SYNC_TIMEOUT, conn.closed()).await;
        Ok(())
    }
}

impl IrohCollabNode {
    /// Opens a room on this node as its host. The invite in the returned ticket
    /// admits peers at `role`. The room is not on gossip until the driver calls
    /// `subscribe_topic`. `assets` serves the room's attachments to its peers.
    pub fn open_room(
        &self,
        doc: Arc<CollabDoc>,
        role: RoomRole,
        title: String,
        assets: Option<Arc<dyn AssetSource>>,
    ) -> Result<OpenedRoom, CollabError> {
        let room_id = random_32();
        let host_id = self.endpoint.id().to_string();
        let snapshot = PolicySnapshot::new(role);
        let json = serde_json::to_string(&snapshot)?;
        let signed = SignedPolicy {
            sig: sign_policy(self.endpoint.secret_key(), &room_id, &json),
            json,
        };
        let secrets = HostSecrets {
            invite: random_32(),
            invite_role: role,
            title,
            relay_url: self.relay_url().map(str::to_string),
        };
        let ticket = make_ticket(&room_id, &host_id, &secrets);
        let (events, events_rx) = mpsc::unbounded_channel();
        let room = Arc::new(RoomShared {
            room_id,
            host_id,
            doc,
            policy: RwLock::new(PolicyState {
                snapshot,
                signed,
                topic: random_32(),
            }),
            host: Some(Mutex::new(secrets)),
            assets,
            events,
        });
        self.rooms.insert(Arc::clone(&room));
        Ok(OpenedRoom {
            room,
            events: events_rx,
            ticket,
        })
    }

    /// Joins the room a ticket names. It asks the host for admission, subscribes
    /// to the room's gossip topic (so deltas sent during the catch-up are kept),
    /// pulls the state from the host, and then serves the room to other peers.
    /// The `Busy` refusal is retried after 1, 2 and 4 seconds. `assets` serves the
    /// attachments this peer holds to the room's other peers.
    pub async fn enter_room(
        &self,
        ticket: &wire::RoomTicket,
        doc: Arc<CollabDoc>,
        assets: Option<Arc<dyn AssetSource>>,
    ) -> Result<JoinedRoom, CollabError> {
        let room_id = parse_id(&ticket.room).ok_or(CollabError::InvalidTicket)?;
        let invite = parse_id(&ticket.invite).ok_or(CollabError::InvalidTicket)?;
        let host = EndpointId::from_str(&ticket.host).map_err(|_| CollabError::InvalidTicket)?;
        let host_id = host.to_string();
        let me = self.endpoint.id().to_string();
        if host_id == me {
            return Err(CollabError::Transport("This is your own session.".into()));
        }
        self.register_peer_relay(host);

        let invite_sig = sign_invite(&invite, &room_id, &me);
        let admission = self
            .join(host, &room_id, &invite_sig, &BUSY_RETRY_DELAYS)
            .await?;
        let snapshot = verify_policy(&room_id, &host_id, &admission.policy)?;
        if snapshot.peers.get(&me) != Some(&admission.role) {
            return Err(CollabError::Unauthorized(
                "the host's admission does not match this peer's role".into(),
            ));
        }

        let (events, events_rx) = mpsc::unbounded_channel();
        let room = Arc::new(RoomShared {
            room_id,
            host_id,
            doc,
            policy: RwLock::new(PolicyState {
                snapshot,
                signed: admission.policy,
                topic: admission.topic,
            }),
            host: None,
            assets,
            events,
        });

        // Subscribe before the first pull, so deltas sent during the catch-up are buffered.
        let mut topic = self.subscribe_topic(&room, &admission.bootstrap).await?;
        let pulled = self.pull(&room, host).await?;
        if pulled.topic != admission.topic {
            // The room moved between admission and pull. Only the host can move it,
            // and `pull` takes the topic from the host's reply, so follow it.
            room.set_topic(pulled.topic);
            topic = self.subscribe_topic(&room, &admission.bootstrap).await?;
        }
        room.doc.apply_update(&pulled.update)?;
        let _ = room.accept_policy(&pulled.policy);
        self.rooms.insert(Arc::clone(&room));
        Ok(JoinedRoom {
            room,
            events: events_rx,
            topic,
        })
    }

    /// Asks `peer` for the room's state the room's document lacks. The reply's
    /// topic and policy are checked against the host's key. A topic is taken
    /// from the host only (`Pulled::from_host`).
    pub async fn pull(&self, room: &RoomShared, peer: EndpointId) -> Result<Pulled, CollabError> {
        match self.pull_reply(room, peer).await? {
            (SyncResponse::State { topic, policy }, Some(update)) => {
                let topic = parse_id(&topic).ok_or_else(|| {
                    CollabError::Unauthorized("the room's topic is not valid".into())
                })?;
                verify_policy(&room.room_id, &room.host_id, &policy)?;
                Ok(Pulled {
                    topic,
                    policy,
                    update,
                    from_host: peer.to_string() == room.host_id,
                })
            }
            (SyncResponse::Refused { reason }, _) => Err(refusal_error(reason)),
            _ => Err(CollabError::Transport(
                "The peer sent an unexpected reply.".into(),
            )),
        }
    }

    /// Fetches attachment `id`, as the room's manifest entry `info` describes it. The
    /// host is asked first, then the entry's origin when the room admits it, and the next
    /// peer is asked when one refuses or fails. The host's reply is final when it holds
    /// the attachment and does not match the manifest. A peer's bytes are taken only when
    /// its reply has the manifest's mime type and size, and the bytes hash to the
    /// manifest's `hash`.
    pub async fn fetch_asset(
        &self,
        room: &RoomShared,
        id: &str,
        info: &AssetInfo,
    ) -> Result<Vec<u8>, CollabError> {
        // Checked before anything is sent: the id names a file on this side, and the
        // size is what bounds the read.
        if !is_valid_asset_id(id) || !info.is_valid() || info.size > wire::MAX_ASSET_BYTES {
            return Err(CollabError::InvalidAsset(id.to_string()));
        }
        let me = self.endpoint.id().to_string();
        let host = room.host_id();
        let origin_admitted = room.may_read(&info.origin);
        let mut last = None;
        for peer in asset_candidates(host, &info.origin, &me, origin_admitted) {
            let Ok(peer) = EndpointId::from_str(&peer) else {
                continue;
            };
            match self.fetch_asset_from(room, peer, id, info).await {
                Ok(bytes) => return Ok(bytes),
                // The host holds this id, so a reply that does not match the room's
                // record ends the fetch; another peer's bytes do not replace it.
                Err(e @ CollabError::InvalidAsset(_)) if peer.to_string() == host => return Err(e),
                Err(e) => last = Some(e),
            }
        }
        Err(last.unwrap_or_else(|| {
            CollabError::Transport("No peer can give this attachment.".into())
        }))
    }

    /// One attachment from one peer. Nothing is read from the stream until the reply's
    /// header has the manifest's mime type and size, and the body is read up to that
    /// size only.
    async fn fetch_asset_from(
        &self,
        room: &RoomShared,
        peer: EndpointId,
        id: &str,
        info: &AssetInfo,
    ) -> Result<Vec<u8>, CollabError> {
        let (conn, mut send, mut recv) = self
            .open_alpn(peer, ASSET_ALPN)
            .await
            .map_err(|_| CollabError::Transport("A peer could not be reached for an attachment.".into()))?;
        let request = AssetRequest {
            room: hex_encode(&room.room_id),
            id: id.to_string(),
        };
        send_request(&mut send, &request).await?;
        let size = match read_message::<AssetResponse>(&mut recv, wire::MAX_REPLY_HEADER_BYTES)
            .await?
        {
            AssetResponse::Found { mime, size } => {
                info.check_offer(&mime, size)?;
                size
            }
            AssetResponse::Missing => {
                return Err(CollabError::Transport(
                    "The peer does not have this attachment.".into(),
                ));
            }
            AssetResponse::Refused { reason } => return Err(refusal_error(reason)),
        };
        // A body longer than the listed size is refused here: `read_to_end` fails once the
        // body passes the limit, so a peer cannot make this node buffer more than that. That
        // is a mismatch with the room's record, as a wrong hash is.
        let bytes = tokio::time::timeout(transfer_timeout(size), recv.read_to_end(size as usize))
            .await
            .map_err(|_| CollabError::Transport("Attachment read timed out".into()))?
            .map_err(|e| match e {
                ReadToEndError::TooLong => {
                    CollabError::InvalidAsset(format!("Attachment read failed: {e}"))
                }
                ReadToEndError::Read(_) => CollabError::Transport(format!("Attachment read failed: {e}")),
            })?;
        if bytes.len() as u64 != size || asset_hash(&bytes) != info.hash {
            return Err(CollabError::InvalidAsset(format!(
                "the bytes for {id} do not match the room's record"
            )));
        }
        conn.close(0u32.into(), b"done");
        Ok(bytes)
    }

    /// Applies `change` to the room's policy on the host, and returns the signed
    /// policy when it changed. A peer that is not the host gets `None`, and
    /// `change` does not run. A change that moves the policy also sends
    /// `PolicyChanged`, so the driver broadcasts it once, from the event.
    pub fn update_policy(
        &self,
        room: &RoomShared,
        change: impl FnOnce(&mut PolicySnapshot),
    ) -> Option<SignedPolicy> {
        let (_, signed, rose) = room
            .change_policy(self.endpoint.secret_key(), change)
            .ok()?;
        rose.then_some(signed)
    }

    /// Subscribes to the room's current gossip topic, bootstrapped with `bootstrap`.
    /// The host passes no peers. A joiner passes the admission's peers.
    pub async fn subscribe_topic(
        &self,
        room: &RoomShared,
        bootstrap: &[EndpointId],
    ) -> Result<GossipTopic, CollabError> {
        self.subscribe_to(room.topic(), bootstrap).await
    }

    /// Subscribes to `topic` on gossip. A move subscribes to the new topic before
    /// anything is sent on it, so a peer that moves finds the host there.
    pub async fn subscribe_to(
        &self,
        topic: [u8; 32],
        bootstrap: &[EndpointId],
    ) -> Result<GossipTopic, CollabError> {
        let topic = TopicId::from_bytes(topic);
        let opts = JoinOptions::with_bootstrap(bootstrap.iter().copied())
            .with_subscription_capacity(GOSSIP_SUBSCRIPTION_CAPACITY);
        tokio::time::timeout(SYNC_TIMEOUT, self.gossip.subscribe_with_opts(topic, opts))
            .await
        .map_err(|_| CollabError::Transport("Joining the room's gossip topic timed out.".into()))?
        .map_err(|e| CollabError::Transport(format!("Failed to subscribe to room: {e}")))
    }

    /// Stops serving the room. Peers that still hold its ticket get `UnknownRoom`.
    pub fn close_room(&self, room: &RoomShared) {
        self.rooms.remove(&room.room_id);
    }

    /// Signs `update` as this node, at the room's current policy sequence. The
    /// caller sends that sequence with the signature (`CollabMessage::Delta`).
    pub fn sign_delta(&self, room: &RoomShared, update: &[u8]) -> (u64, String) {
        let seq = room.policy_seq();
        (seq, sign_delta(self.endpoint.secret_key(), &room.room_id, seq, update))
    }

    /// Signs a `Changed` notice for this node at the room's current policy
    /// sequence: "a change of mine is not in your copy, pull it from me".
    pub fn sign_changed(&self, room: &RoomShared) -> (u64, String) {
        let seq = room.policy_seq();
        (seq, sign_changed(self.endpoint.secret_key(), &room.room_id, seq))
    }

    /// Signs a presence for this node. `presence.peer_id` must be this node's id.
    pub fn sign_presence(
        &self,
        room: &RoomShared,
        presence: &PeerPresence,
    ) -> Result<String, CollabError> {
        sign_presence(self.endpoint.secret_key(), &room.room_id, presence)
    }

    /// Signs this node's departure from `room`.
    pub fn sign_leave(&self, room: &RoomShared) -> String {
        sign_leave(self.endpoint.secret_key(), &room.room_id)
    }

    /// Joins with the retries for `Busy`. `busy_retries` gives each wait before a retry.
    async fn join(
        &self,
        host: EndpointId,
        room_id: &[u8; 32],
        invite_sig: &str,
        busy_retries: &[Duration],
    ) -> Result<Admission, CollabError> {
        let mut retries = busy_retries.iter();
        loop {
            match self.join_once(host, room_id, invite_sig).await? {
                SyncResponse::Admitted {
                    role,
                    topic,
                    policy,
                    bootstrap,
                } => {
                    let topic = parse_id(&topic).ok_or_else(|| {
                        CollabError::Unauthorized("the room's topic is not valid".into())
                    })?;
                    let bootstrap = bootstrap
                        .iter()
                        .filter_map(|id| EndpointId::from_str(id).ok())
                        .collect();
                    return Ok(Admission {
                        role,
                        topic,
                        policy,
                        bootstrap,
                    });
                }
                SyncResponse::Refused {
                    reason: RefuseReason::Busy,
                } => {
                    let Some(delay) = retries.next() else {
                        return Err(refusal_error(RefuseReason::Busy));
                    };
                    tokio::time::sleep(*delay).await;
                }
                SyncResponse::Refused { reason } => return Err(refusal_error(reason)),
                SyncResponse::State { .. } => {
                    return Err(CollabError::Transport(
                        "The host sent an unexpected reply.".into(),
                    ));
                }
            }
        }
    }

    /// One join attempt, with the host's reply as it came.
    async fn join_once(
        &self,
        host: EndpointId,
        room_id: &[u8; 32],
        invite_sig: &str,
    ) -> Result<SyncResponse, CollabError> {
        let (conn, mut send, mut recv) = self.open_alpn(host, ROOM_SYNC_ALPN).await?;
        let request = SyncRequest::Join {
            room: hex_encode(room_id),
            invite_sig: invite_sig.to_string(),
        };
        send_request(&mut send, &request).await?;
        let header = read_header(&mut recv).await?;
        conn.close(0u32.into(), b"done");
        Ok(header)
    }

    /// One pull attempt: the reply header, and the update for a state reply.
    async fn pull_reply(
        &self,
        room: &RoomShared,
        peer: EndpointId,
    ) -> Result<(SyncResponse, Option<Vec<u8>>), CollabError> {
        let (conn, mut send, mut recv) = self.open_alpn(peer, ROOM_SYNC_ALPN).await?;
        let request = SyncRequest::Pull {
            room: hex_encode(&room.room_id),
            state_vector_b64: URL_SAFE_NO_PAD.encode(room.doc.encode_state_vector()),
        };
        send_request(&mut send, &request).await?;
        let header = read_header(&mut recv).await?;
        let body = match header {
            SyncResponse::State { .. } => Some(read_body(&mut recv).await?),
            _ => None,
        };
        conn.close(0u32.into(), b"done");
        Ok((header, body))
    }

    /// Dials `peer` on `alpn` and opens the stream one request uses.
    async fn open_alpn(
        &self,
        peer: EndpointId,
        alpn: &[u8],
    ) -> Result<(Connection, SendStream, RecvStream), CollabError> {
        let conn = tokio::time::timeout(
            SYNC_TIMEOUT,
            self.endpoint.connect(self.peer_addr(peer), alpn),
        )
        .await
        .map_err(|_| host_unreachable())?
        .map_err(|_| host_unreachable())?;
        let (send, recv) = tokio::time::timeout(SYNC_TIMEOUT, conn.open_bi())
            .await
            .map_err(|_| host_unreachable())?
            .map_err(|_| host_unreachable())?;
        Ok((conn, send, recv))
    }
}

/// The error a joiner gets when the host cannot be reached.
fn host_unreachable() -> CollabError {
    CollabError::Transport(
        "The host could not be reached. The session may have ended, or the host may run another version of the app."
            .into(),
    )
}

/// The error a refused request gives the user. The wording says what to do next.
fn refusal_error(reason: RefuseReason) -> CollabError {
    let message = match reason {
        RefuseReason::UnknownRoom => "The session is no longer running on the host.",
        RefuseReason::NotAdmitted => "This peer has not joined the session. Join it again.",
        RefuseReason::Removed => {
            "The host removed this peer from the session. Ask the host for a new invite."
        }
        RefuseReason::BadInvite => "This invite is no longer valid. Ask the host for a new one.",
        RefuseReason::Full => "The session is full.",
        RefuseReason::NotHost => "This peer is not the host. Ask the host for the invite.",
        RefuseReason::Busy => "The host is busy. Try again in a moment.",
        RefuseReason::TooLarge => "The session is too large to send.",
    };
    CollabError::Transport(message.into())
}

fn refuse(reason: RefuseReason) -> SyncResponse {
    SyncResponse::Refused { reason }
}

/// Why `peer` may not read the room, or `None` when it may: the host, or an admitted,
/// unbanned peer (`PolicySnapshot::may_read`). A banned peer is told it was removed.
fn read_refusal(snapshot: &PolicySnapshot, host: &str, peer: &str) -> Option<RefuseReason> {
    if snapshot.may_read(host, peer) {
        None
    } else if snapshot.banned.contains(peer) {
        Some(RefuseReason::Removed)
    } else {
        Some(RefuseReason::NotAdmitted)
    }
}

/// The peers an attachment fetch asks, in order: the host, then the entry's origin.
/// The origin is written in the manifest by any editor, so it is asked only when the
/// room admits it (`origin_admitted`, `RoomShared::may_read`). This node is never
/// asked, and no peer is asked twice.
fn asset_candidates(host: &str, origin: &str, me: &str, origin_admitted: bool) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let peers = [Some(host), origin_admitted.then_some(origin)];
    for peer in peers.into_iter().flatten() {
        if peer != me && !out.iter().any(|p| p == peer) {
            out.push(peer.to_string());
        }
    }
    out
}

/// How long an attachment body of `size` bytes may take to move: the base allowance,
/// plus `size` at the slowest expected rate, and never more than
/// `ASSET_MAX_TRANSFER_TIMEOUT`. A large attachment on a slow link gets the time it
/// needs; `TRANSFER_TIMEOUT` is for the update bodies, which are small.
fn transfer_timeout(size: u64) -> Duration {
    let extra = Duration::from_millis(size.saturating_mul(1000) / ASSET_MIN_RATE);
    (ASSET_BASE_TIMEOUT + extra).min(ASSET_MAX_TRANSFER_TIMEOUT)
}

fn make_ticket(room_id: &[u8; 32], host_id: &str, secrets: &HostSecrets) -> wire::RoomTicket {
    wire::RoomTicket {
        room: hex_encode(room_id),
        host: host_id.to_string(),
        relay_url: secrets.relay_url.clone(),
        role: secrets.invite_role,
        invite: hex_encode(&secrets.invite),
        title: secrets.title.clone(),
    }
}

/// Checks a policy the host signed: its size, the host's signature over its
/// exact bytes, and that it parses and is valid for this room and host.
fn verify_policy(
    room_id: &[u8; 32],
    host: &str,
    signed: &SignedPolicy,
) -> Result<PolicySnapshot, CollabError> {
    wire::check_signed_policy_len(signed)?;
    if !verify_policy_signature(host, room_id, signed) {
        return Err(CollabError::Unauthorized(
            "the room policy is not signed by the host".into(),
        ));
    }
    let snapshot: PolicySnapshot = serde_json::from_str(&signed.json)
        .map_err(|_| CollabError::Unauthorized("the room policy cannot be read".into()))?;
    snapshot.validate_for_host(host)?;
    Ok(snapshot)
}

/// Decides whether a delta from `author` may be applied (design §2.2). It checks
/// the author's signature first, over the sender id, the room, the author's policy
/// sequence and the update. Then `PolicySnapshot::write_check` decides: the host
/// always writes, a banned peer never does, an editor writes in an editor room,
/// and a write from a newer policy is `Behind`.
pub fn authorize_delta(
    policy: &PolicySnapshot,
    host_id: &str,
    room_id: &[u8; 32],
    author: &str,
    author_seq: u64,
    update: &[u8],
    author_sig: &str,
) -> Result<(), DeltaRefusal> {
    if !verify_delta_author(room_id, author, author_seq, update, author_sig) {
        return Err(DeltaRefusal::BadSignature);
    }
    // Policy lookups use the canonical id, so another encoding of a key does not pass.
    let canonical = canonical_peer_id(author).ok_or(DeltaRefusal::BadSignature)?;
    match policy.write_check(host_id, &canonical, author_seq) {
        WriteCheck::Allowed => Ok(()),
        WriteCheck::Denied => Err(DeltaRefusal::Denied),
        WriteCheck::Behind => Err(DeltaRefusal::Behind),
    }
}

/// The endpoint id of a key, in canonical form.
fn id_of(key: &SecretKey) -> String {
    key.public().to_string()
}

/// Signs `payload` for a room under `key` with `domain` (see `wire::signed_message`), as hex.
fn sign_with(key: &SecretKey, domain: &[u8], room_id: &[u8; 32], payload: &[u8]) -> String {
    hex_encode(
        &key.sign(&wire::signed_message(domain, room_id, payload))
            .to_bytes(),
    )
}

/// Checks a hex signature made by `sign_with` by the key `peer` names.
fn verify_with(
    peer: &str,
    domain: &[u8],
    room_id: &[u8; 32],
    payload: &[u8],
    sig_hex: &str,
) -> bool {
    let Ok(key) = EndpointId::from_str(peer) else {
        return false;
    };
    let Some(sig) = hex_decode::<64>(sig_hex) else {
        return false;
    };
    key.verify(
        &wire::signed_message(domain, room_id, payload),
        &Signature::from_bytes(&sig),
    )
    .is_ok()
}

/// Signs a delta as its author. The sender named is `key`'s own id, so a node
/// cannot sign a delta for another peer.
pub fn sign_delta(key: &SecretKey, room_id: &[u8; 32], policy_seq: u64, update: &[u8]) -> String {
    let sender = id_of(key);
    sign_with(
        key,
        wire::SIG_DELTA,
        room_id,
        &wire::delta_payload(&sender, policy_seq, update),
    )
}

/// Checks a delta's author signature for `sender`, the id the delta names.
pub fn verify_delta_author(
    room_id: &[u8; 32],
    sender: &str,
    policy_seq: u64,
    update: &[u8],
    sig_hex: &str,
) -> bool {
    verify_with(
        sender,
        wire::SIG_DELTA,
        room_id,
        &wire::delta_payload(sender, policy_seq, update),
        sig_hex,
    )
}

/// Signs a "too big to send: pull from me" notice for `key`'s own id.
pub fn sign_changed(key: &SecretKey, room_id: &[u8; 32], policy_seq: u64) -> String {
    let sender = id_of(key);
    sign_with(
        key,
        wire::SIG_CHANGED,
        room_id,
        &wire::changed_payload(&sender, policy_seq),
    )
}

pub fn verify_changed(room_id: &[u8; 32], sender: &str, policy_seq: u64, sig_hex: &str) -> bool {
    verify_with(
        sender,
        wire::SIG_CHANGED,
        room_id,
        &wire::changed_payload(sender, policy_seq),
        sig_hex,
    )
}

/// Signs a presence. `presence.peer_id` must be `key`'s own id.
pub fn sign_presence(
    key: &SecretKey,
    room_id: &[u8; 32],
    presence: &PeerPresence,
) -> Result<String, CollabError> {
    if presence.peer_id != id_of(key) {
        return Err(CollabError::Unauthorized(
            "a presence must name its own peer".into(),
        ));
    }
    Ok(sign_with(
        key,
        wire::SIG_PRESENCE,
        room_id,
        &serde_json::to_vec(presence)?,
    ))
}

/// Checks a presence against the key of the peer it names.
pub fn verify_presence(room_id: &[u8; 32], presence: &PeerPresence, sig_hex: &str) -> bool {
    serde_json::to_vec(presence).is_ok_and(|payload| {
        verify_with(
            &presence.peer_id,
            wire::SIG_PRESENCE,
            room_id,
            &payload,
            sig_hex,
        )
    })
}

/// Signs this node's departure from a room.
pub fn sign_leave(key: &SecretKey, room_id: &[u8; 32]) -> String {
    let peer = id_of(key);
    sign_with(key, wire::SIG_LEAVE, room_id, peer.as_bytes())
}

pub fn verify_leave(room_id: &[u8; 32], peer_id: &str, sig_hex: &str) -> bool {
    verify_with(
        peer_id,
        wire::SIG_LEAVE,
        room_id,
        peer_id.as_bytes(),
        sig_hex,
    )
}

/// Signs a policy's JSON text as the host.
pub fn sign_policy(key: &SecretKey, room_id: &[u8; 32], json: &str) -> String {
    sign_with(key, wire::SIG_POLICY, room_id, json.as_bytes())
}

/// Checks a policy's signature against the host's key. The signature covers the
/// JSON's exact bytes.
pub fn verify_policy_signature(host: &str, room_id: &[u8; 32], signed: &SignedPolicy) -> bool {
    verify_with(
        host,
        wire::SIG_POLICY,
        room_id,
        signed.json.as_bytes(),
        &signed.sig,
    )
}

/// Signs a joiner's endpoint id with the invite secret.
pub fn sign_invite(invite: &[u8; 32], room_id: &[u8; 32], joiner: &str) -> String {
    sign_with(
        &SecretKey::from_bytes(invite),
        wire::SIG_INVITE,
        room_id,
        joiner.as_bytes(),
    )
}

/// Checks a joiner's invite signature against the invite secret the host holds.
pub fn verify_invite(invite: &[u8; 32], room_id: &[u8; 32], joiner: &str, sig_hex: &str) -> bool {
    verify_with(
        &id_of(&SecretKey::from_bytes(invite)),
        wire::SIG_INVITE,
        room_id,
        joiner.as_bytes(),
        sig_hex,
    )
}

/// 256 random bits: a topic, an invite or a room id. Two UUIDv4s would give only 244.
fn random_32() -> [u8; 32] {
    SecretKey::generate().to_bytes()
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(char::from(HEX[usize::from(b >> 4)]));
        out.push(char::from(HEX[usize::from(b & 0x0f)]));
    }
    out
}

/// Parses an id, room id or topic: 32 bytes as 64 lowercase hex digits.
fn parse_id(hex: &str) -> Option<[u8; 32]> {
    hex_decode(hex)
}

fn hex_decode<const N: usize>(hex: &str) -> Option<[u8; N]> {
    let bytes = hex.as_bytes();
    if bytes.len() != N * 2 {
        return None;
    }
    let mut out = [0u8; N];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = (nibble(bytes[2 * i])? << 4) | nibble(bytes[2 * i + 1])?;
    }
    Some(out)
}

fn nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        _ => None,
    }
}

/// Reads one frame: a 4-byte length, then the body. The length is checked against
/// `cap` before the body is allocated or read.
async fn read_frame<R: tokio::io::AsyncRead + Unpin>(
    reader: &mut R,
    cap: usize,
) -> Result<Vec<u8>, CollabError> {
    let mut header = [0u8; 4];
    reader.read_exact(&mut header).await.map_err(read_failed)?;
    let len = wire::frame_len(header, cap)?;
    let mut body = vec![0u8; len];
    reader.read_exact(&mut body).await.map_err(read_failed)?;
    Ok(body)
}

fn read_failed(e: std::io::Error) -> CollabError {
    CollabError::Transport(format!("Sync read failed: {e}"))
}

/// Reads one JSON message framed as `wire::encode_frame`, of at most `cap` bytes,
/// within `SYNC_TIMEOUT`.
async fn read_message<T: DeserializeOwned>(
    recv: &mut RecvStream,
    cap: usize,
) -> Result<T, CollabError> {
    let body = tokio::time::timeout(SYNC_TIMEOUT, read_frame(recv, cap))
        .await
        .map_err(|_| CollabError::Transport("Sync read timed out".into()))??;
    Ok(serde_json::from_slice(&body)?)
}

async fn read_request(recv: &mut RecvStream) -> Result<SyncRequest, CollabError> {
    read_message(recv, wire::MAX_REQUEST_BYTES).await
}

async fn read_header(recv: &mut RecvStream) -> Result<SyncResponse, CollabError> {
    read_message(recv, wire::MAX_REPLY_HEADER_BYTES).await
}

async fn read_body(recv: &mut RecvStream) -> Result<Vec<u8>, CollabError> {
    tokio::time::timeout(TRANSFER_TIMEOUT, recv.read_to_end(wire::MAX_UPDATE_BYTES))
        .await
        .map_err(|_| CollabError::Transport("Sync read timed out".into()))?
        .map_err(|e| CollabError::Transport(format!("Sync read failed: {e}")))
}

async fn write_timed(
    send: &mut SendStream,
    bytes: &[u8],
    limit: Duration,
) -> Result<(), CollabError> {
    tokio::time::timeout(limit, send.write_all(bytes))
        .await
        .map_err(|_| CollabError::Transport("Sync write timed out".into()))?
        .map_err(|e| CollabError::Transport(format!("Sync write failed: {e}")))
}

async fn send_message<T: Serialize>(send: &mut SendStream, msg: &T) -> Result<(), CollabError> {
    let frame = wire::encode_frame(&serde_json::to_vec(msg)?);
    write_timed(send, &frame, SYNC_TIMEOUT).await
}

async fn send_request<T: Serialize>(send: &mut SendStream, request: &T) -> Result<(), CollabError> {
    send_message(send, request).await?;
    finish_stream(send)
}

fn finish_stream(send: &mut SendStream) -> Result<(), CollabError> {
    send.finish()
        .map_err(|e| CollabError::Transport(format!("Sync finish failed: {e}")))
}

#[cfg(test)]
mod tests {
    use std::{
        str::FromStr,
        sync::atomic::{AtomicUsize, Ordering},
    };

    use common::structs::data::{NoteData, State};
    use iroh::{Endpoint, endpoint::presets};

    use crate::iroh_net::asset_info;

    use super::*;

    const TEST_TIMEOUT: Duration = Duration::from_secs(5);

    async fn node() -> IrohCollabNode {
        IrohCollabNode::start(None).await.unwrap()
    }

    /// Lets each node dial the others at direct addresses. No relay or DNS is used.
    fn introduce(nodes: &[&IrohCollabNode]) {
        for (i, a) in nodes.iter().enumerate() {
            for (j, b) in nodes.iter().enumerate() {
                if i != j {
                    a.lookup.add_endpoint_info(b.endpoint.addr());
                }
            }
        }
    }

    fn doc_titled(title: &str) -> Arc<CollabDoc> {
        let mut note = NoteData::default();
        note.meta.title = title.into();
        Arc::new(CollabDoc::from_note(&note).unwrap())
    }

    fn host_of(ticket: &wire::RoomTicket) -> EndpointId {
        EndpointId::from_str(&ticket.host).unwrap()
    }

    fn room_of(ticket: &wire::RoomTicket) -> [u8; 32] {
        parse_id(&ticket.room).unwrap()
    }

    /// The invite signature a joiner with `ticket` makes for `joiner`.
    fn invite_sig(ticket: &wire::RoomTicket, joiner: &str) -> String {
        sign_invite(&parse_id(&ticket.invite).unwrap(), &room_of(ticket), joiner)
    }

    /// A room as a stranger holds it: the room and host from a ticket, nothing admitted.
    fn stranger_room(ticket: &wire::RoomTicket) -> RoomShared {
        let (events, _rx) = mpsc::unbounded_channel();
        RoomShared {
            room_id: room_of(ticket),
            host_id: ticket.host.clone(),
            doc: Arc::new(CollabDoc::new()),
            policy: RwLock::new(PolicyState {
                snapshot: PolicySnapshot::new(RoomRole::Editor),
                signed: SignedPolicy {
                    json: String::new(),
                    sig: String::new(),
                },
                topic: [0; 32],
            }),
            host: None,
            assets: None,
            events,
        }
    }

    fn refused_with(reply: &SyncResponse) -> Option<RefuseReason> {
        match reply {
            SyncResponse::Refused { reason } => Some(*reason),
            _ => None,
        }
    }

    /// The error text of a failed call, for asserting on what the user is told.
    fn err_text<T>(result: Result<T, CollabError>) -> String {
        match result {
            Ok(_) => panic!("expected an error"),
            Err(e) => e.to_string(),
        }
    }

    /// A joiner's `Admitted` for a host and room, as a join from `joiner` makes it.
    async fn join_as(
        node: &IrohCollabNode,
        ticket: &wire::RoomTicket,
        joiner: &str,
    ) -> SyncResponse {
        node.join_once(
            host_of(ticket),
            &room_of(ticket),
            &invite_sig(ticket, joiner),
        )
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn joining_with_the_invite_admits_and_serves_the_state() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let opened = host
            .open_room(
                doc_titled("Lecture 4"),
                RoomRole::Editor,
                "Lecture 4".into(),
             None)
            .unwrap();
        // The ticket is the text a user pastes, so it has to survive its own encoding.
        let ticket = wire::RoomTicket::decode(&opened.ticket.encode().unwrap()).unwrap();
        assert_eq!(ticket, opened.ticket);

        let joined = guest
            .enter_room(&ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let note = joined.room.doc().to_note(&State::default()).unwrap();
        assert_eq!(
            note.meta.title, "Lecture 4",
            "the joiner pulled the host's state"
        );
        assert_eq!(joined.room.topic(), opened.room.topic());
        assert!(!joined.room.is_host());
        let guest_id = guest.endpoint_id();
        assert_eq!(
            joined.room.snapshot().peers.get(&guest_id),
            Some(&RoomRole::Editor)
        );
        assert_eq!(
            opened.room.snapshot().peers.get(&guest_id),
            Some(&RoomRole::Editor)
        );
    }

    #[tokio::test]
    async fn admitting_a_peer_announces_the_signed_policy() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let mut opened = host
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let _joined = guest
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();

        let RoomEvent::PolicyChanged(signed) =
            tokio::time::timeout(TEST_TIMEOUT, opened.events.recv())
                .await
                .unwrap()
                .unwrap();
        assert!(signed.json.contains(&guest.endpoint_id()));
        assert!(verify_policy_signature(
            &host.endpoint_id(),
            &opened.room.room_id(),
            &signed
        ));
        assert_eq!(signed, opened.room.signed_policy());
    }

    #[tokio::test]
    async fn a_wrong_invite_is_refused_and_no_state_is_served() {
        let (host, guest, stranger) = (node().await, node().await, node().await);
        introduce(&[&host, &guest, &stranger]);
        let opened = host
            .open_room(doc_titled("Secret"), RoomRole::Editor, "Secret".into(), None)
            .unwrap();
        let guest_id = guest.endpoint_id();

        // A joiner with a made-up invite signs with it.
        let mut forged = opened.ticket.clone();
        forged.invite = hex_encode(&random_32());
        let reply = guest
            .join_once(
                host_of(&forged),
                &room_of(&forged),
                &invite_sig(&forged, &guest_id),
            )
            .await
            .unwrap();
        assert_eq!(refused_with(&reply), Some(RefuseReason::BadInvite));

        // The right invite for a room the host does not have.
        let reply = guest
            .join_once(
                host_of(&opened.ticket),
                &[0x33; 32],
                &invite_sig(&opened.ticket, &guest_id),
            )
            .await
            .unwrap();
        assert_eq!(refused_with(&reply), Some(RefuseReason::UnknownRoom));

        // Refused, the peer is not admitted, so a pull serves nothing.
        let (header, body) = stranger
            .pull_reply(&stranger_room(&opened.ticket), host_of(&opened.ticket))
            .await
            .unwrap();
        assert_eq!(refused_with(&header), Some(RefuseReason::NotAdmitted));
        assert!(body.is_none());
        assert!(opened.room.snapshot().peers.is_empty());
    }

    #[tokio::test]
    async fn a_kicked_peer_is_refused_on_join_and_on_pull() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let opened = host
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let joined = guest
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();

        let guest_id = guest.endpoint_id();
        assert!(
            host.update_policy(&opened.room, |s| s.kick(&guest_id))
                .is_some()
        );

        let (header, body) = guest
            .pull_reply(&joined.room, host_of(&opened.ticket))
            .await
            .unwrap();
        assert_eq!(refused_with(&header), Some(RefuseReason::Removed));
        assert!(body.is_none());

        // The invite is unchanged, so only the ban refuses the join.
        let reply = join_as(&guest, &opened.ticket, &guest_id).await;
        assert_eq!(refused_with(&reply), Some(RefuseReason::Removed));
    }

    #[tokio::test]
    async fn a_joined_peer_that_is_not_the_host_refuses_joins() {
        let (host, guest, stranger) = (node().await, node().await, node().await);
        introduce(&[&host, &guest, &stranger]);
        let opened = host
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let _joined = guest
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();

        // The stranger holds the ticket but aims its join at the guest, which
        // holds the room and no invite secret.
        let mut aimed = opened.ticket.clone();
        aimed.host = guest.endpoint_id();
        let reply = join_as(&stranger, &aimed, &stranger.endpoint_id()).await;
        assert_eq!(refused_with(&reply), Some(RefuseReason::NotHost));
    }

    #[tokio::test]
    async fn after_rotate_invite_the_old_invite_is_refused() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let opened = host
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let old = opened.ticket.clone();
        let fresh = opened.room.rotate_invite().unwrap();
        assert_ne!(fresh.invite, old.invite);
        assert_eq!(opened.room.ticket().unwrap(), fresh);

        let reply = join_as(&guest, &old, &guest.endpoint_id()).await;
        assert_eq!(refused_with(&reply), Some(RefuseReason::BadInvite));
        assert!(matches!(
            join_as(&guest, &fresh, &guest.endpoint_id()).await,
            SyncResponse::Admitted { .. }
        ));
    }

    #[tokio::test]
    async fn forged_altered_and_foreign_policies_are_not_accepted() {
        let (host, guest, other) = (node().await, node().await, node().await);
        introduce(&[&host, &guest, &other]);
        let opened = host
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let joined = guest
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let room = &joined.room;
        let room_id = room.room_id();
        let held = room.signed_policy();

        // The host makes a genuine change: the room becomes view-only.
        let genuine = host
            .update_policy(&opened.room, |s| s.set_room_role(RoomRole::Viewer))
            .unwrap();
        assert!(genuine.json.contains("\"viewer\""));

        // Altered: the host's signature over other bytes.
        let altered = SignedPolicy {
            json: genuine.json.replacen("viewer", "editor", 1),
            sig: genuine.sig.clone(),
        };
        assert_ne!(altered.json, genuine.json);
        assert!(room.accept_policy(&altered).is_none());

        // Forged: the guest's own key over the same bytes.
        let forged = SignedPolicy {
            sig: sign_policy(guest.endpoint.secret_key(), &room_id, &genuine.json),
            json: genuine.json.clone(),
        };
        assert!(room.accept_policy(&forged).is_none());

        // Foreign: the host's key, but for another room.
        let foreign = SignedPolicy {
            sig: sign_policy(host.endpoint.secret_key(), &[9; 32], &genuine.json),
            json: genuine.json.clone(),
        };
        assert!(room.accept_policy(&foreign).is_none());

        // A policy signed by another host is not this room's host's.
        let other_room = other
            .open_room(doc_titled("Other"), RoomRole::Editor, "Other".into(), None)
            .unwrap();
        assert!(
            room.accept_policy(&other_room.room.signed_policy())
                .is_none()
        );

        // The genuine one is taken once, and an older or equal one never after.
        assert!(room.accept_policy(&genuine).is_some());
        assert_eq!(room.snapshot().room_role, RoomRole::Viewer);
        assert!(
            room.accept_policy(&held).is_none(),
            "an older policy is not taken back"
        );
        assert!(
            room.accept_policy(&genuine).is_none(),
            "an equal policy is not taken again"
        );

        // The host takes no policy from others, not even a valid one.
        assert!(opened.room.accept_policy(&genuine).is_none());
    }

    #[tokio::test]
    async fn a_demoted_peer_that_rejoins_with_its_key_stays_a_viewer() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let opened = host
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let _joined = guest
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();

        let guest_id = guest.endpoint_id();
        assert!(
            host.update_policy(&opened.room, |s| {
                s.set_peer_role(&guest_id, RoomRole::Viewer);
            })
            .is_some()
        );

        // The same key, with the invite that would make it an editor: it keeps its role.
        let reply = join_as(&guest, &opened.ticket, &guest_id).await;
        assert!(matches!(
            reply,
            SyncResponse::Admitted {
                role: RoomRole::Viewer,
                ..
            }
        ));
    }

    #[tokio::test]
    async fn only_the_host_can_change_the_policy() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let opened = host
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let joined = guest
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();

        let mut ran = false;
        assert!(guest.update_policy(&joined.room, |_| ran = true).is_none());
        assert!(
            !ran,
            "a peer that is not the host does not even run the change"
        );
        assert!(joined.room.rotate_invite().is_none());
        assert!(joined.room.ticket().is_none());
    }

    #[tokio::test]
    async fn a_busy_host_refuses_and_a_join_retries_until_it_has_room() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let opened = host
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();

        // Use up every request slot, so the host has no room for a join.
        let slots = Arc::clone(&host.rooms.permits)
            .acquire_many_owned(MAX_CONCURRENT_REQUESTS as u32)
            .await
            .unwrap();
        let guest_id = guest.endpoint_id();
        let reply = join_as(&guest, &opened.ticket, &guest_id).await;
        assert_eq!(refused_with(&reply), Some(RefuseReason::Busy));

        // The slots come free while the join waits, and its retry is admitted.
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(100)).await;
            drop(slots);
        });
        let admission = guest
            .join(
                host_of(&opened.ticket),
                &room_of(&opened.ticket),
                &invite_sig(&opened.ticket, &guest_id),
                &[Duration::from_millis(300)],
            )
            .await
            .unwrap();
        assert_eq!(admission.role, RoomRole::Editor);
    }

    /// A request frame that claims 4 GiB and sends no body. The host must refuse it
    /// at once: if it waited for a body, the read would run until the outer timeout.
    #[tokio::test]
    async fn an_oversized_request_frame_is_refused_without_waiting_for_its_body() {
        let (host, client) = (node().await, node().await);
        introduce(&[&host, &client]);
        let conn = tokio::time::timeout(
            TEST_TIMEOUT,
            client
                .endpoint
                .connect(host.endpoint.addr(), ROOM_SYNC_ALPN),
        )
        .await
        .unwrap()
        .unwrap();
        let (mut send, mut recv) = tokio::time::timeout(TEST_TIMEOUT, conn.open_bi())
            .await
            .unwrap()
            .unwrap();
        send.write_all(&[0xFF; 4]).await.unwrap();
        send.finish().unwrap();

        // The host closes the stream without a reply, so reading the header fails.
        let outcome = tokio::time::timeout(TEST_TIMEOUT, read_header(&mut recv)).await;
        assert!(
            matches!(outcome, Ok(Err(_))),
            "the host must refuse the header at once, not wait for a body"
        );
    }

    /// The read path itself: given only a header over the cap, `read_frame` reports
    /// the cap and does not go on to read a body. A body read would fail with end
    /// of stream, which would show the check came too late.
    #[tokio::test]
    async fn read_frame_checks_the_length_before_it_reads_a_body() {
        let mut only_a_header: &[u8] = &[0, 0, 0, 9];
        let err = read_frame(&mut only_a_header, 4)
            .await
            .unwrap_err()
            .to_string();
        assert!(err.contains("over the 4 byte limit"), "{err}");

        let mut framed: &[u8] = &[0, 0, 0, 2, b'h', b'i'];
        assert_eq!(read_frame(&mut framed, 4).await.unwrap(), b"hi".to_vec());
    }

    #[tokio::test]
    async fn a_pull_reply_names_the_topic_and_policy_of_the_host() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let opened = host
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let joined = guest
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();

        // A pull from the host is marked as coming from the host.
        let pulled = guest.pull(&joined.room, host.endpoint.id()).await.unwrap();
        assert!(pulled.from_host);
        assert_eq!(pulled.topic, opened.room.topic());
        assert_eq!(pulled.policy, opened.room.signed_policy());
        // The update is empty of new state: the guest already holds it.
        let note = joined.room.doc().to_note(&State::default()).unwrap();
        assert_eq!(note.meta.title, "T");
    }

    #[tokio::test]
    async fn a_joined_peer_pulls_from_another_peer_that_is_admitted() {
        let (host, a, b) = (node().await, node().await, node().await);
        introduce(&[&host, &a, &b]);
        let opened = host
            .open_room(doc_titled("Shared"), RoomRole::Editor, "Shared".into(), None)
            .unwrap();
        let a_joined = a
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let b_joined = b
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();

        // `a` learned of its own admission only. It has not seen `b` admitted, so it
        // refuses `b` rather than serve a room to a peer it cannot place.
        let err = err_text(b.pull(&b_joined.room, a.endpoint.id()).await);
        assert!(err.contains("has not joined"), "{err}");

        // The host's newer policy reaches `a` (the driver does this over gossip).
        let from_host = a.pull(&a_joined.room, host.endpoint.id()).await.unwrap();
        assert!(a_joined.room.accept_policy(&from_host.policy).is_some());

        // Now `a` serves the room to `b`: a peer-to-peer pull.
        let pulled = b.pull(&b_joined.room, a.endpoint.id()).await.unwrap();
        assert!(!pulled.from_host, "a peer's reply is not the host's");
        verify_policy(
            &room_of(&opened.ticket),
            &opened.room.host_id,
            &pulled.policy,
        )
        .unwrap();
    }

    /// Deltas carry the policy sequence their author signed at, and the host checks
    /// them against its own policy: an editor's delta passes, a forged, altered or
    /// later-policy one does not, and a demoted editor's old delta is denied.
    #[tokio::test]
    async fn a_delta_is_checked_against_the_policy_its_author_saw() {
        let (host, guest, stranger) = (node().await, node().await, node().await);
        introduce(&[&host, &guest, &stranger]);
        let opened = host
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let joined = guest
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let guest_id = guest.endpoint_id();
        let room_id = opened.room.room_id();
        let update = b"a delta".to_vec();

        let (seq, sig) = guest.sign_delta(&joined.room, &update);
        assert_eq!(seq, joined.room.policy_seq());
        assert_eq!(opened.room.check_delta(&guest_id, seq, &update, &sig), Ok(()));
        assert!(opened.room.may_write(&guest_id));

        // The signature covers the update, the room and the sequence number.
        assert_eq!(
            opened.room.check_delta(&guest_id, seq, b"other", &sig),
            Err(DeltaRefusal::BadSignature)
        );
        assert_eq!(
            opened.room.check_delta(&guest_id, seq + 1, &update, &sig),
            Err(DeltaRefusal::BadSignature)
        );
        let other_room = sign_delta(guest.endpoint.secret_key(), &[9; 32], seq, &update);
        assert_eq!(
            opened.room.check_delta(&guest_id, seq, &update, &other_room),
            Err(DeltaRefusal::BadSignature)
        );
        // Another key's signature, claimed for the guest, is not the guest's.
        let forged = sign_delta(stranger.endpoint.secret_key(), &room_id, seq, &update);
        assert_eq!(
            opened.room.check_delta(&guest_id, seq, &update, &forged),
            Err(DeltaRefusal::BadSignature)
        );

        // A stranger who signs at a policy the host has not reached yet waits for a pull.
        let ahead = opened.room.policy_seq() + 1;
        let early = sign_delta(stranger.endpoint.secret_key(), &room_id, ahead, &update);
        assert_eq!(
            opened
                .room
                .check_delta(&stranger.endpoint_id(), ahead, &update, &early),
            Err(DeltaRefusal::Behind)
        );

        // Demoted: the delta the guest signed as an editor is denied from now on.
        assert!(
            host.update_policy(&opened.room, |s| {
                s.set_peer_role(&guest_id, RoomRole::Viewer);
            })
            .is_some()
        );
        assert!(!opened.room.may_write(&guest_id));
        assert_eq!(
            opened.room.check_delta(&guest_id, seq, &update, &sig),
            Err(DeltaRefusal::Denied)
        );
    }

    /// Presence is shown only for peers the policy lets read the room, and a peer
    /// signs presence for itself alone. A kicked peer is no longer readable.
    #[tokio::test]
    async fn presence_is_shown_only_for_peers_the_policy_lets_read() {
        let (host, guest, stranger) = (node().await, node().await, node().await);
        introduce(&[&host, &guest, &stranger]);
        let opened = host
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let joined = guest
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let (host_id, guest_id, stranger_id) = (
            host.endpoint_id(),
            guest.endpoint_id(),
            stranger.endpoint_id(),
        );
        assert!(joined.room.may_read(&host_id));
        assert!(joined.room.may_read(&guest_id));
        assert!(!joined.room.may_read(&stranger_id));

        let presence = PeerPresence {
            peer_id: guest_id.clone(),
            name: "Ada".into(),
            color: "#ff0000".into(),
            page_id: "p1".into(),
            cursor: None,
            laser: None,
            seq: 1,
        };
        let sig = guest.sign_presence(&joined.room, &presence).unwrap();
        assert!(verify_presence(&joined.room.room_id(), &presence, &sig));
        assert!(!verify_presence(&[6; 32], &presence, &sig));
        let as_stranger = PeerPresence {
            peer_id: stranger_id,
            ..presence.clone()
        };
        assert!(guest.sign_presence(&joined.room, &as_stranger).is_err());
        assert!(verify_leave(
            &joined.room.room_id(),
            &guest_id,
            &guest.sign_leave(&joined.room)
        ));

        // The host kicks the guest; the guest takes that policy, and is no longer readable.
        assert!(
            host.update_policy(&opened.room, |s| s.kick(&guest_id))
                .is_some()
        );
        assert!(joined.room.accept_policy(&opened.room.signed_policy()).is_some());
        assert!(!joined.room.may_read(&guest_id));
    }

    #[test]
    fn authorize_delta_allows_the_host_an_editor_and_nobody_else() {
        let room = [5u8; 32];
        let host = SecretKey::generate();
        let editor = SecretKey::generate();
        let viewer = SecretKey::generate();
        let banned = SecretKey::generate();
        let stranger = SecretKey::generate();
        let host_id = id_of(&host);

        let mut policy = PolicySnapshot::new(RoomRole::Editor);
        policy.admit(&id_of(&editor), RoomRole::Editor).unwrap();
        policy.admit(&id_of(&viewer), RoomRole::Viewer).unwrap();
        policy.admit(&id_of(&banned), RoomRole::Editor).unwrap();
        policy.kick(&id_of(&banned));
        let seq = policy.seq;
        let update = b"delta";

        let check = |policy: &PolicySnapshot, author: &SecretKey, author_seq: u64| {
            let sig = sign_delta(author, &room, author_seq, update);
            authorize_delta(
                policy,
                &host_id,
                &room,
                &id_of(author),
                author_seq,
                update,
                &sig,
            )
        };
        assert_eq!(check(&policy, &host, seq), Ok(()));
        assert_eq!(check(&policy, &editor, seq), Ok(()));
        assert_eq!(check(&policy, &viewer, seq), Err(DeltaRefusal::Denied));
        assert_eq!(check(&policy, &viewer, seq + 1), Err(DeltaRefusal::Behind));
        assert_eq!(check(&policy, &banned, seq), Err(DeltaRefusal::Denied));
        assert_eq!(check(&policy, &banned, seq + 1), Err(DeltaRefusal::Denied));
        assert_eq!(check(&policy, &stranger, seq), Err(DeltaRefusal::Denied));

        // In a viewer room even an editor is denied, and the host is not.
        let mut viewer_room = policy.clone();
        viewer_room.set_room_role(RoomRole::Viewer);
        assert_eq!(check(&viewer_room, &editor, seq), Err(DeltaRefusal::Denied));
        assert_eq!(check(&viewer_room, &host, seq), Ok(()));

        // The signature must come from the author it names.
        let sig = sign_delta(&stranger, &room, seq, update);
        assert_eq!(
            authorize_delta(&policy, &host_id, &room, &id_of(&editor), seq, update, &sig),
            Err(DeltaRefusal::BadSignature)
        );
        // A delta signed for another room, or with another update, does not pass either.
        let sig = sign_delta(&editor, &[6; 32], seq, update);
        assert_eq!(
            authorize_delta(&policy, &host_id, &room, &id_of(&editor), seq, update, &sig),
            Err(DeltaRefusal::BadSignature)
        );

        // A banned key named in another encoding is still the banned key: the
        // author signature is over the string it names, and the policy sees the
        // canonical id.
        let b32 = base32_nopad(banned.public().as_bytes());
        assert_ne!(b32, id_of(&banned));
        let sig = sign_with(
            &banned,
            wire::SIG_DELTA,
            &room,
            &wire::delta_payload(&b32, seq, update),
        );
        assert_eq!(
            authorize_delta(&policy, &host_id, &room, &b32, seq, update, &sig),
            Err(DeltaRefusal::Denied)
        );
    }

    /// RFC 4648 base32, lowercase, no padding: the other form `PublicKey::from_str` accepts.
    fn base32_nopad(bytes: &[u8]) -> String {
        const ALPHABET: &[u8] = b"abcdefghijklmnopqrstuvwxyz234567";
        let mut out = String::new();
        let (mut buf, mut bits) = (0u32, 0u32);
        for &b in bytes {
            buf = (buf << 8) | u32::from(b);
            bits += 8;
            while bits >= 5 {
                bits -= 5;
                out.push(char::from(ALPHABET[((buf >> bits) & 31) as usize]));
            }
        }
        if bits > 0 {
            out.push(char::from(ALPHABET[((buf << (5 - bits)) & 31) as usize]));
        }
        out
    }

    #[test]
    fn room_signatures_bind_their_room_sender_sequence_and_domain() {
        let key = SecretKey::generate();
        let me = id_of(&key);
        let room = [1u8; 32];
        let other_room = [2u8; 32];

        let sig = sign_delta(&key, &room, 3, b"update");
        assert!(verify_delta_author(&room, &me, 3, b"update", &sig));
        assert!(
            !verify_delta_author(&other_room, &me, 3, b"update", &sig),
            "another room"
        );
        assert!(
            !verify_delta_author(&room, &me, 4, b"update", &sig),
            "another policy seq"
        );
        assert!(
            !verify_delta_author(&room, &me, 3, b"other", &sig),
            "another update"
        );
        let stranger = id_of(&SecretKey::generate());
        assert!(
            !verify_delta_author(&room, &stranger, 3, b"update", &sig),
            "another sender"
        );

        // Each kind of room message has its own domain: none verifies as another.
        let changed = sign_changed(&key, &room, 3);
        assert!(verify_changed(&room, &me, 3, &changed));
        assert!(
            !verify_changed(&room, &me, 3, &sig),
            "a delta is not a changed notice"
        );
        assert!(!verify_delta_author(&room, &me, 3, b"", &changed));
        assert!(verify_leave(&room, &me, &sign_leave(&key, &room)));
        assert!(
            !verify_leave(&room, &me, &changed),
            "a changed notice is not a leave"
        );

        let presence = PeerPresence {
            peer_id: me.clone(),
            name: "Ada".into(),
            color: "#ff0000".into(),
            page_id: "p1".into(),
            cursor: None,
            laser: None,
            seq: 1,
        };
        let presence_sig = sign_presence(&key, &room, &presence).unwrap();
        assert!(verify_presence(&room, &presence, &presence_sig));
        assert!(!verify_presence(&other_room, &presence, &presence_sig));
        let someone_else = PeerPresence {
            peer_id: stranger,
            ..presence.clone()
        };
        assert!(
            sign_presence(&key, &room, &someone_else).is_err(),
            "a presence names its own peer"
        );

        // Invite signatures bind the joiner and the room.
        let invite = [7u8; 32];
        let joined = sign_invite(&invite, &room, &me);
        assert!(verify_invite(&invite, &room, &me, &joined));
        assert!(!verify_invite(&invite, &room, "other", &joined));
        assert!(!verify_invite(&[8; 32], &room, &me, &joined));
        assert!(!verify_invite(&invite, &other_room, &me, &joined));
    }

    #[test]
    fn policy_signature_binds_the_host_the_room_and_the_exact_text() {
        let host = SecretKey::generate();
        let host_id = id_of(&host);
        let room = [4u8; 32];
        let json = serde_json::to_string(&PolicySnapshot::new(RoomRole::Editor)).unwrap();
        let signed = SignedPolicy {
            sig: sign_policy(&host, &room, &json),
            json: json.clone(),
        };
        assert!(verify_policy_signature(&host_id, &room, &signed));
        assert!(!verify_policy_signature(
            &id_of(&SecretKey::generate()),
            &room,
            &signed
        ));
        assert!(!verify_policy_signature(&host_id, &[5; 32], &signed));
        let spaced = SignedPolicy {
            json: format!("{json} "),
            ..signed.clone()
        };
        assert!(!verify_policy_signature(&host_id, &room, &spaced));
    }

    #[test]
    fn hex_helpers_accept_only_lowercase_32_byte_values() {
        let bytes = [0xABu8; 32];
        let text = hex_encode(&bytes);
        assert_eq!(text.len(), 64);
        assert_eq!(parse_id(&text), Some(bytes));
        assert_eq!(parse_id(&text.to_uppercase()), None);
        assert_eq!(parse_id(&text[..62]), None);
        assert_eq!(parse_id(&format!("{}g", &text[..63])), None);
    }

    /// Long enough for an attachment to move over loopback, and short enough that a hang fails.
    const ASSET_TEST_TIMEOUT: Duration = Duration::from_secs(30);

    /// Serves fixed attachments and counts the reads, so a test can see whether a
    /// request reached the source at all.
    struct MemAssets {
        items: HashMap<String, (String, Vec<u8>)>,
        reads: AtomicUsize,
    }

    impl MemAssets {
        fn with(items: &[(&str, &str, &[u8])]) -> Arc<Self> {
            Arc::new(Self {
                items: items
                    .iter()
                    .map(|(id, mime, bytes)| {
                        (id.to_string(), (mime.to_string(), bytes.to_vec()))
                    })
                    .collect(),
                reads: AtomicUsize::new(0),
            })
        }

        fn reads(&self) -> usize {
            self.reads.load(Ordering::SeqCst)
        }

        fn as_source(self: &Arc<Self>) -> Option<Arc<dyn AssetSource>> {
            Some(Arc::clone(self) as Arc<dyn AssetSource>)
        }
    }

    impl AssetSource for MemAssets {
        fn read_asset(&self, id: &str) -> Option<(String, Vec<u8>)> {
            self.reads.fetch_add(1, Ordering::SeqCst);
            self.items.get(id).cloned()
        }
    }

    /// A host whose manifest lists `entries`, serving its attachments from `source`.
    fn host_with_assets(
        host: &IrohCollabNode,
        entries: &[(&str, AssetInfo)],
        source: Option<Arc<dyn AssetSource>>,
    ) -> OpenedRoom {
        let doc = doc_titled("Photos");
        let entries: Vec<(String, AssetInfo)> = entries
            .iter()
            .map(|(id, info)| (id.to_string(), info.clone()))
            .collect();
        doc.register_assets(&entries).unwrap();
        host.open_room(doc, RoomRole::Editor, "Photos".into(), source)
            .unwrap()
    }

    /// A peer on `ASSET_ALPN` that answers every request with `header`, then `body`.
    /// It stands in for a peer that does not follow the protocol.
    async fn lying_peer(header: AssetResponse, body: Vec<u8>) -> Endpoint {
        let endpoint = Endpoint::builder(presets::Minimal)
            .alpns(vec![ASSET_ALPN.to_vec()])
            .bind()
            .await
            .unwrap();
        let serving = endpoint.clone();
        tokio::spawn(async move {
            while let Some(incoming) = serving.accept().await {
                let (header, body) = (header.clone(), body.clone());
                tokio::spawn(async move {
                    let Ok(conn) = incoming.await else {
                        return;
                    };
                    let Ok((mut send, mut recv)) = conn.accept_bi().await else {
                        return;
                    };
                    let _ = read_message::<AssetRequest>(&mut recv, wire::MAX_REQUEST_BYTES).await;
                    let _ = send_message(&mut send, &header).await;
                    let _ = write_timed(&mut send, &body, TRANSFER_TIMEOUT).await;
                    let _ = finish_stream(&mut send);
                    let _ = tokio::time::timeout(SYNC_TIMEOUT, conn.closed()).await;
                });
            }
        });
        endpoint
    }

    /// The reply a peer gives an attachment request, sent as a raw request: no
    /// client-side id check, so a test can ask for an id a client would never send.
    async fn raw_asset_reply(
        client: &IrohCollabNode,
        ticket: &wire::RoomTicket,
        id: &str,
    ) -> AssetResponse {
        let (conn, mut send, mut recv) = tokio::time::timeout(
            ASSET_TEST_TIMEOUT,
            client.open_alpn(host_of(ticket), ASSET_ALPN),
        )
        .await
        .unwrap()
        .unwrap();
        let request = AssetRequest {
            room: ticket.room.clone(),
            id: id.to_string(),
        };
        send_request(&mut send, &request).await.unwrap();
        let reply = tokio::time::timeout(
            ASSET_TEST_TIMEOUT,
            read_message(&mut recv, wire::MAX_REPLY_HEADER_BYTES),
        )
        .await
        .unwrap()
        .unwrap();
        conn.close(0u32.into(), b"done");
        reply
    }

    /// A joiner that has the room's state, with the manifest the host made.
    async fn joined_guest(
        guest: &IrohCollabNode,
        opened: &OpenedRoom,
        source: Option<Arc<dyn AssetSource>>,
    ) -> JoinedRoom {
        tokio::time::timeout(
            ASSET_TEST_TIMEOUT,
            guest.enter_room(&opened.ticket, Arc::new(CollabDoc::new()), source),
        )
        .await
        .unwrap()
        .unwrap()
    }

    async fn fetch(
        peer: &IrohCollabNode,
        room: &RoomShared,
        id: &str,
        info: &AssetInfo,
    ) -> Result<Vec<u8>, CollabError> {
        tokio::time::timeout(ASSET_TEST_TIMEOUT, peer.fetch_asset(room, id, info))
            .await
            .unwrap()
    }

    #[test]
    fn an_attachment_is_asked_of_the_host_and_then_its_origin_only_when_admitted() {
        let host = "h".repeat(64);
        let origin = "o".repeat(64);
        let me = "m".repeat(64);
        assert_eq!(asset_candidates(&host, &origin, &me, true), vec![host.clone(), origin.clone()]);
        // The manifest names an origin the room does not admit: it is never asked.
        assert_eq!(asset_candidates(&host, &origin, &me, false), vec![host.clone()]);
        // The origin is the host: asked once. This node is never asked.
        assert_eq!(asset_candidates(&host, &host, &me, true), vec![host.clone()]);
        assert_eq!(asset_candidates(&host, &me, &me, true), vec![host.clone()]);
    }

    #[test]
    fn a_transfer_gets_time_for_its_size_and_the_time_is_bounded() {
        assert_eq!(transfer_timeout(0), ASSET_BASE_TIMEOUT, "a small attachment gets the base");
        assert_eq!(transfer_timeout(1), ASSET_BASE_TIMEOUT);
        let sizes = [0, 1024, 1 << 20, 16 << 20, wire::MAX_ASSET_BYTES, u64::MAX];
        for pair in sizes.windows(2) {
            assert!(transfer_timeout(pair[0]) <= transfer_timeout(pair[1]), "{pair:?}");
        }
        // 64 MiB at the slowest expected rate is about 4 minutes, far past the update bound.
        assert!(transfer_timeout(wire::MAX_ASSET_BYTES) > TRANSFER_TIMEOUT);
        assert_eq!(transfer_timeout(u64::MAX), ASSET_MAX_TRANSFER_TIMEOUT);
    }

    /// The server checks a request in order: the room, the requester, the id, and only
    /// then the source. Each refusal below is decided before anything is read.
    #[tokio::test]
    async fn the_server_refuses_before_it_reads_anything() {
        let (host, guest, stranger) = (node().await, node().await, node().await);
        introduce(&[&host, &guest, &stranger]);
        let bytes = b"photo".to_vec();
        let info = asset_info("image/png", &bytes, &host.endpoint_id());
        let mem = MemAssets::with(&[("photo-1", "image/png", &bytes)]);
        let opened = host_with_assets(&host, &[("photo-1", info.clone())], mem.as_source());
        let serve = RoomAssetProtocol::new(Arc::clone(&host.rooms), Arc::clone(&host.asset_permits));
        let request = |room: &str, id: &str| AssetRequest {
            room: room.to_string(),
            id: id.to_string(),
        };
        let stranger_id = stranger.endpoint_id();
        let guest_id = guest.endpoint_id();
        let room_hex = opened.ticket.room.clone();

        // An unknown room, and a stranger who was never admitted.
        let (reply, body) = serve.serve(&stranger_id, &request(&room_hex, "photo-1")).await;
        assert_eq!(refused_with_asset(&reply), Some(RefuseReason::NotAdmitted));
        assert!(body.is_none());
        let (reply, _) = serve.serve(&guest_id, &request(&"0".repeat(64), "photo-1")).await;
        assert_eq!(refused_with_asset(&reply), Some(RefuseReason::UnknownRoom));
        assert_eq!(mem.reads(), 0, "a refused request reads nothing");

        // The guest joins, so the host admits it. Then an id that is not a plain
        // identifier is refused before the source is asked.
        let _guest = joined_guest(&guest, &opened, None).await;
        let too_long = "x".repeat(65);
        for bad in ["../escape", "", "a/b", too_long.as_str()] {
            let (reply, body) = serve.serve(&guest_id, &request(&room_hex, bad)).await;
            assert_eq!(reply, AssetResponse::Missing, "{bad:?}");
            assert!(body.is_none());
        }
        assert_eq!(mem.reads(), 0, "a bad id reads nothing");

        // An admitted peer gets the bytes the source holds, with their mime and size.
        let (reply, body) = serve.serve(&guest_id, &request(&room_hex, "photo-1")).await;
        assert_eq!(
            reply,
            AssetResponse::Found {
                mime: "image/png".into(),
                size: bytes.len() as u64
            }
        );
        assert_eq!(body, Some(bytes.clone()));
        assert_eq!(mem.reads(), 1);

        // A source that holds nothing under the id gives `Missing`.
        let (reply, _) = serve.serve(&guest_id, &request(&room_hex, "not-here")).await;
        assert_eq!(reply, AssetResponse::Missing);

        // A bigger attachment than the cap is refused, and its bytes are not sent.
        let huge = vec![0u8; wire::MAX_ASSET_BYTES as usize + 1];
        let big_mem = MemAssets::with(&[("big", "image/png", &huge)]);
        let big_room = host_with_assets(&host, &[], big_mem.as_source());
        // The guest is admitted to this room too, so only the size can refuse it.
        let _joined_big = joined_guest(&guest, &big_room, None).await;
        let big_serve = RoomAssetProtocol::new(Arc::clone(&host.rooms), Arc::clone(&host.asset_permits));
        let (reply, body) = big_serve
            .serve(&guest_id, &request(&big_room.ticket.room, "big"))
            .await;
        assert_eq!(refused_with_asset(&reply), Some(RefuseReason::TooLarge));
        assert!(body.is_none());
        assert_eq!(big_mem.reads(), 1, "the size is only known once it is read");
    }

    fn refused_with_asset(reply: &AssetResponse) -> Option<RefuseReason> {
        match reply {
            AssetResponse::Refused { reason } => Some(*reason),
            _ => None,
        }
    }

    #[tokio::test]
    async fn a_guest_fetches_an_attachment_the_host_holds_and_it_matches() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let bytes = b"photo bytes".to_vec();
        let info = asset_info("image/png", &bytes, &host.endpoint_id());
        let mem = MemAssets::with(&[("photo-1", "image/png", &bytes)]);
        let opened = host_with_assets(&host, &[("photo-1", info.clone())], mem.as_source());
        let joined = joined_guest(&guest, &opened, None).await;

        // The guest learns the manifest from the room's state, and fetches what it lists.
        let manifest = joined.room.doc().asset_manifest();
        assert_eq!(manifest, vec![("photo-1".to_string(), info.clone())]);
        let (id, listed) = &manifest[0];
        let fetched = fetch(&guest, &joined.room, id, listed).await.unwrap();
        assert_eq!(fetched, bytes);
        assert_eq!(mem.reads(), 1);
    }

    #[tokio::test]
    async fn a_host_without_the_attachment_hands_the_fetch_to_its_origin() {
        let (host, a, b) = (node().await, node().await, node().await);
        introduce(&[&host, &a, &b]);
        let bytes = b"made by a".to_vec();
        // `a` registered the photo, so it is the origin. The host does not hold the bytes.
        let info = asset_info("image/jpeg", &bytes, &a.endpoint_id());
        let host_mem = MemAssets::with(&[]);
        let a_mem = MemAssets::with(&[("photo-1", "image/jpeg", &bytes)]);
        let opened = host_with_assets(&host, &[("photo-1", info.clone())], host_mem.as_source());
        let a_joined = joined_guest(&a, &opened, a_mem.as_source()).await;
        let b_joined = joined_guest(&b, &opened, None).await;
        // `a` learns of `b`'s admission, which the room's gossip would bring it.
        assert!(a_joined.room.accept_policy(&opened.room.signed_policy()).is_some());

        let fetched = fetch(&b, &b_joined.room, "photo-1", &info).await.unwrap();
        assert_eq!(fetched, bytes);
        assert_eq!(host_mem.reads(), 1, "the host is asked first");
        assert_eq!(a_mem.reads(), 1, "then the origin");
    }

    #[tokio::test]
    async fn a_viewer_fetches_and_a_removed_peer_is_refused_with_nothing_read() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let bytes = b"lecture slide".to_vec();
        let info = asset_info("image/webp", &bytes, &host.endpoint_id());
        let mem = MemAssets::with(&[("slide", "image/webp", &bytes)]);
        let opened = host_with_assets(&host, &[("slide", info.clone())], mem.as_source());
        let joined = joined_guest(&guest, &opened, None).await;
        let guest_id = guest.endpoint_id();

        // A viewer is admitted, so it may read the room's attachments.
        let mut role_set = false;
        assert!(
            host.update_policy(&opened.room, |s| {
                role_set = s.set_peer_role(&guest_id, RoomRole::Viewer);
            })
            .is_some()
        );
        assert!(role_set, "the guest is admitted, so its role changes");
        assert_eq!(fetch(&guest, &joined.room, "slide", &info).await.unwrap(), bytes);
        assert_eq!(mem.reads(), 1);

        // Kicked, it is refused, and the host reads nothing for it.
        assert!(host.update_policy(&opened.room, |s| s.kick(&guest_id)).is_some());
        let err = err_text(fetch(&guest, &joined.room, "slide", &info).await);
        assert!(err.contains("removed this peer"), "{err}");
        assert_eq!(mem.reads(), 1, "a removed peer reads nothing");
    }

    #[tokio::test]
    async fn a_peer_that_never_joined_is_refused_with_nothing_read() {
        let (host, stranger) = (node().await, node().await);
        introduce(&[&host, &stranger]);
        let bytes = b"private".to_vec();
        let info = asset_info("image/png", &bytes, &host.endpoint_id());
        let mem = MemAssets::with(&[("p", "image/png", &bytes)]);
        let opened = host_with_assets(&host, &[("p", info.clone())], mem.as_source());

        let err = err_text(fetch(&stranger, &stranger_room(&opened.ticket), "p", &info).await);
        assert!(err.contains("has not joined"), "{err}");
        assert_eq!(mem.reads(), 0);
    }

    #[tokio::test]
    async fn bytes_that_do_not_hash_to_the_manifest_are_refused_and_not_returned() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let bytes = b"real photo".to_vec();
        let info = asset_info("image/png", &bytes, &host.endpoint_id());
        // Same mime and size as the manifest, other content.
        let mem = MemAssets::with(&[("photo-1", "image/png", b"fake photo")]);
        let opened = host_with_assets(&host, &[("photo-1", info.clone())], mem.as_source());
        let joined = joined_guest(&guest, &opened, None).await;

        let err = err_text(fetch(&guest, &joined.room, "photo-1", &info).await);
        assert!(err.contains("do not match"), "{err}");
    }

    #[tokio::test]
    async fn a_reply_with_another_mime_or_size_is_refused_before_its_body_is_read() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let bytes = b"0123456789".to_vec();
        let info = asset_info("image/png", &bytes, &host.endpoint_id());
        let joined = joined_guest(
            &guest,
            &host_with_assets(&host, &[("p", info.clone())], None),
            None,
        )
        .await;

        // A peer that answers with another mime type is refused before its body is read.
        // It is asked directly: `fetch_asset` asks only the host and admitted origins.
        let liar = lying_peer(
            AssetResponse::Found {
                mime: "image/jpeg".into(),
                size: 10,
            },
            bytes.clone(),
        )
        .await;
        guest.lookup.add_endpoint_info(liar.addr());
        let err = err_text(fetch_from(&guest, &joined.room, liar.id(), "p", &info).await);
        assert!(err.contains("offered"), "{err}");
        liar.close().await;

        // A body longer than the listed size is cut off at that size: the read stops
        // there, and the reply is refused. The room listed 10 bytes; the peer sends 1 MiB.
        let liar = lying_peer(
            AssetResponse::Found {
                mime: "image/png".into(),
                size: 10,
            },
            vec![7u8; 1024 * 1024],
        )
        .await;
        guest.lookup.add_endpoint_info(liar.addr());
        let err = err_text(fetch_from(&guest, &joined.room, liar.id(), "p", &info).await);
        assert!(err.contains("too long"), "{err}");
        liar.close().await;
    }

    /// `fetch_asset_from` for one named peer, with the same time bound as `fetch`.
    async fn fetch_from(
        peer: &IrohCollabNode,
        room: &RoomShared,
        from: EndpointId,
        id: &str,
        info: &AssetInfo,
    ) -> Result<Vec<u8>, CollabError> {
        tokio::time::timeout(ASSET_TEST_TIMEOUT, peer.fetch_asset_from(room, from, id, info))
            .await
            .unwrap()
    }

    /// The manifest is written by editors, so an origin the room does not admit is never
    /// dialled, even though it holds the bytes. Here the host holds none, so only the
    /// origin could answer.
    #[tokio::test]
    async fn an_origin_the_room_does_not_admit_is_never_dialled() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let bytes = b"not admitted".to_vec();
        let liar = lying_peer(
            AssetResponse::Found {
                mime: "image/png".into(),
                size: bytes.len() as u64,
            },
            bytes.clone(),
        )
        .await;
        guest.lookup.add_endpoint_info(liar.addr());
        let info = asset_info("image/png", &bytes, &liar.id().to_string());
        let opened = host_with_assets(&host, &[("p", info.clone())], None);
        let joined = joined_guest(&guest, &opened, None).await;

        let err = err_text(fetch(&guest, &joined.room, "p", &info).await);
        assert!(err.contains("does not have"), "{err}");
        liar.close().await;
    }

    /// The host holds the id, so its reply decides: bytes of other content are refused,
    /// and an admitted origin that holds the right bytes is not asked.
    #[tokio::test]
    async fn a_host_that_holds_other_bytes_ends_the_fetch() {
        let (host, a, b) = (node().await, node().await, node().await);
        introduce(&[&host, &a, &b]);
        let bytes = b"real photo".to_vec();
        let info = asset_info("image/png", &bytes, &a.endpoint_id());
        // Same mime and size as the manifest, other content.
        let host_mem = MemAssets::with(&[("photo-1", "image/png", b"fake photo")]);
        let a_mem = MemAssets::with(&[("photo-1", "image/png", &bytes)]);
        let opened = host_with_assets(&host, &[("photo-1", info.clone())], host_mem.as_source());
        let a_joined = joined_guest(&a, &opened, a_mem.as_source()).await;
        let b_joined = joined_guest(&b, &opened, None).await;
        // `a` learns of `b`'s admission, so that it would answer `b` if it were asked.
        assert!(a_joined.room.accept_policy(&opened.room.signed_policy()).is_some());
        assert!(
            b_joined.room.may_read(&a.endpoint_id()),
            "the origin is admitted, so only the host's reply can stop the fetch"
        );

        let err = err_text(fetch(&b, &b_joined.room, "photo-1", &info).await);
        assert!(err.contains("do not match"), "{err}");
        assert_eq!(host_mem.reads(), 1);
        assert_eq!(a_mem.reads(), 0, "the host's reply is final: the origin is not asked");
    }

    #[tokio::test]
    async fn a_host_without_the_attachment_and_no_origin_gives_an_error_not_bytes() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let bytes = b"gone".to_vec();
        let info = asset_info("image/png", &bytes, &host.endpoint_id());
        // The room lists the attachment, but the host's store does not hold it.
        let mem = MemAssets::with(&[]);
        let opened = host_with_assets(&host, &[("gone", info.clone())], mem.as_source());
        let joined = joined_guest(&guest, &opened, None).await;

        let err = err_text(fetch(&guest, &joined.room, "gone", &info).await);
        assert!(err.contains("does not have"), "{err}");
        assert_eq!(mem.reads(), 1);
    }

    #[tokio::test]
    async fn an_id_that_is_not_plain_is_refused_before_anything_is_sent() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let bytes = b"x".to_vec();
        let info = asset_info("image/png", &bytes, &host.endpoint_id());
        let mem = MemAssets::with(&[]);
        let opened = host_with_assets(&host, &[], mem.as_source());
        let joined = joined_guest(&guest, &opened, None).await;

        let err = err_text(fetch(&guest, &joined.room, "../escape", &info).await);
        assert!(err.contains("Invalid attachment"), "{err}");
        // The host itself refuses a raw request for such an id, once the requester is admitted.
        assert_eq!(
            raw_asset_reply(&guest, &opened.ticket, "../escape").await,
            AssetResponse::Missing
        );
        assert_eq!(mem.reads(), 0);
    }

    #[tokio::test]
    async fn an_attachment_over_the_cap_is_refused_before_anything_is_sent() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let mem = MemAssets::with(&[]);
        let opened = host_with_assets(&host, &[], mem.as_source());
        let joined = joined_guest(&guest, &opened, None).await;
        // A manifest entry the peers could never serve: no request is sent for it.
        let mut huge = asset_info("image/png", b"x", &host.endpoint_id());
        huge.size = wire::MAX_ASSET_BYTES + 1;

        let err = err_text(fetch(&guest, &joined.room, "huge", &huge).await);
        assert!(err.contains("Invalid attachment"), "{err}");
        assert_eq!(mem.reads(), 0, "the host is never asked");
    }

    #[tokio::test]
    async fn a_host_that_is_serving_its_limit_of_attachments_says_busy() {
        let (host, guest) = (node().await, node().await);
        introduce(&[&host, &guest]);
        let bytes = b"busy".to_vec();
        let info = asset_info("image/png", &bytes, &host.endpoint_id());
        let mem = MemAssets::with(&[("p", "image/png", &bytes)]);
        let opened = host_with_assets(&host, &[("p", info.clone())], mem.as_source());
        let joined = joined_guest(&guest, &opened, None).await;

        let slots = Arc::clone(&host.asset_permits)
            .acquire_many_owned(MAX_CONCURRENT_ASSET_SERVES as u32)
            .await
            .unwrap();
        let err = err_text(fetch(&guest, &joined.room, "p", &info).await);
        assert!(err.contains("busy"), "{err}");
        assert_eq!(mem.reads(), 0, "a request over the limit reads nothing");
        drop(slots);

        assert_eq!(fetch(&guest, &joined.room, "p", &info).await.unwrap(), bytes);
    }
}
