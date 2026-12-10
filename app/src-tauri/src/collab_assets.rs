//! Attachments of a shared room, on this window's side.
//!
//! A room's manifest (`CollabDoc::asset_manifest`) says which attachments the
//! notes of the room use, and their sizes and hashes. This window fetches the
//! ones it lacks over `rednotes/asset/1` (`IrohCollabNode::fetch_asset`), which
//! checks each one before it returns, and stores them in the window's session
//! (`AssetStore::put`). It also serves what it holds to the room's other peers
//! (`SessionAssets`). Attachments are desktop only: the web build has no
//! collaboration, so it shows none from a room.

use std::{
    collections::{BTreeMap, BTreeSet},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use collab::{
    CollabChange,
    iroh_net::{IrohCollabNode, asset_hash},
    protocol::AssetInfo,
    room::{AssetSource, RoomShared},
    wire::MAX_ASSET_BYTES,
};
use common::io::archive::is_valid_asset_id;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::{
    assets::AssetStore,
    util::dialog::{DialogType, show_dialog_to},
};

/// Attachments fetched at once.
pub const MAX_CONCURRENT_FETCHES: usize = 3;
/// Attachments this window may hold or have pending at once: stored, queued, running
/// or waiting to retry. A manifest longer than this is cut short; the rest are queued
/// by a later one, once a given-up attachment frees its place. Stored ones keep their
/// place, so a room cannot make this window's session grow without limit.
pub const MAX_FETCHED_ASSETS: usize = 256;
/// Bytes those attachments may add up to, summed from the manifest's sizes. A manifest
/// cannot start more transfers than this, whatever its length.
pub const MAX_FETCHED_ASSET_BYTES: u64 = 512 * 1024 * 1024;
/// Said once per session, when the caps turn an attachment away.
const OVER_CAP_NOTICE: &str = "Some attachments were not downloaded: this session lists more than the limit.";
/// Tries per attachment before it is given up. The next change to the room
/// queues it again.
pub const MAX_ATTEMPTS: u32 = 5;
/// The wait before the first retry. Each later retry waits twice as long.
const FIRST_RETRY: Duration = Duration::from_secs(2);

/// Sent to the window that owns the session when an attachment arrives.
pub const COLLAB_ASSET_READY_EVENT: &str = "collab-asset-ready";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetReady {
    pub asset_id: String,
}

/// The attachments a change brings: the images it adds, and the backgrounds and
/// blocks of the pages it sets. Its other blocks were already in the room.
pub fn assets_in_change(change: &CollabChange) -> BTreeSet<String> {
    let mut used = BTreeSet::new();
    for diff in &change.layers {
        used.extend(diff.added.iter().filter_map(|b| b.asset()).map(str::to_string));
    }
    for page in change.pages.iter().flatten() {
        used.extend(page.background_asset.iter().cloned());
        for layer in &page.layers {
            used.extend(layer.blocks.iter().filter_map(|b| b.asset()).map(str::to_string));
        }
    }
    used
}

/// The manifest entries the note uses. A room's manifest keeps every attachment it
/// has had, so an unused one is left until a change uses it again.
pub fn used_entries(manifest: Vec<(String, AssetInfo)>, used: &BTreeSet<String>) -> Vec<(String, AssetInfo)> {
    manifest.into_iter().filter(|(id, _)| used.contains(id)).collect()
}

/// An attachment this window holds, described the way a room lists it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeldAsset {
    pub id: String,
    pub mime: String,
    pub size: u64,
    pub hash: String,
}

impl HeldAsset {
    /// The manifest entry for this attachment, registered by `origin`. `None`
    /// when no peer could serve it: too large, or a type a room does not accept.
    pub fn manifest_entry(self, origin: &str) -> Option<(String, AssetInfo)> {
        let info = AssetInfo {
            mime: self.mime,
            size: self.size,
            hash: self.hash,
            origin: origin.to_string(),
        };
        (info.is_valid() && servable(info.size)).then_some((self.id, info))
    }
}

/// Whether a peer will serve an attachment of this size (`MAX_ASSET_BYTES`).
pub fn servable(size: u64) -> bool {
    size <= MAX_ASSET_BYTES
}

/// Describes the attachments in `ids` that `session` holds. An id it does not
/// hold, or cannot read, is left out, as a missing attachment is.
pub fn describe_held(store: &AssetStore, session: &str, ids: &BTreeSet<String>) -> Vec<HeldAsset> {
    ids.iter()
        .filter_map(|id| {
            let (mime, bytes) = store.read(session, id).ok().flatten()?;
            Some(HeldAsset {
                id: id.clone(),
                mime,
                size: bytes.len() as u64,
                hash: asset_hash(&bytes),
            })
        })
        .collect()
}

/// `describe_held` on a blocking thread, since each attachment is read whole.
pub async fn describe_held_in(
    app: &AppHandle,
    session: String,
    ids: BTreeSet<String>,
) -> Result<Vec<HeldAsset>, String> {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        describe_held(&app.state::<AssetStore>(), &session, &ids)
    })
    .await
    .map_err(|e| format!("Attachment task failed: {e}"))
}

/// Serves one session's attachments to a room's peers. The room calls it on a
/// blocking thread, after it has checked the requester and the id.
pub struct SessionAssets {
    app: AppHandle,
    session: String,
}

impl SessionAssets {
    /// The source the room reads through, as a trait object.
    pub fn source(app: AppHandle, session: String) -> Arc<dyn AssetSource> {
        Arc::new(Self { app, session })
    }
}

impl AssetSource for SessionAssets {
    fn read_asset(&self, id: &str) -> Option<(String, Vec<u8>)> {
        self.app
            .state::<AssetStore>()
            .read(&self.session, id)
            .ok()
            .flatten()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    Queued,
    Running,
    /// Failed, and waiting for its retry.
    Waiting,
    Done,
    /// Given up after `MAX_ATTEMPTS` tries.
    Failed,
}

#[derive(Debug)]
struct Entry {
    info: AssetInfo,
    phase: Phase,
    attempts: u32,
}

/// The attachments this window has asked for, and where each one stands. It does
/// no I/O: `AssetFetcher` runs what `take_ready` hands out.
#[derive(Debug, Default)]
pub struct FetchBook {
    entries: BTreeMap<String, Entry>,
    /// Set when the caps turned an attachment away, and cleared once it is reported.
    over_cap: bool,
    /// The over-cap notice has been given for this session.
    notified: bool,
    running: usize,
}

impl FetchBook {
    /// Queues the manifest's attachments that are not held, not already pending,
    /// and within the caps. A given-up attachment is queued again. Returns how
    /// many were queued.
    pub fn plan(&mut self, manifest: &[(String, AssetInfo)], held: impl Fn(&str) -> bool) -> usize {
        // The caps count what is held or pending. Summed once here and kept up as this
        // manifest queues, so a long manifest costs no more than its length.
        let (mut live, mut live_bytes) = self.held_or_pending();
        let mut queued = 0;
        for (id, info) in manifest {
            let pending = self.entries.get(id).is_some_and(|e| e.phase != Phase::Failed);
            if pending || held(id.as_str()) || !is_valid_asset_id(id) || !info.is_valid() || !servable(info.size) {
                continue;
            }
            if live >= MAX_FETCHED_ASSETS || live_bytes.saturating_add(info.size) > MAX_FETCHED_ASSET_BYTES {
                self.over_cap = true;
                continue;
            }
            live += 1;
            live_bytes += info.size;
            queued += 1;
            // A given-up entry keeps its info and gets fresh tries.
            match self.entries.get_mut(id) {
                Some(entry) => {
                    entry.phase = Phase::Queued;
                    entry.attempts = 0;
                }
                None => {
                    self.entries.insert(
                        id.clone(),
                        Entry {
                            info: info.clone(),
                            phase: Phase::Queued,
                            attempts: 0,
                        },
                    );
                }
            }
        }
        queued
    }

    /// The attachments that count against the caps, and their bytes: stored, queued,
    /// running or waiting to retry. Only a given-up one is left out, since it holds
    /// nothing, so failures cannot use up the session's budget.
    fn held_or_pending(&self) -> (usize, u64) {
        self.entries
            .values()
            .filter(|e| e.phase != Phase::Failed)
            .fold((0, 0u64), |(n, bytes), e| (n + 1, bytes.saturating_add(e.info.size)))
    }

    /// True once when the caps have turned an attachment away, so the window is told
    /// once per session.
    pub fn take_over_cap_notice(&mut self) -> bool {
        if self.over_cap && !self.notified {
            self.notified = true;
            return true;
        }
        false
    }

    /// The queued attachments to start now, in id order, as many as
    /// `MAX_CONCURRENT_FETCHES` allows while the others run.
    pub fn take_ready(&mut self) -> Vec<String> {
        let mut started = Vec::new();
        for (id, entry) in self.entries.iter_mut() {
            if self.running + started.len() >= MAX_CONCURRENT_FETCHES {
                break;
            }
            if entry.phase == Phase::Queued {
                entry.phase = Phase::Running;
                entry.attempts += 1;
                started.push(id.clone());
            }
        }
        self.running += started.len();
        started
    }

    pub fn info(&self, id: &str) -> Option<AssetInfo> {
        self.entries.get(id).map(|e| e.info.clone())
    }

    /// Records how a running fetch ended. Returns the wait before its next try,
    /// or `None` when it is done or has used its last try.
    pub fn finished(&mut self, id: &str, ok: bool) -> Option<Duration> {
        let entry = self.entries.get_mut(id)?;
        if entry.phase != Phase::Running {
            return None;
        }
        self.running -= 1;
        if ok {
            entry.phase = Phase::Done;
            return None;
        }
        if entry.attempts >= MAX_ATTEMPTS {
            entry.phase = Phase::Failed;
            return None;
        }
        entry.phase = Phase::Waiting;
        Some(retry_wait(entry.attempts))
    }

    /// Queues an attachment whose retry wait is over.
    pub fn wake(&mut self, id: &str) {
        if let Some(entry) = self.entries.get_mut(id)
            && entry.phase == Phase::Waiting
        {
            entry.phase = Phase::Queued;
        }
    }
}

/// The wait after `attempts` failed tries: 2, 4, 8 and then 16 seconds.
fn retry_wait(attempts: u32) -> Duration {
    FIRST_RETRY * 2u32.pow(attempts - 1)
}

/// Fetches the attachments a room lists that this window lacks, and stores them
/// in the window's session. One exists per live room session.
pub struct AssetFetcher {
    app: AppHandle,
    owner: String,
    node: Arc<IrohCollabNode>,
    room: Arc<RoomShared>,
    session: String,
    book: Mutex<FetchBook>,
    stopped: AtomicBool,
}

impl AssetFetcher {
    pub fn new(
        app: AppHandle,
        owner: String,
        node: Arc<IrohCollabNode>,
        room: Arc<RoomShared>,
        session: String,
    ) -> Arc<Self> {
        Arc::new(Self {
            app,
            owner,
            node,
            room,
            session,
            book: Mutex::new(FetchBook::default()),
            stopped: AtomicBool::new(false),
        })
    }

    /// Queues what the note uses, the room lists and this window lacks, and starts
    /// what may run now. Called when the session starts and whenever the room's
    /// state changes; `used` is the note's `used_assets`.
    pub async fn refresh(self: &Arc<Self>, used: &BTreeSet<String>) {
        if self.stopped() {
            return;
        }
        let manifest = used_entries(self.room.doc().asset_manifest(), used);
        let held = self.held_ids(&manifest).await;
        let over_cap = {
            let mut book = self.book.lock().unwrap();
            book.plan(&manifest, |id| held.contains(id));
            book.take_over_cap_notice()
        };
        if over_cap {
            show_dialog_to(&self.owner, DialogType::Warning, OVER_CAP_NOTICE.to_string());
        }
        self.pump();
    }

    /// Which of the manifest's attachments this window's session holds. The probe
    /// takes the session's lock, which a save of the note can hold, so it runs on a
    /// blocking thread. If that thread fails, nothing counts as held: an attachment
    /// this window already has may then be fetched again, and `AssetStore::put` keeps
    /// the bytes it holds.
    async fn held_ids(&self, manifest: &[(String, AssetInfo)]) -> BTreeSet<String> {
        let ids: Vec<String> = manifest.iter().map(|(id, _)| id.clone()).collect();
        let app = self.app.clone();
        let session = self.session.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let store = app.state::<AssetStore>();
            ids.into_iter()
                .filter(|id| store.has(&session, id).unwrap_or(false))
                .collect()
        })
        .await
        .unwrap_or_else(|e| {
            eprintln!("Collaboration: the attachments held could not be checked: {e}");
            BTreeSet::new()
        })
    }

    /// Ends the fetches: none starts after this, and a fetch still running does not
    /// announce its attachment. Its bytes may still be stored: a session that is gone
    /// refuses them (`AssetStore::put`), and one still open keeps them for the note.
    pub fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
    }

    fn stopped(&self) -> bool {
        self.stopped.load(Ordering::SeqCst)
    }

    /// Starts the queued fetches that may run now.
    fn pump(self: &Arc<Self>) {
        if self.stopped() {
            return;
        }
        let ids = self.book.lock().unwrap().take_ready();
        for id in ids {
            let me = Arc::clone(self);
            tauri::async_runtime::spawn(async move { me.run(id).await });
        }
    }

    /// Fetches one attachment and stores it. A failed try waits, and then
    /// frees its slot for the others before it is queued again.
    async fn run(self: Arc<Self>, id: String) {
        let Some(info) = self.book.lock().unwrap().info(&id) else {
            return;
        };
        let stored = match self.node.fetch_asset(&self.room, &id, &info).await {
            Ok(bytes) => self.store(&id, &info.mime, bytes).await,
            Err(e) => Err(e.to_string()),
        };
        if self.stopped() {
            return;
        }
        match stored {
            Ok(true) => {
                self.book.lock().unwrap().finished(&id, true);
                let _ = self.app.emit_to(
                    self.owner.as_str(),
                    COLLAB_ASSET_READY_EVENT,
                    AssetReady { asset_id: id },
                );
            }
            // The session is gone (its tab closed), so there is nowhere to keep it.
            Ok(false) => {
                self.stop();
                return;
            }
            Err(_) => {
                let retry = self.book.lock().unwrap().finished(&id, false);
                // The slot is free now: the queued ones start without waiting for this retry.
                self.pump();
                if let Some(wait) = retry {
                    tokio::time::sleep(wait).await;
                    if self.stopped() {
                        return;
                    }
                    self.book.lock().unwrap().wake(&id);
                }
            }
        }
        self.pump();
    }

    async fn store(&self, id: &str, mime: &str, bytes: Vec<u8>) -> Result<bool, String> {
        let app = self.app.clone();
        let session = self.session.clone();
        let (id, mime) = (id.to_string(), mime.to_string());
        tauri::async_runtime::spawn_blocking(move || {
            app.state::<AssetStore>()
                .put(&session, &id, &mime, &bytes)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| format!("Attachment task failed: {e}"))?
    }
}

#[cfg(test)]
mod tests {
    use collab::LayerDiff;
    use common::structs::data::{Block, ImageBlock, NoteData};

    use super::*;

    fn info(size: u64) -> AssetInfo {
        AssetInfo {
            mime: "image/png".into(),
            size,
            hash: "a".repeat(64),
            origin: "host".into(),
        }
    }

    fn entries(count: usize, size: u64) -> Vec<(String, AssetInfo)> {
        (0..count).map(|i| (format!("a{i}"), info(size))).collect()
    }

    fn image(id: &str) -> Block {
        Block::Image(ImageBlock {
            id: format!("block-{id}"),
            x: 0.0,
            y: 0.0,
            width: 1.0,
            height: 1.0,
            asset: id.into(),
            crop: None,
            rotation: None,
            flip_x: None,
            flip_y: None,
            link: None,
        })
    }

    #[test]
    fn an_attachment_is_queued_once_however_often_the_room_lists_it() {
        let mut book = FetchBook::default();
        let manifest = entries(2, 1);
        assert_eq!(book.plan(&manifest, |_| false), 2);
        assert_eq!(book.plan(&manifest, |_| false), 0, "already queued");
        assert_eq!(book.held_or_pending(), (2, 2));
    }

    #[test]
    fn an_attachment_this_window_holds_is_not_queued() {
        let mut book = FetchBook::default();
        assert_eq!(book.plan(&entries(3, 1), |id| id == "a1"), 2);
        assert_eq!(book.take_ready(), vec!["a0".to_string(), "a2".to_string()]);
    }

    #[test]
    fn only_the_attachments_the_note_uses_are_fetched() {
        let used = BTreeSet::from(["a1".to_string(), "not-listed".to_string()]);
        let wanted = used_entries(entries(3, 1), &used);
        let ids: Vec<&str> = wanted.iter().map(|(id, _)| id.as_str()).collect();
        assert_eq!(ids, vec!["a1"], "a2 is listed but unused; not-listed is used but not listed");
    }

    #[test]
    fn the_count_cap_cuts_a_long_manifest() {
        let mut book = FetchBook::default();
        assert_eq!(book.plan(&entries(MAX_FETCHED_ASSETS + 44, 1), |_| false), MAX_FETCHED_ASSETS);
        assert_eq!(book.held_or_pending().0, MAX_FETCHED_ASSETS);
    }

    /// Runs every queued attachment and fails each try, until all have given up.
    fn fail_all(book: &mut FetchBook) {
        loop {
            let started = book.take_ready();
            if started.is_empty() {
                break;
            }
            for id in started {
                book.finished(&id, false);
                book.wake(&id);
            }
        }
    }

    #[test]
    fn a_given_up_attachment_frees_its_place_under_the_caps() {
        let mut book = FetchBook::default();
        assert_eq!(book.plan(&entries(MAX_FETCHED_ASSETS, 1), |_| false), MAX_FETCHED_ASSETS);
        fail_all(&mut book);
        assert_eq!(book.held_or_pending(), (0, 0), "no given-up attachment holds a place");

        // A room listing from a later change is admitted in full again.
        let next = vec![("new".to_string(), info(1))];
        assert_eq!(book.plan(&next, |_| false), 1);
        assert!(!book.take_over_cap_notice(), "nothing was turned away");
    }

    #[test]
    fn the_caps_still_hold_for_attachments_still_to_come() {
        let mut book = FetchBook::default();
        book.plan(&entries(MAX_FETCHED_ASSETS, 1), |_| false);
        let extra = [("extra".to_string(), info(1))];
        assert_eq!(book.plan(&extra, |_| false), 0);
        assert_eq!(book.held_or_pending().0, MAX_FETCHED_ASSETS);
        assert_eq!(book.take_ready().len(), MAX_CONCURRENT_FETCHES);
        // a0 arrives and keeps its place: the next one is still refused.
        assert_eq!(book.finished("a0", true), None);
        assert_eq!(book.plan(&extra, |_| false), 0, "a stored attachment still counts");
        // a1 uses its five tries; given up, it frees its place for the extra one.
        for attempt in 1..=MAX_ATTEMPTS {
            assert_eq!(book.finished("a1", false).is_none(), attempt == MAX_ATTEMPTS);
            book.wake("a1");
            book.take_ready();
        }
        assert_eq!(book.plan(&extra, |_| false), 1);
    }

    /// Starts and finishes every queued attachment successfully, until none is queued.
    fn store_all(book: &mut FetchBook) {
        loop {
            let started = book.take_ready();
            if started.is_empty() {
                break;
            }
            for id in started {
                assert_eq!(book.finished(&id, true), None);
            }
        }
    }

    #[test]
    fn a_stored_attachment_still_counts_under_the_caps() {
        let mut book = FetchBook::default();
        assert_eq!(book.plan(&entries(MAX_FETCHED_ASSETS, 1), |_| false), MAX_FETCHED_ASSETS);
        store_all(&mut book);
        assert_eq!(book.held_or_pending(), (MAX_FETCHED_ASSETS, MAX_FETCHED_ASSETS as u64));

        // The 257th is refused, and the window is told once.
        assert_eq!(book.plan(&[("extra".to_string(), info(1))], |_| false), 0);
        assert!(book.take_over_cap_notice(), "the first refusal is reported");

        // Stored bytes count too: 8 x 60 MiB fills the 512 MiB cap, so a ninth is refused.
        let mut bytes = FetchBook::default();
        let each = 60 * 1024 * 1024;
        assert_eq!(bytes.plan(&entries(8, each), |_| false), 8);
        store_all(&mut bytes);
        assert_eq!(bytes.plan(&[("ninth".to_string(), info(each))], |_| false), 0);
        assert!(bytes.take_over_cap_notice());
    }

    #[test]
    fn the_over_cap_notice_is_given_once_per_session() {
        let mut book = FetchBook::default();
        book.plan(&entries(MAX_FETCHED_ASSETS, 1), |_| false);
        assert!(!book.take_over_cap_notice(), "nothing turned away yet");
        book.plan(&[("extra-1".to_string(), info(1))], |_| false);
        assert!(book.take_over_cap_notice(), "the first refusal is reported");
        book.plan(&[("extra-2".to_string(), info(1))], |_| false);
        assert!(!book.take_over_cap_notice(), "later refusals are not reported again");
    }

    #[test]
    fn the_byte_cap_refuses_the_attachment_that_would_pass_it() {
        // Each one is within a single attachment's cap, so only the total can refuse it.
        let mut book = FetchBook::default();
        let each = 60 * 1024 * 1024;
        let manifest = entries(10, each);
        assert_eq!(book.plan(&manifest, |_| false), 8, "480 MiB fits, 540 MiB does not");
        assert_eq!(book.held_or_pending().1, 8 * each);
    }

    #[test]
    fn an_attachment_no_peer_can_serve_is_not_queued() {
        let mut book = FetchBook::default();
        let too_big = vec![("huge".to_string(), info(MAX_ASSET_BYTES + 1))];
        assert_eq!(book.plan(&too_big, |_| false), 0);
        let not_plain = vec![("../escape".to_string(), info(1))];
        assert_eq!(book.plan(&not_plain, |_| false), 0, "an id that is not plain");
        let bad_type = vec![(
            "svg".to_string(),
            AssetInfo {
                mime: "image/svg+xml".into(),
                ..info(1)
            },
        )];
        assert_eq!(book.plan(&bad_type, |_| false), 0);
    }

    #[test]
    fn at_most_three_fetches_run_at_once() {
        let mut book = FetchBook::default();
        book.plan(&entries(5, 1), |_| false);
        assert_eq!(book.take_ready().len(), MAX_CONCURRENT_FETCHES);
        assert!(book.take_ready().is_empty(), "no slot is free while three run");
        assert_eq!(book.finished("a0", true), None);
        assert_eq!(book.take_ready(), vec!["a3".to_string()], "the freed slot takes the next");
    }

    #[test]
    fn a_failed_fetch_retries_after_2_4_8_and_16_seconds_then_gives_up() {
        let mut book = FetchBook::default();
        book.plan(&entries(1, 1), |_| false);
        let mut waits = Vec::new();
        for _ in 0..MAX_ATTEMPTS {
            assert_eq!(book.take_ready(), vec!["a0".to_string()]);
            if let Some(wait) = book.finished("a0", false) {
                waits.push(wait);
                book.wake("a0");
            }
        }
        let expected: Vec<Duration> = [2, 4, 8, 16].map(Duration::from_secs).to_vec();
        assert_eq!(waits, expected);
        assert!(book.take_ready().is_empty(), "given up after five tries");
    }

    #[test]
    fn a_given_up_attachment_is_queued_again_by_the_next_manifest_without_counting_twice() {
        let mut book = FetchBook::default();
        let manifest = entries(1, 7);
        book.plan(&manifest, |_| false);
        for _ in 0..MAX_ATTEMPTS {
            book.take_ready();
            book.finished("a0", false);
            book.wake("a0");
        }
        assert_eq!(book.plan(&manifest, |_| false), 1);
        assert_eq!(book.take_ready(), vec!["a0".to_string()]);
        assert_eq!(book.held_or_pending(), (1, 7));
    }

    #[test]
    fn a_fetch_that_is_not_running_finishes_nothing() {
        let mut book = FetchBook::default();
        book.plan(&entries(1, 1), |_| false);
        assert_eq!(book.finished("a0", true), None, "queued, not running");
        assert_eq!(book.running, 0);
    }

    #[test]
    fn the_assets_a_change_brings_are_its_added_images_and_its_pages() {
        let mut page = NoteData::default().content.pages.remove(0);
        page.background_asset = Some("bg-pdf".into());
        page.layers[0].blocks.push(image("img-1"));
        let change = CollabChange {
            page_id: page.id.clone(),
            layers: vec![LayerDiff {
                layer_id: page.layers[0].id.clone(),
                removed: vec![],
                added: vec![image("img-2")],
                order: vec![],
                reordered: false,
            }],
            pages: Some(vec![page]),
        };
        assert_eq!(
            assets_in_change(&change),
            BTreeSet::from(["bg-pdf".to_string(), "img-1".to_string(), "img-2".to_string()])
        );
    }

    #[test]
    fn a_held_attachment_is_described_by_its_bytes_and_one_not_held_is_left_out() {
        let dir = std::env::temp_dir().join(format!("collab-assets-{}", uuid::Uuid::new_v4()));
        let store = AssetStore::new(dir.join("cache"));
        let session = store.create_session();
        store.put(&session, "f1", "image/png", b"abc").unwrap();

        let ids: BTreeSet<String> = ["f1", "missing"].map(String::from).into();
        let held = describe_held(&store, &session, &ids);
        assert_eq!(
            held,
            vec![HeldAsset {
                id: "f1".into(),
                mime: "image/png".into(),
                size: 3,
                hash: asset_hash(b"abc"),
            }]
        );
        let (id, entry) = held[0].clone().manifest_entry("origin-peer").unwrap();
        assert_eq!(id, "f1");
        assert!(entry.is_valid());
        assert_eq!(entry.origin, "origin-peer");

        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_size_over_the_cap_or_a_type_a_room_refuses_gives_no_manifest_entry() {
        let held = |mime: &str, size: u64| HeldAsset {
            id: "x".into(),
            mime: mime.into(),
            size,
            hash: "b".repeat(64),
        };
        assert!(held("image/png", MAX_ASSET_BYTES).manifest_entry("p").is_some(), "the cap is inclusive");
        assert!(held("image/png", MAX_ASSET_BYTES + 1).manifest_entry("p").is_none());
        assert!(held("image/svg+xml", 1).manifest_entry("p").is_none());
    }
}
