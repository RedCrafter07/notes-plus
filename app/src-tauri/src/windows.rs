use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::commands;

/// Label prefix of the editor windows spawned after `main` (`spawn_window_with`).
/// `plugins::is_editor_label` relies on it, so the two must not drift apart.
pub const EDITOR_LABEL_PREFIX: &str = "win-";

/// Event emitted to a window when a linked-note topology change occurs
/// (a new mirror became ready, a mirror left, or ownership was promoted).
pub const LINK_LIFECYCLE_EVENT: &str = "note-link-lifecycle";

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LinkLifecyclePayload {
    /// Sent to the owner when a newly spawned mirror window is ready for the initial snapshot.
    MirrorReady { note_id: String, mirror: String },
    /// Sent to the owner when a mirror closes its tab/window.
    MirrorLeft { note_id: String, mirror: String },
    /// Sent to the newly promoted owner when the previous owner closed.
    Promoted { note_id: String, mirrors: Vec<String> },
    /// Sent to remaining mirrors when ownership moved to a new window.
    OwnerChanged { note_id: String, owner: String },
}

/// A file a window holds open. The owner compares its tab paths exactly, so
/// `path` is the spelling the owner registered, whatever spelling a lookup used.
#[derive(Clone, Debug, PartialEq)]
pub struct OpenFile {
    pub label: String,
    pub path: String,
}

#[derive(Clone, Debug)]
struct NoteGroup {
    owner: String,
    mirrors: Vec<String>,
    /// File path (if any) so `open_files` ownership transfers on promotion.
    path: Option<String>,
}

#[derive(Clone, Debug)]
struct PendingLinked {
    note_id: String,
    owner: String,
}

/// Tracks open notebook files per window, the last focused editor window,
/// linked-note window groups (with owner promotion), and pending opens for
/// newly spawned windows before they finish loading.
#[derive(Default)]
pub struct WindowRegistry {
    state: Mutex<RegistryInner>,
}

#[derive(Default)]
struct RegistryInner {
    /// Canonical file path -> the window holding that notebook open (the owner).
    open_files: HashMap<String, OpenFile>,
    /// Label of the last focused non-audience window.
    last_focused: Option<String>,
    /// Paths to open once a newly created window calls `ready()`.
    pending: HashMap<String, Vec<PathBuf>>,
    /// Active linked-note groups keyed by `note_id`.
    linked: HashMap<String, NoteGroup>,
    /// Newly spawned mirror windows waiting to call `ready()`.
    pending_linked: HashMap<String, PendingLinked>,
}

static NEXT_WINDOW_ID: AtomicU64 = AtomicU64::new(1);

fn normalize_path(path: &str) -> String {
    std::fs::canonicalize(path)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| path.to_string())
}

impl WindowRegistry {
    pub fn set_focused(&self, label: &str) {
        if label == commands::AUDIENCE {
            return;
        }
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        s.last_focused = Some(label.to_string());
    }

    pub fn target_window(&self, app: &AppHandle) -> String {
        let s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(ref lbl) = s.last_focused
            && app.get_webview_window(lbl).is_some()
        {
            return lbl.clone();
        }
        if app.get_webview_window("main").is_some() {
            return "main".to_string();
        }
        app.webview_windows()
            .keys()
            .find(|l| l.as_str() != commands::AUDIENCE)
            .cloned()
            .unwrap_or_else(|| "main".to_string())
    }

    pub fn register_file(&self, label: &str, path: &str) {
        if path.is_empty() {
            return;
        }
        let key = normalize_path(path);
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let file = OpenFile {
            label: label.to_string(),
            path: path.to_string(),
        };
        s.open_files.insert(key, file);
    }

    pub fn unregister_file(&self, label: &str, path: &str) {
        if path.is_empty() {
            return;
        }
        let key = normalize_path(path);
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if s.open_files.get(&key).is_some_and(|f| f.label == label) {
            s.open_files.remove(&key);
        }
    }

    pub fn owner_of(&self, path: &str) -> Option<OpenFile> {
        if path.is_empty() {
            return None;
        }
        let key = normalize_path(path);
        let s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        s.open_files.get(&key).cloned()
    }

    /// How many notebooks directly in `dir` are open in some window (tab or
    /// linked note). A move must wait until this is zero.
    pub fn open_in(&self, dir: &Path) -> usize {
        let dir = std::fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
        let s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        s.open_files
            .keys()
            .filter(|key| Path::new(key).parent() == Some(dir.as_path()))
            .count()
    }

    /// Registers a new mirror window for `note_id` owned by `owner_label`.
    pub fn add_mirror(&self, note_id: &str, owner_label: &str, mirror_label: &str, path: Option<String>) {
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let group = s
            .linked
            .entry(note_id.to_string())
            .or_insert_with(|| NoteGroup {
                owner: owner_label.to_string(),
                mirrors: Vec::new(),
                path: path.clone(),
            });
        if group.path.is_none() && path.is_some() {
            group.path = path;
        }
        let effective_owner = group.owner.clone();
        if !group.mirrors.iter().any(|m| m == mirror_label) {
            group.mirrors.push(mirror_label.to_string());
        }
        s.pending_linked.insert(
            mirror_label.to_string(),
            PendingLinked {
                note_id: note_id.to_string(),
                owner: effective_owner,
            },
        );
    }

    /// Updates the stored file path for a linked note (e.g. after first save or Save As).
    pub fn update_linked_path(&self, note_id: &str, path: &str) {
        if path.is_empty() {
            return;
        }
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(group) = s.linked.get_mut(note_id) {
            group.path = Some(path.to_string());
        }
    }

    /// Called when a window finishes loading (`ready()`). Returns `(note_id, owner)`
    /// if this window was spawned as a linked mirror.
    pub fn take_pending_linked(&self, label: &str) -> Option<(String, String)> {
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let pending = s.pending_linked.remove(label)?;
        // Read current owner in case ownership was promoted while the mirror was starting.
        let owner = s
            .linked
            .get(&pending.note_id)
            .map(|g| g.owner.clone())
            .unwrap_or(pending.owner);
        Some((pending.note_id, owner))
    }

    /// Removes `label` from `note_id`'s linked group. If `label` was the owner
    /// and at least one mirror remains, promotes the first mirror to owner.
    /// Returns `true` if another window still holds `note_id` open (so the
    /// shared `AssetStore` session must NOT be closed).
    pub fn leave_linked(&self, app: &AppHandle, label: &str, note_id: &str) -> bool {
        let events_to_emit = {
            let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
            let Some(group) = s.linked.get_mut(note_id) else {
                return false;
            };
            let mut events: Vec<(String, LinkLifecyclePayload)> = Vec::new();
            let still_alive;

            if group.owner == label {
                if group.mirrors.is_empty() {
                    s.linked.remove(note_id);
                    still_alive = false;
                } else {
                    let new_owner = group.mirrors.remove(0);
                    let remaining = group.mirrors.clone();
                    let path = group.path.clone();
                    group.owner = new_owner.clone();
                    if let Some(ref p) = path {
                        let key = normalize_path(p);
                        let file = OpenFile {
                            label: new_owner.clone(),
                            path: p.clone(),
                        };
                        s.open_files.insert(key, file);
                    }
                    events.push((
                        new_owner.clone(),
                        LinkLifecyclePayload::Promoted {
                            note_id: note_id.to_string(),
                            mirrors: remaining.clone(),
                        },
                    ));
                    for m in remaining {
                        events.push((
                            m,
                            LinkLifecyclePayload::OwnerChanged {
                                note_id: note_id.to_string(),
                                owner: new_owner.clone(),
                            },
                        ));
                    }
                    still_alive = true;
                }
            } else if let Some(pos) = group.mirrors.iter().position(|m| m == label) {
                group.mirrors.remove(pos);
                let owner = group.owner.clone();
                events.push((
                    owner,
                    LinkLifecyclePayload::MirrorLeft {
                        note_id: note_id.to_string(),
                        mirror: label.to_string(),
                    },
                ));
                still_alive = true;
            } else {
                still_alive = false;
            }
            (still_alive, events)
        };

        for (target, payload) in events_to_emit.1 {
            let _ = app.emit_to(&target, LINK_LIFECYCLE_EVENT, payload);
        }
        events_to_emit.0
    }

    pub fn on_window_destroyed(&self, app: &AppHandle, label: &str) {
        let affected_notes: Vec<String> = {
            let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
            s.open_files.retain(|_, v| v.label != label);
            s.pending.remove(label);
            s.pending_linked.remove(label);
            if s.last_focused.as_deref() == Some(label) {
                s.last_focused = None;
            }
            s.linked
                .iter()
                .filter(|(_, g)| g.owner == label || g.mirrors.iter().any(|m| m == label))
                .map(|(id, _)| id.clone())
                .collect()
        };

        for note_id in affected_notes {
            self.leave_linked(app, label, &note_id);
        }
    }

    pub fn queue_for_window(&self, label: &str, path: PathBuf) {
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        s.pending.entry(label.to_string()).or_default().push(path);
    }

    pub fn take_pending(&self, label: &str) -> Vec<PathBuf> {
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        s.pending.remove(label).unwrap_or_default()
    }
}

/// Spawns a new editor window with the same config and title-bar setting as `main`.
pub fn spawn_editor_window(app: &AppHandle, open_path: Option<PathBuf>) -> tauri::Result<String> {
    spawn_window_with(app, |label| {
        if let Some(path) = open_path {
            app.state::<WindowRegistry>().queue_for_window(label, path);
        }
    })
}

/// Spawns a new editor window registered as a linked mirror for `note_id`
/// *before* the webview starts loading, avoiding any `ready()` race condition.
pub fn spawn_linked_window(
    app: &AppHandle,
    note_id: &str,
    owner_label: &str,
    path: Option<String>,
) -> tauri::Result<String> {
    spawn_window_with(app, |label| {
        app.state::<WindowRegistry>()
            .add_mirror(note_id, owner_label, label, path);
    })
}

fn spawn_window_with<F: FnOnce(&str)>(app: &AppHandle, before_build: F) -> tauri::Result<String> {
    let mut config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .expect("no main window in tauri.conf.json")
        .clone();

    let label = format!("{EDITOR_LABEL_PREFIX}{}", NEXT_WINDOW_ID.fetch_add(1, Ordering::SeqCst));
    config.label = label.clone();

    before_build(&label);

    let builder = tauri::WebviewWindowBuilder::from_config(app, &config)?;
    #[cfg(desktop)]
    let builder = builder.decorations(commands::load_settings(app).system_title_bar);
    #[cfg(desktop)]
    let builder = if let Some(dir) = crate::util::paths::webview_data_dir() {
        builder.data_directory(dir)
    } else {
        builder
    };
    match builder.build() {
        Ok(window) => {
            crate::util::pinch::enable(&window);
            crate::util::stylus::watch(&window);
        }
        Err(e) => {
            app.state::<WindowRegistry>().on_window_destroyed(app, &label);
            return Err(e);
        }
    }

    Ok(label)
}

/// Focuses the window currently holding `path` open, if it exists and is not
/// `except_label`. Returns that window's file, as its owner registered it.
pub fn focus_owner(app: &AppHandle, path: &str, except_label: Option<&str>) -> Option<OpenFile> {
    let owner = app.state::<WindowRegistry>().owner_of(path)?;
    if except_label == Some(owner.label.as_str()) {
        return None;
    }
    if let Some(win) = app.get_webview_window(&owner.label) {
        let _ = win.unminimize();
        let _ = win.set_focus();
        Some(owner)
    } else {
        app.state::<WindowRegistry>().on_window_destroyed(app, &owner.label);
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A file registered under one spelling is found under another, and the
    /// owner's spelling comes back, so the owner's exact path match still works.
    #[test]
    fn a_lookup_by_another_spelling_returns_the_registered_one() {
        let dir = std::env::temp_dir().join(format!("rn-windows-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("note.rnpf");
        std::fs::write(&file, b"x").unwrap();
        let registered = format!("{}/./note.rnpf", dir.to_string_lossy());
        let lookup = file.to_string_lossy().into_owned();
        assert_ne!(registered, lookup);

        let reg = WindowRegistry::default();
        reg.register_file("win-1", &registered);
        assert_eq!(
            reg.owner_of(&lookup),
            Some(OpenFile { label: "win-1".into(), path: registered.clone() })
        );
        assert_eq!(reg.owner_of(&registered).map(|f| f.path), Some(registered.clone()));

        // Only the owner can give the file up.
        reg.unregister_file("win-2", &lookup);
        assert!(reg.owner_of(&lookup).is_some());
        reg.unregister_file("win-1", &lookup);
        assert!(reg.owner_of(&lookup).is_none());

        std::fs::remove_dir_all(dir).unwrap();
    }
}
