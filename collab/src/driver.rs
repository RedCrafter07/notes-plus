//! The session driver (design §2.4, §2.5, R6): what a room's gossip task does with
//! what it hears, and how its copy of the room is kept in step with its peers.
//!
//! `SessionCore` makes every decision and does no I/O. It takes gossip messages,
//! room events, finished pulls and timer ticks, with the time in milliseconds, and
//! queues what the window must see (`Notice`), what to pull (`Output::Pull`), what
//! to send (`Output::Send`), and the two steps of a move to a new topic
//! (`Output::MoveHost`, `Output::Follow`). `run` is the loop that feeds it from the
//! network and carries those out. The app's session task is `run` with a closure
//! that forwards notices to its window, and the loopback tests run the same loop.
//!
//! A remote delta is applied as it arrives, and the window is told of the note at
//! most once per `UPDATE_INTERVAL_MS`. A gap in the updates, a delta signed under
//! a newer policy, or a `Changed` notice from a writer pulls the room's state from
//! the peer that has it, and `PullScheduler` decides when. A guest that cannot
//! catch up leaves; the host warns and stays. Only the host and peers that may
//! write are ever pulled from.
//!
//! A kick moves the room to a new gossip topic (R6). The host joins the new topic,
//! announces the kick on the old one, then moves to the new one and keeps reading
//! the old one for a while. A guest that is still admitted pulls the new topic from
//! the host and follows it.
//! A removed guest hears the kick on the old topic and never follows. While a move
//! is under way a local change is held, and it is announced once the move has ended.

use std::{
    collections::{HashMap, VecDeque},
    str::FromStr,
    sync::{
        Arc, RwLock,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use common::structs::data::{NoteData, State};
use futures_lite::StreamExt;
use iroh::EndpointId;
use iroh_gossip::GossipTopic;
use tokio::sync::mpsc;

use crate::{
    iroh_net::{GossipEvent, GossipReceiver, GossipTransport, IrohCollabNode},
    policy::{PolicyChange, PolicySnapshot, canonical_peer_id},
    protocol::{CollabError, PeerPresence, PresenceUpdate, RoomRole},
    resync::{Next, PullReason, PullScheduler},
    room::{
        DeltaRefusal, Pulled, RoomEvent, RoomShared, verify_changed, verify_leave,
        verify_presence,
    },
    wire::{CollabMessage, RoomTicket, SignedPolicy},
};

/// How often `run` looks at its timers.
pub const TICK: Duration = Duration::from_millis(10);
/// Least time between two `Notice::Update`s. A burst of remote deltas is applied
/// as it comes, but the note is rebuilt for the window at this rate at most.
pub const UPDATE_INTERVAL_MS: u64 = 50;
/// Wait before a `Changed` or `Policy` send that failed is tried again.
pub const RESEND_MS: u64 = 5_000;
/// Least time between two `Notice::SyncWarning`s on the host.
pub const WARNING_INTERVAL_MS: u64 = 60_000;
/// A guest pulls from the host this often, give or take `PERIODIC_JITTER_MS`.
pub const PERIODIC_PULL_MS: u64 = 60_000;
pub const PERIODIC_JITTER_MS: u64 = 10_000;
/// Peers a host pulls from when gossip lagged: the writers it heard last.
pub const LAGGED_PULL_PEERS: usize = 3;
/// Peers remembered in the order they were last heard.
const RECENT_PEERS: usize = 16;
/// How long a peer's presence stays current. The app drops a peer it has not heard
/// from in this long (`PRESENCE_TTL_MS` in `collabManager.svelte.ts`), so the same
/// window decides when an older presence number stops counting.
pub const PRESENCE_TTL_MS: u64 = 10_000;
/// How often a node repeats its window's last presence, with a fresh number, so a
/// window the system throttles (minimised, hidden) still counts as present. Shorter
/// than the TTL, so no peer is pruned between two repeats.
pub const PRESENCE_RESEND_MS: u64 = 3_000;
const _: () = assert!(PRESENCE_RESEND_MS < PRESENCE_TTL_MS);

/// The next presence number a session sends: the wall clock in milliseconds, but
/// never less than one past the last one sent. The clock lets a node that restarted
/// count above what its last run sent; the `+1` keeps numbers rising when the clock
/// stalls or steps back.
pub fn next_presence_seq(last_sent: &AtomicU64, now_ms: u64) -> u64 {
    let next = |last: u64| last.saturating_add(1).max(now_ms);
    let previous = last_sent
        .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |last| Some(next(last)))
        .expect("the update always returns a value");
    next(previous)
}

/// Whether a presence numbered `seq`, heard at `now`, is news. `last` is the number
/// of the last presence accepted from that peer and when it was accepted. A newer
/// number is news; an equal or older one is a repeat or a replay. A peer silent for
/// `PRESENCE_TTL_MS` starts again, since its node may have restarted with a clock
/// behind its last number. A replay that old shows only a stale position.
pub fn presence_is_new(last: Option<(u64, u64)>, seq: u64, now: u64) -> bool {
    match last {
        None => true,
        Some((last_seq, accepted_at)) => {
            seq > last_seq || now.saturating_sub(accepted_at) >= PRESENCE_TTL_MS
        }
    }
}

/// Wall-clock milliseconds since the Unix epoch, for `next_presence_seq`.
pub fn wall_clock_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// The signed presence message for `update`, numbered by the session's `last_seq`.
/// The window's sends and the tests both go through here, so the number is always
/// stamped before signing.
pub fn presence_message(
    node: &IrohCollabNode,
    room: &RoomShared,
    last_seq: &AtomicU64,
    update: PresenceUpdate,
) -> Result<CollabMessage, CollabError> {
    let presence = PeerPresence {
        peer_id: update.peer_id,
        name: update.name,
        color: update.color,
        page_id: update.page_id,
        cursor: update.cursor,
        laser: update.laser,
        seq: next_presence_seq(last_seq, wall_clock_ms()),
    };
    let sig = node.sign_presence(room, &presence)?;
    Ok(CollabMessage::Presence { presence, sig })
}
/// How long the topic a move left is still read, so messages sent on it before the
/// move reach this peer.
pub const DRAIN_MS: u64 = 15_000;
/// A local change sent this recently before a move is announced again once the move
/// has ended. A peer that moved first may have missed it on the old topic.
pub const RECENT_EDIT_MS: u64 = 10_000;
/// Longest a guest waits for the host to be its neighbour on the new topic before
/// the move fails. Matches the bound on the room's SYNC requests.
const SWITCH_TIMEOUT: Duration = Duration::from_secs(15);

/// Why the room's state is pulled.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Trigger {
    /// Gossip dropped events.
    Lagged,
    /// A delta from this peer needs data this document does not have.
    Gap(String),
    /// A `Changed` notice from this peer, which may write.
    Changed(String),
    /// A delta was signed under a policy newer than this peer's.
    Behind,
    /// The room moved to a new topic (a kick). The host's reply names it.
    Moved,
    /// A guest's timer.
    Periodic,
}

/// The peers a pull for `trigger` asks, in the order to ask them. The author of
/// the update or change comes first, since it has the data, then the host. This
/// peer is never asked, and no peer is asked twice.
///
/// Only the host and peers that may write answer a pull (`may_write`). A viewer or
/// a removed peer is never asked, so its state is not taken. A host asks for a
/// `Lagged` gap only the writers it heard last (`recent`, most recent first).
pub fn pull_plan(
    trigger: &Trigger,
    me: &str,
    host: &str,
    recent: &[String],
    may_write: impl Fn(&str) -> bool,
) -> Vec<String> {
    let is_host = me == host;
    let targets = match trigger {
        Trigger::Lagged if is_host => recent
            .iter()
            .filter(|peer| may_write(peer.as_str()))
            .take(LAGGED_PULL_PEERS)
            .cloned()
            .collect(),
        Trigger::Lagged | Trigger::Behind | Trigger::Moved => vec![host.to_string()],
        Trigger::Periodic if is_host => Vec::new(),
        Trigger::Periodic => vec![host.to_string()],
        Trigger::Gap(author) | Trigger::Changed(author) => vec![author.clone(), host.to_string()],
    };
    let mut out: Vec<String> = Vec::new();
    for target in targets {
        let asked = target == host || may_write(&target);
        if target != me && asked && !out.contains(&target) {
            out.push(target);
        }
    }
    out
}

/// What a `Changed` notice does, from its checked facts. A notice whose signature
/// fails is ignored. An author that may write has changed the room, so its change
/// is pulled from it. An author whose policy is newer than this peer's may have
/// been admitted after it, so the policy is pulled first.
pub fn changed_trigger(
    signature_ok: bool,
    author: String,
    may_write: bool,
    author_seq: u64,
    my_seq: u64,
) -> Option<Trigger> {
    if !signature_ok {
        None
    } else if may_write {
        Some(Trigger::Changed(author))
    } else if author_seq > my_seq {
        Some(Trigger::Behind)
    } else {
        None
    }
}

/// The wait to a guest's next periodic pull, in ms: `PERIODIC_PULL_MS`, moved by
/// up to `PERIODIC_JITTER_MS` either way. `seed` varies it per peer and per pull,
/// so the guests of one room do not all pull at the same moment.
pub fn periodic_delay_ms(seed: u64) -> u64 {
    // splitmix64: a few multiplications, so no random-number dependency.
    let mut z = seed.wrapping_add(0x9E37_79B9_7F4A_7C15);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^= z >> 31;
    PERIODIC_PULL_MS - PERIODIC_JITTER_MS + z % (2 * PERIODIC_JITTER_MS + 1)
}

/// What one policy change means for a window. A removal of `me` ends the session,
/// and a removal of another peer is its departure. A topic move is no change the
/// window shows: the driver follows it.
#[derive(Debug, Clone, PartialEq, Eq)]
enum PolicyEvent {
    /// Another peer was removed from the room.
    PeerLeft(String),
    /// This peer was removed from the room, so its session must end.
    Kicked,
    /// A role changed: the room's, or one peer's (`None` for the room).
    RoleChanged {
        peer_id: Option<String>,
        role: RoomRole,
    },
}

fn policy_events(changes: &[PolicyChange], me: &str) -> Vec<PolicyEvent> {
    changes
        .iter()
        .filter_map(|change| match change {
            PolicyChange::RoomRole(role) => Some(PolicyEvent::RoleChanged {
                peer_id: None,
                role: *role,
            }),
            PolicyChange::PeerRole { peer_id, role } => Some(PolicyEvent::RoleChanged {
                peer_id: Some(peer_id.clone()),
                role: *role,
            }),
            PolicyChange::Removed { peer_id } if peer_id == me => Some(PolicyEvent::Kicked),
            PolicyChange::Removed { peer_id } => Some(PolicyEvent::PeerLeft(peer_id.clone())),
            PolicyChange::Moved { .. } => None,
        })
        .collect()
}

fn is_move(changes: &[PolicyChange]) -> bool {
    changes
        .iter()
        .any(|change| matches!(change, PolicyChange::Moved { .. }))
}

/// What the window must see. The app forwards each one as an event.
#[derive(Debug, Clone)]
pub enum Notice {
    /// The room's note as it now stands, from `sender` (the peer whose update last changed it).
    Update { sender: String, note: Box<NoteData> },
    /// A peer's cursor, laser or page, for a peer the policy lets read the room.
    Presence(PeerPresence),
    /// Another peer left the room, or was removed from it.
    PeerLeft(String),
    /// A role changed: the room's (`None`) or one peer's.
    RoleChanged {
        peer_id: Option<String>,
        role: RoomRole,
    },
    /// This peer was removed from the room. The session ends.
    Kicked,
    /// A guest could not follow the room. It must leave: the last resort. The session ends.
    ResyncNeeded,
    /// The host could not catch up with its peers. The host stays in the session.
    SyncWarning,
    /// The host moved the room to a new topic after a kick, and replaced the invite.
    /// This is the new ticket; the old one no longer admits anyone.
    TicketChanged(RoomTicket),
    /// The gossip stream ended. The session ends.
    Disconnected,
}

/// What the driver sends to the room's topic.
#[derive(Debug, Clone, PartialEq)]
pub enum Outgoing {
    /// The host's signed policy, as it was made.
    Policy(SignedPolicy),
    /// A `Changed` notice. The sender signs it when it goes out.
    Changed,
}

/// Something the driver asks its caller to do, in order.
#[derive(Debug)]
pub enum Output {
    Notify(Notice),
    /// Pull the room's state from the first of `targets` that answers. Report the
    /// result as `DriverCmd::PullDone`.
    Pull { targets: Vec<String> },
    /// Send on the room's topic, then report it with `SessionCore::on_sent`.
    Send(Outgoing),
    /// The host moved the room to a new topic. The caller joins that topic, announces
    /// `policy` on the old one, moves to the new one, and then reports with
    /// `SessionCore::on_sent` and `SessionCore::on_switched`.
    MoveHost(SignedPolicy),
    /// A guest follows the room to `topic`. The caller joins that topic, bootstrapped
    /// with the host, moves to it, and reports with `SessionCore::on_switched`.
    Follow([u8; 32]),
}

/// Work from outside the driver's loop: an announcement that failed, a local change,
/// and the result of a pull.
#[derive(Debug)]
pub enum DriverCmd {
    /// A local change could be sent neither as a delta nor as `Changed`. The
    /// `Changed` notice is resent every `RESEND_MS` until it goes out.
    AnnouncePending,
    /// A local change of this peer. `sent` says whether it went out on the topic. A
    /// change that was not sent was held for a move, and is announced once the move
    /// has ended.
    LocalEdit { sent: bool },
    /// A pull ended: the peer that answered and its reply, or the error when no
    /// peer did.
    PullDone(Result<(String, Pulled), CollabError>),
}

/// A send that is retried until it goes out. It is queued when `due` comes. Until
/// its result is reported it waits, so it is never queued twice.
#[derive(Debug, Clone)]
struct Retry<T> {
    value: T,
    due: Option<u64>,
}

impl<T: Clone> Retry<T> {
    fn due_at(value: T, at: u64) -> Self {
        Self {
            value,
            due: Some(at),
        }
    }

    /// A send that is already out: it waits for its result and is never queued by itself.
    fn in_flight(value: T) -> Self {
        Self { value, due: None }
    }

    /// The value, if it is due by `now`. Taking it makes the retry wait for its result.
    fn take_due(&mut self, now: u64) -> Option<T> {
        match self.due {
            Some(at) if at <= now => {
                self.due = None;
                Some(self.value.clone())
            }
            _ => None,
        }
    }

    /// The send failed: it is due again at `at`.
    fn retry_at(&mut self, at: u64) {
        self.due = Some(at);
    }
}

/// Decides when the window is told of the note: at most once per `UPDATE_INTERVAL_MS`.
#[derive(Debug, Default)]
struct UpdateGate {
    last: Option<u64>,
}

impl UpdateGate {
    fn due(&self, now: u64) -> bool {
        self.last
            .is_none_or(|at| now.saturating_sub(at) >= UPDATE_INTERVAL_MS)
    }

    fn sent(&mut self, now: u64) {
        self.last = Some(now);
    }
}

fn reason_of(trigger: &Trigger) -> PullReason {
    match trigger {
        Trigger::Lagged => PullReason::Lagged,
        Trigger::Gap(_) => PullReason::MissingUpdates,
        Trigger::Changed(_) => PullReason::Changed,
        Trigger::Behind => PullReason::Behind,
        Trigger::Moved => PullReason::Moved,
        Trigger::Periodic => PullReason::Periodic,
    }
}

/// A seed for the periodic pull of one peer (FNV-1a over its id).
fn peer_seed(me: &str) -> u64 {
    me.bytes().fold(0xcbf2_9ce4_8422_2325u64, |h, b| {
        (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
    })
}

/// The driver's state for one room. Every method takes the time in ms, so the
/// tests run it on a fake clock.
pub struct SessionCore {
    room: Arc<RoomShared>,
    me: String,
    host: String,
    scheduler: PullScheduler<String>,
    /// Peers heard from, most recent first.
    recent: Vec<String>,
    /// Per peer: the number of the last presence accepted, and when it was. Only
    /// peers heard within `PRESENCE_TTL_MS` are kept, so this stays as small as the room.
    presence_seen: HashMap<String, (u64, u64)>,
    gate: UpdateGate,
    /// Set while a change is in the document and the window has no note for it:
    /// the peer it came from.
    dirty: Option<String>,
    /// The host's latest policy, until it has gone out.
    policy: Option<Retry<SignedPolicy>>,
    /// A `Changed` notice this peer owes, until it has gone out.
    announce: Option<Retry<()>>,
    /// The host's policy as last reported, so its own changes can be shown to it.
    known: PolicySnapshot,
    /// When a guest's next periodic pull is due.
    periodic_at: Option<u64>,
    seed: u64,
    /// When the host last warned of a sync failure.
    warned_at: Option<u64>,
    /// The room is moving to a new topic: from the kick's policy until the new topic
    /// is joined. A local change made meanwhile is held.
    moving: bool,
    /// The host named the new topic and this guest is joining it (`Output::Follow`).
    following: bool,
    /// A local change was held during the move, and is announced once it has ended.
    held: bool,
    /// When this peer last sent a local change, for the announcement after a move.
    edited_at: Option<u64>,
    out: VecDeque<Output>,
    ended: bool,
}

impl SessionCore {
    /// The driver for `room`, whose local peer is `me`, starting at `now`.
    pub fn new(room: Arc<RoomShared>, me: String, now: u64) -> Self {
        let seed = peer_seed(&me);
        let periodic_at = (!room.is_host()).then(|| now + periodic_delay_ms(seed));
        Self {
            host: room.host_id().to_string(),
            known: room.snapshot(),
            room,
            me,
            scheduler: PullScheduler::new(),
            recent: Vec::new(),
            presence_seen: HashMap::new(),
            gate: UpdateGate::default(),
            dirty: None,
            policy: None,
            announce: None,
            periodic_at,
            seed,
            warned_at: None,
            moving: false,
            following: false,
            held: false,
            edited_at: None,
            out: VecDeque::new(),
            ended: false,
        }
    }

    /// Whether the session has ended: this peer was removed, could not catch up,
    /// or lost gossip. The caller stops after it has taken the outputs.
    pub fn ended(&self) -> bool {
        self.ended
    }

    /// Whether the room is moving to a new topic. The caller holds local changes
    /// while it is (`driver::send_local`).
    pub fn moving(&self) -> bool {
        self.moving
    }

    /// The next output, if any.
    pub fn poll(&mut self) -> Option<Output> {
        self.out.pop_front()
    }

    /// Handles one gossip message, as `delivered_from` passed it on.
    pub fn on_message(&mut self, content: &[u8], delivered_from: &str, now: u64) {
        let Ok(message) = serde_json::from_slice::<CollabMessage>(content) else {
            return;
        };
        match message {
            CollabMessage::Delta {
                sender,
                policy_seq,
                update_b64,
                author_sig,
            } => {
                if sender != self.me && delivered_from != self.me {
                    self.on_delta(&sender, policy_seq, &update_b64, &author_sig, now);
                }
            }
            CollabMessage::Changed {
                sender,
                policy_seq,
                sig,
            } => self.on_changed(&sender, policy_seq, &sig, now),
            CollabMessage::Presence { presence, sig } => self.on_presence(presence, &sig, now),
            CollabMessage::Leave { peer_id, sig } => self.on_leave(&peer_id, &sig),
            CollabMessage::Policy { policy } => self.on_policy(&policy, now),
        }
    }

    /// Gossip dropped events: the state they carried is pulled again.
    pub fn on_lagged(&mut self, now: u64) {
        self.request(Trigger::Lagged, now);
    }

    /// The gossip stream ended. The session is dead.
    pub fn on_gossip_ended(&mut self) {
        self.out.push_back(Output::Notify(Notice::Disconnected));
        self.ended = true;
    }

    /// A room event: on the host, a policy change to send and show. A kick also
    /// moves the room, so the policy is announced on the old topic by the move.
    pub fn on_room_event(&mut self, event: RoomEvent, now: u64) {
        match event {
            RoomEvent::PolicyChanged(signed) => {
                let snapshot = self.room.snapshot();
                let changes = PolicySnapshot::changes(&self.known, &snapshot);
                self.known = snapshot;
                self.report(&changes);
                if is_move(&changes) {
                    self.moving = true;
                    self.policy = Some(Retry::in_flight(signed.clone()));
                    self.out.push_back(Output::MoveHost(signed));
                } else {
                    self.policy = Some(Retry::due_at(signed, now));
                    self.flush_sends(now);
                }
            }
        }
    }

    /// Work from outside the loop: an announcement that failed, a local change, or a
    /// pull's result.
    pub fn on_command(&mut self, cmd: DriverCmd, now: u64) {
        match cmd {
            DriverCmd::AnnouncePending => {
                // The caller tried the notice once already, so the first retry waits.
                self.announce = Some(Retry::due_at((), now + RESEND_MS));
            }
            DriverCmd::LocalEdit { sent } => self.on_local_edit(sent, now),
            DriverCmd::PullDone(result) => self.pull_done(result, now),
        }
    }

    /// A send from `Output::Send` (or the announcement of a move) went out (`ok`) or did not.
    pub fn on_sent(&mut self, what: &Outgoing, ok: bool, now: u64) {
        match what {
            Outgoing::Policy(signed) => {
                // A policy replaced while its send was out is not this send's to finish.
                if self.policy.as_ref().is_some_and(|r| r.value == *signed) {
                    if ok {
                        self.policy = None;
                    } else if let Some(retry) = self.policy.as_mut() {
                        retry.retry_at(now + RESEND_MS);
                    }
                }
            }
            Outgoing::Changed => {
                if ok {
                    self.announce = None;
                } else if let Some(retry) = self.announce.as_mut() {
                    retry.retry_at(now + RESEND_MS);
                }
            }
        }
    }

    /// The move's I/O is done: the new topic is joined (`ok`) or could not be.
    /// Ends the move, shows the host its new ticket, and announces a change held
    /// during the move, or one sent in the last `RECENT_EDIT_MS`.
    pub fn on_switched(&mut self, ok: bool, now: u64) {
        self.moving = false;
        self.following = false;
        if self.room.is_host() {
            // The invite was replaced with the kick, whether or not the topic moved.
            if let Some(ticket) = self.room.ticket() {
                self.out.push_back(Output::Notify(Notice::TicketChanged(ticket)));
            }
        } else if !ok {
            // A guest that cannot join the room's topic cannot follow the room.
            self.give_up(now);
            return;
        }
        let recent = self
            .edited_at
            .is_some_and(|at| now.saturating_sub(at) <= RECENT_EDIT_MS);
        if std::mem::take(&mut self.held) || recent {
            self.announce = Some(Retry::due_at((), now));
            self.flush_sends(now);
        }
    }

    /// Runs the timers: sends that are due, the pull schedule, the guest's
    /// periodic pull, and the note for the window.
    pub fn tick(&mut self, now: u64) {
        self.flush_sends(now);
        if let Some(targets) = self.scheduler.due(now) {
            self.out.push_back(Output::Pull { targets });
        }
        if self.periodic_at.is_some_and(|at| now >= at) {
            self.seed = self.seed.wrapping_add(1);
            self.periodic_at = Some(now + periodic_delay_ms(self.seed));
            self.request(Trigger::Periodic, now);
        }
        self.flush_update(now);
    }

    fn on_delta(&mut self, sender: &str, policy_seq: u64, update_b64: &str, author_sig: &str, now: u64) {
        let Ok(update) = BASE64.decode(update_b64) else {
            return;
        };
        let Some(author) = canonical_peer_id(sender) else {
            return;
        };
        match self
            .room
            .check_delta(&author, policy_seq, &update, author_sig)
        {
            Ok(()) => {}
            // A refused edit is dropped silently: a removed peer may keep sending.
            Err(DeltaRefusal::BadSignature | DeltaRefusal::Denied) => return,
            // The author saw a newer policy. The host has it, and the pull brings it
            // and the author's change, so this delta is not kept.
            Err(DeltaRefusal::Behind) => {
                self.request(Trigger::Behind, now);
                return;
            }
        }
        match self.room.doc().apply_update(&update) {
            Ok(missing) => {
                self.touch(&author);
                self.dirty = Some(author.clone());
                if missing {
                    self.request(Trigger::Gap(author), now);
                }
            }
            // The update cannot be read here. The author may hold the state it needs.
            Err(e) => {
                eprintln!("Collaboration: a remote update could not be applied: {e}");
                self.request(Trigger::Gap(author), now);
            }
        }
    }

    fn on_changed(&mut self, sender: &str, policy_seq: u64, sig: &str, now: u64) {
        let Some(author) = canonical_peer_id(sender) else {
            return;
        };
        if author == self.me {
            return;
        }
        let signature_ok = verify_changed(&self.room.room_id(), &author, policy_seq, sig);
        let may_write = self.room.may_write(&author);
        let trigger = changed_trigger(
            signature_ok,
            author,
            may_write,
            policy_seq,
            self.room.policy_seq(),
        );
        if let Some(trigger) = trigger {
            self.request(trigger, now);
        }
    }

    fn on_presence(&mut self, presence: PeerPresence, sig: &str, now: u64) {
        // The signature is made by the peer the presence names, so it is checked first.
        // It covers `seq`, so a number cannot be changed after signing.
        if !verify_presence(&self.room.room_id(), &presence, sig) {
            return;
        }
        let Some(peer) = canonical_peer_id(&presence.peer_id) else {
            return;
        };
        if peer == self.me || !self.room.may_read(&peer) {
            return;
        }
        // A repeat still shows the peer is alive, so it counts as heard; only the
        // window is told nothing new.
        self.touch(&peer);
        self.presence_seen
            .retain(|_, (_, accepted_at)| now.saturating_sub(*accepted_at) < PRESENCE_TTL_MS);
        if !presence_is_new(self.presence_seen.get(&peer).copied(), presence.seq, now) {
            return;
        }
        self.presence_seen.insert(peer.clone(), (presence.seq, now));
        self.out.push_back(Output::Notify(Notice::Presence(PeerPresence {
            peer_id: peer,
            ..presence
        })));
    }

    fn on_leave(&mut self, peer_id: &str, sig: &str) {
        if !verify_leave(&self.room.room_id(), peer_id, sig) {
            return;
        }
        let Some(peer) = canonical_peer_id(peer_id) else {
            return;
        };
        if peer == self.me {
            return;
        }
        self.presence_seen.remove(&peer);
        self.recent.retain(|p| *p != peer);
        self.out.push_back(Output::Notify(Notice::PeerLeft(peer)));
    }

    /// A policy the host signed came over gossip. A guest that is still admitted
    /// after a kick moves to the room's new topic (`Trigger::Moved`), and one that
    /// was removed ends (`report`) and never follows.
    fn on_policy(&mut self, policy: &SignedPolicy, now: u64) {
        let Some(changes) = self.room.accept_policy(policy) else {
            return;
        };
        self.report(&changes);
        if self.follows_move(&changes) {
            self.moving = true;
            self.request(Trigger::Moved, now);
        }
    }

    /// Whether this peer follows the move in `changes`: the room moved to a new
    /// topic, this peer is still admitted, and its session has not ended. A removed
    /// peer has ended (`report`) and never follows, and the host does not move itself.
    fn follows_move(&self, changes: &[PolicyChange]) -> bool {
        is_move(changes) && !self.ended && !self.room.is_host() && self.room.may_read(&self.me)
    }

    fn pull_done(&mut self, result: Result<(String, Pulled), CollabError>, now: u64) {
        let (ok, moved) = match result {
            Ok((from, pulled)) => self.apply_pull(from, pulled),
            Err(e) => {
                eprintln!("Collaboration: the room could not be pulled: {e}");
                (false, false)
            }
        };
        if self.scheduler.on_done(ok, now) == Next::GiveUp {
            self.give_up(now);
            return;
        }
        // A move is settled by the host's reply, so the host is asked for it. A reply
        // from a writer does not settle it. A move that came in a reply that was
        // refused is asked for all the same: the policy it carried is host-signed.
        if (moved || (ok && self.moving)) && !self.following && !self.room.is_host() {
            self.request(Trigger::Moved, now);
        }
    }

    /// Takes a pulled state into this copy. Returns whether it was taken, and whether
    /// its policy moves the room for this peer (`follows_move`). The reply's policy is
    /// taken first, since the host signed it, so a move in it counts even when the
    /// rest of the reply is refused. The state counts only from the host, or from a
    /// peer that may write under the policy now held, so a viewer's or a removed
    /// peer's state is never applied. Only the host's reply moves the topic.
    fn apply_pull(&mut self, from: String, pulled: Pulled) -> (bool, bool) {
        let mut moved = false;
        if let Some(changes) = self.room.accept_policy(&pulled.policy) {
            self.report(&changes);
            moved = self.follows_move(&changes);
            if moved {
                self.moving = true;
            }
        }
        if self.ended {
            return (false, false);
        }
        if from != self.host && !self.room.may_write(&from) {
            eprintln!("Collaboration: a pull from a peer that may not write was ignored.");
            return (false, moved);
        }
        if let Err(e) = self.room.doc().apply_update(&pulled.update) {
            eprintln!("Collaboration: a pulled room state could not be applied: {e}");
            return (false, moved);
        }
        self.dirty = Some(from);
        if pulled.from_host {
            self.follow(pulled.topic);
        }
        (true, moved)
    }

    /// The host's reply names `topic`. A different one moves this copy to it: the
    /// caller joins it and then calls `on_switched`. The host's topic is set with
    /// its policy, so a reply that names the held topic means no move is under way.
    fn follow(&mut self, topic: [u8; 32]) {
        if self.room.is_host() {
            return;
        }
        if topic == self.room.topic() {
            self.moving = false;
            return;
        }
        self.moving = true;
        self.following = true;
        self.out.push_back(Output::Follow(topic));
    }

    fn request(&mut self, trigger: Trigger, now: u64) {
        let room = &self.room;
        let targets = pull_plan(&trigger, &self.me, &self.host, &self.recent, |peer| {
            room.may_write(peer)
        });
        if targets.is_empty() {
            return;
        }
        if let Some(targets) = self.scheduler.request(targets, reason_of(&trigger), now) {
            self.out.push_back(Output::Pull { targets });
        }
    }

    /// The pull schedule gave up. A guest leaves, the last resort; the host warns,
    /// at most once a minute, and stays.
    fn give_up(&mut self, now: u64) {
        if self.room.is_host() {
            let warn = self
                .warned_at
                .is_none_or(|at| now.saturating_sub(at) >= WARNING_INTERVAL_MS);
            if warn {
                self.warned_at = Some(now);
                self.out.push_back(Output::Notify(Notice::SyncWarning));
            }
        } else {
            self.out.push_back(Output::Notify(Notice::ResyncNeeded));
            self.ended = true;
        }
    }

    /// Shows the window what `changes` mean. A removal of this peer ends the session.
    fn report(&mut self, changes: &[PolicyChange]) {
        for event in policy_events(changes, &self.me) {
            let notice = match event {
                PolicyEvent::PeerLeft(peer) => {
                    self.recent.retain(|p| *p != peer);
                    Notice::PeerLeft(peer)
                }
                PolicyEvent::RoleChanged { peer_id, role } => Notice::RoleChanged { peer_id, role },
                PolicyEvent::Kicked => {
                    self.ended = true;
                    Notice::Kicked
                }
            };
            self.out.push_back(Output::Notify(notice));
        }
    }

    /// A local change of this peer. One that was sent only matters for the
    /// announcement after a move. One that was held is announced after the move, or
    /// now when no move is under way.
    fn on_local_edit(&mut self, sent: bool, now: u64) {
        if sent {
            self.edited_at = Some(now);
        } else if self.moving {
            self.held = true;
        } else {
            self.announce = Some(Retry::due_at((), now));
            self.flush_sends(now);
        }
    }

    fn flush_sends(&mut self, now: u64) {
        if let Some(signed) = self.policy.as_mut().and_then(|r| r.take_due(now)) {
            self.out.push_back(Output::Send(Outgoing::Policy(signed)));
        }
        if self
            .announce
            .as_mut()
            .and_then(|r| r.take_due(now))
            .is_some()
        {
            self.out.push_back(Output::Send(Outgoing::Changed));
        }
    }

    /// Rebuilds the note for the window if a change is waiting and the last
    /// rebuild is `UPDATE_INTERVAL_MS` ago.
    fn flush_update(&mut self, now: u64) {
        if self.dirty.is_none() || !self.gate.due(now) {
            return;
        }
        let sender = self.dirty.take().unwrap_or_default();
        match self.room.doc().to_note(&State::default()) {
            Ok(note) => {
                self.gate.sent(now);
                self.out.push_back(Output::Notify(Notice::Update {
                    sender,
                    note: Box::new(note),
                }));
            }
            // The note cannot be read, so this copy cannot follow the room.
            Err(e) => {
                eprintln!("Collaboration: the room's note could not be read: {e}");
                self.give_up(now);
            }
        }
    }

    /// Moves `peer` to the front of the recently heard peers.
    fn touch(&mut self, peer: &str) {
        self.recent.retain(|p| p != peer);
        self.recent.insert(0, peer.to_string());
        self.recent.truncate(RECENT_PEERS);
    }
}

/// What a session's window and its driver share: the sender on the room's current
/// topic, and whether the room is moving to a new one. The driver replaces the
/// sender when the room moves, and the window's sends read both here.
pub struct Link {
    sender: RwLock<GossipTransport>,
    moving: AtomicBool,
}

impl Link {
    pub fn new(sender: GossipTransport) -> Self {
        Self {
            sender: RwLock::new(sender),
            moving: AtomicBool::new(false),
        }
    }

    /// The sender on the topic the room is on. A send takes it when it goes out.
    pub fn sender(&self) -> GossipTransport {
        self.sender
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// Whether the room is moving to a new topic. A local change made now is held.
    pub fn moving(&self) -> bool {
        self.moving.load(Ordering::SeqCst)
    }

    fn set_sender(&self, sender: GossipTransport) {
        *self.sender.write().unwrap_or_else(|e| e.into_inner()) = sender;
    }

    fn set_moving(&self, moving: bool) {
        self.moving.store(moving, Ordering::SeqCst);
    }
}

/// The topic a move left. It is still read until `until`, so what was sent on it
/// before the move reaches this peer.
struct Draining {
    receiver: GossipReceiver,
    until: tokio::time::Instant,
}

/// Makes `topic` the one this node reads and sends on. The topic it replaces is
/// read on as `Draining` for `DRAIN_MS`.
fn swap_topic(
    link: &Link,
    receiver: &mut GossipReceiver,
    draining: &mut Option<Draining>,
    topic: GossipTopic,
) {
    let (sender, new_receiver) = topic.split();
    link.set_sender(GossipTransport::new(
        sender,
        tokio::runtime::Handle::current(),
    ));
    let old = std::mem::replace(receiver, new_receiver);
    *draining = Some(Draining {
        receiver: old,
        until: tokio::time::Instant::now() + Duration::from_millis(DRAIN_MS),
    });
}

/// Everything a session's driver takes from its node and room.
pub struct SessionIo {
    pub node: Arc<IrohCollabNode>,
    pub room: Arc<RoomShared>,
    /// The window's link to the room: its sender and whether a move is under way.
    pub link: Arc<Link>,
    /// Reads the room's gossip topic.
    pub receiver: GossipReceiver,
    /// The room's policy events (the host's changes).
    pub events: mpsc::UnboundedReceiver<RoomEvent>,
    /// Work for the driver: `DriverCmd`s from the window side.
    pub commands: mpsc::UnboundedReceiver<DriverCmd>,
    /// The other end of `commands`. Pulls report back through it.
    pub command_tx: mpsc::UnboundedSender<DriverCmd>,
}

/// Runs a session's driver until the session ends: this peer was removed, could
/// not catch up, or lost gossip. `notify` gets each notice, in order, on this task.
pub async fn run(io: SessionIo, mut notify: impl FnMut(Notice)) {
    let SessionIo {
        node,
        room,
        link,
        mut receiver,
        mut events,
        mut commands,
        command_tx,
    } = io;
    let start = tokio::time::Instant::now();
    let clock = move || u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX);
    let mut core = SessionCore::new(Arc::clone(&room), node.endpoint_id(), clock());
    let mut draining: Option<Draining> = None;
    let mut ticker = tokio::time::interval(TICK);
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        tokio::select! {
            event = receiver.next() => match event {
                Some(Ok(GossipEvent::Received(message))) => {
                    core.on_message(&message.content, &message.delivered_from.to_string(), clock());
                }
                Some(Ok(GossipEvent::Lagged)) => core.on_lagged(clock()),
                // Neighbours coming and going need no action of their own.
                Some(Ok(_)) => {}
                Some(Err(e)) => {
                    eprintln!("Collaboration: the gossip stream failed: {e}");
                    core.on_gossip_ended();
                }
                None => core.on_gossip_ended(),
            },
            // The topic a move left is read until it expires, so messages sent on it arrive.
            event = async {
                match draining.as_mut() {
                    Some(old) => old.receiver.next().await,
                    None => std::future::pending().await,
                }
            } => match event {
                Some(Ok(GossipEvent::Received(message))) => {
                    core.on_message(&message.content, &message.delivered_from.to_string(), clock());
                }
                Some(Ok(GossipEvent::Lagged)) => core.on_lagged(clock()),
                Some(Ok(_)) => {}
                Some(Err(_)) | None => draining = None,
            },
            Some(event) = events.recv() => core.on_room_event(event, clock()),
            Some(cmd) = commands.recv() => core.on_command(cmd, clock()),
            _ = ticker.tick() => core.tick(clock()),
        }
        if draining
            .as_ref()
            .is_some_and(|old| old.until <= tokio::time::Instant::now())
        {
            draining = None;
        }
        link.set_moving(core.moving());
        while let Some(output) = core.poll() {
            match output {
                Output::Notify(notice) => notify(notice),
                Output::Pull { targets } => spawn_pull(&node, &room, targets, &command_tx),
                Output::Send(what) => {
                    let sent = match &what {
                        Outgoing::Policy(policy) => {
                            link.sender()
                                .broadcast_async(&CollabMessage::Policy {
                                    policy: policy.clone(),
                                })
                                .await
                        }
                        Outgoing::Changed => broadcast_changed(&node, &room, &link.sender()).await,
                    };
                    if let Err(e) = &sent {
                        eprintln!("Collaboration: a room message could not be sent: {e}");
                    }
                    core.on_sent(&what, sent.is_ok(), clock());
                }
                Output::MoveHost(policy) => {
                    // The kick already set the new topic (`RoomShared::change_policy`).
                    // This node joins it before the policy goes out on the old one, so
                    // a peer that moves finds the host there.
                    let joined = node.subscribe_topic(&room, &[]).await;
                    let sent = link
                        .sender()
                        .broadcast_async(&CollabMessage::Policy {
                            policy: policy.clone(),
                        })
                        .await;
                    if let Err(e) = &sent {
                        eprintln!("Collaboration: the policy could not be sent on the old topic: {e}");
                    }
                    core.on_sent(&Outgoing::Policy(policy), sent.is_ok(), clock());
                    let ok = match joined {
                        Ok(topic) => {
                            swap_topic(&link, &mut receiver, &mut draining, topic);
                            true
                        }
                        Err(e) => {
                            eprintln!("Collaboration: the room could not join its new topic: {e}");
                            false
                        }
                    };
                    core.on_switched(ok, clock());
                }
                Output::Follow(topic) => {
                    let joined = match EndpointId::from_str(room.host_id()) {
                        Ok(host) => node.subscribe_to(topic, &[host]).await,
                        Err(_) => Err(CollabError::Transport("The host's id is not valid.".into())),
                    };
                    let ok = match joined {
                        Ok(mut handle) => {
                            // Gossip accepts a send on a topic with no neighbour and drops
                            // it, so the switch waits until the host is a neighbour here.
                            // Local changes are held until then (`link.moving`).
                            match tokio::time::timeout(SWITCH_TIMEOUT, handle.joined()).await {
                                Ok(Ok(())) => {
                                    room.set_topic(topic);
                                    swap_topic(&link, &mut receiver, &mut draining, handle);
                                    true
                                }
                                Ok(Err(e)) => {
                                    eprintln!("Collaboration: the room's new topic has no peer: {e}");
                                    false
                                }
                                Err(_) => {
                                    eprintln!("Collaboration: the room's new topic has no peer in time.");
                                    false
                                }
                            }
                        }
                        Err(e) => {
                            eprintln!("Collaboration: the room could not follow its move: {e}");
                            false
                        }
                    };
                    core.on_switched(ok, clock());
                }
            }
            link.set_moving(core.moving());
        }
        if core.ended() {
            break;
        }
    }
}

/// Pulls the room's state from the first target that answers, in a task of its
/// own, and reports the result as `DriverCmd::PullDone`.
fn spawn_pull(
    node: &Arc<IrohCollabNode>,
    room: &Arc<RoomShared>,
    targets: Vec<String>,
    report: &mpsc::UnboundedSender<DriverCmd>,
) {
    let (node, room, report) = (Arc::clone(node), Arc::clone(room), report.clone());
    tokio::spawn(async move {
        let mut result = Err(CollabError::Transport(
            "No peer was asked for the room.".into(),
        ));
        for target in targets {
            let Ok(peer) = EndpointId::from_str(&target) else {
                continue;
            };
            match node.pull(&room, peer).await {
                Ok(pulled) => {
                    result = Ok((target, pulled));
                    break;
                }
                Err(e) => result = Err(e),
            }
        }
        // The session may have ended meanwhile. Then nobody needs the answer.
        let _ = report.send(DriverCmd::PullDone(result));
    });
}

/// Broadcasts a `Changed` notice: this peer has a change the others may lack, and
/// they pull it from here.
pub async fn broadcast_changed(
    node: &IrohCollabNode,
    room: &RoomShared,
    sender: &GossipTransport,
) -> Result<(), CollabError> {
    let (policy_seq, sig) = node.sign_changed(room);
    let msg = CollabMessage::Changed {
        sender: node.endpoint_id(),
        policy_seq,
        sig,
    };
    sender.broadcast_async(&msg).await
}

/// Sends one local change of this peer. It goes as a delta, unless the delta is
/// too big for gossip or gossip refuses it. Then it goes as a `Changed` notice, so
/// the others pull the change from here. Only when the notice fails too is it
/// retried (`DriverCmd::AnnouncePending`). The change is in this copy either way.
pub async fn send_update(
    node: &IrohCollabNode,
    room: &RoomShared,
    sender: &GossipTransport,
    commands: &mpsc::UnboundedSender<DriverCmd>,
    update: &[u8],
) {
    let (policy_seq, author_sig) = node.sign_delta(room, update);
    let delta = CollabMessage::Delta {
        sender: node.endpoint_id(),
        policy_seq,
        update_b64: BASE64.encode(update),
        author_sig,
    };
    if let Ok(bytes) = serde_json::to_vec(&delta)
        && bytes.len() <= sender.max_content_size()
        && sender.broadcast_bytes(bytes).await.is_ok()
    {
        return;
    }
    if broadcast_changed(node, room, sender).await.is_err() {
        eprintln!("Collaboration: a change could not be announced; it will be announced again.");
        let _ = commands.send(DriverCmd::AnnouncePending);
    }
}

/// Sends one local change of this peer, or holds it while the room moves to a new
/// topic. A held change is only in this copy: the driver announces it once the move
/// has ended. A send takes its sender from `link`, so it goes to the topic the room
/// is on.
pub async fn send_local(
    node: &IrohCollabNode,
    room: &RoomShared,
    link: &Link,
    commands: &mpsc::UnboundedSender<DriverCmd>,
    update: &[u8],
) {
    if link.moving() {
        let _ = commands.send(DriverCmd::LocalEdit { sent: false });
        return;
    }
    send_update(node, room, &link.sender(), commands, update).await;
    let _ = commands.send(DriverCmd::LocalEdit { sent: true });
}

#[cfg(test)]
mod tests {
    use std::{collections::HashSet, time::Duration};

    use common::structs::data::{Block, TextBlock};

    use super::*;
    use crate::{
        doc::CollabDoc,
        protocol::{CollabChange, LayerDiff},
        room::{JoinedRoom, OpenedRoom},
    };

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn a_lagged_guest_asks_the_host_and_a_lagged_host_asks_the_writers_it_heard_last() {
        let heard = names(&["a", "b", "c", "d"]);
        assert_eq!(
            pull_plan(&Trigger::Lagged, "guest", "host", &heard, |_| true),
            names(&["host"])
        );
        assert_eq!(
            pull_plan(&Trigger::Lagged, "host", "host", &heard, |_| true),
            names(&["a", "b", "c"]),
            "three peers at most"
        );
        assert!(pull_plan(&Trigger::Lagged, "host", "host", &[], |_| true).is_empty());
    }

    #[test]
    fn a_viewer_is_never_a_pull_target_and_a_lagged_host_skips_it() {
        let writers = |peer: &str| peer != "viewer";
        assert_eq!(
            pull_plan(&Trigger::Changed("viewer".into()), "guest", "host", &[], writers),
            names(&["host"]),
            "a viewer's change is not pulled from it"
        );
        assert_eq!(
            pull_plan(&Trigger::Gap("viewer".into()), "guest", "host", &[], writers),
            names(&["host"])
        );
        let heard = names(&["viewer", "a", "b", "c", "d"]);
        assert_eq!(
            pull_plan(&Trigger::Lagged, "host", "host", &heard, writers),
            names(&["a", "b", "c"]),
            "the three writers heard last, not the viewer"
        );
        assert_eq!(
            pull_plan(&Trigger::Changed("host".into()), "guest", "host", &[], |_| false),
            names(&["host"]),
            "the host is always asked"
        );
    }

    #[test]
    fn a_behind_delta_a_move_and_the_guest_timer_pull_from_the_host_only() {
        assert_eq!(
            pull_plan(&Trigger::Behind, "guest", "host", &[], |_| true),
            names(&["host"])
        );
        assert_eq!(
            pull_plan(&Trigger::Moved, "guest", "host", &[], |_| true),
            names(&["host"])
        );
        assert_eq!(
            pull_plan(&Trigger::Periodic, "guest", "host", &[], |_| true),
            names(&["host"])
        );
        assert!(pull_plan(&Trigger::Periodic, "host", "host", &[], |_| true).is_empty(), "the host has no timer");
        assert!(pull_plan(&Trigger::Behind, "host", "host", &[], |_| true).is_empty());
    }

    #[test]
    fn a_gap_or_a_change_asks_its_author_first_and_the_host_after() {
        let all = |_: &str| true;
        assert_eq!(
            pull_plan(&Trigger::Gap("ann".into()), "guest", "host", &[], all),
            names(&["ann", "host"])
        );
        assert_eq!(
            pull_plan(&Trigger::Changed("ann".into()), "guest", "host", &[], all),
            names(&["ann", "host"])
        );
        // The host does not pull from itself, and an author that is the host is asked once.
        assert_eq!(
            pull_plan(&Trigger::Gap("ann".into()), "host", "host", &[], all),
            names(&["ann"])
        );
        assert_eq!(
            pull_plan(&Trigger::Changed("host".into()), "guest", "host", &[], all),
            names(&["host"])
        );
        assert_eq!(
            pull_plan(&Trigger::Gap("guest".into()), "guest", "host", &[], all),
            names(&["host"]),
            "never this peer"
        );
    }

    #[test]
    fn a_changed_notice_counts_when_it_is_signed_and_its_author_writes_or_is_ahead() {
        let decide = |ok, writes, author_seq, my_seq| {
            changed_trigger(ok, "ann".into(), writes, author_seq, my_seq)
        };
        assert_eq!(decide(true, true, 3, 3), Some(Trigger::Changed("ann".into())));
        assert_eq!(decide(false, true, 3, 3), None, "a bad signature");
        assert_eq!(decide(true, false, 3, 3), None, "a viewer's change is not a change");
        assert_eq!(
            decide(true, false, 5, 3),
            Some(Trigger::Behind),
            "ahead of this policy: the policy is pulled first"
        );
        assert_eq!(decide(false, false, 5, 3), None);
    }

    #[test]
    fn the_guest_timer_is_a_minute_give_or_take_ten_seconds_and_varies() {
        let delays: Vec<u64> = (0..1_000u64).map(periodic_delay_ms).collect();
        assert!(delays.iter().all(|d| (50_000..=70_000).contains(d)));
        let distinct: HashSet<u64> = delays.iter().copied().collect();
        assert!(distinct.len() > 100, "the jitter spreads the guests out");
    }

    #[test]
    fn a_retry_waits_for_its_result_and_comes_back_only_after_a_failure() {
        let mut retry = Retry::due_at(7u8, 100);
        assert_eq!(retry.take_due(99), None, "not due yet");
        assert_eq!(retry.take_due(100), Some(7));
        assert_eq!(retry.take_due(10_000), None, "queued: it is not sent twice");
        retry.retry_at(5_100);
        assert_eq!(retry.take_due(5_099), None);
        assert_eq!(retry.take_due(5_100), Some(7));

        let mut sent = Retry::in_flight(7u8);
        assert_eq!(sent.take_due(u64::MAX), None, "a send already out is not queued");
    }

    #[test]
    fn the_window_hears_of_the_note_at_most_every_fifty_milliseconds() {
        let mut gate = UpdateGate::default();
        assert!(gate.due(0), "the first update is not held");
        gate.sent(0);
        assert!(!gate.due(49));
        assert!(gate.due(50));
    }

    #[test]
    fn a_removal_of_this_peer_ends_its_session() {
        let changes = [PolicyChange::Removed { peer_id: "me".into() }];
        assert_eq!(policy_events(&changes, "me"), vec![PolicyEvent::Kicked]);
    }

    #[test]
    fn a_room_removal_of_another_peer_is_a_departure() {
        let changes = [PolicyChange::Removed {
            peer_id: "bob".into(),
        }];
        assert_eq!(
            policy_events(&changes, "me"),
            vec![PolicyEvent::PeerLeft("bob".into())]
        );
    }

    #[test]
    fn role_changes_name_the_peer_or_the_room() {
        let changes = [
            PolicyChange::RoomRole(RoomRole::Viewer),
            PolicyChange::PeerRole {
                peer_id: "ann".into(),
                role: RoomRole::Viewer,
            },
            PolicyChange::PeerRole {
                peer_id: "me".into(),
                role: RoomRole::Editor,
            },
        ];
        assert_eq!(
            policy_events(&changes, "me"),
            vec![
                PolicyEvent::RoleChanged {
                    peer_id: None,
                    role: RoomRole::Viewer,
                },
                PolicyEvent::RoleChanged {
                    peer_id: Some("ann".into()),
                    role: RoomRole::Viewer,
                },
                PolicyEvent::RoleChanged {
                    peer_id: Some("me".into()),
                    role: RoomRole::Editor,
                },
            ]
        );
    }

    #[test]
    fn a_topic_move_is_no_window_event_because_the_driver_follows_it() {
        let changes = [PolicyChange::Moved { epoch: 2 }];
        assert!(policy_events(&changes, "me").is_empty());
        assert!(is_move(&changes));
        assert!(!is_move(&[PolicyChange::RoomRole(RoomRole::Viewer)]));
    }

    #[test]
    fn a_gap_and_a_lagged_request_share_one_pull_that_asks_the_host_next() {
        let mut sched: PullScheduler<String> = PullScheduler::new();
        let gap = pull_plan(&Trigger::Gap("ann".into()), "guest", "host", &[], |_| true);
        assert_eq!(
            sched.request(gap, PullReason::MissingUpdates, 0),
            Some(names(&["ann", "host"]))
        );
        // A lagged request while that pull runs waits, and the next pull covers it.
        let lagged = pull_plan(&Trigger::Lagged, "guest", "host", &[], |_| true);
        assert_eq!(sched.request(lagged, PullReason::Lagged, 10), None);
        assert_eq!(sched.on_done(true, 20), Next::Retry(2_000));
        assert_eq!(sched.due(2_000), Some(names(&["host"])));
    }

    const TIMEOUT: Duration = Duration::from_secs(20);

    async fn node() -> Arc<IrohCollabNode> {
        Arc::new(IrohCollabNode::start(None).await.unwrap())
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

    fn text_block(id: &str, text: &str) -> Block {
        Block::Text(TextBlock {
            id: id.into(),
            x: 10.0,
            y: 20.0,
            width: 100.0,
            text: text.into(),
            font_size: 16.0,
            color: "#000000".into(),
            rotation: None,
            font_family: None,
            align: None,
            runs: None,
            link: None,
        })
    }

    /// Appends a text block to the room's first drawing layer, as a local edit
    /// does, and returns the update it made. The page's first layer is the
    /// pattern, so the drawing layer is the second.
    fn append_text(room: &RoomShared, id: &str, text: &str) -> Vec<u8> {
        let note = room.doc().to_note(&State::default()).unwrap();
        let page = &note.content.pages[0];
        let layer = &page.layers[1];
        let mut order: Vec<String> = layer
            .blocks
            .iter()
            .map(|b| b.id().to_string())
            .collect();
        order.push(id.to_string());
        let change = CollabChange {
            page_id: page.id.clone(),
            layers: vec![LayerDiff {
                layer_id: layer.id.clone(),
                removed: vec![],
                added: vec![text_block(id, text)],
                order,
                reordered: false,
            }],
            pages: None,
        };
        room.doc().apply_local_change(&change).unwrap()
    }

    /// The ids of the text blocks on a note's drawing layer.
    fn text_ids(note: &NoteData) -> Vec<String> {
        note.content.pages[0].layers[1]
            .blocks
            .iter()
            .filter_map(|b| match b {
                Block::Text(t) => Some(t.id.clone()),
                _ => None,
            })
            .collect()
    }

    /// The length of the text of block `id` on a note, if the note has it.
    fn text_len(note: &NoteData, id: &str) -> Option<usize> {
        note.content.pages[0].layers[1]
            .blocks
            .iter()
            .find_map(|b| match b {
                Block::Text(t) if t.id == id => Some(t.text.len()),
                _ => None,
            })
    }

    /// A room's session as the app runs it: the node, the room, and the driver on
    /// its topic. `notices` holds what the driver told the window, in order.
    struct Session {
        node: Arc<IrohCollabNode>,
        room: Arc<RoomShared>,
        link: Arc<Link>,
        commands: mpsc::UnboundedSender<DriverCmd>,
        notices: mpsc::UnboundedReceiver<Notice>,
        task: tokio::task::JoinHandle<()>,
    }

    impl Session {
        /// Runs the driver on `topic`. Waits for a neighbour first, since gossip
        /// drops what it sends to a topic with none.
        async fn start(
            node: Arc<IrohCollabNode>,
            room: Arc<RoomShared>,
            events: mpsc::UnboundedReceiver<RoomEvent>,
            topic: GossipTopic,
        ) -> Self {
            let (sender, mut receiver) = topic.split();
            tokio::time::timeout(TIMEOUT, receiver.joined())
                .await
                .expect("a neighbour joins the topic")
                .unwrap();
            let link = Arc::new(Link::new(GossipTransport::new(
                sender,
                tokio::runtime::Handle::current(),
            )));
            let (command_tx, commands) = mpsc::unbounded_channel();
            let (notice_tx, notices) = mpsc::unbounded_channel();
            let io = SessionIo {
                node: Arc::clone(&node),
                room: Arc::clone(&room),
                link: Arc::clone(&link),
                receiver,
                events,
                commands,
                command_tx: command_tx.clone(),
            };
            let task = tokio::spawn(run(io, move |notice| {
                let _ = notice_tx.send(notice);
            }));
            Self {
                node,
                room,
                link,
                commands: command_tx,
                notices,
                task,
            }
        }

        /// Sends `update` on the room's topic as this session's window would.
        async fn send(&self, update: &[u8]) {
            send_update(
                &self.node,
                &self.room,
                &self.link.sender(),
                &self.commands,
                update,
            )
            .await;
        }

        /// The next notice `want` accepts. Fails the test if none comes in time.
        async fn notice(&mut self, want: impl Fn(&Notice) -> bool) -> Notice {
            tokio::time::timeout(TIMEOUT, async {
                loop {
                    let notice = self.notices.recv().await.expect("the driver is running");
                    if want(&notice) {
                        return notice;
                    }
                }
            })
            .await
            .expect("the notice came in time")
        }
    }

    /// Lets each session's driver start. A driver begins when the runtime first polls
    /// it, and a test that changes the room before then makes the change the driver's
    /// first view of the policy: a kick would not be seen as a move. The app starts
    /// its driver before any kick can arrive, so the tests wait for the same order.
    async fn settle() {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    /// A host and a guest, each with its session running. The host's topic is
    /// subscribed before the guest joins, as the app does it.
    async fn host_and_guest() -> (Session, Session) {
        let (host_node, guest_node) = (node().await, node().await);
        introduce(&[&host_node, &guest_node]);
        let opened = host_node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let host_topic = host_node.subscribe_topic(&opened.room, &[]).await.unwrap();
        let joined = guest_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let host = Session::start(host_node, opened.room, opened.events, host_topic).await;
        let guest = Session::start(guest_node, joined.room, joined.events, joined.topic).await;
        settle().await;
        (host, guest)
    }

    /// A host and two guests, each with its session running on the room's first topic.
    async fn host_and_two_guests() -> (Session, Session, Session, RoomTicket) {
        let (host_node, a_node, b_node) = (node().await, node().await, node().await);
        introduce(&[&host_node, &a_node, &b_node]);
        let opened = host_node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let host_topic = host_node.subscribe_topic(&opened.room, &[]).await.unwrap();
        let a = a_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let b = b_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let ticket = opened.ticket.clone();
        let host = Session::start(host_node, opened.room, opened.events, host_topic).await;
        let a = Session::start(a_node, a.room, a.events, a.topic).await;
        let b = Session::start(b_node, b.room, b.events, b.topic).await;
        settle().await;
        (host, a, b, ticket)
    }

    #[test]
    fn presence_numbers_rise_even_when_the_clock_stalls_or_steps_back() {
        let last = AtomicU64::new(0);
        assert_eq!(next_presence_seq(&last, 1_000), 1_000);
        // The same millisecond again, and a clock that stepped back: still one past.
        assert_eq!(next_presence_seq(&last, 1_000), 1_001);
        assert_eq!(next_presence_seq(&last, 400), 1_002);
        // A node that restarted seconds later numbers from its clock again.
        assert_eq!(next_presence_seq(&last, 6_000), 6_000);
    }

    #[test]
    fn a_presence_is_news_only_when_its_number_rises_or_the_peer_went_quiet() {
        assert!(presence_is_new(None, 0, 0));
        let accepted = Some((5, 1_000));
        assert!(!presence_is_new(accepted, 5, 1_500), "a repeat of the last number");
        assert!(!presence_is_new(accepted, 4, 1_500), "an older number, a replay");
        assert!(presence_is_new(accepted, 6, 1_500));
        // Silent for the whole TTL: its node may have restarted behind its last number.
        assert!(!presence_is_new(accepted, 4, 1_000 + PRESENCE_TTL_MS - 1));
        assert!(presence_is_new(accepted, 4, 1_000 + PRESENCE_TTL_MS));
    }

    #[tokio::test]
    async fn every_presence_a_guest_sends_reaches_the_host_because_each_is_numbered() {
        let (mut host, guest) = host_and_guest().await;
        let last_sent = AtomicU64::new(0);
        let sender = guest.link.sender();
        // Five heartbeats with nothing changed. Unnumbered, they are the same bytes, and
        // gossip sends those once.
        for _ in 0..5 {
            let update = PresenceUpdate {
                peer_id: guest.node.endpoint_id(),
                name: "Ada".into(),
                color: "#ff0000".into(),
                page_id: "p1".into(),
                cursor: None,
                laser: None,
            };
            let msg = presence_message(&guest.node, &guest.room, &last_sent, update).unwrap();
            sender.broadcast_async(&msg).await.unwrap();
        }
        let mut seqs = Vec::new();
        for _ in 0..5 {
            match host.notice(|n| matches!(n, Notice::Presence(_))).await {
                Notice::Presence(p) => seqs.push(p.seq),
                _ => unreachable!("notice() only returns presences"),
            }
        }
        assert!(
            seqs.windows(2).all(|w| w[0] < w[1]),
            "all five arrive, in the order sent: {seqs:?}"
        );
    }

    #[tokio::test]
    async fn a_dropped_delta_is_recovered_by_pulling_the_state_it_was_missing() {
        let (host, mut guest) = host_and_guest().await;
        // The first change is never sent, so it is lost on its way. The second one
        // depends on it, and the guest has to pull the first to apply the second.
        let _lost = append_text(&host.room, "a", "first");
        let second = append_text(&host.room, "b", "second");
        host.send(&second).await;
        guest
            .notice(|n| matches!(n, Notice::Update { note, .. } if text_ids(note) == names(&["a", "b"])))
            .await;
    }

    #[tokio::test]
    async fn a_change_too_big_for_gossip_reaches_the_peers_as_a_changed_notice_and_a_pull() {
        let (host_node, author_node, peer_node) = (node().await, node().await, node().await);
        introduce(&[&host_node, &author_node, &peer_node]);
        let opened = host_node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let host_topic = host_node.subscribe_topic(&opened.room, &[]).await.unwrap();
        let author_joined = author_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let peer_joined = peer_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let mut host = Session::start(host_node, opened.room, opened.events, host_topic).await;
        let author = Session::start(
            author_node,
            author_joined.room,
            author_joined.events,
            author_joined.topic,
        )
        .await;
        let mut peer = Session::start(
            peer_node,
            peer_joined.room,
            peer_joined.events,
            peer_joined.topic,
        )
        .await;

        // An editor's change of more than the gossip limit: it cannot be a delta.
        let big = "x".repeat(1_100_000);
        let update = append_text(&author.room, "big", &big);
        author.send(&update).await;
        peer.notice(|n| {
            matches!(n, Notice::Update { note, .. } if text_len(note, "big") == Some(big.len()))
        })
        .await;
        // The host pulled it too, so the change is in the room, not in one copy.
        host.notice(|n| {
            matches!(n, Notice::Update { note, .. } if text_len(note, "big") == Some(big.len()))
        })
        .await;
    }

    #[tokio::test]
    async fn a_removed_peer_is_told_and_its_driver_ends() {
        let (host, mut guest) = host_and_guest().await;
        let guest_id = guest.node.endpoint_id();
        host.node
            .update_policy(&host.room, |policy| policy.kick(&guest_id))
            .expect("the host changes its policy");
        guest.notice(|n| matches!(n, Notice::Kicked)).await;
        tokio::time::timeout(TIMEOUT, guest.task)
            .await
            .expect("the driver ends after the removal")
            .unwrap();
    }

    #[tokio::test]
    async fn after_a_kick_the_remaining_peer_learns_the_new_topic_and_keeps_syncing() {
        let (host, mut a, mut b, _ticket) = host_and_two_guests().await;
        let (a_id, first_topic) = (a.node.endpoint_id(), host.room.topic());
        // What the window does on a kick: the invite is replaced, then the policy changes.
        host.room.rotate_invite().unwrap();
        host.node
            .update_policy(&host.room, |policy| policy.kick(&a_id))
            .expect("the host changes its policy");
        a.notice(|n| matches!(n, Notice::Kicked)).await;

        // B follows the room to the new topic, which the host now holds.
        tokio::time::timeout(TIMEOUT, async {
            while b.room.topic() != host.room.topic() {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .expect("B follows the move");
        assert_ne!(host.room.topic(), first_topic, "the room moved");

        // A change the host makes now reaches B on the new topic.
        let update = append_text(&host.room, "after", "moved");
        host.send(&update).await;
        b.notice(|n| {
            matches!(n, Notice::Update { note, .. } if text_ids(note).contains(&"after".to_string()))
        })
        .await;
    }

    /// After a kick, a guest that moved with the room keeps editing: its change goes
    /// out on the new topic, and the host receives and applies it.
    #[tokio::test]
    async fn a_moved_guest_keeps_editing_on_the_new_topic() {
        let (mut host, mut a, b, _ticket) =
            tokio::time::timeout(TIMEOUT, host_and_two_guests())
                .await
                .expect("the room starts");
        let a_id = a.node.endpoint_id();
        host.room.rotate_invite().unwrap();
        host.node
            .update_policy(&host.room, |policy| policy.kick(&a_id))
            .expect("the host changes its policy");
        a.notice(|n| matches!(n, Notice::Kicked)).await;

        // B follows the room to the new topic, which the host now holds.
        tokio::time::timeout(TIMEOUT, async {
            while b.room.topic() != host.room.topic() {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .expect("B follows the move");

        // B edits. The change goes out on the topic B is on now, and the host applies it.
        let update = append_text(&b.room, "b-edit", "from the moved guest");
        tokio::time::timeout(TIMEOUT, b.send(&update))
            .await
            .expect("B sends its change");
        host.notice(|n| {
            matches!(n, Notice::Update { note, .. } if text_ids(note).contains(&"b-edit".to_string()))
        })
        .await;
    }

    #[tokio::test]
    async fn a_kicked_peer_never_learns_the_new_topic_and_cannot_rejoin() {
        let (host, mut a, _b, old_ticket) = host_and_two_guests().await;
        let a_id = a.node.endpoint_id();
        host.room.rotate_invite().unwrap();
        host.node
            .update_policy(&host.room, |policy| policy.kick(&a_id))
            .expect("the host changes its policy");
        a.notice(|n| matches!(n, Notice::Kicked)).await;
        tokio::time::timeout(TIMEOUT, a.task)
            .await
            .expect("the driver ends after the removal")
            .unwrap();

        // The kicked peer's copy of the room stays on the old topic.
        assert_ne!(a.room.topic(), host.room.topic());
        // The old ticket fails: the invite was replaced.
        let refused = a
            .node
            .enter_room(&old_ticket, Arc::new(CollabDoc::new()), None)
            .await
            .err()
            .expect("the old invite is refused");
        assert!(refused.to_string().contains("no longer valid"), "{refused}");
        // Even the fresh invite refuses it: the kick bans it.
        let fresh = host.room.ticket().unwrap();
        let refused = a
            .node
            .enter_room(&fresh, Arc::new(CollabDoc::new()), None)
            .await
            .err()
            .expect("the kicked peer is refused");
        assert!(refused.to_string().contains("removed this peer"), "{refused}");
    }

    /// A pull from a viewer, which the viewer answers with its own state, is not
    /// applied, and a pull from the host is. The viewer holds a block it may not
    /// have written.
    #[tokio::test]
    async fn a_pull_from_a_viewer_is_not_applied_and_one_from_the_host_is() {
        let (host_node, guest_node, viewer_node) = (node().await, node().await, node().await);
        introduce(&[&host_node, &guest_node, &viewer_node]);
        let opened = host_node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let guest = guest_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let viewer = viewer_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let viewer_id = viewer_node.endpoint_id();
        // The host makes the viewer view-only, and the guest takes that policy.
        host_node
            .update_policy(&opened.room, |policy| {
                policy.set_peer_role(&viewer_id, RoomRole::Viewer);
            })
            .expect("the host demotes the viewer");
        assert!(guest.room.accept_policy(&opened.room.signed_policy()).is_some());
        // The viewer writes into its own copy: a change it may not make.
        let _ = append_text(&viewer.room, "injected", "not allowed");

        let mut core = SessionCore::new(Arc::clone(&guest.room), guest_node.endpoint_id(), 0);
        let from_viewer = guest_node
            .pull(&guest.room, viewer_node.endpoint.id())
            .await
            .unwrap();
        core.on_command(DriverCmd::PullDone(Ok((viewer_id, from_viewer))), 0);
        let note = guest.room.doc().to_note(&State::default()).unwrap();
        assert!(!text_ids(&note).contains(&"injected".to_string()), "the viewer's block is not taken");

        // The host's own state is taken.
        let _ = append_text(&opened.room, "from-host", "ok");
        let from_host = guest_node
            .pull(&guest.room, host_node.endpoint.id())
            .await
            .unwrap();
        core.on_command(
            DriverCmd::PullDone(Ok((host_node.endpoint_id(), from_host))),
            10,
        );
        let note = guest.room.doc().to_note(&State::default()).unwrap();
        assert!(text_ids(&note).contains(&"from-host".to_string()));
    }

    /// Takes everything the driver has queued.
    fn drain(core: &mut SessionCore) -> Vec<Output> {
        std::iter::from_fn(|| core.poll()).collect()
    }

    fn count_notices(outputs: &[Output], want: impl Fn(&Notice) -> bool) -> usize {
        outputs
            .iter()
            .filter(|o| matches!(o, Output::Notify(n) if want(n)))
            .count()
    }

    fn sent_policies(outputs: &[Output]) -> Vec<SignedPolicy> {
        outputs
            .iter()
            .filter_map(|o| match o {
                Output::Send(Outgoing::Policy(p)) => Some(p.clone()),
                _ => None,
            })
            .collect()
    }

    fn sent_changed(outputs: &[Output]) -> usize {
        outputs
            .iter()
            .filter(|o| matches!(o, Output::Send(Outgoing::Changed)))
            .count()
    }

    fn move_host_policy(outputs: &[Output]) -> Option<SignedPolicy> {
        outputs.iter().find_map(|o| match o {
            Output::MoveHost(p) => Some(p.clone()),
            _ => None,
        })
    }

    fn pull_targets(outputs: &[Output]) -> Vec<Vec<String>> {
        outputs
            .iter()
            .filter_map(|o| match o {
                Output::Pull { targets } => Some(targets.clone()),
                _ => None,
            })
            .collect()
    }

    /// Runs one pull schedule in which every attempt fails, starting at `now`, with
    /// the backoff of `RETRY_DELAYS_MS` (a request, then retries at 2, 4 and 8 s).
    /// Returns what the driver emitted.
    fn fail_the_schedule(core: &mut SessionCore, now: u64) -> Vec<Output> {
        let mut out = Vec::new();
        core.on_lagged(now);
        out.extend(drain(core));
        for at in [now, now + 2_100, now + 6_200, now + 14_300] {
            core.tick(at);
            out.extend(drain(core));
            let failure = DriverCmd::PullDone(Err(CollabError::Transport(
                "no peer answered".into(),
            )));
            core.on_command(failure, at + 100);
            out.extend(drain(core));
        }
        out
    }

    #[tokio::test]
    async fn a_guest_that_cannot_catch_up_is_told_to_leave() {
        let (host_node, guest_node) = (node().await, node().await);
        introduce(&[&host_node, &guest_node]);
        let opened = host_node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let joined = guest_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let mut guest = SessionCore::new(Arc::clone(&joined.room), guest_node.endpoint_id(), 0);
        let out = fail_the_schedule(&mut guest, 0);
        assert_eq!(count_notices(&out, |n| matches!(n, Notice::ResyncNeeded)), 1);
        assert!(guest.ended(), "the guest leaves");
    }

    #[tokio::test]
    async fn a_host_that_cannot_catch_up_warns_once_a_minute_and_stays() {
        let (host_node, guest_node) = (node().await, node().await);
        introduce(&[&host_node, &guest_node]);
        let opened = host_node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        // The guest is admitted, so the host may pull from it.
        guest_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let warnings = |out: &[Output]| count_notices(out, |n| matches!(n, Notice::SyncWarning));
        let mut host = SessionCore::new(Arc::clone(&opened.room), host_node.endpoint_id(), 0);
        // A lagged host pulls from the writers it heard last, so one must be known.
        host.touch(&guest_node.endpoint_id());

        assert_eq!(warnings(&fail_the_schedule(&mut host, 0)), 1);
        assert!(!host.ended(), "the host never leaves");
        assert_eq!(warnings(&fail_the_schedule(&mut host, 20_000)), 0, "within a minute");
        assert_eq!(warnings(&fail_the_schedule(&mut host, 100_000)), 1, "a minute later");
    }

    #[tokio::test]
    async fn a_change_that_cannot_be_announced_is_resent_every_five_seconds_until_it_goes() {
        let node = node().await;
        let opened = node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let mut core = SessionCore::new(Arc::clone(&opened.room), node.endpoint_id(), 0);
        core.on_command(DriverCmd::AnnouncePending, 0);
        assert!(drain(&mut core).is_empty(), "the command already tried it");
        core.tick(4_999);
        assert!(drain(&mut core).is_empty());
        core.tick(5_000);
        assert!(matches!(drain(&mut core).as_slice(), [Output::Send(Outgoing::Changed)]));
        core.on_sent(&Outgoing::Changed, false, 5_000);
        core.tick(9_999);
        assert!(drain(&mut core).is_empty());
        core.tick(10_000);
        assert!(matches!(drain(&mut core).as_slice(), [Output::Send(Outgoing::Changed)]));
        core.on_sent(&Outgoing::Changed, true, 10_000);
        core.tick(60_000);
        assert!(drain(&mut core).is_empty(), "sent: no more retries");
    }

    #[tokio::test]
    async fn the_host_resends_its_policy_until_it_goes_and_a_newer_one_replaces_it() {
        let node = node().await;
        let opened = node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let mut core = SessionCore::new(Arc::clone(&opened.room), node.endpoint_id(), 0);
        // Each change is fed to the core as the room reports it, in order.
        let first = node
            .update_policy(&opened.room, |p| p.set_room_role(RoomRole::Viewer))
            .unwrap();
        core.on_room_event(RoomEvent::PolicyChanged(first.clone()), 0);
        assert_eq!(sent_policies(&drain(&mut core)), vec![first.clone()]);
        core.on_sent(&Outgoing::Policy(first.clone()), false, 0);
        core.tick(4_999);
        assert!(sent_policies(&drain(&mut core)).is_empty());
        core.tick(5_000);
        assert_eq!(sent_policies(&drain(&mut core)), vec![first.clone()], "resent");

        // A newer policy goes out at once, and the older one is not resent after it.
        let second = node
            .update_policy(&opened.room, |p| p.set_room_role(RoomRole::Editor))
            .unwrap();
        core.on_room_event(RoomEvent::PolicyChanged(second.clone()), 6_000);
        assert_eq!(sent_policies(&drain(&mut core)), vec![second.clone()]);
        core.on_sent(&Outgoing::Policy(second.clone()), false, 6_000);
        core.tick(7_000);
        assert!(sent_policies(&drain(&mut core)).is_empty(), "the old policy is dropped");
        core.tick(11_000);
        assert_eq!(sent_policies(&drain(&mut core)), vec![second.clone()]);
        core.on_sent(&Outgoing::Policy(second), true, 11_000);
        core.tick(60_000);
        assert!(sent_policies(&drain(&mut core)).is_empty(), "sent: no more retries");
    }

    /// A host, with its driver core, and a guest admitted to it, with no driver
    /// running on either: a test feeds each core by hand.
    struct Pair {
        host_node: Arc<IrohCollabNode>,
        host: OpenedRoom,
        guest_node: Arc<IrohCollabNode>,
        guest: JoinedRoom,
    }

    async fn pair() -> Pair {
        let (host_node, guest_node) = (node().await, node().await);
        introduce(&[&host_node, &guest_node]);
        let host = host_node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let guest = guest_node
            .enter_room(&host.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        Pair {
            host_node,
            host,
            guest_node,
            guest,
        }
    }

    /// A host, a guest and one more peer (`other`), all admitted to the host as
    /// editors. No driver runs on them: a test feeds the guest's core by hand.
    struct Trio {
        host_node: Arc<IrohCollabNode>,
        host: OpenedRoom,
        guest_node: Arc<IrohCollabNode>,
        guest: JoinedRoom,
        other_node: Arc<IrohCollabNode>,
        other: JoinedRoom,
    }

    async fn trio() -> Trio {
        let (host_node, guest_node, other_node) = (node().await, node().await, node().await);
        introduce(&[&host_node, &guest_node, &other_node]);
        let host = host_node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let guest = guest_node
            .enter_room(&host.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let other = other_node
            .enter_room(&host.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        Trio {
            host_node,
            host,
            guest_node,
            guest,
            other_node,
            other,
        }
    }

    #[tokio::test]
    async fn a_kick_moves_the_host_to_a_new_topic_once_its_policy_is_on_the_old_one() {
        let pair = pair().await;
        let guest_id = pair.guest_node.endpoint_id();
        let old_topic = pair.host.room.topic();
        let mut core = SessionCore::new(Arc::clone(&pair.host.room), pair.host_node.endpoint_id(), 0);
        pair.host.room.rotate_invite().unwrap();
        let signed = pair
            .host_node
            .update_policy(&pair.host.room, |p| p.kick(&guest_id))
            .unwrap();
        core.on_room_event(RoomEvent::PolicyChanged(signed.clone()), 0);
        let out = drain(&mut core);
        assert_eq!(move_host_policy(&out), Some(signed.clone()));
        assert!(sent_policies(&out).is_empty(), "the policy goes out from the move, on the old topic");
        assert!(core.moving(), "local changes are held");
        assert_ne!(pair.host.room.topic(), old_topic, "the topic moved with the kick");

        core.on_sent(&Outgoing::Policy(signed.clone()), true, 10);
        core.on_switched(true, 10);
        let out = drain(&mut core);
        assert!(sent_policies(&out).is_empty(), "the policy went out once");
        assert_eq!(
            count_notices(&out, |n| matches!(n, Notice::TicketChanged(_))),
            1,
            "the host shows its new ticket"
        );
        assert!(!core.moving());
    }

    #[tokio::test]
    async fn a_demotion_does_not_move_the_room() {
        let pair = pair().await;
        let mut core = SessionCore::new(Arc::clone(&pair.host.room), pair.host_node.endpoint_id(), 0);
        let before = pair.host.room.topic();
        let guest_id = pair.guest_node.endpoint_id();
        let signed = pair
            .host_node
            .update_policy(&pair.host.room, |p| {
                p.set_peer_role(&guest_id, RoomRole::Viewer);
            })
            .unwrap();
        core.on_room_event(RoomEvent::PolicyChanged(signed.clone()), 0);
        let out = drain(&mut core);
        assert!(move_host_policy(&out).is_none(), "no move");
        assert_eq!(sent_policies(&out), vec![signed]);
        assert_eq!(pair.host.room.topic(), before);
        assert!(!core.moving());
    }

    #[tokio::test]
    async fn an_edit_held_during_a_move_is_announced_once_the_move_has_ended() {
        let pair = pair().await;
        let mut core = SessionCore::new(Arc::clone(&pair.host.room), pair.host_node.endpoint_id(), 0);
        let signed = pair
            .host_node
            .update_policy(&pair.host.room, |p| p.kick(&pair.guest_node.endpoint_id()))
            .unwrap();
        core.on_room_event(RoomEvent::PolicyChanged(signed.clone()), 0);
        drain(&mut core);

        // A change made during the move is held: nothing is announced yet.
        core.on_command(DriverCmd::LocalEdit { sent: false }, 5);
        assert_eq!(sent_changed(&drain(&mut core)), 0);
        core.on_sent(&Outgoing::Policy(signed), true, 6);
        core.on_switched(true, 7);
        assert_eq!(sent_changed(&drain(&mut core)), 1, "announced once the move has ended");
    }

    #[tokio::test]
    async fn an_edit_sent_just_before_a_move_is_announced_after_it() {
        let pair = pair().await;
        let mut core = SessionCore::new(Arc::clone(&pair.host.room), pair.host_node.endpoint_id(), 0);
        core.on_command(DriverCmd::LocalEdit { sent: true }, 5_000);
        let signed = pair
            .host_node
            .update_policy(&pair.host.room, |p| p.kick(&pair.guest_node.endpoint_id()))
            .unwrap();
        core.on_room_event(RoomEvent::PolicyChanged(signed.clone()), 5_100);
        drain(&mut core);
        core.on_sent(&Outgoing::Policy(signed), true, 5_200);
        core.on_switched(true, 5_300);
        assert_eq!(sent_changed(&drain(&mut core)), 1, "the peers that moved first may have missed it");
    }

    #[tokio::test]
    async fn an_edit_sent_long_before_a_move_is_not_announced_again() {
        let pair = pair().await;
        let mut core = SessionCore::new(Arc::clone(&pair.host.room), pair.host_node.endpoint_id(), 0);
        core.on_command(DriverCmd::LocalEdit { sent: true }, 0);
        let signed = pair
            .host_node
            .update_policy(&pair.host.room, |p| p.kick(&pair.guest_node.endpoint_id()))
            .unwrap();
        core.on_room_event(RoomEvent::PolicyChanged(signed.clone()), 11_000);
        drain(&mut core);
        core.on_sent(&Outgoing::Policy(signed), true, 11_100);
        core.on_switched(true, 11_200);
        assert_eq!(sent_changed(&drain(&mut core)), 0, "more than ten seconds before the move");
    }

    #[tokio::test]
    async fn a_guest_follows_a_kick_by_pulling_the_new_topic_from_the_host_first() {
        let (host_node, guest_node, other_node) = (node().await, node().await, node().await);
        introduce(&[&host_node, &guest_node, &other_node]);
        let opened = host_node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let guest = guest_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let _other = other_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let other_id = other_node.endpoint_id();
        let guest_id = guest_node.endpoint_id();
        let host_id = host_node.endpoint_id();
        let mut core = SessionCore::new(Arc::clone(&guest.room), guest_id.clone(), 0);

        // The host kicks the other peer, and the policy reaches the guest on the old topic.
        opened.room.rotate_invite().unwrap();
        let old_topic = guest.room.topic();
        let signed = host_node
            .update_policy(&opened.room, |p| p.kick(&other_id))
            .unwrap();
        let msg = serde_json::to_vec(&CollabMessage::Policy {
            policy: signed.clone(),
        })
        .unwrap();
        core.on_message(&msg, &host_id, 0);
        let out = drain(&mut core);
        // The guest's copy predates the other peer's admission, so the kick is not a
        // departure it can name. It is still a move, and this guest stays.
        assert_eq!(count_notices(&out, |n| matches!(n, Notice::Kicked)), 0);
        assert_eq!(pull_targets(&out), vec![vec![host_id.clone()]], "the host is asked first");
        assert!(core.moving());
        assert_eq!(guest.room.topic(), old_topic, "nothing moves before the reply");

        // The host's reply names the new topic, and the guest follows it.
        let pulled = guest_node
            .pull(&guest.room, host_node.endpoint.id())
            .await
            .unwrap();
        assert_eq!(pulled.topic, opened.room.topic());
        core.on_command(DriverCmd::PullDone(Ok((host_id.clone(), pulled))), 10);
        let out = drain(&mut core);
        assert!(
            out.iter()
                .any(|o| matches!(o, Output::Follow(t) if *t == opened.room.topic())),
            "{out:?}"
        );
        assert!(core.moving());
        core.on_switched(true, 20);
        let out = drain(&mut core);
        assert!(!core.moving());
        assert_eq!(count_notices(&out, |n| matches!(n, Notice::ResyncNeeded)), 0);
        assert!(!core.ended());
    }

    #[tokio::test]
    async fn a_local_edit_during_a_guest_move_is_held_and_announced_after_it() {
        let pair = pair().await;
        let guest_id = pair.guest_node.endpoint_id();
        let host_id = pair.host_node.endpoint_id();
        let mut core = SessionCore::new(Arc::clone(&pair.guest.room), guest_id.clone(), 0);
        let stranger = iroh::SecretKey::generate().public().to_string();
        let signed = pair
            .host_node
            .update_policy(&pair.host.room, |p| p.kick(&stranger))
            .unwrap();
        let msg = serde_json::to_vec(&CollabMessage::Policy {
            policy: signed.clone(),
        })
        .unwrap();
        core.on_message(&msg, &host_id, 0);
        drain(&mut core);

        core.on_command(DriverCmd::LocalEdit { sent: false }, 1);
        assert_eq!(sent_changed(&drain(&mut core)), 0, "held while moving");
        let pulled = pair
            .guest_node
            .pull(&pair.guest.room, pair.host_node.endpoint.id())
            .await
            .unwrap();
        core.on_command(DriverCmd::PullDone(Ok((host_id, pulled))), 5);
        assert!(drain(&mut core).iter().any(|o| matches!(o, Output::Follow(_))));
        core.on_switched(true, 6);
        assert_eq!(sent_changed(&drain(&mut core)), 1, "the held edit is announced after the move");
    }

    #[tokio::test]
    async fn a_guest_that_was_removed_ends_and_never_follows_the_move() {
        let pair = pair().await;
        let guest_id = pair.guest_node.endpoint_id();
        let host_id = pair.host_node.endpoint_id();
        let mut core = SessionCore::new(Arc::clone(&pair.guest.room), guest_id.clone(), 0);
        pair.host.room.rotate_invite().unwrap();
        let signed = pair
            .host_node
            .update_policy(&pair.host.room, |p| p.kick(&guest_id))
            .unwrap();
        let msg = serde_json::to_vec(&CollabMessage::Policy {
            policy: signed,
        })
        .unwrap();
        core.on_message(&msg, &host_id, 0);
        let out = drain(&mut core);
        assert_eq!(count_notices(&out, |n| matches!(n, Notice::Kicked)), 1);
        assert!(core.ended(), "the session ends");
        assert!(pull_targets(&out).is_empty(), "a removed guest does not pull the move");
        assert!(!out.iter().any(|o| matches!(o, Output::Follow(_))), "nor follows it");
        assert!(!core.moving());
    }

    #[tokio::test]
    async fn a_guest_that_cannot_reach_the_host_for_a_move_is_told_to_leave() {
        let pair = pair().await;
        let guest_id = pair.guest_node.endpoint_id();
        let host_id = pair.host_node.endpoint_id();
        let mut core = SessionCore::new(Arc::clone(&pair.guest.room), guest_id, 0);
        let stranger = iroh::SecretKey::generate().public().to_string();
        pair.host.room.rotate_invite().unwrap();
        let signed = pair
            .host_node
            .update_policy(&pair.host.room, |p| p.kick(&stranger))
            .unwrap();
        let msg = serde_json::to_vec(&CollabMessage::Policy { policy: signed }).unwrap();
        core.on_message(&msg, &host_id, 0);
        let mut out = drain(&mut core);
        // The move's pull is held until the host answers, and each try fails.
        for (at, fail_at) in [(0u64, 100u64), (2_100, 2_200), (6_200, 6_300), (14_300, 14_400)] {
            core.tick(at);
            out.extend(drain(&mut core));
            core.on_command(
                DriverCmd::PullDone(Err(CollabError::Transport("the host is gone".into()))),
                fail_at,
            );
            out.extend(drain(&mut core));
        }
        assert_eq!(count_notices(&out, |n| matches!(n, Notice::ResyncNeeded)), 1);
        assert!(core.ended(), "the guest leaves: the last resort");
        assert!(!out.iter().any(|o| matches!(o, Output::Follow(_))));
    }

    #[tokio::test]
    async fn a_reply_from_a_writer_during_a_move_does_not_settle_it() {
        let (host_node, guest_node, writer_node) = (node().await, node().await, node().await);
        introduce(&[&host_node, &guest_node, &writer_node]);
        let opened = host_node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let guest = guest_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let _writer = writer_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let (host_id, writer_id) = (host_node.endpoint_id(), writer_node.endpoint_id());
        let stranger = iroh::SecretKey::generate().public().to_string();
        let mut core = SessionCore::new(Arc::clone(&guest.room), guest_node.endpoint_id(), 0);
        opened.room.rotate_invite().unwrap();
        let signed = host_node
            .update_policy(&opened.room, |p| p.kick(&stranger))
            .unwrap();
        let msg = serde_json::to_vec(&CollabMessage::Policy { policy: signed }).unwrap();
        core.on_message(&msg, &host_id, 0);
        drain(&mut core);

        // The writer answers first. Its state is taken, but the move is not done.
        let from_writer = guest_node
            .pull(&guest.room, writer_node.endpoint.id())
            .await
            .unwrap();
        core.on_command(DriverCmd::PullDone(Ok((writer_id, from_writer))), 10);
        let out = drain(&mut core);
        assert_eq!(pull_targets(&out), vec![vec![host_id]], "the host is asked again");
        assert!(core.moving());
        assert!(!out.iter().any(|o| matches!(o, Output::Follow(_))));
    }

    /// A writer's reply that carries a move moves the guest as a move over gossip does:
    /// the guest holds its changes and pulls the host, and it follows the new topic
    /// only once the host's reply names it.
    #[tokio::test]
    async fn a_move_in_a_writers_reply_makes_the_guest_pull_the_host_before_it_follows() {
        let t = trio().await;
        let stranger = iroh::SecretKey::generate().public().to_string();
        let (host_id, other_id) = (t.host_node.endpoint_id(), t.other_node.endpoint_id());
        let old_topic = t.guest.room.topic();
        let mut core = SessionCore::new(Arc::clone(&t.guest.room), t.guest_node.endpoint_id(), 0);

        // The host kicks a stranger. The other peer takes that policy, and the guest
        // has not heard of it yet.
        t.host.room.rotate_invite().unwrap();
        let signed = t
            .host_node
            .update_policy(&t.host.room, |p| p.kick(&stranger))
            .unwrap();
        assert!(t.other.room.accept_policy(&signed).is_some());

        // The guest pulls from the other peer, and the reply carries the move.
        let from_other = t
            .guest_node
            .pull(&t.guest.room, t.other_node.endpoint.id())
            .await
            .unwrap();
        assert_eq!(from_other.policy, signed);
        core.on_command(DriverCmd::PullDone(Ok((other_id, from_other))), 10);
        let out = drain(&mut core);
        assert!(core.moving(), "the guest holds its changes while the room moves");
        assert_eq!(
            pull_targets(&out),
            vec![vec![host_id.clone()]],
            "the host is asked for the move"
        );
        assert!(
            !out.iter().any(|o| matches!(o, Output::Follow(_))),
            "nothing is followed before the host answers"
        );
        assert_eq!(t.guest.room.topic(), old_topic, "the topic is unchanged");
        assert_eq!(
            count_notices(&out, |n| matches!(n, Notice::Kicked)),
            0,
            "a stranger's kick does not remove this guest"
        );

        // The host's reply names the new topic, and only then does the guest follow it.
        let from_host = t
            .guest_node
            .pull(&t.guest.room, t.host_node.endpoint.id())
            .await
            .unwrap();
        core.on_command(DriverCmd::PullDone(Ok((host_id, from_host))), 20);
        let out = drain(&mut core);
        assert!(
            out.iter()
                .any(|o| matches!(o, Output::Follow(topic) if *topic == t.host.room.topic())),
            "{out:?}"
        );
        assert!(core.moving(), "the move lasts until the new topic is joined");
        assert!(!core.ended());
    }

    /// A reply is refused when its sender may not write, but the move it carries is
    /// signed by the host. The guest still holds its changes and asks the host.
    #[tokio::test]
    async fn a_refused_reply_that_carries_a_move_still_makes_the_guest_ask_the_host() {
        let t = trio().await;
        let stranger = iroh::SecretKey::generate().public().to_string();
        let (host_id, other_id) = (t.host_node.endpoint_id(), t.other_node.endpoint_id());
        let mut core = SessionCore::new(Arc::clone(&t.guest.room), t.guest_node.endpoint_id(), 0);

        // The host makes the other peer a viewer, and the guest and the other peer take that.
        let demoted = t
            .host_node
            .update_policy(&t.host.room, |p| {
                p.set_peer_role(&other_id, RoomRole::Viewer);
            })
            .unwrap();
        assert!(t.guest.room.accept_policy(&demoted).is_some());
        assert!(t.other.room.accept_policy(&demoted).is_some());

        // The host kicks a stranger. The viewer takes the move; the guest has not yet.
        t.host.room.rotate_invite().unwrap();
        let kicked = t
            .host_node
            .update_policy(&t.host.room, |p| p.kick(&stranger))
            .unwrap();
        assert!(t.other.room.accept_policy(&kicked).is_some());

        // The guest pulls from the viewer. Its state is refused, but its move is not.
        let from_viewer = t
            .guest_node
            .pull(&t.guest.room, t.other_node.endpoint.id())
            .await
            .unwrap();
        core.on_command(DriverCmd::PullDone(Ok((other_id, from_viewer))), 10);
        let out = drain(&mut core);
        assert!(core.moving(), "the guest holds its changes for the move");
        assert_eq!(pull_targets(&out), vec![vec![host_id]], "the host is asked");
        assert!(!out.iter().any(|o| matches!(o, Output::Follow(_))));
    }

    /// A removed guest ends when a reply carries the kick that removed it, and never
    /// follows the move. A writer refuses a removed peer's pull, so the reply is made
    /// by hand. The guard is still needed: no reply may move a removed peer.
    #[tokio::test]
    async fn a_removed_guest_ends_on_a_reply_that_carries_its_kick_and_never_follows() {
        let t = trio().await;
        let (guest_id, other_id) = (t.guest_node.endpoint_id(), t.other_node.endpoint_id());
        let mut core = SessionCore::new(Arc::clone(&t.guest.room), guest_id.clone(), 0);
        t.host.room.rotate_invite().unwrap();
        let signed = t
            .host_node
            .update_policy(&t.host.room, |p| p.kick(&guest_id))
            .unwrap();
        assert!(t.other.room.accept_policy(&signed).is_some());
        let reply = Pulled {
            topic: t.other.room.topic(),
            policy: signed,
            update: t.other.room.doc().encode_full_state(),
            from_host: false,
        };
        core.on_command(DriverCmd::PullDone(Ok((other_id, reply))), 10);
        let out = drain(&mut core);
        assert_eq!(count_notices(&out, |n| matches!(n, Notice::Kicked)), 1);
        assert!(core.ended(), "the session ends");
        assert!(!core.moving());
        assert!(pull_targets(&out).is_empty(), "a removed guest asks for nothing");
        assert!(!out.iter().any(|o| matches!(o, Output::Follow(_))));
    }

    /// A session that has ended does not follow a move, even though its peer is still
    /// admitted. This is the `!ended` half of `follows_move`: nothing else stops it,
    /// since the peer may read the room.
    #[tokio::test]
    async fn an_ended_session_does_not_follow_a_move_though_its_peer_is_admitted() {
        let pair = pair().await;
        let (guest_id, host_id) = (pair.guest_node.endpoint_id(), pair.host_node.endpoint_id());
        let stranger = iroh::SecretKey::generate().public().to_string();
        let mut core = SessionCore::new(Arc::clone(&pair.guest.room), guest_id, 0);
        core.on_gossip_ended();
        drain(&mut core);

        pair.host.room.rotate_invite().unwrap();
        let signed = pair
            .host_node
            .update_policy(&pair.host.room, |p| p.kick(&stranger))
            .unwrap();
        assert!(pair.guest.room.may_read(&pair.guest_node.endpoint_id()));
        let msg = serde_json::to_vec(&CollabMessage::Policy { policy: signed }).unwrap();
        core.on_message(&msg, &host_id, 0);
        let out = drain(&mut core);
        assert!(core.ended());
        assert!(pull_targets(&out).is_empty(), "an ended session asks for nothing");
        assert!(!core.moving());
        assert!(!out.iter().any(|o| matches!(o, Output::Follow(_))));
    }

    #[tokio::test]
    async fn remote_changes_reach_the_document_at_once_and_the_window_every_fifty_milliseconds() {
        let (host_node, guest_node) = (node().await, node().await);
        introduce(&[&host_node, &guest_node]);
        let opened = host_node
            .open_room(doc_titled("T"), RoomRole::Editor, "T".into(), None)
            .unwrap();
        let joined = guest_node
            .enter_room(&opened.ticket, Arc::new(CollabDoc::new()), None)
            .await
            .unwrap();
        let mut guest = SessionCore::new(Arc::clone(&joined.room), guest_node.endpoint_id(), 0);

        let host_id = host_node.endpoint_id();
        // Each step pulls one more host block and applies it at once. The window
        // is told of the note at most once per 50 ms.
        let step = |guest: &mut SessionCore, n: usize, at: u64| {
            let _ = append_text(&opened.room, &format!("t{n}"), "text");
            let pulled = Pulled {
                topic: opened.room.topic(),
                policy: opened.room.signed_policy(),
                update: opened.room.doc().encode_full_state(),
                from_host: true,
            };
            guest.on_command(DriverCmd::PullDone(Ok((host_id.clone(), pulled))), at);
            let note = joined.room.doc().to_note(&State::default()).unwrap();
            assert_eq!(text_ids(&note).len(), n + 1, "applied as it arrived");
        };
        let updates = |guest: &mut SessionCore, now: u64| {
            guest.tick(now);
            count_notices(&drain(guest), |n| matches!(n, Notice::Update { .. }))
        };

        step(&mut guest, 0, 0);
        assert_eq!(updates(&mut guest, 0), 1, "the first change is told at once");
        step(&mut guest, 1, 10);
        assert_eq!(updates(&mut guest, 10), 0, "held: within 50 ms of the last");
        step(&mut guest, 2, 20);
        assert_eq!(updates(&mut guest, 20), 0);
        assert_eq!(updates(&mut guest, 49), 0);
        assert_eq!(updates(&mut guest, 50), 1, "one note for the burst, with all three blocks");
        assert_eq!(updates(&mut guest, 100), 0, "nothing new since");
    }
}
