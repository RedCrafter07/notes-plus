//! Attachments (images, PDF page renders) of the notes open in tabs.
//!
//! They can add up to hundreds of MB, so they never travel to the frontend
//! as data and are never all in memory. The webviews load each one by URL
//! (`rnasset://localhost/<session>/<asset id>`, see `respond`), and Rust
//! reads it on demand from where it lives:
//!
//! - in the note's file, for attachments it was saved with, or
//! - in a cache file (`<app cache>/assets/<session>/<id>`), for new ones
//!   (`add`), for ones a shared room sent to this window (`put`), and for ones
//!   a save dropped from the file because nothing used them any more, which
//!   undo may still bring back.
//!
//! Each open tab has a session: its id is in the URLs and in every save, so
//! saving needs no attachment data from the frontend at all.

use std::{
    collections::{BTreeMap, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, RwLock},
};

use collab::wire::MAX_ASSET_BYTES;
use common::{
    io::{
        archive::{AssetFile, AssetSources, Rnpf, RnpfError, decode_data_url, is_valid_asset_id},
        partial::{NeedsFull, PagesSave, SaveOutcome},
    },
    structs::data::NoteData,
};
use tauri::http::{Request, Response, StatusCode, header};

use crate::structs::PartialNote;

pub const SCHEME: &str = "rnasset";

pub struct AssetStore {
    cache: PathBuf,
    sessions: Mutex<HashMap<String, Arc<SessionSlot>>>,
}

#[derive(Default)]
struct SessionSlot {
    /// Shared by concurrent readers, exclusive during save so Windows never
    /// hits a sharing violation when replacing the archive and a reader cannot
    /// miss an asset being moved to the cache. Always acquired before `state`.
    io: RwLock<()>,
    state: Mutex<Session>,
}

#[derive(Default)]
struct Session {
    /// The note's file, once it has one.
    file: Option<PathBuf>,
    /// The manifest revision of `file` as this session last read or wrote it.
    /// A partial save is checked against it, and only for `file`. `None` when
    /// unknown (an older file, or a note never written), so the save is full.
    revision: Option<String>,
    /// What `file` holds: asset id -> mime type.
    in_file: BTreeMap<String, String>,
    /// Attachments held in cache files. Checked before `file`.
    cached: BTreeMap<String, AssetFile>,
}

/// Where to read one attachment from, taken under the lock and read without.
enum Location {
    Cache(AssetFile),
    File(PathBuf, String),
}

/// Ids end up in file paths and URLs, so they must be plain.
fn valid_id(id: &str) -> Result<&str, RnpfError> {
    is_valid_asset_id(id)
        .then_some(id)
        .ok_or(RnpfError::InvalidAsset)
}

impl AssetStore {
    /// Starts with an empty cache: whatever a previous run left there
    /// belonged to notes that were never saved.
    pub fn new(cache: PathBuf) -> Self {
        let _ = fs::remove_dir_all(&cache);
        Self {
            cache,
            sessions: Mutex::default(),
        }
    }

    /// The session, created empty on first use (new notes get their id from
    /// the frontend and only reach Rust once they gain an attachment or are
    /// saved).
    fn session(&self, id: &str) -> Result<Arc<SessionSlot>, RnpfError> {
        valid_id(id)?;
        let mut sessions = self.sessions.lock().unwrap();
        Ok(sessions.entry(id.to_string()).or_default().clone())
    }

    /// The session if it is still open. Unlike `session`, never creates one:
    /// a closed session must not come back when a late write or read arrives.
    fn existing(&self, id: &str) -> Option<Arc<SessionSlot>> {
        self.sessions.lock().unwrap().get(id).cloned()
    }

    /// A session for a note opened from `file`. Returns its id.
    pub fn open(&self, file: &Path, archive: &Rnpf) -> Result<String, RnpfError> {
        let id = uuid::Uuid::new_v4().to_string();
        let mut in_file = archive.asset_index()?;
        in_file.retain(|asset_id, _| is_valid_asset_id(asset_id));
        let session = Session {
            file: Some(file.to_path_buf()),
            revision: archive.revision()?,
            in_file,
            cached: BTreeMap::new(),
        };
        let slot = SessionSlot {
            io: RwLock::new(()),
            state: Mutex::new(session),
        };
        self.sessions
            .lock()
            .unwrap()
            .insert(id.clone(), Arc::new(slot));
        Ok(id)
    }

    /// A new, empty session for a room this window joined: its attachments
    /// arrive over the network and are stored with `put`.
    pub fn create_session(&self) -> String {
        let id = uuid::Uuid::new_v4().to_string();
        self.sessions
            .lock()
            .unwrap()
            .insert(id.clone(), Arc::new(SessionSlot::default()));
        id
    }

    /// Forgets a session (its tab was closed) and deletes its cache files.
    pub fn close(&self, session: &str) {
        if valid_id(session).is_err() {
            return;
        }
        self.sessions.lock().unwrap().remove(session);
        let _ = fs::remove_dir_all(self.cache.join(session));
    }

    fn cache_file(&self, session: &str, id: &str, mime: &str, bytes: &[u8]) -> Result<AssetFile, RnpfError> {
        valid_id(session)?;
        valid_id(id)?;
        let dir = self.cache.join(session);
        fs::create_dir_all(&dir)?;
        let path = dir.join(id);
        fs::write(&path, bytes)?;
        Ok(AssetFile {
            mime: mime.to_string(),
            path,
        })
    }

    /// Stores a new attachment, sent once as a data URL when it is added.
    pub fn add(&self, session: &str, id: &str, data_url: &str) -> Result<(), RnpfError> {
        valid_id(session)?;
        valid_id(id)?;
        let (mime, bytes) = decode_data_url(data_url)?;
        let file = self.cache_file(session, id, mime, &bytes)?;
        self.session(session)?
            .state
            .lock()
            .unwrap()
            .cached
            .insert(id.to_string(), file);
        Ok(())
    }

    /// Copies attachments from one session into another's cache (pages
    /// copied between notes). Ids stay the same; they are UUIDs. Returns the
    /// ids `from` does not have.
    pub fn copy(&self, from: &str, to: &str, ids: &[String]) -> Result<Vec<String>, RnpfError> {
        valid_id(from)?;
        valid_id(to)?;
        let mut missing = Vec::new();
        for id in ids {
            let Some((mime, bytes)) = self.read(from, id)? else {
                missing.push(id.clone());
                continue;
            };
            let file = self.cache_file(to, id, &mime, &bytes)?;
            self.session(to)?
                .state
                .lock()
                .unwrap()
                .cached
                .insert(id.clone(), file);
        }
        Ok(missing)
    }

    /// Stores a file from disk (a dropped image or PDF) without sending it
    /// through the webview.
    pub fn add_file(&self, session: &str, id: &str, path: &Path, mime: &str) -> Result<(), RnpfError> {
        valid_id(session)?;
        valid_id(id)?;
        let dir = self.cache.join(session);
        fs::create_dir_all(&dir)?;
        let target = dir.join(id);
        fs::copy(path, &target)?;
        let file = AssetFile {
            mime: mime.to_string(),
            path: target,
        };
        self.session(session)?
            .state
            .lock()
            .unwrap()
            .cached
            .insert(id.to_string(), file);
        Ok(())
    }

    /// Whether the session holds the attachment, in a cache file or the
    /// note's file. Reads no bytes; a closed session holds nothing.
    pub fn has(&self, session: &str, id: &str) -> Result<bool, RnpfError> {
        valid_id(session)?;
        valid_id(id)?;
        let Some(slot) = self.existing(session) else {
            return Ok(false);
        };
        let s = slot.state.lock().unwrap();
        Ok(s.cached.contains_key(id) || s.in_file.contains_key(id))
    }

    /// Stores an attachment a shared room sent (`collab_assets`), in the
    /// session's cache. The caller has checked the bytes against the room's
    /// record. An id the session already holds keeps its bytes: nothing is
    /// written, and the result is still true. Returns false, and writes nothing,
    /// when the session is closed.
    pub fn put(&self, session: &str, id: &str, mime: &str, bytes: &[u8]) -> Result<bool, RnpfError> {
        valid_id(session)?;
        valid_id(id)?;
        if bytes.len() as u64 > MAX_ASSET_BYTES {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                format!("An attachment of {} bytes is over the {MAX_ASSET_BYTES} byte limit.", bytes.len()),
            )
            .into());
        }
        let Some(slot) = self.existing(session) else {
            return Ok(false);
        };
        // Checked and written under the session's state lock, so two puts of one id
        // cannot both pass the check, and `save` cannot move a file out from under it.
        let mut s = slot.state.lock().unwrap();
        if s.cached.contains_key(id) || s.in_file.contains_key(id) {
            return Ok(true);
        }
        let file = self.cache_file(session, id, mime, bytes)?;
        // `close` may have run while the bytes were written: nothing may stay
        // behind for a session that is gone.
        if self.existing(session).is_none() {
            let _ = fs::remove_dir_all(self.cache.join(session));
            return Ok(false);
        }
        s.cached.insert(id.to_string(), file);
        Ok(true)
    }

    /// One attachment's mime type and bytes, if the session has it. Reads serve
    /// URLs and peers, so an unknown or closed session is answered with nothing
    /// and never gets an entry of its own.
    pub fn read(&self, session: &str, id: &str) -> Result<Option<(String, Vec<u8>)>, RnpfError> {
        valid_id(session)?;
        valid_id(id)?;
        let Some(slot) = self.existing(session) else {
            return Ok(None);
        };
        let _io = slot.io.read().unwrap();
        let location = {
            let s = slot.state.lock().unwrap();
            if let Some(f) = s.cached.get(id) {
                Location::Cache(f.clone())
            } else if let (Some(file), Some(mime)) = (&s.file, s.in_file.get(id)) {
                Location::File(file.clone(), mime.clone())
            } else {
                return Ok(None);
            }
        };

        Ok(match location {
            Location::Cache(f) => Some((f.mime, fs::read(f.path)?)),
            Location::File(path, mime) => Rnpf::new(&path)?.asset(id)?.map(|b| (mime, b)),
        })
    }

    /// Writes the session's note to `path` (its own file, a new one for a
    /// first save, or another one for Save As), with every attachment it uses.
    /// `keep` runs just before the write, while the file still holds what it
    /// held (the version history keeps it there).
    pub fn save(
        &self,
        session: &str,
        path: &Path,
        note: &NoteData,
        preview: Option<&str>,
        keep: impl FnOnce(),
    ) -> Result<(), RnpfError> {
        let slot = self.session(session)?;
        let _io = slot.io.write().unwrap();
        let mut s = slot.state.lock().unwrap();
        let used = note.used_assets();

        // Attachments nothing uses any more are left out of the new file.
        // Keep a copy, so undo can still bring back what used them.
        if let Some(file) = s.file.clone() {
            let dropped: Vec<(String, String)> = s
                .in_file
                .iter()
                .filter(|(id, _)| !used.contains(*id) && !s.cached.contains_key(*id))
                .map(|(id, mime)| (id.clone(), mime.clone()))
                .collect();
            if !dropped.is_empty() {
                let archive = Rnpf::new(&file)?;
                for (id, mime) in dropped {
                    if !is_valid_asset_id(&id) {
                        continue;
                    }
                    if let Some(bytes) = archive.asset(&id)? {
                        let f = self.cache_file(session, &id, &mime, &bytes)?;
                        s.cached.insert(id, f);
                    }
                }
            }
        }

        let sources = AssetSources {
            files: &s.cached,
            archive: s.file.as_deref(),
        };
        keep();
        let revision = Rnpf::create_from_data_revised(path, note, preview, sources)?;

        // `path` now holds every used attachment: those no longer need a
        // cache file.
        let mut in_file = BTreeMap::new();
        for id in used {
            let mime = match s.cached.remove(&id) {
                Some(f) => {
                    let _ = fs::remove_file(&f.path);
                    f.mime
                }
                None => match s.in_file.get(&id) {
                    Some(m) => m.clone(),
                    None => continue,
                },
            };
            in_file.insert(id, mime);
        }
        s.in_file = in_file;
        s.file = Some(path.to_path_buf());
        s.revision = Some(revision);
        Ok(())
    }

    /// A partial save of the session's note to `path`: `Rnpf::save_pages_with`
    /// writes the pages `input` changes and copies the rest from the file. It
    /// is checked against the revision this session last read or wrote of
    /// `path`, so a file saved since then is never merged into: the result is
    /// `NeedsFull` and nothing is written. The same goes for a session that
    /// has no revision for `path`.
    ///
    /// `keep` runs once the new file is complete, before it replaces the note,
    /// and only for a save that writes. Attachments the note drops are copied
    /// into the session's cache from the file, as `save` does, so undo can
    /// still bring them back. A failed save changes nothing.
    pub fn save_pages(
        &self,
        session: &str,
        path: &Path,
        input: PartialNote,
        preview: Option<String>,
        keep: impl FnOnce(),
    ) -> Result<SaveOutcome, RnpfError> {
        let Some(slot) = self.existing(session) else {
            return Ok(SaveOutcome::NeedsFull(NeedsFull::UnknownRevision));
        };
        let _io = slot.io.write().unwrap();
        let mut s = slot.state.lock().unwrap();
        // The revision only means something for the file it was read from.
        let Some(expected_revision) = s.revision.clone().filter(|_| s.file.as_deref() == Some(path)) else {
            return Ok(SaveOutcome::NeedsFull(NeedsFull::UnknownRevision));
        };
        let save = PagesSave {
            meta: input.meta,
            state: input.state,
            page_order: input.page_order,
            changed: input.changed,
            expected_revision,
            preview,
        };

        // Filled by the hook, which runs only for a save that writes, and
        // applied to the session once the file is in place.
        let mut copies: Vec<(String, AssetFile)> = Vec::new();
        let mut next_in_file: BTreeMap<String, String> = BTreeMap::new();
        let mut from_cache: Vec<String> = Vec::new();
        let outcome = Rnpf::save_pages_with(path, &save, &s.cached, |used| {
            keep();
            let dropped: Vec<(String, String)> = s
                .in_file
                .iter()
                .filter(|(id, _)| !used.contains(*id) && !s.cached.contains_key(*id))
                .map(|(id, mime)| (id.clone(), mime.clone()))
                .collect();
            if !dropped.is_empty() {
                let archive = Rnpf::new(path)?;
                for (id, mime) in dropped {
                    if !is_valid_asset_id(&id) {
                        continue;
                    }
                    if let Some(bytes) = archive.asset(&id)? {
                        copies.push((id.clone(), self.cache_file(session, &id, &mime, &bytes)?));
                    }
                }
            }
            for id in used {
                if let Some(f) = s.cached.get(id) {
                    next_in_file.insert(id.clone(), f.mime.clone());
                    from_cache.push(id.clone());
                } else if let Some(mime) = s.in_file.get(id) {
                    next_in_file.insert(id.clone(), mime.clone());
                }
            }
            Ok(())
        });
        let outcome = match outcome {
            Ok(outcome) => outcome,
            Err(e) => {
                for (_, file) in &copies {
                    let _ = fs::remove_file(&file.path);
                }
                return Err(e);
            }
        };

        if let SaveOutcome::Saved { revision } = &outcome {
            for id in from_cache {
                if let Some(f) = s.cached.remove(&id) {
                    let _ = fs::remove_file(&f.path);
                }
            }
            s.cached.extend(copies);
            s.in_file = next_in_file;
            s.revision = Some(revision.clone());
        }
        Ok(outcome)
    }

    /// Writes `note` to `path` with the session's attachments, as `save`
    /// does, but leaves the session as it is: its file stays the note's
    /// file (a shared copy is not where the note lives). Only attachments
    /// `note` uses are written, so a copy of some pages carries only theirs.
    pub fn write_copy(
        &self,
        session: &str,
        path: &Path,
        note: &NoteData,
        preview: Option<&str>,
    ) -> Result<(), RnpfError> {
        let slot = self.session(session)?;
        let _io = slot.io.read().unwrap();
        let s = slot.state.lock().unwrap();
        let sources = AssetSources {
            files: &s.cached,
            archive: s.file.as_deref(),
        };
        Rnpf::create_from_data(path, note, preview, sources)
    }

    /// Answers `rnasset://localhost/<session>/<asset id>`.
    pub fn respond(&self, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
        let path = request.uri().path().trim_start_matches('/');
        let found = path
            .split_once('/')
            .map(|(session, id)| self.read(session, id));

        let response = Response::builder()
            // The editor's origin differs from this scheme's; canvases that
            // draw these images must stay exportable (toDataURL).
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
        match found {
            Some(Ok(Some((mime, bytes)))) => response
                .header(header::CONTENT_TYPE, mime)
                // An id's content never changes, and sessions are not reused.
                .header(header::CACHE_CONTROL, "max-age=31536000, immutable")
                .body(bytes),
            Some(Err(e)) => response
                .status(StatusCode::INTERNAL_SERVER_ERROR)
                .body(e.to_string().into_bytes()),
            _ => response.status(StatusCode::NOT_FOUND).body(Vec::new()),
        }
        .unwrap_or_else(|_| Response::new(Vec::new()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use common::structs::data::{Block, ImageBlock, Meta, Page, State};

    fn note_with_images(ids: &[&str]) -> NoteData {
        let mut note = NoteData::default();
        for id in ids {
            note.content.pages[0]
                .layers
                .last_mut()
                .unwrap()
                .blocks
                .push(Block::Image(ImageBlock {
                    id: format!("block-{id}"),
                    x: 0.0,
                    y: 0.0,
                    width: 1.0,
                    height: 1.0,
                    asset: (*id).into(),
                    crop: None,
                    rotation: None,
                    flip_x: None,
                    flip_y: None,
                    link: None,
                }));
        }
        note
    }

    #[test]
    fn keeps_dropped_attachments_for_undo() {
        let dir = std::env::temp_dir().join(format!("assets-test-{}", uuid::Uuid::new_v4()));
        let store = AssetStore::new(dir.join("cache"));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("note.rnpf");
        let png = "data:image/png;base64,aGk=";

        store.add("s1", "a", png).unwrap();
        store.add("s1", "b", png).unwrap();
        store.save("s1", &path, &note_with_images(&["a", "b"]), None, || {}).unwrap();
        assert!(!dir.join("cache/s1/a").exists(), "saved, so no cache file");
        assert_eq!(store.read("s1", "a").unwrap().unwrap().1, b"hi", "served from the file");

        // "b" deleted: the file drops it, the session keeps it.
        store.save("s1", &path, &note_with_images(&["a"]), None, || {}).unwrap();
        assert_eq!(Rnpf::new(&path).unwrap().asset("b").unwrap(), None);
        assert_eq!(store.read("s1", "b").unwrap().unwrap().1, b"hi");

        // Undo: "b" is used again and goes back into the file.
        store.save("s1", &path, &note_with_images(&["a", "b"]), None, || {}).unwrap();
        assert_eq!(Rnpf::new(&path).unwrap().asset("b").unwrap().as_deref(), Some(&b"hi"[..]));

        // Reopened in a new session, everything is served from the file.
        let s2 = store.open(&path, &Rnpf::new(&path).unwrap()).unwrap();
        assert_eq!(store.read(&s2, "b").unwrap().unwrap().0, "image/png");

        // Copied into another session (pages pasted into another note):
        // served from there, and saved with that note.
        let missing = store.copy(&s2, "s3", &["a".into(), "nope".into()]).unwrap();
        assert_eq!(missing, vec!["nope".to_string()]);
        assert_eq!(store.read("s3", "a").unwrap().unwrap().1, b"hi");
        let other = dir.join("other.rnpf");
        store.save("s3", &other, &note_with_images(&["a"]), None, || {}).unwrap();
        assert_eq!(Rnpf::new(&other).unwrap().asset("a").unwrap().as_deref(), Some(&b"hi"[..]));

        store.close("s1");
        assert!(!dir.join("cache/s1").exists());
        assert!(store.read("../x", "a").is_err(), "ids are validated");
        assert!(store.add("../escape", "pwn", png).is_err(), "session is validated before write");
        assert!(!dir.join("cache").join("escape").exists(), "rejected session must not write to disk");
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_fetched_attachment_is_held_served_and_saved_like_an_added_one() {
        let dir = std::env::temp_dir().join(format!("assets-put-{}", uuid::Uuid::new_v4()));
        let store = AssetStore::new(dir.join("cache"));
        let session = store.create_session();
        assert!(!store.has(&session, "f1").unwrap());

        assert!(store.put(&session, "f1", "image/png", b"abc").unwrap());
        assert!(store.has(&session, "f1").unwrap());
        assert_eq!(
            store.read(&session, "f1").unwrap(),
            Some(("image/png".into(), b"abc".to_vec()))
        );

        let path = dir.join("note.rnpf");
        store.save(&session, &path, &note_with_images(&["f1"]), None, || {}).unwrap();
        assert_eq!(
            Rnpf::new(&path).unwrap().asset("f1").unwrap().as_deref(),
            Some(&b"abc"[..])
        );
        assert!(store.has(&session, "f1").unwrap(), "still held, now in the note's file");
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_closed_session_stores_nothing_and_ids_are_checked_first() {
        let dir = std::env::temp_dir().join(format!("assets-closed-{}", uuid::Uuid::new_v4()));
        let store = AssetStore::new(dir.join("cache"));
        let session = store.create_session();
        store.close(&session);
        assert!(!store.put(&session, "f1", "image/png", b"abc").unwrap(), "the tab is gone");
        assert!(!store.has(&session, "f1").unwrap());
        assert!(!dir.join("cache").join(&session).exists(), "nothing is left behind");
        assert!(
            store.put(&session, "../escape", "image/png", b"x").is_err(),
            "the id is checked before the session is looked up"
        );

        let open = store.create_session();
        assert!(store.put(&open, "../escape", "image/png", b"x").is_err());
        assert!(store.put("../session", "f1", "image/png", b"x").is_err());
        assert!(store.has(&open, "a/b").is_err());
        // A cache file for "../escape" under this session would land in `cache/escape`.
        assert!(!dir.join("cache").join("escape").exists(), "a bad id writes nothing");
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn reading_an_unknown_session_leaves_no_entry_behind() {
        let dir = std::env::temp_dir().join(format!("assets-read-{}", uuid::Uuid::new_v4()));
        let store = AssetStore::new(dir.join("cache"));
        let made_up = uuid::Uuid::new_v4().to_string();

        // A request for an attachment of a session that was never opened, or was closed.
        assert_eq!(store.read(&made_up, "f1").unwrap(), None);
        let request = Request::builder()
            .uri(format!("rnasset://localhost/{made_up}/f1"))
            .body(Vec::new())
            .unwrap();
        assert_eq!(store.respond(&request).status(), StatusCode::NOT_FOUND);
        assert!(!store.sessions.lock().unwrap().contains_key(&made_up));

        let closed = store.create_session();
        store.close(&closed);
        assert_eq!(store.read(&closed, "f1").unwrap(), None);
        assert!(!store.sessions.lock().unwrap().contains_key(&closed));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_fetched_attachment_over_the_cap_is_refused_and_writes_nothing() {
        let dir = std::env::temp_dir().join(format!("assets-cap-{}", uuid::Uuid::new_v4()));
        let store = AssetStore::new(dir.join("cache"));
        let session = store.create_session();
        let too_big = vec![0u8; MAX_ASSET_BYTES as usize + 1];

        assert!(store.put(&session, "f1", "image/png", &too_big).is_err());
        assert!(!store.has(&session, "f1").unwrap());
        assert!(!dir.join("cache").join(&session).join("f1").exists(), "nothing is written");
        // The cap is inclusive: a value of exactly the cap is kept.
        assert!(store.put(&session, "f2", "image/png", &too_big[1..]).unwrap());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_held_attachment_keeps_its_bytes_when_a_peer_sends_others() {
        let dir = std::env::temp_dir().join(format!("assets-keep-{}", uuid::Uuid::new_v4()));
        let store = AssetStore::new(dir.join("cache"));
        let session = store.create_session();

        assert!(store.put(&session, "f1", "image/png", b"abc").unwrap());
        // A second put of the same id is not an error and does not replace the bytes.
        assert!(store.put(&session, "f1", "image/jpeg", b"xyz").unwrap());
        assert_eq!(
            store.read(&session, "f1").unwrap(),
            Some(("image/png".into(), b"abc".to_vec()))
        );
        let _ = fs::remove_dir_all(dir);
    }

    const PNG: &str = "data:image/png;base64,aGk=";

    fn note_of(pages: Vec<Page>) -> NoteData {
        let mut note = NoteData::default();
        note.meta.title = "Partial".into();
        note.content.pages = pages;
        note
    }

    /// A page with one image block, or none.
    fn page_with(id: &str, asset: Option<&str>) -> Page {
        let mut page = Page {
            id: id.into(),
            name: format!("Page {id}"),
            ..Page::default()
        };
        if let Some(asset) = asset {
            page.layers.last_mut().unwrap().blocks = vec![Block::Image(ImageBlock {
                id: format!("block-{id}"),
                x: 0.0,
                y: 0.0,
                width: 1.0,
                height: 1.0,
                asset: asset.into(),
                crop: None,
                rotation: None,
                flip_x: None,
                flip_y: None,
                link: None,
            })];
        }
        page
    }

    fn partial(order: &[&str], changed: Vec<Page>) -> PartialNote {
        PartialNote {
            meta: Meta::new("Partial".into()),
            state: State::default(),
            page_order: order.iter().map(|id| id.to_string()).collect(),
            changed,
        }
    }

    fn revision_of(path: &Path) -> String {
        Rnpf::new(path).unwrap().revision().unwrap().unwrap()
    }

    fn pages_json(path: &Path) -> serde_json::Value {
        serde_json::to_value(Rnpf::new(path).unwrap().get_data().unwrap().pages).unwrap()
    }

    /// Files in `dir` left behind by an interrupted write.
    fn temp_files(dir: &Path) -> usize {
        fs::read_dir(dir)
            .unwrap()
            .filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().contains(".tmp-"))
            .count()
    }

    fn test_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("{name}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_partial_save_needs_a_full_save_without_a_revision_for_the_file() {
        let dir = test_dir("assets-partial-unknown");
        let store = AssetStore::new(dir.join("cache"));
        let path = dir.join("note.rnpf");

        // A note never saved or opened has no revision, so nothing is written.
        let new = store.create_session();
        store.add(&new, "a", PNG).unwrap();
        let outcome = store
            .save_pages(&new, &path, partial(&["p0"], vec![page_with("p0", Some("a"))]), None, || {
                panic!("keep runs only for a save that writes")
            })
            .unwrap();
        assert_eq!(outcome, SaveOutcome::NeedsFull(NeedsFull::UnknownRevision));
        assert!(!path.exists(), "nothing is written");
        assert_eq!(temp_files(&dir), 0);

        // A byte copy of the file it saved has the same revision, but the
        // revision only counts for the file the session read or wrote.
        let s1 = store.create_session();
        store.add(&s1, "a", PNG).unwrap();
        store.save(&s1, &path, &note_of(vec![page_with("p0", Some("a"))]), None, || {}).unwrap();
        let copy = dir.join("copy.rnpf");
        fs::copy(&path, &copy).unwrap();
        let before = fs::read(&copy).unwrap();
        let outcome = store
            .save_pages(&s1, &copy, partial(&["p0"], vec![page_with("p0", Some("a"))]), None, || {
                panic!("keep runs only for a save that writes")
            })
            .unwrap();
        assert_eq!(outcome, SaveOutcome::NeedsFull(NeedsFull::UnknownRevision));
        assert_eq!(fs::read(&copy).unwrap(), before, "the other file is untouched");
        let _ = fs::remove_dir_all(dir);
    }

    /// A partial save of an opened note writes the changed page, keeps the
    /// rest, and reads back as the note a full save would have written.
    #[test]
    fn a_partial_save_of_an_opened_note_reads_back_as_the_whole_note() {
        let dir = test_dir("assets-partial-open");
        let store = AssetStore::new(dir.join("cache"));
        let path = dir.join("note.rnpf");

        let s1 = store.create_session();
        store.add(&s1, "a", PNG).unwrap();
        store
            .save(&s1, &path, &note_of(vec![page_with("p0", None), page_with("p1", Some("a")), page_with("p2", None)]), None, || {})
            .unwrap();

        let s2 = store.open(&path, &Rnpf::new(&path).unwrap()).unwrap();
        store.add(&s2, "b", PNG).unwrap();
        // The pages as the file holds them: the unchanged ones must come out as they are.
        let before = Rnpf::new(&path).unwrap().get_data().unwrap().pages;
        let changed = page_with("p1", Some("b"));
        let outcome = store
            .save_pages(&s2, &path, partial(&["p0", "p1", "p2"], vec![changed.clone()]), None, || {})
            .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");

        let expected = note_of(vec![before[0].clone(), changed, before[2].clone()]);
        let full = dir.join("full.rnpf");
        Rnpf::create_from_data(&full, &expected, None, AssetSources::archive(&path)).unwrap();
        assert_eq!(pages_json(&path), pages_json(&full));
        let saved = Rnpf::new(&path).unwrap();
        assert_eq!(saved.asset_index().unwrap().keys().collect::<Vec<_>>(), [&"b".to_string()]);
        assert_eq!(saved.asset("b").unwrap().as_deref(), Some(&b"hi"[..]));
        assert_eq!(store.read(&s2, "b").unwrap().unwrap().1, b"hi", "now served from the file");
        assert_eq!(store.read(&s2, "a").unwrap().unwrap().1, b"hi", "a dropped attachment stays for undo");
        let _ = fs::remove_dir_all(dir);
    }

    /// Each save hands the file's new revision to the next one: partial, then
    /// partial again, a whole save, then partial.
    #[test]
    fn each_save_hands_its_revision_to_the_next() {
        let dir = test_dir("assets-partial-chain");
        let store = AssetStore::new(dir.join("cache"));
        let path = dir.join("note.rnpf");
        let s = store.create_session();
        store.add(&s, "a", PNG).unwrap();
        store.add(&s, "b", PNG).unwrap();
        let mut revisions = Vec::new();

        store
            .save(&s, &path, &note_of(vec![page_with("p0", Some("a")), page_with("p1", None)]), None, || {})
            .unwrap();
        revisions.push(revision_of(&path));

        let outcome = store
            .save_pages(&s, &path, partial(&["p0", "p1"], vec![page_with("p1", Some("b"))]), None, || {})
            .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        revisions.push(revision_of(&path));

        let outcome = store
            .save_pages(&s, &path, partial(&["p0", "p1"], vec![page_with("p0", None)]), None, || {})
            .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        revisions.push(revision_of(&path));

        store
            .save(&s, &path, &note_of(vec![page_with("p0", Some("a")), page_with("p1", Some("b"))]), None, || {})
            .unwrap();
        revisions.push(revision_of(&path));

        let outcome = store
            .save_pages(&s, &path, partial(&["p0", "p1"], vec![page_with("p0", None)]), None, || {})
            .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        revisions.push(revision_of(&path));

        let distinct: std::collections::HashSet<_> = revisions.iter().collect();
        assert_eq!(distinct.len(), revisions.len(), "every save has a revision of its own");
        let _ = fs::remove_dir_all(dir);
    }

    /// A file saved by another writer since this session read it is never
    /// merged into: the partial save is refused and the file stays as the
    /// other writer left it.
    #[test]
    fn a_partial_save_is_not_merged_into_a_file_saved_since_it_was_read() {
        let dir = test_dir("assets-partial-changed");
        let store = AssetStore::new(dir.join("cache"));
        let path = dir.join("note.rnpf");
        let s1 = store.create_session();
        store.add(&s1, "a", PNG).unwrap();
        store
            .save(&s1, &path, &note_of(vec![page_with("p0", Some("a")), page_with("p1", None)]), None, || {})
            .unwrap();

        // The other writer keeps "a" in the file, so this window's whole save
        // below can still take it from there.
        let other = store.open(&path, &Rnpf::new(&path).unwrap()).unwrap();
        store
            .save(&other, &path, &note_of(vec![page_with("x0", Some("a"))]), None, || {})
            .unwrap();
        let after_other = fs::read(&path).unwrap();

        let outcome = store
            .save_pages(&s1, &path, partial(&["p0", "p1"], vec![page_with("p1", Some("a"))]), None, || {
                panic!("keep runs only for a save that writes")
            })
            .unwrap();
        assert_eq!(outcome, SaveOutcome::NeedsFull(NeedsFull::RevisionChanged));
        assert_eq!(fs::read(&path).unwrap(), after_other, "the other writer's note is untouched");
        assert_eq!(temp_files(&dir), 0);

        // Whole saves go on as before, and the session is current again.
        store
            .save(&s1, &path, &note_of(vec![page_with("p0", Some("a"))]), None, || {})
            .unwrap();
        let outcome = store
            .save_pages(&s1, &path, partial(&["p0"], vec![page_with("p0", None)]), None, || {})
            .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        let _ = fs::remove_dir_all(dir);
    }

    /// A missing attachment fails the save before anything is written: the
    /// note, its temp files and the session's revision are as they were.
    #[test]
    fn a_partial_save_with_a_missing_attachment_leaves_the_note_and_its_revision() {
        let dir = test_dir("assets-partial-missing");
        let store = AssetStore::new(dir.join("cache"));
        let path = dir.join("note.rnpf");
        let s1 = store.create_session();
        store.add(&s1, "a", PNG).unwrap();
        store
            .save(&s1, &path, &note_of(vec![page_with("p0", Some("a"))]), None, || {})
            .unwrap();
        let before = fs::read(&path).unwrap();

        let err = store
            .save_pages(&s1, &path, partial(&["p0"], vec![page_with("p0", Some("zz"))]), None, || {
                panic!("keep runs only for a save that writes")
            })
            .unwrap_err();
        assert!(matches!(err, RnpfError::MissingAsset(ref id) if id == "zz"), "{err:?}");
        assert_eq!(fs::read(&path).unwrap(), before);
        assert_eq!(temp_files(&dir), 0);

        let outcome = store
            .save_pages(&s1, &path, partial(&["p0"], vec![page_with("p0", None)]), None, || {})
            .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        let _ = fs::remove_dir_all(dir);
    }

    /// An attachment a partial save drops is kept in the session's cache, so
    /// an undo that uses it again can save it.
    #[test]
    fn a_partial_save_keeps_the_attachments_it_drops_for_undo() {
        let dir = test_dir("assets-partial-undo");
        let store = AssetStore::new(dir.join("cache"));
        let path = dir.join("note.rnpf");
        let s1 = store.create_session();
        store.add(&s1, "a", PNG).unwrap();
        store
            .save(&s1, &path, &note_of(vec![page_with("p0", Some("a"))]), None, || {})
            .unwrap();

        let outcome = store
            .save_pages(&s1, &path, partial(&["p0"], vec![page_with("p0", None)]), None, || {})
            .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        assert_eq!(Rnpf::new(&path).unwrap().asset("a").unwrap(), None);
        assert_eq!(store.read(&s1, "a").unwrap().unwrap().1, b"hi");

        let outcome = store
            .save_pages(&s1, &path, partial(&["p0"], vec![page_with("p0", Some("a"))]), None, || {})
            .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        assert_eq!(Rnpf::new(&path).unwrap().asset("a").unwrap().as_deref(), Some(&b"hi"[..]));
        let _ = fs::remove_dir_all(dir);
    }

    /// `keep` runs once, just before the note is replaced, and only for a save
    /// that writes: a refused or failed save never keeps a version.
    #[test]
    fn keep_runs_just_before_the_replace_and_only_for_a_save_that_writes() {
        let dir = test_dir("assets-partial-keep");
        let store = AssetStore::new(dir.join("cache"));
        let path = dir.join("note.rnpf");
        let s1 = store.create_session();
        store.add(&s1, "a", PNG).unwrap();
        store
            .save(&s1, &path, &note_of(vec![page_with("p0", Some("a"))]), None, || {})
            .unwrap();
        let before = fs::read(&path).unwrap();

        let unknown = store.create_session();
        let outcome = store
            .save_pages(&unknown, &path, partial(&["p0"], vec![]), None, || {
                panic!("keep runs only for a save that writes")
            })
            .unwrap();
        assert_eq!(outcome, SaveOutcome::NeedsFull(NeedsFull::UnknownRevision));

        let err = store
            .save_pages(&s1, &path, partial(&["p0"], vec![page_with("p0", Some("zz"))]), None, || {
                panic!("keep runs only for a save that writes")
            })
            .unwrap_err();
        assert!(matches!(err, RnpfError::MissingAsset(_)), "{err:?}");

        let mut seen: Option<Vec<u8>> = None;
        let outcome = store
            .save_pages(&s1, &path, partial(&["p0"], vec![page_with("p0", None)]), None, || {
                seen = Some(fs::read(&path).unwrap());
            })
            .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        assert_eq!(seen, Some(before), "keep saw the file as it was");
        let _ = fs::remove_dir_all(dir);
    }
}
