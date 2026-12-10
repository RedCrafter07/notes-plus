# Live collaboration

The `collab` crates, rooms, policy, resync and what the app does with a session.

## Crates

- **`collab/`** — real-time collaboration CRDT (`yrs`), ticket/wire protocol,
  decoupled `CollabTransport` trait, and native `iroh` P2P networking
  (`iroh-net` feature: `iroh` + `iroh-gossip` for live deltas, presence and
  policy on the room's topic; the room protocol `rednotes/sync/3` (`room.rs`)
  for admission and state pulls, `rednotes/asset/1` for attachments (desktop
  only); `iroh-blobs` for P2P `.rnpf` sharing;
  configurable relay URL; `driver.rs` runs a room's gossip session and
  `resync.rs` schedules its pulls). Room tickets are `rnp-room:`. Presence
  carries a sequence number that the sending node sets (rising with the wall
  clock, so a restart still counts up); a receiver keeps the last one per peer
  and drops a repeat or an older one unless that peer was silent for the 10 s
  TTL (`driver::presence_is_new`). Gossip drops identical bytes, so unnumbered
  heartbeats would reach a peer only once. The node repeats its window's last
  presence every 3 s with a fresh number (`ActiveSession.presence`, so a
  throttled window stays present); the window sends presence only on join and
  when its page or name changes. The app drops a peer it has not heard from in
  10 s, and a silent peer frees its place under the cap of shown peers.
- **`collab-wasm/`** — separate lazy-loaded `wasm-bindgen` wrapper over `collab/`
  for the web target (`app/src/lib/collab/wasm/`, gitignored; loaded on demand
  when starting/joining a session or transferring a notebook).

## Sessions

A live session (`collab/`, `commands/collab.rs`) belongs to the window that
started it, and ends when that window closes or the app exits. Its events go
to the owning window only (`emit_to`), and the frontend hears them through
`channel.listen`. Session commands act only for the owning window: host, join and
share refuse while another window holds a live session. Each delta is signed by
the author's endpoint key over the room, the author's policy sequence and the
update (`rnp2/delta`). Only the host changes the room's policy: it signs each
numbered `PolicySnapshot` (`rnp2/policy`), sends it to the room as `Policy`, and
every peer checks it against the host's key before taking it. A delta is applied
only when its author may write under the policy the author saw
(`RoomShared::check_delta`): the host always, an editor in an editor room, and
never a banned peer. A kick, or the demotion of an editor in an editor room, replaces
the room's invite (`rotate_invite`, `PolicySnapshot::demotion_replaces_invite`), so
the old ticket no longer joins. Other role changes, and any demotion in a view-only
room, leave the invite as it is. The host's window gets the new ticket as
`collab-ticket-changed`. The invite is only in tickets.

A kick also moves the room to a new gossip topic (`RoomShared::change_policy`
draws it whenever the policy's epoch rises; a demotion does not move it). The
host joins the new topic, announces the kick on the old one, moves, and keeps
reading the old topic for 15 s. An admitted guest pulls the new topic from the
host (the reply's topic, taken only from the host), joins it with the host as
bootstrap, and sends a change it held during the move or made in the last 10 s.
A move that comes in any pull reply the guest takes, a writer's included, starts
the same move: the guest holds its changes and pulls the host, since only the
host's reply names the topic (`SessionCore::follows_move`). The guest switches only
once the host is a neighbour on the new topic, since gossip drops a send on a topic
with no neighbour and still reports it sent; local changes are held until then. A
removed peer hears the kick on the old topic and ends. It never joins the new one, and no ticket
admits it. Topics reach admitted peers alone, in `rednotes/sync/3` replies. What
a move does not undo: content a peer already received cannot be un-seen; a
message sent on the old topic during the move can still reach a guest for a few
seconds; a host change made before a moved guest has joined the new topic reaches
that guest only with a later host change, whose missing updates then trigger a
pull; and an invite is a bearer secret, so anyone holding a ticket can join
until the host kicks someone or demotes an editor in an editor room, which
replaces it. A remote snapshot is folded into the local pages by
`collab/mergeContent.ts`, which keeps every unchanged page, layer and block
object, so history and the ink caches stay valid. A change this window has
not sent yet (`collab/pendingIds.ts`, held until its queued send settles)
wins over the snapshot here, so it is not dropped. A tab in a live session
cannot be duplicated into a second window, and a tab that is open in a second
window cannot start a session. A page or layer shell this
version cannot read is left out of the note, and structural writes keep it.

Resync happens in place. A session's driver (`collab/src/driver.rs`:
`SessionCore` decides, `run` does the I/O; the app forwards its notices as
events) pulls the room's state when gossip drops events, when a delta reports
missing updates or was signed under a newer policy, when a `Changed` notice names
a change this copy lacks, when a kick moves the room, and on a guest's timer
(60 s ±10 s, from the host). A pull asks the change's author, then the host; a
host asks the writers it heard last after a lag. Only the host and peers that
may write are asked, and a reply from any other peer is not applied. Pulls are
spaced and retried after 2, 4 and 8 s
(`collab/src/resync.rs`). A remote delta is applied at once, and the window is
told of the note at most every 50 ms (`collab-update`). A change gossip refuses
as too big goes out as a `Changed` notice that the others pull; if that fails
too, it is announced again every 5 s. A host policy that does not broadcast is
resent every 5 s until a newer one replaces it. Gossip subscriptions buffer 4096
events. A guest that cannot catch up gets `collab-resync-needed` and leaves, the
last resort. The host never leaves: it gets `collab-sync-warning`, at most once a
minute. `collab-disconnected` (the gossip stream ended) marks the session dead
until the user leaves it.

Attachments sync with the room as well (see `attachments.md`). The web build has
no collaboration (`capabilities.collab` is false): it never hosts, joins or
fetches attachments, and `collab-wasm` only follows the CRDT and its manifest
(`doc.rs`).
