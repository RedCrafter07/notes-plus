use std::path::{Path, PathBuf};

use common::{
    io::{
        archive::{Rnpf, RnpfError},
        partial::{NeedsFull, SaveOutcome},
    },
    structs::data::NoteData,
};
use serde::Serialize;
use specta::Type;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_specta::Event;

use crate::{
    assets::AssetStore,
    events::Open,
    structs::{AppError, OpenData, PartialNote, ResultExt},
    util::{
        app_handle,
        dialog::{DialogType, show_dialog, show_error},
        display_error, display_error_with_path,
    },
};

#[tauri::command]
#[specta::specta]
pub async fn open_notes_dialog(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Vec<OpenData> {
    let label = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let handlers = crate::plugins::enabled_file_handlers(&app);
        let mut dialog = app.dialog().file();
        // The first filter is the one the dialog starts on, so with plugin
        // formats the combined one comes first, or their files stay hidden.
        if !handlers.is_empty() {
            let all_exts: Vec<&str> = std::iter::once("rnpf")
                .chain(handlers.iter().flat_map(|h| h.extensions.iter().map(String::as_str)))
                .collect();
            dialog = dialog.add_filter("All supported notebooks", &all_exts);
        }
        dialog = dialog.add_filter("RedNotes Plus File", &["rnpf"]);
        for h in &handlers {
            let exts: Vec<&str> = h.extensions.iter().map(String::as_str).collect();
            dialog = dialog.add_filter(&h.label, &exts);
        }
        let paths = dialog
            .set_picker_mode(tauri_plugin_dialog::PickerMode::Document)
            .blocking_pick_files();

        let paths = match paths {
            Some(p) => p,
            None => {
                show_dialog(DialogType::Warning, "Selection aborted".into());
                return vec![];
            }
        };

        let mut notes: Vec<PathBuf> = Vec::new();
        let mut foreign: Vec<PathBuf> = Vec::new();
        for f in paths {
            if let Some(p) = f.as_path() {
                if !common::util::is_rnpf(p) {
                    foreign.push(PathBuf::from(p));
                    continue;
                }
                let p_str = p.to_string_lossy();
                if crate::windows::focus_owner(&app, &p_str, Some(&label)).is_some() {
                    continue;
                }
                notes.push(PathBuf::from(p));
            }
        }

        if !foreign.is_empty() {
            crate::util::stage_foreign_files_to(&app, label, foreign);
        }

        open_paths(&notes)
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
#[specta::specta]
pub async fn open_notes(paths: Vec<String>) -> Vec<OpenData> {
    tauri::async_runtime::spawn_blocking(move || {
        let path_data: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
        open_paths(&path_data)
    })
    .await
    .unwrap_or_default()
}

/// Reads a note only to look at it (the jot page picker): not counted as
/// opened, so the recent list stays as it is. The caller closes its `assets`
/// session when done.
#[tauri::command]
#[specta::specta]
pub async fn peek_note(path: String) -> Option<OpenData> {
    tauri::async_runtime::spawn_blocking(move || match read_note(Path::new(&path), false) {
        Ok(data) => Some(data),
        Err(e) => {
            display_error_with_path(&path, e.into());
            None
        }
    })
    .await
    .ok()
    .flatten()
}

/// Opens files dropped on a window or passed on the command line, routing each
/// to its existing owner window (focusing it) or to the last-focused window.
pub fn open_and_emit(app: &AppHandle, paths: &[PathBuf]) {
    let target = app.state::<crate::windows::WindowRegistry>().target_window(app);
    open_and_emit_to(app, &target, paths);
}

/// Opens `paths` and emits `Open` events to `target_label`, unless a path is
/// already open in another window, which is focused instead. One already open
/// in the target itself is sent anyway: the tab manager switches to its tab.
pub fn open_and_emit_to(app: &AppHandle, target_label: &str, paths: &[PathBuf]) {
    let app = app.clone();
    let target = target_label.to_string();
    let paths = paths.to_vec();
    tauri::async_runtime::spawn_blocking(move || {
        let mut to_open = Vec::new();
        for p in paths {
            let p_str = p.to_string_lossy();
            if crate::windows::focus_owner(&app, &p_str, Some(&target)).is_some() {
                continue;
            }
            to_open.push(p);
        }
        for data in open_paths(&to_open) {
            Open(data)
                .emit_to(&app, target.as_str())
                .map_err(AppError::from)
                .unwrap_or_display(());
        }
    });
}

fn open_paths(paths: &[PathBuf]) -> Vec<OpenData> {
    paths
        .iter()
        .filter_map(|p| match open_single(p) {
            Ok(data) => Some(data),
            Err(e) => {
                display_error_with_path(&p.display().to_string(), e.into());
                None
            }
        })
        .collect()
}

/// Reads a note and opens an attachment session for it. Attachments stay in
/// the file and are served on demand; see `assets.rs`.
pub(crate) fn open_single(path: &Path) -> Result<OpenData, RnpfError> {
    read_note(path, true)
}

/// Reads a note and opens an attachment session for it; `opened` also puts
/// it at the top of the recent list.
fn read_note(path: &Path, opened: bool) -> Result<OpenData, RnpfError> {
    let archive = Rnpf::new(path)?;
    let data = archive.build_data()?;
    let path_str = path.to_str().ok_or(RnpfError::InvalidPath)?.to_string();
    let app = app_handle::get();
    let assets = app.state::<AssetStore>().open(path, &archive)?;
    if opened {
        crate::commands::touch_recent(app, &path_str);
    }

    Ok(OpenData {
        is_external: !crate::commands::is_in_library(app, path),
        path: path_str,
        note_data: data,
        assets,
    })
}

/// Stores a new attachment (an image or a rendered PDF page) for a note.
/// Sent once, when it is added; from then on it is served by URL and saved
/// from the cache. `id` is chosen by the frontend.
#[tauri::command]
#[specta::specta]
pub async fn add_asset(app: tauri::AppHandle, session: String, id: String, data_url: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        match app.state::<AssetStore>().add(&session, &id, &data_url) {
            Ok(()) => true,
            Err(e) => {
                display_error(e.into());
                false
            }
        }
    })
    .await
    .unwrap_or(false)
}

/// Copies attachments between notes' sessions (pages pasted into another
/// note, or kept on the page clipboard). False if any could not be copied.
#[tauri::command]
#[specta::specta]
pub async fn copy_assets(app: tauri::AppHandle, from: String, to: String, ids: Vec<String>) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        match app.state::<AssetStore>().copy(&from, &to, &ids) {
            Ok(missing) if missing.is_empty() => true,
            Ok(missing) => {
                display_error(RnpfError::MissingAsset(missing.join(", ")).into());
                false
            }
            Err(e) => {
                display_error(e.into());
                false
            }
        }
    })
    .await
    .unwrap_or(false)
}

/// Forgets a closed tab's attachments, deleting any unsaved ones.
#[tauri::command]
#[specta::specta]
pub async fn close_asset_session(app: tauri::AppHandle, session: String) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        app.state::<AssetStore>().close(&session);
    })
    .await;
}

#[tauri::command]
#[specta::specta]
pub fn new_note() -> NoteData {
    NoteData::default()
}

/// Saves over an existing file. Attachments come from the session (`assets`),
/// not from the frontend.
#[tauri::command]
#[specta::specta]
pub async fn save_note(
    app: tauri::AppHandle,
    assets: String,
    note_data: NoteData,
    path: String,
    preview: Option<String>,
) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let path = Path::new(&path);

        match save(&app, &assets, path, &note_data, preview) {
            Ok(_) => true,
            Err(e) => {
                eprintln!("An error occurred while saving a note: {e}");
                display_error(e.into());
                false
            }
        }
    })
    .await
    .unwrap_or(false)
}

fn sanitize_note_id(id: &str) -> Option<&str> {
    if id.is_empty() || id.len() > 128 {
        return None;
    }

    if id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        Some(id)
    } else {
        None
    }
}

#[tauri::command]
#[specta::specta]
pub async fn save_note_to_storage(
    app: tauri::AppHandle,
    assets: String,
    note_data: NoteData,
    preview: Option<String>,
) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = super::data::ensure_notebooks_dir(&app)?;

        let Some(safe_id) = sanitize_note_id(&note_data.meta.id) else {
            show_error(format!("'{}' is not a valid note ID", note_data.meta.id));
            return None;
        };
        let file_name = format!("{}.rnpf", safe_id);
        let full_path = path.join(file_name);

        if let Err(e) = save(&app, &assets, &full_path, &note_data, preview) {
            display_error(e.into());
            return None;
        };

        Some(full_path.to_str()?.to_string())
    })
    .await
    .ok()
    .flatten()
}

/// Save As. The session's attachments are copied from its current file and
/// cache into the new one, which becomes the session's file.
#[tauri::command]
#[specta::specta]
pub async fn save_note_dialog(
    app: tauri::AppHandle,
    assets: String,
    note_data: NoteData,
    preview: Option<String>,
) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = app
            .dialog()
            .file()
            .add_filter("RedNotes Plus File", &["rnpf"])
            .set_picker_mode(tauri_plugin_dialog::PickerMode::Document)
            .blocking_save_file()?;

        let path = match path.as_path() {
            Some(p) => p,
            None => {
                show_dialog(DialogType::Warning, "Selection aborted".into());
                return None;
            }
        };
        if let Err(e) = save(&app, &assets, path, &note_data, preview) {
            display_error(e.into());
            return None;
        };

        Some(path.to_string_lossy().into())
    })
    .await
    .ok()
    .flatten()
}

/// Saves the whole note over `path`. `preview` is a PNG data URL of the first
/// page, shown by the file browser.
fn save(
    app: &AppHandle,
    session: &str,
    path: &Path,
    note_data: &NoteData,
    preview: Option<String>,
) -> Result<(), RnpfError> {
    let store = app.state::<AssetStore>();
    save_full(&store, &AppSteps(app), session, path, note_data, preview.as_deref())
}

/// The steps every save takes besides its write, full or partial: `keep`
/// runs just before the file is replaced, and `recent` once the note is in
/// place. A save that writes nothing takes neither.
trait SaveSteps {
    fn keep(&self, path: &Path);
    fn recent(&self, path: &Path);
}

/// The app's save steps: a version of the file as it was, and the recent list.
struct AppSteps<'a>(&'a AppHandle);

impl SaveSteps for AppSteps<'_> {
    fn keep(&self, path: &Path) {
        crate::commands::keep_version(self.0, path, false);
    }

    fn recent(&self, path: &Path) {
        crate::commands::touch_recent(self.0, &path.to_string_lossy());
    }
}

/// Runs one save's write with the steps around it. `write` gets the `keep`
/// step to call just before the file is replaced; `recent` runs when `wrote`
/// says the note was written.
fn with_save_steps<T>(
    steps: &impl SaveSteps,
    path: &Path,
    write: impl FnOnce(&dyn Fn()) -> Result<T, RnpfError>,
    wrote: impl FnOnce(&T) -> bool,
) -> Result<T, RnpfError> {
    let keep = || steps.keep(path);
    let result = write(&keep)?;
    if wrote(&result) {
        steps.recent(path);
    }
    Ok(result)
}

fn save_full(
    store: &AssetStore,
    steps: &impl SaveSteps,
    session: &str,
    path: &Path,
    note_data: &NoteData,
    preview: Option<&str>,
) -> Result<(), RnpfError> {
    with_save_steps(
        steps,
        path,
        |keep| store.save(session, path, note_data, preview, keep),
        |_| true,
    )
}

fn save_partial(
    store: &AssetStore,
    steps: &impl SaveSteps,
    session: &str,
    path: &Path,
    input: PartialNote,
    preview: Option<String>,
) -> Result<SaveOutcome, RnpfError> {
    with_save_steps(
        steps,
        path,
        |keep| store.save_pages(session, path, input, preview, keep),
        |outcome| matches!(outcome, SaveOutcome::Saved { .. }),
    )
}

/// What `save_note_pages` did. `NeedsFull` wrote nothing: the caller saves
/// the whole note instead. `Failed` was already shown to the user, as
/// `save_note` shows its own failures.
#[derive(Debug, Serialize, Type)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum PagesSaveResult {
    Saved,
    NeedsFull { reason: NeedsFull },
    Failed,
}

/// Saves only the pages that changed, copying the rest from the file (see
/// `AssetStore::save_pages`). Its file must be the one this session last read
/// or wrote; otherwise the result is `NeedsFull`, and the caller saves the
/// whole note with `save_note`, `save_note_to_storage` or `save_note_dialog`.
#[tauri::command]
#[specta::specta]
pub async fn save_note_pages(
    app: tauri::AppHandle,
    assets: String,
    input: PartialNote,
    path: String,
    preview: Option<String>,
) -> PagesSaveResult {
    tauri::async_runtime::spawn_blocking(move || {
        let path = Path::new(&path);
        let store = app.state::<AssetStore>();

        match save_partial(&store, &AppSteps(&app), &assets, path, input, preview) {
            Ok(SaveOutcome::Saved { .. }) => PagesSaveResult::Saved,
            Ok(SaveOutcome::NeedsFull(reason)) => PagesSaveResult::NeedsFull { reason },
            Err(e) => {
                eprintln!("An error occurred while saving a note: {e}");
                display_error(e.into());
                PagesSaveResult::Failed
            }
        }
    })
    .await
    .unwrap_or(PagesSaveResult::Failed)
}

/// Whether `path` is a note in the notebooks folder (a library note) rather
/// than an external file. For a tab whose file changed (Save As).
#[tauri::command]
#[specta::specta]
pub async fn is_library_note(app: tauri::AppHandle, path: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || crate::commands::is_in_library(&app, Path::new(&path)))
        .await
        .unwrap_or(false)
}

/// "Share .rnpf…": asks where to save, then writes `note_data` (a clean
/// copy the frontend prepared: fresh id, view reset, private details left
/// out) with the attachments it uses. The tab's own file is untouched.
/// The copy carries no study progress: `state.cards` is cleared here too.
#[tauri::command]
#[specta::specta]
pub async fn share_note(
    app: tauri::AppHandle,
    assets: String,
    mut note_data: NoteData,
    preview: Option<String>,
    file_name: String,
) -> Option<String> {
    note_data.state.cards.clear();
    tauri::async_runtime::spawn_blocking(move || {
        let path = app
            .dialog()
            .file()
            .add_filter("RedNotes Plus File", &["rnpf"])
            .set_file_name(file_name)
            .blocking_save_file()?;
        let path = path.as_path()?;
        if let Err(e) = app
            .state::<AssetStore>()
            .write_copy(&assets, path, &note_data, preview.as_deref())
        {
            display_error(e.into());
            return None;
        }
        Some(path.to_string_lossy().into())
    })
    .await
    .ok()
    .flatten()
}

/// Serializes `note_data` (with its used attachments from `assets`) into `.rnpf`
/// archive bytes and returns them as base64, for embedding inside exported
/// PDF/PNG/SVG files. Leaves the tab's own file untouched. Study progress is
/// left out, as in `share_note`.
#[tauri::command]
#[specta::specta]
pub async fn pack_note_bytes(
    app: tauri::AppHandle,
    assets: String,
    mut note_data: NoteData,
) -> Option<String> {
    use base64::{Engine, engine::general_purpose::STANDARD as BASE64};

    note_data.state.cards.clear();
    tauri::async_runtime::spawn_blocking(move || {
        let tmp = std::env::temp_dir().join(format!("rednotes-embed-{}.rnpf", uuid::Uuid::new_v4()));
        let res = app
            .state::<AssetStore>()
            .write_copy(&assets, &tmp, &note_data, None)
            .and_then(|()| std::fs::read(&tmp).map_err(RnpfError::from));
        let _ = std::fs::remove_file(&tmp);
        match res {
            Ok(bytes) => Some(BASE64.encode(bytes)),
            Err(e) => {
                display_error(e.into());
                None
            }
        }
    })
    .await
    .ok()
    .flatten()
}

/// Opens an `.rnpf` archive extracted from an exported PDF/PNG/SVG as a fresh
/// unsaved editable notebook (with a new `meta.id` and its own asset session).
#[tauri::command]
#[specta::specta]
pub async fn open_embedded_note(app: tauri::AppHandle, data_base64: String) -> Option<OpenData> {
    use base64::{Engine, engine::general_purpose::STANDARD as BASE64};

    tauri::async_runtime::spawn_blocking(move || {
        let bytes = match BASE64.decode(data_base64) {
            Ok(b) => b,
            Err(e) => {
                show_error(format!("Could not decode embedded notebook: {e}"));
                return None;
            }
        };
        let cache_dir = crate::util::paths::cache_dir(&app)
            .unwrap_or_else(|_| std::env::temp_dir())
            .join("embedded");
        let _ = std::fs::create_dir_all(&cache_dir);
        let tmp = cache_dir.join(format!("{}.rnpf", uuid::Uuid::new_v4()));
        if let Err(e) = std::fs::write(&tmp, bytes) {
            show_error(format!("Could not stage embedded notebook: {e}"));
            return None;
        }
        let archive = match Rnpf::new(&tmp) {
            Ok(a) => a,
            Err(e) => {
                display_error(e.into());
                return None;
            }
        };
        let mut data = match archive.build_data() {
            Ok(d) => d,
            Err(e) => {
                display_error(e.into());
                return None;
            }
        };
        let assets = match app.state::<AssetStore>().open(&tmp, &archive) {
            Ok(s) => s,
            Err(e) => {
                display_error(e.into());
                return None;
            }
        };
        // Fresh id + empty path so the opened notebook is unsaved and never overwrites
        // an existing library note. External: not in the library until saved there,
        // which the editor's banner offers.
        data.meta.id = uuid::Uuid::new_v4().to_string();
        Some(OpenData {
            is_external: true,
            path: String::new(),
            note_data: data,
            assets,
        })
    })
    .await
    .ok()
    .flatten()
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use common::structs::data::{Meta, Page, State};

    use super::*;

    /// Counts the save steps, and keeps the file's bytes as each `keep` saw them.
    #[derive(Default)]
    struct Counting {
        keeps: RefCell<Vec<Vec<u8>>>,
        recents: RefCell<usize>,
    }

    impl SaveSteps for Counting {
        fn keep(&self, path: &Path) {
            self.keeps.borrow_mut().push(std::fs::read(path).unwrap_or_default());
        }

        fn recent(&self, _path: &Path) {
            *self.recents.borrow_mut() += 1;
        }
    }

    fn page(id: &str) -> Page {
        Page {
            id: id.into(),
            ..Page::default()
        }
    }

    fn partial(changed: Vec<Page>) -> PartialNote {
        PartialNote {
            meta: Meta::new("Partial".into()),
            state: State::default(),
            page_order: changed.iter().map(|p| p.id.clone()).collect(),
            changed,
        }
    }

    /// A partial save keeps a version and lists the note, as a whole save
    /// does, and a save that writes nothing does neither.
    #[test]
    fn partial_and_whole_saves_take_the_same_steps() {
        let dir = std::env::temp_dir().join(format!("notes-steps-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let store = AssetStore::new(dir.join("cache"));
        let steps = Counting::default();
        let path = dir.join("note.rnpf");

        let first = store.create_session();
        let mut note = NoteData::default();
        note.content.pages = vec![page("p0")];
        save_full(&store, &steps, &first, &path, &note, None).unwrap();
        assert_eq!(steps.keeps.borrow().len(), 1, "a whole save keeps once");
        assert_eq!(*steps.recents.borrow(), 1);

        let opened = store.open(&path, &Rnpf::new(&path).unwrap()).unwrap();
        let before = std::fs::read(&path).unwrap();
        let outcome = save_partial(&store, &steps, &opened, &path, partial(vec![page("p0")]), None).unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        assert_eq!(steps.keeps.borrow().len(), 2, "a partial save keeps once too");
        assert_eq!(steps.keeps.borrow()[1], before, "the version is the file as it was");
        assert_eq!(*steps.recents.borrow(), 2);

        let unknown = store.create_session();
        let outcome = save_partial(&store, &steps, &unknown, &path, partial(vec![page("p0")]), None).unwrap();
        assert_eq!(outcome, SaveOutcome::NeedsFull(NeedsFull::UnknownRevision));
        assert_eq!(steps.keeps.borrow().len(), 2, "a refused save keeps nothing");
        assert_eq!(*steps.recents.borrow(), 2, "and lists nothing");
        let _ = std::fs::remove_dir_all(dir);
    }
}
