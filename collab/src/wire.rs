//! Wire formats of collaboration protocol v2 (design §2.3): room tickets, the
//! signed gossip messages, the SYNC and asset replies, and their frame caps.
//!
//! Pure: no sockets, clocks or keys. The signing and checking functions need
//! the iroh keys and live in `room.rs`.

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{
    policy::is_canonical_peer_id,
    protocol::{CollabError, PeerPresence, RoomRole, validate_relay_url},
};

/// Prefix of a room ticket. No release has shipped another, so none is refused by name.
pub const ROOM_TICKET_PREFIX: &str = "rnp-room:";
/// Largest ticket accepted, raw or decoded.
const MAX_TICKET_BYTES: usize = 16 * 1024;

/// Largest policy JSON a peer accepts (`check_signed_policy_len`). A snapshot at
/// the caps in `policy.rs` is about 27 KB.
pub const MAX_POLICY_JSON_BYTES: usize = 64 * 1024;
/// Largest signature string accepted. An Ed25519 signature as hex is 128 characters.
pub const MAX_SIG_HEX_BYTES: usize = 128;

/// Largest request frame (`SyncRequest`, `AssetRequest`).
pub const MAX_REQUEST_BYTES: usize = 2 * 1024 * 1024;
/// Largest reply header (`SyncResponse`, `AssetResponse`), before any raw bytes follow it.
pub const MAX_REPLY_HEADER_BYTES: usize = 256 * 1024;
/// Largest update or attachment body accepted after a reply header.
pub const MAX_UPDATE_BYTES: usize = 64 * 1024 * 1024;
/// Largest attachment a room serves or fetches (`ASSET_ALPN`). A bigger one is
/// refused by the server, and a manifest entry that claims it is never fetched.
pub const MAX_ASSET_BYTES: u64 = 64 * 1024 * 1024;

/// Domain tags for signed messages (see `signed_message`). Each ends in a NUL and
/// none is a prefix of another. They are `rnp2/`, so no v1 signature (`rnp/`)
/// is valid for a v2 message.
pub const SIG_DELTA: &[u8] = b"rnp2/delta\0";
pub const SIG_CHANGED: &[u8] = b"rnp2/changed\0";
pub const SIG_PRESENCE: &[u8] = b"rnp2/presence\0";
pub const SIG_LEAVE: &[u8] = b"rnp2/leave\0";
pub const SIG_POLICY: &[u8] = b"rnp2/policy\0";
pub const SIG_INVITE: &[u8] = b"rnp2/invite\0";

/// A v2 room invite. It names no gossip topic and carries no write key: the
/// topic reaches only admitted peers, in SYNC replies, and the invite is a
/// secret that the host resets on a kick.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct RoomTicket {
    /// The room id: 32 random bytes as 64 lowercase hex digits. Fixed for the room.
    pub room: String,
    /// The host's endpoint id in canonical form (64 lowercase hex digits).
    pub host: String,
    /// `https://` relay URL (see `validate_relay_url`). Absent means the default relays.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relay_url: Option<String>,
    /// The role the room started with. An invite grants this role.
    pub role: RoomRole,
    /// The invite secret: 32 bytes as 64 lowercase hex digits. The joiner signs
    /// its endpoint id with it (`SIG_INVITE`).
    pub invite: String,
    /// Note title, shown to the joiner before it joins.
    #[serde(default)]
    pub title: String,
}

impl RoomTicket {
    /// Encodes the ticket. Refuses anything `decode` would reject.
    pub fn encode(&self) -> Result<String, CollabError> {
        self.validate()?;
        let json = serde_json::to_vec(self)?;
        let encoded = format!("{ROOM_TICKET_PREFIX}{}", URL_SAFE_NO_PAD.encode(&json));
        check_ticket_len(&json, &encoded)?;
        Ok(encoded)
    }

    /// Decodes a pasted ticket. Any other prefix, such as a share ticket's, is
    /// `InvalidTicket`.
    pub fn decode(raw: &str) -> Result<Self, CollabError> {
        let trimmed = raw.trim();
        if trimmed.len() > MAX_TICKET_BYTES {
            return Err(CollabError::InvalidTicket);
        }
        let payload = trimmed
            .strip_prefix(ROOM_TICKET_PREFIX)
            .ok_or(CollabError::InvalidTicket)?;
        let bytes = URL_SAFE_NO_PAD
            .decode(payload)
            .map_err(|_| CollabError::InvalidTicket)?;
        if bytes.len() > MAX_TICKET_BYTES {
            return Err(CollabError::InvalidTicket);
        }
        let ticket: Self = serde_json::from_slice(&bytes).map_err(|_| CollabError::InvalidTicket)?;
        ticket.validate()?;
        Ok(ticket)
    }

    fn validate(&self) -> Result<(), CollabError> {
        // Room, invite and host are all 32-byte values in lowercase hex: the
        // canonical peer-id form, which is what `is_canonical_peer_id` checks.
        if !is_canonical_peer_id(&self.room)
            || !is_canonical_peer_id(&self.invite)
            || !is_canonical_peer_id(&self.host)
        {
            return Err(CollabError::InvalidTicket);
        }
        if let Some(url) = &self.relay_url {
            validate_relay_url(url).map_err(|_| CollabError::InvalidTicket)?;
        }
        Ok(())
    }
}

fn check_ticket_len(json: &[u8], encoded: &str) -> Result<(), CollabError> {
    if json.len() > MAX_TICKET_BYTES || encoded.len() > MAX_TICKET_BYTES {
        return Err(CollabError::InvalidTicket);
    }
    Ok(())
}

/// The bytes a signature covers: `domain`, the room id, then `payload`. Each
/// field is framed, so no split of one byte string reads as another. The domain
/// is a one-byte length and its bytes; the room id is fixed at 32 bytes; the
/// payload is a u32 length and its bytes. Domain constants are short, so the
/// length fits.
pub fn signed_message(domain: &[u8], room_id: &[u8; 32], payload: &[u8]) -> Vec<u8> {
    let domain_len = u8::try_from(domain.len()).expect("signature domains are short constants");
    let payload_len = u32::try_from(payload.len()).expect("a signed payload is under 4 GiB");
    let mut msg = Vec::with_capacity(1 + domain.len() + room_id.len() + 4 + payload.len());
    msg.push(domain_len);
    msg.extend_from_slice(domain);
    msg.extend_from_slice(room_id);
    msg.extend_from_slice(&payload_len.to_be_bytes());
    msg.extend_from_slice(payload);
    msg
}

/// Payload of a `Changed` signature: the sender id, length-prefixed, then the
/// policy sequence number as 8 big-endian bytes.
pub fn changed_payload(sender: &str, policy_seq: u64) -> Vec<u8> {
    let sender_len = u32::try_from(sender.len()).expect("a peer id is under 4 GiB");
    let mut payload = Vec::with_capacity(4 + sender.len() + 8);
    payload.extend_from_slice(&sender_len.to_be_bytes());
    payload.extend_from_slice(sender.as_bytes());
    payload.extend_from_slice(&policy_seq.to_be_bytes());
    payload
}

/// Payload of a `Delta` signature: `changed_payload`'s fields, then the update.
/// The fixed-size number after the length-prefixed id keeps the update's start
/// where it always is, so the id cannot be read into the update or back.
pub fn delta_payload(sender: &str, policy_seq: u64, update: &[u8]) -> Vec<u8> {
    let mut payload = changed_payload(sender, policy_seq);
    payload.extend_from_slice(update);
    payload
}

/// A policy snapshot as the host signed it. The signature covers `json`'s exact
/// bytes, so the text is kept as it was sent, never re-serialised.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SignedPolicy {
    /// The `PolicySnapshot` as JSON text.
    pub json: String,
    /// Hex signature by the host over `signed_message(SIG_POLICY, room_id, json)`.
    pub sig: String,
}

/// Refuses a `SignedPolicy` whose JSON or signature is too large, before it is
/// parsed or verified.
pub fn check_signed_policy_len(policy: &SignedPolicy) -> Result<(), CollabError> {
    if policy.json.len() > MAX_POLICY_JSON_BYTES {
        return Err(CollabError::Transport(format!(
            "the room policy is {} bytes, over the {MAX_POLICY_JSON_BYTES} byte limit",
            policy.json.len()
        )));
    }
    if policy.sig.len() > MAX_SIG_HEX_BYTES {
        return Err(CollabError::Transport(format!(
            "the policy signature is {} bytes, over the {MAX_SIG_HEX_BYTES} byte limit",
            policy.sig.len()
        )));
    }
    Ok(())
}

/// A message on the gossip topic. Gossip does not say who wrote a message, so
/// each one that a peer's own action makes carries that peer's signature.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CollabMessage {
    /// One committed change. `policy_seq` is the author's policy sequence, which
    /// tells a receiver whether it needs a newer policy first.
    Delta {
        sender: String,
        policy_seq: u64,
        /// The Yrs update, base64 in JSON.
        update_b64: String,
        /// Author's signature over `signed_message(SIG_DELTA, room, delta_payload(..))`.
        author_sig: String,
    },
    /// "Too big to send, or the send failed: pull from me." Carries no content.
    Changed {
        sender: String,
        policy_seq: u64,
        /// Author's signature over `signed_message(SIG_CHANGED, room, changed_payload(..))`.
        sig: String,
    },
    /// Cursor, laser and active page. Never saved.
    Presence {
        presence: PeerPresence,
        /// Signature by `presence.peer_id` over `signed_message(SIG_PRESENCE, room, ..)`.
        sig: String,
    },
    /// A peer that leaves cleanly, so the others drop it at once.
    Leave {
        peer_id: String,
        /// Signature by `peer_id` over `signed_message(SIG_LEAVE, room, peer_id)`.
        sig: String,
    },
    /// The room's policy, after every change and admission.
    Policy { policy: SignedPolicy },
}

/// A request on the SYNC protocol (`rednotes/sync/3`). It is a single frame.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SyncRequest {
    /// Asks the host to admit the caller. `invite_sig` is by the invite key over
    /// `signed_message(SIG_INVITE, room, caller_endpoint_id)`.
    Join {
        /// Room id, as the ticket gives it.
        room: String,
        invite_sig: String,
    },
    /// Asks an admitted peer for the room's state from `state_vector_b64` on.
    Pull {
        room: String,
        state_vector_b64: String,
    },
}

/// The reply to a SYNC request: a header frame, then, for `State`, raw update
/// bytes until the stream ends.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SyncResponse {
    /// The join worked. The caller gets its role, the topic and the policy, and
    /// the peers to bootstrap gossip with. Carries no state: the caller pulls.
    Admitted {
        role: RoomRole,
        topic: String,
        policy: SignedPolicy,
        bootstrap: Vec<String>,
    },
    /// The room's state, then the raw update bytes until the stream ends.
    State {
        topic: String,
        policy: SignedPolicy,
    },
    Refused {
        reason: RefuseReason,
    },
}

/// Why a SYNC request was refused. Each one tells the peer what to do next.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RefuseReason {
    /// No such room here. Not a retry.
    UnknownRoom,
    /// The caller is not admitted. Join first.
    NotAdmitted,
    /// The caller was kicked. Ask for a new invite.
    Removed,
    /// The invite signature does not match the current invite. Ask for a new one.
    BadInvite,
    /// The room is full.
    Full,
    /// This peer is not the host and cannot admit. Ask the host.
    NotHost,
    /// Too many admissions at once. Retry after a short wait.
    Busy,
    /// The request was too large.
    TooLarge,
}

/// Asks an admitted peer for one attachment. Single frame, `MAX_REQUEST_BYTES` cap.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AssetRequest {
    /// Room id, as `SyncRequest::Pull` gives it.
    pub room: String,
    /// The asset id. The server checks it with `common::io::archive::is_valid_asset_id`
    /// before it reads anything, and the client checks it before it asks.
    pub id: String,
}

/// The reply to an asset request: a header frame, then the bytes for `Found`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AssetResponse {
    /// The bytes follow, and are `size` long. The caller checks both against the
    /// room's manifest (`AssetInfo::check_offer`) before it reads them.
    Found { mime: String, size: u64 },
    Missing,
    Refused { reason: RefuseReason },
}

/// Frames a message for a stream: a 4-byte big-endian length, then the bytes.
/// Panics only for a body of 4 GiB or more, which no caller can produce: the
/// largest frame is `MAX_UPDATE_BYTES`.
pub fn encode_frame(body: &[u8]) -> Vec<u8> {
    let len = u32::try_from(body.len()).expect("a frame body is under 4 GiB");
    let mut out = Vec::with_capacity(4 + body.len());
    out.extend_from_slice(&len.to_be_bytes());
    out.extend_from_slice(body);
    out
}

/// Reads a frame's 4-byte header and returns the body length. Refuses one over
/// `cap` before the body is allocated.
pub fn frame_len(header: [u8; 4], cap: usize) -> Result<usize, CollabError> {
    let len = u32::from_be_bytes(header) as usize;
    if len > cap {
        return Err(CollabError::Transport(format!(
            "a {len} byte message is over the {cap} byte limit"
        )));
    }
    Ok(len)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::policy::PolicySnapshot;

    /// 32 bytes of `n` as 64 lowercase hex digits: a canonical id.
    fn hex(n: u8) -> String {
        format!("{n:02x}").repeat(32)
    }

    fn ticket() -> RoomTicket {
        RoomTicket {
            room: hex(1),
            host: hex(2),
            relay_url: Some("https://relay.example.com".into()),
            role: RoomRole::Viewer,
            invite: hex(3),
            title: "Calculus".into(),
        }
    }

    /// A ticket as a hostile peer would craft it: no encode-side checks.
    fn raw(ticket: &RoomTicket) -> String {
        let json = serde_json::to_vec(ticket).unwrap();
        format!("{ROOM_TICKET_PREFIX}{}", URL_SAFE_NO_PAD.encode(json))
    }

    fn signed(json: &str) -> SignedPolicy {
        SignedPolicy {
            json: json.into(),
            sig: "ab".repeat(64),
        }
    }

    #[test]
    fn ticket_v2_round_trips() {
        let encoded = ticket().encode().unwrap();
        assert!(encoded.starts_with(ROOM_TICKET_PREFIX));
        assert_eq!(RoomTicket::decode(&encoded).unwrap(), ticket());
        assert_eq!(RoomTicket::decode(&format!("  {encoded}\n")).unwrap(), ticket());

        let without_relay = RoomTicket { relay_url: None, ..ticket() };
        assert_eq!(
            RoomTicket::decode(&without_relay.encode().unwrap()).unwrap(),
            without_relay
        );
    }

    #[test]
    fn the_room_prefix_is_rnp_room_and_other_prefixes_are_refused() {
        let ticket = ticket();
        let encoded = ticket.encode().unwrap();
        assert!(encoded.starts_with("rnp-room:"));
        assert_eq!(RoomTicket::decode(&encoded).unwrap(), ticket);
        // The old v2 prefix, a share ticket, and garbage are all refused as invalid.
        let old = encoded.replacen("rnp-room:", "rnp-room2:", 1);
        assert!(matches!(RoomTicket::decode(&old), Err(CollabError::InvalidTicket)));
        let share = format!("{}abc", crate::protocol::SHARE_TICKET_PREFIX);
        assert!(matches!(RoomTicket::decode(&share), Err(CollabError::InvalidTicket)));
        assert!(matches!(RoomTicket::decode("rnp-room:!!!"), Err(CollabError::InvalidTicket)));
        assert!(matches!(RoomTicket::decode("nonsense"), Err(CollabError::InvalidTicket)));
    }

    #[test]
    fn ticket_refuses_bad_hex_hosts_relays_and_size() {
        let bad_hex = [
            RoomTicket { room: hex(0xab).to_uppercase(), ..ticket() },
            RoomTicket { room: "g".repeat(64), ..ticket() },
            RoomTicket { room: hex(1)[..63].to_string(), ..ticket() },
            RoomTicket { invite: "zz".repeat(32), ..ticket() },
            RoomTicket { invite: hex(3)[..62].to_string(), ..ticket() },
            RoomTicket { host: "not-an-endpoint-id".into(), ..ticket() },
            RoomTicket { host: hex(0xab).to_uppercase(), ..ticket() },
            RoomTicket { relay_url: Some("http://relay.example.com".into()), ..ticket() },
            RoomTicket { relay_url: Some("https://user:pw@relay.example.com".into()), ..ticket() },
            RoomTicket { title: "x".repeat(MAX_TICKET_BYTES), ..ticket() },
        ];
        for bad in &bad_hex {
            assert!(bad.encode().is_err(), "encode must refuse {bad:?}");
            assert!(
                RoomTicket::decode(&raw(bad)).is_err(),
                "decode must refuse a crafted {bad:?}"
            );
        }
        assert!(RoomTicket::decode(&format!("{ROOM_TICKET_PREFIX}!!!")).is_err());
        let huge = format!("{ROOM_TICKET_PREFIX}{}", "A".repeat(MAX_TICKET_BYTES + 10));
        assert!(matches!(RoomTicket::decode(&huge), Err(CollabError::InvalidTicket)));
    }

    #[test]
    fn signature_domains_are_distinct_nul_terminated_and_not_prefixes() {
        let domains = [SIG_DELTA, SIG_CHANGED, SIG_PRESENCE, SIG_LEAVE, SIG_POLICY, SIG_INVITE];
        for d in domains {
            assert_eq!(d.last(), Some(&0), "{d:?} ends in NUL");
            assert!(d.starts_with(b"rnp2/"), "{d:?} is a v2 domain");
        }
        for (i, a) in domains.iter().enumerate() {
            for (j, b) in domains.iter().enumerate() {
                if i != j {
                    assert_ne!(a, b);
                    assert!(!b.starts_with(a), "{a:?} is a prefix of {b:?}");
                }
            }
        }
    }

    #[test]
    fn signatures_cannot_be_confused_across_domain_room_or_payload() {
        let room = [7u8; 32];
        let other_room = [8u8; 32];
        let domains = [SIG_DELTA, SIG_CHANGED, SIG_PRESENCE, SIG_LEAVE, SIG_POLICY, SIG_INVITE];
        // Payloads an attacker might choose: empty, another domain's bytes, and
        // a domain followed by the room id.
        let mut payloads: Vec<Vec<u8>> = vec![Vec::new()];
        payloads.extend(domains.iter().map(|d| d.to_vec()));
        payloads.extend(domains.iter().map(|d| [d.to_vec(), room.to_vec()].concat()));

        for (i, a) in domains.iter().enumerate() {
            for b in domains.iter().skip(i + 1) {
                for pa in &payloads {
                    for pb in &payloads {
                        assert_ne!(
                            signed_message(a, &room, pa),
                            signed_message(b, &room, pb),
                            "{a:?}/{pa:?} must not equal {b:?}/{pb:?}"
                        );
                    }
                }
            }
        }
        for d in domains {
            assert_ne!(
                signed_message(d, &room, b"p"),
                signed_message(d, &other_room, b"p"),
                "a signature binds its room"
            );
        }
    }

    #[test]
    fn signed_message_has_the_documented_layout() {
        let room = [0xAAu8; 32];
        let msg = signed_message(b"d\0", &room, b"xy");
        let mut expected = vec![2u8];
        expected.extend_from_slice(b"d\0");
        expected.extend_from_slice(&room);
        expected.extend_from_slice(&[0, 0, 0, 2]);
        expected.extend_from_slice(b"xy");
        assert_eq!(msg, expected);
    }

    #[test]
    fn payload_boundaries_do_not_shift() {
        let mut expected = vec![0, 0, 0, 2];
        expected.extend_from_slice(b"ab");
        expected.extend_from_slice(&7u64.to_be_bytes());
        expected.extend_from_slice(b"xyz");
        assert_eq!(delta_payload("ab", 7, b"xyz"), expected);
        assert_eq!(changed_payload("ab", 7), delta_payload("ab", 7, b""));
        // The id and the update cannot trade bytes.
        assert_ne!(delta_payload("ab", 1, b"c"), delta_payload("a", 1, b"bc"));
        assert_ne!(changed_payload("ab", 1), changed_payload("a", 1));
        // A delta and a changed notice never sign the same bytes for one room.
        assert_ne!(
            signed_message(SIG_DELTA, &[1; 32], &changed_payload("x", 3)),
            signed_message(SIG_CHANGED, &[1; 32], &changed_payload("x", 3))
        );
    }

    #[test]
    fn signed_policy_size_limits_hold_at_the_edge() {
        let at_cap = SignedPolicy {
            json: "j".repeat(MAX_POLICY_JSON_BYTES),
            sig: "s".repeat(MAX_SIG_HEX_BYTES),
        };
        assert!(check_signed_policy_len(&at_cap).is_ok());
        let json_over = SignedPolicy { json: "j".repeat(MAX_POLICY_JSON_BYTES + 1), ..at_cap.clone() };
        assert!(check_signed_policy_len(&json_over).is_err());
        let sig_over = SignedPolicy { sig: "s".repeat(MAX_SIG_HEX_BYTES + 1), ..at_cap };
        assert!(check_signed_policy_len(&sig_over).is_err());
    }

    #[test]
    fn a_maximal_snapshot_fits_the_policy_cap() {
        // The most a room can hold: MAX_ADMITTED_PEERS viewers (the longer role
        // name) and MAX_BANNED banned ids, all at the full 64-character id length.
        let mut snap = PolicySnapshot::new(RoomRole::Editor);
        for n in 0..crate::policy::MAX_ADMITTED_PEERS {
            snap.admit(&format!("{n:064x}"), RoomRole::Viewer).unwrap();
        }
        for n in 0..crate::policy::MAX_BANNED {
            snap.kick(&format!("{:064x}", 100_000 + n));
        }
        assert!(snap.validate().is_ok());
        let json = serde_json::to_string(&snap).unwrap();
        assert!(
            json.len() < MAX_POLICY_JSON_BYTES,
            "a maximal snapshot is {} bytes",
            json.len()
        );
        assert!(check_signed_policy_len(&signed(&json)).is_ok());
    }

    /// `frame_len` takes the 4-byte header and nothing else, so it cannot see the
    /// body or allocate it. It decides only whether a body of the header's length
    /// is within `cap`. The read path that calls it, and that refuses before the
    /// body is read, is tested in `room.rs` (`read_frame`).
    #[test]
    fn frame_len_takes_only_the_header_and_refuses_a_length_over_the_cap() {
        let frame = encode_frame(b"{}");
        assert_eq!(frame, vec![0, 0, 0, 2, b'{', b'}']);
        let header: [u8; 4] = frame[..4].try_into().unwrap();
        assert_eq!(frame_len(header, MAX_REQUEST_BYTES).ok(), Some(2));

        // Zero-length bodies are fine, and one byte over a zero cap is not.
        assert_eq!(frame_len([0; 4], 0).ok(), Some(0));
        assert_eq!(frame_len([0, 0, 0, 1], 0).ok(), None);

        let over_request = u32::try_from(MAX_REQUEST_BYTES + 1).unwrap().to_be_bytes();
        let err = frame_len(over_request, MAX_REQUEST_BYTES).unwrap_err().to_string();
        assert!(err.contains("over the"), "{err}");
        let exact_request = u32::try_from(MAX_REQUEST_BYTES).unwrap().to_be_bytes();
        assert_eq!(frame_len(exact_request, MAX_REQUEST_BYTES).ok(), Some(MAX_REQUEST_BYTES));
        // A header claiming 4 GiB is refused by every cap.
        assert!(frame_len([0xFF; 4], MAX_UPDATE_BYTES).is_err());
        assert!(frame_len([0xFF; 4], MAX_REPLY_HEADER_BYTES).is_err());
        assert_eq!(MAX_REPLY_HEADER_BYTES, 256 * 1024);
        assert_eq!(MAX_UPDATE_BYTES, 64 * 1024 * 1024);
    }

    #[test]
    fn serde_tags_and_field_names_are_stable() {
        let changed = serde_json::to_value(CollabMessage::Changed {
            sender: "s".into(),
            policy_seq: 3,
            sig: "x".into(),
        })
        .unwrap();
        assert_eq!(changed["kind"], "changed");
        assert_eq!(changed["policy_seq"], 3, "field names are snake_case");

        let tags = [
            (CollabMessage::Policy { policy: signed("{}") }, "policy"),
            (
                CollabMessage::Leave { peer_id: "p".into(), sig: "x".into() },
                "leave",
            ),
        ];
        for (msg, tag) in tags {
            assert_eq!(serde_json::to_value(msg).unwrap()["kind"], tag);
        }

        let join = serde_json::to_value(SyncRequest::Join { room: "r".into(), invite_sig: "s".into() }).unwrap();
        assert_eq!(join["kind"], "join");
        assert_eq!(join["invite_sig"], "s");
        assert_eq!(
            serde_json::to_value(SyncRequest::Pull { room: "r".into(), state_vector_b64: "v".into() })
                .unwrap()["kind"],
            "pull"
        );

        let admitted = serde_json::to_value(SyncResponse::Admitted {
            role: RoomRole::Editor,
            topic: hex(4),
            policy: signed("{}"),
            bootstrap: vec![],
        })
        .unwrap();
        assert_eq!(admitted["kind"], "admitted");
        assert_eq!(admitted["role"], "editor");
        assert_eq!(
            serde_json::to_value(SyncResponse::Refused { reason: RefuseReason::Busy }).unwrap(),
            serde_json::json!({ "kind": "refused", "reason": "busy" })
        );
        assert_eq!(
            serde_json::to_value(AssetResponse::Missing).unwrap(),
            serde_json::json!({ "kind": "missing" })
        );
        assert_eq!(
            serde_json::to_value(AssetResponse::Found { mime: "image/png".into(), size: 4 }).unwrap(),
            serde_json::json!({ "kind": "found", "mime": "image/png", "size": 4 })
        );

        let reasons = [
            (RefuseReason::UnknownRoom, "unknown_room"),
            (RefuseReason::NotAdmitted, "not_admitted"),
            (RefuseReason::Removed, "removed"),
            (RefuseReason::BadInvite, "bad_invite"),
            (RefuseReason::Full, "full"),
            (RefuseReason::NotHost, "not_host"),
            (RefuseReason::Busy, "busy"),
            (RefuseReason::TooLarge, "too_large"),
        ];
        for (reason, name) in reasons {
            assert_eq!(serde_json::to_value(reason).unwrap(), name);
        }
    }

    #[test]
    fn messages_round_trip_through_json() {
        let presence = PeerPresence {
            peer_id: hex(5),
            name: "Ana".into(),
            color: "#ffffff".into(),
            page_id: "p".into(),
            cursor: Some([1.0, 2.0]),
            laser: None,
            seq: 3,
        };
        let messages = vec![
            CollabMessage::Delta {
                sender: hex(5),
                policy_seq: 9,
                update_b64: "AAEC".into(),
                author_sig: "ab".repeat(64),
            },
            CollabMessage::Changed { sender: hex(5), policy_seq: 9, sig: "cd".repeat(64) },
            CollabMessage::Presence { presence, sig: "ef".repeat(64) },
            CollabMessage::Leave { peer_id: hex(5), sig: "01".repeat(64) },
            CollabMessage::Policy { policy: signed("{\"seq\":1}") },
        ];
        for msg in messages {
            let text = serde_json::to_string(&msg).unwrap();
            let back: CollabMessage = serde_json::from_str(&text).unwrap();
            assert_eq!(back, msg);
        }
        let reply = SyncResponse::State { topic: hex(6), policy: signed("{}") };
        let back: SyncResponse = serde_json::from_str(&serde_json::to_string(&reply).unwrap()).unwrap();
        assert_eq!(back, reply);
    }
}
