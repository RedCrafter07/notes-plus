use std::collections::HashSet;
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

use super::library_state::{DATA_LOCK, follow_moved_notebooks, load, same_path, save};
use crate::util::notebooks_transfer::{
    FolderRelation, NotebooksTransfer, check_change, copy_notebooks, notebook_names, relation, remove_originals,
};
use crate::util::{dialog::show_error, paths};
use crate::windows::WindowRegistry;

const NOTEBOOKS_DIR_KEY: &str = "notebooks_dir";
/// The custom notebooks folders ever chosen, in the order they were chosen.
const NOTEBOOKS_FOLDERS_KEY: &str = "notebooks_folders";
/// Most custom folders the list keeps. The default folder is listed on top of
/// them and not counted. Nothing is dropped to make room: a switch is refused.
const MAX_NOTEBOOKS_FOLDERS: usize = 20;

/// Cached custom notebooks folder (loaded once at startup from `data.json` and
/// updated by `change_notebooks_folder`), so callers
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

/// What the folder dialog needs to know before the folder switches.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct NotebooksFolderSummary {
    /// The chosen folder (the default folder when inspected without a target).
    pub path: String,
    /// `.rnpf` notebooks the folder already holds.
    pub target_count: u32,
    /// `.rnpf` notebooks in the current folder.
    pub current_count: u32,
    /// Notebooks of the current folder open in a tab or window.
    pub open_count: u32,
    pub relation: FolderRelation,
}

/// A notebook a transfer could not finish with.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TransferProblem {
    pub name: String,
    pub reason: String,
}

/// What a folder change did. A copy or move reports the notebooks now in the
/// new folder; a move also reports the originals it removed.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct NotebooksChange {
    pub location: NotebooksLocation,
    /// Notebooks copied into the new folder.
    pub copied: u32,
    /// Notebooks the new folder already held, identical to the old ones.
    pub present: u32,
    /// Old notebooks whose name the new folder uses for a different file. They
    /// were not transferred and stay in the old folder.
    pub conflicts: Vec<String>,
    /// Originals removed from the old folder (a move).
    pub removed: u32,
    /// Copied notebooks whose originals stayed in the old folder (a move).
    pub left: Vec<TransferProblem>,
}

/// One row of the notebooks folder list in Settings.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct NotebooksFolderEntry {
    /// The custom folder, or `None` for the default folder.
    pub path: Option<String>,
    /// The folder's last path segment; empty for the default folder, which the UI names.
    pub label: String,
    /// The folder's full path, default folder included.
    pub full_path: String,
    /// `.rnpf` notebooks in the folder, or `None` when it is missing.
    pub notebooks: Option<u32>,
    /// Whether the folder is there. A missing custom folder (an unplugged drive)
    /// is listed but cannot be chosen. The default folder is created when it is
    /// used, so it always counts as there.
    pub exists: bool,
    /// Whether the notebooks are in this folder now.
    pub active: bool,
}

fn notebook_count(dir: &Path) -> u32 {
    notebook_names(dir).map_or(0, |names| names.len() as u32)
}

fn folder_summary(app: &tauri::AppHandle, target: &Path) -> NotebooksFolderSummary {
    let current = notebooks_dir(app);
    NotebooksFolderSummary {
        path: target.to_string_lossy().into_owned(),
        target_count: notebook_count(target),
        current_count: current.as_deref().map_or(0, notebook_count),
        open_count: current
            .as_deref()
            .map_or(0, |dir| app.state::<WindowRegistry>().open_in(dir) as u32),
        relation: current
            .as_deref()
            .map_or(FolderRelation::Separate, |dir| relation(dir, target)),
    }
}

/// The folder a change or inspection names: the default one for `None`.
fn resolve_target(app: &tauri::AppHandle, target: Option<&str>) -> Result<PathBuf, String> {
    match target {
        Some(raw) => parse_custom_dir(Some(raw))
            .ok_or_else(|| "The notebooks folder must be an absolute path.".to_string()),
        None => default_notebooks_dir(app)
            .ok_or_else(|| "Application storage could not be found.".to_string()),
    }
}

/// Saves the notebooks folder (`None` for the default) and updates the cache.
/// The caller must not hold `DATA_LOCK`.
fn save_custom_dir(app: &tauri::AppHandle, dir: Option<&Path>) -> Result<(), String> {
    let value = match dir {
        Some(dir) => Some(
            dir.to_str()
                .ok_or_else(|| "The chosen folder path is not valid UTF-8.".to_string())?,
        ),
        None => None,
    };
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let store = paths::open_store(app).map_err(|e| format!("Could not save notebooks folder: {e}"))?;
    match value {
        Some(value) => store.set(NOTEBOOKS_DIR_KEY, json!(value)),
        None => {
            store.delete(NOTEBOOKS_DIR_KEY);
        }
    }
    let saved = store.save();
    store.close_resource();
    saved.map_err(|e| format!("Could not save notebooks folder: {e}"))?;
    // Still under `DATA_LOCK`: a concurrent change cannot leave the cache and
    // data.json out of step.
    *CUSTOM_NOTEBOOKS_DIR.write().unwrap_or_else(|e| e.into_inner()) = dir.map(Path::to_path_buf);
    Ok(())
}

/// Asks for a folder and says what changing to it involves. Nothing switches
/// yet: `change_notebooks_folder` does that once the user has chosen what to do
/// with the existing notebooks. `None` when the dialog was cancelled.
#[tauri::command]
#[specta::specta]
pub async fn pick_notebooks_folder(app: tauri::AppHandle) -> Option<NotebooksFolderSummary> {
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
        if chosen.to_str().is_none() {
            show_error("The chosen folder path is not valid UTF-8.".into());
            return None;
        }
        Some(folder_summary(&app, &chosen))
    })
    .await
    .ok()
    .flatten()
}

/// The summary for the default folder (`target` = None) or a chosen one, without
/// a dialog. Used when the default folder is restored.
#[tauri::command]
#[specta::specta]
pub async fn inspect_notebooks_folder(
    app: tauri::AppHandle,
    target: Option<String>,
) -> Result<NotebooksFolderSummary, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = resolve_target(&app, target.as_deref())?;
        Ok(folder_summary(&app, &path))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Switches the notebooks folder to `target` (`None` for the default), taking
/// the existing notebooks along as `transfer` says.
///
/// Copy and move copy every notebook first and switch only once all copies are
/// in place; a failed copy undoes its own files and changes nothing. A move then
/// rebases the stored paths and removes the verified originals. Keep only
/// switches. Refused for a folder inside or around the current one, and for a
/// move while a notebook of the current folder is open.
#[tauri::command]
#[specta::specta]
pub async fn change_notebooks_folder(
    app: tauri::AppHandle,
    target: Option<String>,
    transfer: NotebooksTransfer,
) -> Result<NotebooksChange, String> {
    tauri::async_runtime::spawn_blocking(move || change_folder(&app, target.as_deref(), transfer))
        .await
        .map_err(|e| e.to_string())?
}

fn change_folder(
    app: &tauri::AppHandle,
    target: Option<&str>,
    transfer: NotebooksTransfer,
) -> Result<NotebooksChange, String> {
    let current = notebooks_dir(app).ok_or_else(|| "Application storage could not be found.".to_string())?;
    let to = resolve_target(app, target)?;
    // The default folder is never listed as a custom one: choosing it is the default.
    let target = match default_notebooks_dir(app) {
        Some(default) if same_path(&default.to_string_lossy(), &to.to_string_lossy()) => None,
        _ => target,
    };
    // The default folder is created when missing. A chosen one must exist, so an
    // unplugged drive is not replaced by an empty folder.
    prepare_notebooks_dir(&to, target.is_some())?;

    let folder_relation = relation(&current, &to);
    let open = app.state::<WindowRegistry>().open_in(&current);
    check_change(folder_relation, transfer, open)?;
    if target.is_some() {
        check_room(&stored_folders(app), &to.to_string_lossy())?;
    }
    // The same folder has nothing to copy, and copying it onto itself would be wrong.
    let transfer = if folder_relation == FolderRelation::Same {
        NotebooksTransfer::Keep
    } else {
        transfer
    };

    let copy = match transfer {
        NotebooksTransfer::Keep => None,
        NotebooksTransfer::Copy | NotebooksTransfer::Move => Some(copy_notebooks(&current, &to)?),
    };

    let custom = target.map(|_| to.as_path());
    if let Err(msg) = save_custom_dir(app, custom) {
        if let Some(copy) = &copy {
            copy.undo();
        }
        return Err(msg);
    }
    if target.is_some() {
        remember_folder(app, &to.to_string_lossy());
    }

    let mut change = NotebooksChange {
        location: current_location(app),
        copied: 0,
        present: 0,
        conflicts: Vec::new(),
        removed: 0,
        left: Vec::new(),
    };
    if let Some(copy) = copy {
        change.copied = copy.placed.iter().filter(|p| p.copied).count() as u32;
        change.present = copy.placed.iter().filter(|p| !p.copied).count() as u32;
        change.conflicts = copy.conflicts;
        if transfer == NotebooksTransfer::Move {
            // Stored paths follow the copies before the originals go, so a crash
            // in between leaves lists that name files which exist.
            let moved: HashSet<String> = copy.placed.iter().map(|p| p.name.clone()).collect();
            follow_moved_notebooks(app, &current, &to, &moved);
            let left = remove_originals(&current, &to, &copy.placed);
            change.removed = (copy.placed.len() - left.len()) as u32;
            change.left = left
                .into_iter()
                .map(|(name, reason)| TransferProblem { name, reason })
                .collect();
        }
    }
    Ok(change)
}

/// Stored custom folders, read under `DATA_LOCK`.
fn stored_folders(app: &tauri::AppHandle) -> Vec<String> {
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    load(app, NOTEBOOKS_FOLDERS_KEY).unwrap_or_default()
}

/// Lists a folder the notebooks were switched to. Best effort: the next read
/// lists the folder in use anyway.
fn remember_folder(app: &tauri::AppHandle, dir: &str) {
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let list = load(app, NOTEBOOKS_FOLDERS_KEY).unwrap_or_default();
    let next = add_known(&list, dir);
    if next != list {
        save(app, NOTEBOOKS_FOLDERS_KEY, &next);
    }
}

/// `list` with `path` at the end, unless a folder with that path is in it.
fn add_known(list: &[String], path: &str) -> Vec<String> {
    let mut next = list.to_vec();
    if !next.iter().any(|p| same_path(p, path)) {
        next.push(path.to_string());
    }
    next
}

/// `list` without `path`; the other entries keep their order.
fn forget_known(list: &[String], path: &str) -> Vec<String> {
    list.iter()
        .filter(|p| !same_path(p, path))
        .cloned()
        .collect()
}

/// Refuses a new folder once the list is full. Nothing is dropped to make room.
fn check_room(list: &[String], path: &str) -> Result<(), String> {
    if list.len() < MAX_NOTEBOOKS_FOLDERS || list.iter().any(|p| same_path(p, path)) {
        return Ok(());
    }
    Err(format!(
        "The notebooks folder list is full ({MAX_NOTEBOOKS_FOLDERS} folders). Remove one from the list first."
    ))
}

/// Refuses to forget the folder the notebooks are in, and the default folder.
fn check_forget(path: &str, current: Option<&str>, default: Option<&str>) -> Result<(), String> {
    if current.is_some_and(|c| same_path(c, path)) {
        return Err(
            "The notebooks are in this folder. Switch to another folder before removing it from the list.".into(),
        );
    }
    if default.is_some_and(|d| same_path(d, path)) {
        return Err("The default folder always stays in the list.".into());
    }
    Ok(())
}

/// The rows of the folder list: the default folder first, then the stored
/// custom folders in order. `current` is the custom folder in use, if any.
fn folder_entries(
    default: Option<&Path>,
    stored: &[String],
    current: Option<&str>,
) -> Vec<NotebooksFolderEntry> {
    let mut entries = vec![NotebooksFolderEntry {
        path: None,
        label: String::new(),
        full_path: default.map(|d| d.to_string_lossy().into_owned()).unwrap_or_default(),
        notebooks: default.filter(|d| d.is_dir()).map(notebook_count),
        exists: true,
        active: current.is_none(),
    }];
    for path in stored {
        let dir = Path::new(path);
        let exists = dir.is_dir();
        entries.push(NotebooksFolderEntry {
            path: Some(path.clone()),
            label: dir
                .file_name()
                .map_or_else(|| path.clone(), |name| name.to_string_lossy().into_owned()),
            full_path: path.clone(),
            notebooks: exists.then(|| notebook_count(dir)),
            exists,
            active: current.is_some_and(|c| same_path(c, path)),
        });
    }
    entries
}

/// The folder list as Settings shows it. The folder in use is always listed,
/// so a folder chosen before the list existed appears in it once.
fn list_folders(app: &tauri::AppHandle) -> Vec<NotebooksFolderEntry> {
    let current = custom_notebooks_dir().map(|dir| dir.to_string_lossy().into_owned());
    let stored = {
        let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut list = load(app, NOTEBOOKS_FOLDERS_KEY).unwrap_or_default();
        if let Some(current) = &current {
            let next = add_known(&list, current);
            if next != list {
                save(app, NOTEBOOKS_FOLDERS_KEY, &next);
                list = next;
            }
        }
        list
    };
    folder_entries(default_notebooks_dir(app).as_deref(), &stored, current.as_deref())
}

/// The notebooks folder list: the default folder first, then the custom ones.
#[tauri::command]
#[specta::specta]
pub async fn get_notebooks_folders(app: tauri::AppHandle) -> Vec<NotebooksFolderEntry> {
    tauri::async_runtime::spawn_blocking(move || list_folders(&app))
        .await
        .unwrap_or_default()
}

/// Takes a custom folder off the list. Only the entry goes: no file is touched.
/// Refused for the folder in use and for the default folder.
#[tauri::command]
#[specta::specta]
pub async fn forget_notebooks_folder(app: tauri::AppHandle, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let current = custom_notebooks_dir().map(|dir| dir.to_string_lossy().into_owned());
        let default = default_notebooks_dir(&app).map(|dir| dir.to_string_lossy().into_owned());
        check_forget(&path, current.as_deref(), default.as_deref())?;
        let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let list = load(&app, NOTEBOOKS_FOLDERS_KEY).unwrap_or_default();
        let next = forget_known(&list, &path);
        if next != list {
            save(&app, NOTEBOOKS_FOLDERS_KEY, &next);
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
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
    use super::{
        MAX_NOTEBOOKS_FOLDERS, add_known, check_forget, check_room, checked_note_path, folder_entries, forget_known,
        parse_custom_dir, prepare_notebooks_dir,
    };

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

    #[test]
    fn lists_each_folder_once_in_the_order_chosen() {
        let list = add_known(&[], "/notes/a");
        let list = add_known(&list, "/notes/b");
        assert_eq!(list, vec!["/notes/a", "/notes/b"]);
        assert_eq!(add_known(&list, "/notes/a"), list, "a known folder keeps its place");
        assert_eq!(forget_known(&list, "/notes/a"), vec!["/notes/b"]);
        assert_eq!(forget_known(&list, "/notes/missing"), list, "an unknown folder changes nothing");
    }

    #[test]
    fn a_folder_is_listed_once_however_its_path_is_spelled() {
        let list = vec!["/notes/a".to_string()];
        assert_eq!(add_known(&list, "/notes/a"), list);
        if cfg!(windows) {
            assert_eq!(add_known(&list, r"\notes\A"), list, "Windows compares paths without case");
        }
    }

    #[test]
    fn a_full_list_refuses_a_new_folder_and_drops_nothing() {
        let full: Vec<String> = (0..MAX_NOTEBOOKS_FOLDERS).map(|i| format!("/notes/{i}")).collect();
        assert!(check_room(&full, "/notes/new").is_err());
        assert!(check_room(&full, "/notes/3").is_ok(), "a listed folder can still be chosen");
        assert!(check_room(&full[..MAX_NOTEBOOKS_FOLDERS - 1], "/notes/new").is_ok());
    }

    #[test]
    fn the_folder_in_use_and_the_default_folder_cannot_be_forgotten() {
        let default = Some("/app/notebooks");
        assert!(check_forget("/notes/a", Some("/notes/a"), default).is_err());
        assert!(check_forget("/app/notebooks", None, default).is_err());
        assert!(check_forget("/notes/b", Some("/notes/a"), default).is_ok());
        assert!(check_forget("/notes/a", None, default).is_ok(), "no longer in use");
    }

    #[test]
    fn flags_a_missing_folder_and_marks_the_one_in_use() {
        let root = std::env::temp_dir().join(format!("rn-folders-{}", uuid::Uuid::new_v4()));
        let default_dir = root.join("app").join("notebooks");
        let real = root.join("real");
        std::fs::create_dir_all(&real).unwrap();
        std::fs::write(real.join("a.rnpf"), b"").unwrap();
        std::fs::write(real.join("b.txt"), b"").unwrap();
        let real_str = real.to_string_lossy().into_owned();
        let missing_str = root.join("unplugged").to_string_lossy().into_owned();
        let stored = vec![real_str.clone(), missing_str.clone()];

        let entries = folder_entries(Some(default_dir.as_path()), &stored, Some(&real_str));
        assert_eq!(entries.len(), 3);
        assert!(entries[0].path.is_none() && entries[0].exists && !entries[0].active);
        assert_eq!(entries[0].notebooks, None, "the default folder is not created yet");
        assert_eq!(entries[1].path.as_deref(), Some(real_str.as_str()));
        assert_eq!(entries[1].label, "real");
        assert_eq!(entries[1].notebooks, Some(1), "only .rnpf files count");
        assert!(entries[1].exists && entries[1].active);
        assert!(!entries[2].exists && !entries[2].active);
        assert_eq!(entries[2].notebooks, None);
        assert_eq!(entries[2].label, "unplugged");

        let entries = folder_entries(Some(default_dir.as_path()), &stored, None);
        assert!(entries[0].active && !entries[1].active);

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
