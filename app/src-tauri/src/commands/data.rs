use std::fs::create_dir_all;
use std::path::{Path, PathBuf};
use std::sync::RwLock;

use common::io::index::{FileProblem, build_index};
use common::io::organize_index::EntryType;
use common::structs::defaults::Defaults;
use serde::{Deserialize, Serialize};
use serde_json::json;
use specta::Type;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

use super::library_state::DATA_LOCK;
use crate::util::{dialog::show_error, paths};

const NOTEBOOKS_DIR_KEY: &str = "notebooks_dir";

/// Cached custom notebooks folder (loaded once at startup from `data.json` and
/// updated by `pick_notebooks_folder` / `reset_notebooks_folder`), so callers
/// holding `DATA_LOCK` never re-enter `data.json`.
static CUSTOM_NOTEBOOKS_DIR: RwLock<Option<PathBuf>> = RwLock::new(None);

/// Loads the saved custom notebooks folder from `data.json` at app startup.
pub(crate) fn init_notebooks_dir(app: &tauri::AppHandle) {
    // The cache is set under `DATA_LOCK` like every other change to it, so the
    // lock order is the same everywhere.
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let Ok(store) = paths::open_store(app) else {
        return;
    };
    let raw = store
        .get(NOTEBOOKS_DIR_KEY)
        .and_then(|v| v.as_str().map(str::to_owned));
    store.close_resource();
    *CUSTOM_NOTEBOOKS_DIR.write().unwrap_or_else(|e| e.into_inner()) = parse_custom_dir(raw.as_deref());
}

/// Where library notebooks are stored, plus whether the platform supports
/// picking a custom folder or needs permission after a browser reload.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct NotebooksLocation {
    pub label: String,
    pub is_custom: bool,
    pub supported: bool,
    pub needs_permission: bool,
}

/// The notebooks folder: its notes as a tree, plus the files that could not
/// be read, which the Problems page lists.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Notebooks {
    pub root: EntryType,
    pub problems: Vec<FileProblem>,
}

fn default_notebooks_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    paths::data_dir(app).ok().map(|p| p.join("notebooks"))
}

fn custom_notebooks_dir() -> Option<PathBuf> {
    CUSTOM_NOTEBOOKS_DIR
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
}

fn parse_custom_dir(raw: Option<&str>) -> Option<PathBuf> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }
    let path = PathBuf::from(trimmed);
    path.is_absolute().then_some(path)
}

pub(crate) fn notebooks_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    custom_notebooks_dir().or_else(|| default_notebooks_dir(app))
}

fn prepare_notebooks_dir(path: &Path, is_custom: bool) -> Result<(), String> {
    if path.exists() && !path.is_dir() {
        return Err(format!(
            "The path {} is a file, not a folder. The notebooks could not be accessed.",
            path.display()
        ));
    }
    if !path.exists() {
        if is_custom {
            return Err(format!(
                "The notebooks folder {} does not exist. Reconnect its drive or choose another folder in Settings.",
                path.display()
            ));
        }
        create_dir_all(path).map_err(|e| format!("Could not create notebooks directory: {e}"))?;
    }
    Ok(())
}

/// Resolves and verifies the active notebooks folder for both indexing and
/// saving. Refuses to create a missing custom folder (e.g. an unplugged drive).
pub(crate) fn ensure_notebooks_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    let custom = custom_notebooks_dir();
    let is_custom = custom.is_some();
    let Some(path) = custom.or_else(|| default_notebooks_dir(app)) else {
        show_error("Application storage could not be found.".into());
        return None;
    };
    if let Err(msg) = prepare_notebooks_dir(&path, is_custom) {
        show_error(msg);
        return None;
    }
    Some(path)
}

fn current_location(app: &tauri::AppHandle) -> NotebooksLocation {
    if let Some(custom) = custom_notebooks_dir() {
        return NotebooksLocation {
            label: custom.to_string_lossy().into_owned(),
            is_custom: true,
            supported: true,
            needs_permission: false,
        };
    }
    let label = default_notebooks_dir(app)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();
    NotebooksLocation {
        label,
        is_custom: false,
        supported: true,
        needs_permission: false,
    }
}

#[tauri::command]
#[specta::specta]
pub async fn get_notebooks_location(app: tauri::AppHandle) -> NotebooksLocation {
    tauri::async_runtime::spawn_blocking(move || current_location(&app))
        .await
        .unwrap_or(NotebooksLocation {
            label: String::new(),
            is_custom: false,
            supported: true,
            needs_permission: false,
        })
}

#[tauri::command]
#[specta::specta]
pub async fn pick_notebooks_folder(app: tauri::AppHandle) -> Option<NotebooksLocation> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = app.dialog().file().set_title("Choose notebooks folder");
        if let Some(current) = notebooks_dir(&app)
            && current.is_dir()
        {
            dialog = dialog.set_directory(current);
        }
        let chosen = match dialog.blocking_pick_folder()?.into_path() {
            Ok(p) => p,
            Err(e) => {
                show_error(format!("Could not read the chosen folder path: {e}"));
                return None;
            }
        };
        if !chosen.is_dir() {
            show_error("The chosen path is not a folder.".into());
            return None;
        }
        let Some(chosen_str) = chosen.to_str() else {
            show_error("The chosen folder path is not valid UTF-8.".into());
            return None;
        };
        {
            let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
            let store = match paths::open_store(&app) {
                Ok(s) => s,
                Err(e) => {
                    show_error(format!("Could not save notebooks folder: {e}"));
                    return None;
                }
            };
            store.set(NOTEBOOKS_DIR_KEY, json!(chosen_str));
            if let Err(e) = store.save() {
                store.close_resource();
                show_error(format!("Could not save notebooks folder: {e}"));
                return None;
            }
            store.close_resource();
            // Still under `DATA_LOCK`: a concurrent pick or reset cannot leave the
            // cache and data.json out of step.
            *CUSTOM_NOTEBOOKS_DIR.write().unwrap_or_else(|e| e.into_inner()) = Some(chosen);
        }
        Some(current_location(&app))
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
#[specta::specta]
pub async fn grant_notebooks_access(app: tauri::AppHandle) -> Option<NotebooksLocation> {
    tauri::async_runtime::spawn_blocking(move || Some(current_location(&app)))
        .await
        .ok()
        .flatten()
}

#[tauri::command]
#[specta::specta]
pub async fn reset_notebooks_folder(app: tauri::AppHandle) -> NotebooksLocation {
    tauri::async_runtime::spawn_blocking(move || {
        let saved: Result<(), String> = {
            let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
            let result = match paths::open_store(&app) {
                Ok(store) => {
                    store.delete(NOTEBOOKS_DIR_KEY);
                    let res = store.save();
                    store.close_resource();
                    res.map_err(|e| format!("Could not reset notebooks folder: {e}"))
                }
                Err(e) => Err(format!("Could not reset notebooks folder: {e}")),
            };
            if result.is_ok() {
                *CUSTOM_NOTEBOOKS_DIR.write().unwrap_or_else(|e| e.into_inner()) = None;
            }
            result
        };
        if let Err(msg) = saved {
            show_error(msg);
        }
        current_location(&app)
    })
    .await
    .unwrap_or(NotebooksLocation {
        label: String::new(),
        is_custom: false,
        supported: true,
        needs_permission: false,
    })
}

#[tauri::command]
#[specta::specta]
pub fn get_defaults() -> Defaults {
    Defaults::new()
}

#[tauri::command]
#[specta::specta]
// Indexes the notes in the main notes directory
pub async fn get_notebooks(app: tauri::AppHandle) -> Option<Notebooks> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = ensure_notebooks_dir(&app)?;

        match build_index(&path) {
            // Broken files are reported, not shown as one dialog each: the
            // Problems page explains them and offers to fix them.
            Ok((success, errors)) => Some(Notebooks {
                root: EntryType::from_index(success),
                problems: errors
                    .iter()
                    .map(|(path, error)| FileProblem::new(path, error))
                    .collect(),
            }),
            Err(e) => {
                show_error(format!("Could not index notebooks: {e}"));
                None
            }
        }
    })
    .await
    .ok()
    .flatten()
}

/// Moves a note file to the system trash (Recycle Bin on Windows), so it can
/// be restored. Only `.rnpf` files inside the notebooks folder are accepted:
/// the path comes from the UI, and this must never become "delete any file".
#[tauri::command]
#[specta::specta]
pub async fn trash_note_file(app: tauri::AppHandle, path: String) -> bool {
    let Some(dir) = notebooks_dir(&app) else {
        show_error("Application storage could not be found.".into());
        return false;
    };

    tauri::async_runtime::spawn_blocking(move || match checked_note_path(&dir, Path::new(&path)) {
        Some(file) => match trash::delete(&file) {
            Ok(()) => true,
            Err(e) => {
                show_error(format!("Could not move {} to the trash: {e}", file.display()));
                false
            }
        },
        None => {
            show_error(format!("{path} is not a note in your notebooks folder."));
            false
        }
    })
    .await
    .unwrap_or(false)
}

/// The canonical path if `path` is an existing `.rnpf` file inside `dir`
/// (symlinks and `..` resolved before comparing), otherwise `None`.
pub(crate) fn checked_note_path(dir: &Path, path: &Path) -> Option<PathBuf> {
    let dir = dir.canonicalize().ok()?;
    let file = path.canonicalize().ok()?;
    let is_note = file
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("rnpf"));

    (is_note && file.is_file() && file.starts_with(&dir)).then_some(file)
}

#[cfg(test)]
mod tests {
    use super::{checked_note_path, parse_custom_dir, prepare_notebooks_dir};

    #[test]
    fn only_notes_inside_the_folder_are_accepted() {
        let root = std::env::temp_dir().join(format!("rn-trash-{}", uuid::Uuid::new_v4()));
        let dir = root.join("notebooks");
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::write(dir.join("sub/a.rnpf"), b"").unwrap();
        std::fs::write(dir.join("b.txt"), b"").unwrap();
        std::fs::write(root.join("outside.rnpf"), b"").unwrap();

        assert!(checked_note_path(&dir, &dir.join("sub/a.rnpf")).is_some());
        assert!(checked_note_path(&dir, &dir.join("b.txt")).is_none(), "not a note");
        assert!(checked_note_path(&dir, &root.join("outside.rnpf")).is_none(), "outside");
        assert!(
            checked_note_path(&dir, &dir.join("../outside.rnpf")).is_none(),
            "no escaping with .."
        );
        assert!(checked_note_path(&dir, &dir.join("missing.rnpf")).is_none());

        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn parses_custom_notebooks_dir() {
        assert_eq!(parse_custom_dir(None), None);
        assert_eq!(parse_custom_dir(Some("")), None);
        assert_eq!(parse_custom_dir(Some("   ")), None);
        assert_eq!(parse_custom_dir(Some("relative/path")), None);

        #[cfg(windows)]
        {
            assert_eq!(parse_custom_dir(Some(r"\root-relative")), None);
            assert_eq!(parse_custom_dir(Some(r"C:drive-relative")), None);
        }

        let abs = std::env::temp_dir();
        let abs_str = abs.to_str().unwrap();
        assert_eq!(parse_custom_dir(Some(&format!("  {abs_str}  "))), Some(abs));
    }

    #[test]
    fn prepares_default_and_refuses_missing_custom_folder() {
        let root = std::env::temp_dir().join(format!("rn-nbdir-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();

        let default_dir = root.join("default-notebooks");
        assert!(prepare_notebooks_dir(&default_dir, false).is_ok());
        assert!(default_dir.is_dir());

        let missing_custom = root.join("unplugged-drive");
        assert!(prepare_notebooks_dir(&missing_custom, true).is_err());
        assert!(!missing_custom.exists(), "must not create missing custom folder");

        let file_path = root.join("not-a-dir");
        std::fs::write(&file_path, b"hi").unwrap();
        assert!(prepare_notebooks_dir(&file_path, false).is_err());
        assert!(prepare_notebooks_dir(&file_path, true).is_err());

        std::fs::remove_dir_all(root).unwrap();
    }
}

/// Notes and pages matching `query` (every word; case and accents ignored),
/// by title, folder, tags, page and section names, typed text and imported
/// PDF text. At most 50 hits; see `common::io::search`.
#[tauri::command]
#[specta::specta]
pub async fn search_notes(app: tauri::AppHandle, query: String) -> Vec<common::io::search::SearchHit> {
    let Some(dir) = notebooks_dir(&app) else {
        return vec![];
    };
    tauri::async_runtime::spawn_blocking(move || app.state::<crate::search::SearchCache>().search(&dir, &query, 50))
        .await
        .unwrap_or_default()
}

/// The pages of the other notes, and of this one, that link to the note
/// `note_id`. At most 200; see `common::io::links`. Only saved notes count.
#[tauri::command]
#[specta::specta]
pub async fn note_backlinks(app: tauri::AppHandle, note_id: String) -> Vec<common::io::links::Backlink> {
    let Some(dir) = notebooks_dir(&app) else {
        return vec![];
    };
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<crate::search::SearchCache>().backlinks(&dir, &note_id, 200)
    })
    .await
    .unwrap_or_default()
}
