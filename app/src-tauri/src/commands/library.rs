//! Managing notebooks from the dashboard: rename, move to a folder, tags,
//! cover, duplicate, rename a folder. Every path comes from the UI, so each one is
//! checked to be an existing `.rnpf` inside the notebooks folder first.
//!
//! Notes that are open in a tab are changed in the tab instead (by the
//! frontend), so the tab's next save cannot overwrite the change.

use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};

use common::{
    io::{
        archive::{
            AssetBytes, AssetSources, MAX_COVER_BYTES, Rnpf, RnpfError, decode_data_url,
            is_cover_mime,
        },
        index::{build_index, normalize_folder},
    },
    structs::data::{NoteCover, is_valid_cover_color, is_valid_cover_icon, normalize_cover_text},
};
use serde::Deserialize;
use specta::Type;
use tauri::Manager;

use super::data::{checked_note_path, notebooks_dir};
use crate::{
    util::dialog::show_error,
    windows::{OpenFile, WindowRegistry},
};

/// The checked path of a note, or `None` after telling the user why not.
fn note(app: &tauri::AppHandle, path: &str) -> Option<PathBuf> {
    let Some(dir) = notebooks_dir(app) else {
        show_error("Application storage could not be found.".into());
        return None;
    };
    let checked = checked_note_path(&dir, Path::new(path));
    if checked.is_none() {
        show_error(format!("{path} is not a note in your notebooks folder."));
    }
    checked
}

fn report(result: Result<(), RnpfError>, what: &str) -> bool {
    match result {
        Ok(()) => true,
        Err(e) => {
            show_error(format!("Could not {what}: {e}"));
            false
        }
    }
}

/// Shown when a cover change is refused for a note another window has open.
/// The same words as the frontend's `LINKED_COVER`.
const OTHER_WINDOW: &str = "Close this notebook's other windows first, then change its cover.";

/// The window that holds `path` open, when it is another window than `caller`
/// and still exists (`alive`). A stale entry must not block the cover for good.
fn held_elsewhere(
    registry: &WindowRegistry,
    path: &str,
    caller: &str,
    alive: impl Fn(&str) -> bool,
) -> Option<OpenFile> {
    let owner = registry.owner_of(path)?;
    (owner.label != caller && alive(&owner.label)).then_some(owner)
}

#[tauri::command]
#[specta::specta]
pub async fn rename_note(app: tauri::AppHandle, path: String, title: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let title = title.trim().to_string();
        if title.is_empty() {
            return false;
        }
        let Some(file) = note(&app, &path) else {
            return false;
        };
        report(Rnpf::update_meta(&file, |m| m.title = title), "rename the note")
    })
    .await
    .unwrap_or(false)
}

/// Replaces a note's tags (cleaned up by `normalize_tags`).
#[tauri::command]
#[specta::specta]
pub async fn set_note_tags(app: tauri::AppHandle, path: String, tags: Vec<String>) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = note(&app, &path) else {
            return false;
        };
        let tags = common::structs::data::normalize_tags(tags);
        report(Rnpf::update_meta(&file, |m| m.tags = tags), "change the tags")
    })
    .await
    .unwrap_or(false)
}

/// What `set_note_cover` does with the cover picture.
#[derive(Debug, Deserialize, Type)]
#[serde(tag = "kind")]
pub enum CoverPicture {
    Keep,
    Remove,
    /// A `data:image/jpeg;base64,...` URL, already cropped and downscaled.
    Replace { data_url: String },
}

/// The cover's text and look as the caller sends them. Each part replaces the
/// stored one, so `None` clears it; a caller that keeps a part sends it again.
#[derive(Debug, Deserialize, Type)]
pub struct CoverStyle {
    /// A palette key or `None`.
    pub color: Option<String>,
    pub title: Option<String>,
    pub subtitle: Option<String>,
    /// A Tabler icon name or `None`.
    pub icon: Option<String>,
}

/// Sets the cover of a note that is not open in a tab. A new picture is stored
/// under a fresh id and the old one dropped, which rewrites the whole note; a
/// change to the look alone only rewrites its meta
/// (`Rnpf::update_meta_with_assets`). A note another window has open is
/// refused: that window's next save would drop the cover.
#[tauri::command]
#[specta::specta]
pub async fn set_note_cover(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    path: String,
    style: CoverStyle,
    picture: CoverPicture,
) -> bool {
    let caller = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = note(&app, &path) else {
            return false;
        };
        let registry = app.state::<WindowRegistry>();
        let alive = |label: &str| app.get_webview_window(label).is_some();
        if held_elsewhere(&registry, &path, &caller, alive).is_some() {
            show_error(OTHER_WINDOW.into());
            return false;
        }
        let change = match CoverChange::new(style, picture) {
            Ok(change) => change,
            Err(reason) => {
                show_error(format!("Could not change the cover: {reason}"));
                return false;
            }
        };
        let result = Rnpf::update_meta_with_assets(
            &file,
            |m| m.cover = change.apply(m.cover_asset()),
            &change.added,
        );
        report(result, "change the cover")
    })
    .await
    .unwrap_or(false)
}

/// A cover change, checked: what the format would not keep is refused before
/// the note is touched.
struct CoverChange {
    color: Option<String>,
    title: Option<String>,
    subtitle: Option<String>,
    icon: Option<String>,
    /// `None` keeps the note's picture; `Some(None)` removes it.
    image: Option<Option<String>>,
    /// The new picture under a fresh id, if there is one.
    added: BTreeMap<String, AssetBytes>,
}

impl CoverChange {
    fn new(style: CoverStyle, picture: CoverPicture) -> Result<Self, String> {
        if let Some(c) = style.color.as_deref().filter(|c| !is_valid_cover_color(c)) {
            return Err(format!("\"{c}\" is not a cover colour."));
        }
        if let Some(i) = style.icon.as_deref().filter(|i| !is_valid_cover_icon(i)) {
            return Err(format!("\"{i}\" is not an icon name."));
        }
        let text = |t: Option<String>| t.as_deref().and_then(normalize_cover_text);
        let mut added = BTreeMap::new();
        let image = match picture {
            CoverPicture::Keep => None,
            CoverPicture::Remove => Some(None),
            CoverPicture::Replace { data_url } => {
                let (mime, bytes) = decode_data_url(&data_url).map_err(|e| e.to_string())?;
                if !is_cover_mime(mime) {
                    return Err("The picture is not a JPEG, PNG, WebP or GIF image.".into());
                }
                if bytes.len() as u64 > MAX_COVER_BYTES {
                    return Err(RnpfError::CoverTooLarge.to_string());
                }
                let id = uuid::Uuid::new_v4().to_string();
                added.insert(id.clone(), AssetBytes { mime: mime.to_string(), bytes });
                Some(Some(id))
            }
        };
        Ok(Self {
            color: style.color,
            title: text(style.title),
            subtitle: text(style.subtitle),
            icon: style.icon,
            image,
            added,
        })
    }

    /// The note's new cover, given the picture it has now. A cover with no
    /// part left is no cover.
    fn apply(&self, current: Option<&str>) -> Option<NoteCover> {
        let image = match &self.image {
            None => current.map(str::to_string),
            Some(image) => image.clone(),
        };
        let cover = NoteCover {
            color: self.color.clone(),
            image,
            title: self.title.clone(),
            subtitle: self.subtitle.clone(),
            icon: self.icon.clone(),
        };
        (!cover.is_empty()).then_some(cover)
    }
}

/// `folder` like "Uni/Physics"; `None` or empty for the top level.
#[tauri::command]
#[specta::specta]
pub async fn move_note(app: tauri::AppHandle, path: String, folder: Option<String>) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = note(&app, &path) else {
            return false;
        };
        let folder = folder.map(normalize_folder).filter(|f| !f.is_empty());
        report(Rnpf::update_meta(&file, |m| m.folder = folder), "move the note")
    })
    .await
    .unwrap_or(false)
}

/// Copies a note into the notebooks folder as a new note ("Title (copy)",
/// new id, same folder). Returns the new file's path.
#[tauri::command]
#[specta::specta]
pub async fn duplicate_note(app: tauri::AppHandle, path: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = note(&app, &path)?;
        let dir = notebooks_dir(&app)?;

        let result = (|| -> Result<PathBuf, RnpfError> {
            let archive = Rnpf::new(&file)?;
            // Attachments are copied straight from the original file below.
            let mut data = archive.build_data()?;
            let preview = archive.get_preview();
            drop(archive);

            // Folder, tags and cover come along: it is the same notebook.
            data.meta = data.meta.copy_as(format!("{} (copy)", data.meta.title));

            let target = dir.join(format!("{}.rnpf", data.meta.id));
            Rnpf::create_from_data(&target, &data, preview.as_deref(), AssetSources::archive(&file))?;
            Ok(target)
        })();

        match result {
            Ok(target) => Some(target.to_string_lossy().into()),
            Err(e) => {
                show_error(format!("Could not duplicate the note: {e}"));
                None
            }
        }
    })
    .await
    .ok()
    .flatten()
}

/// Renames (or moves) a folder: every note in `from` or below it gets the
/// new prefix. Folders only exist as the `folder` of the notes in them.
/// `skip` lists notes open in tabs, which the frontend updates itself.
/// Returns how many files were changed.
#[tauri::command]
#[specta::specta]
pub async fn rename_folder(app: tauri::AppHandle, from: String, to: String, skip: Vec<String>) -> u32 {
    tauri::async_runtime::spawn_blocking(move || {
        let from = normalize_folder(from);
        let to = normalize_folder(to);
        if from.is_empty() || to.is_empty() || from == to {
            return 0;
        }
        let Some(dir) = notebooks_dir(&app) else {
            return 0;
        };
        let Ok((files, _)) = build_index(&dir) else {
            return 0;
        };

        let skip_canon: std::collections::HashSet<PathBuf> = skip
            .iter()
            .map(|p| Path::new(p).canonicalize().unwrap_or_else(|_| PathBuf::from(p)))
            .collect();

        let mut changed = 0;
        for f in files {
            let Some(new_folder) = f.folder.as_deref().and_then(|folder| rebase(folder, &from, &to)) else {
                continue;
            };
            let Some(file) = checked_note_path(&dir, Path::new(&f.path)) else {
                continue;
            };
            if skip.contains(&f.path) || skip_canon.contains(&file) {
                continue;
            }
            if report(
                Rnpf::update_meta(&file, |m| m.folder = Some(new_folder)),
                &format!("move {}", f.title),
            ) {
                changed += 1;
            }
        }
        if changed > 0 || !skip.is_empty() {
            super::library_state::rebase_folder_orders(&app, &from, &to);
        }
        changed
    })
    .await
    .unwrap_or(0)
}

/// "Uni/Physics" with `from = "Uni"`, `to = "School"` gives "School/Physics";
/// folders outside `from` (including "University") give `None`.
pub(crate) fn rebase(folder: &str, from: &str, to: &str) -> Option<String> {
    if folder == from {
        Some(to.to_string())
    } else {
        folder
            .strip_prefix(from)
            .and_then(|rest| rest.strip_prefix('/'))
            .map(|rest| format!("{to}/{rest}"))
    }
}

#[cfg(test)]
mod tests {
    use super::{CoverChange, CoverPicture, CoverStyle, held_elsewhere, rebase};
    use crate::windows::WindowRegistry;
    use common::structs::data::NoteCover;

    fn cover(color: Option<&str>, image: Option<&str>) -> Option<NoteCover> {
        Some(NoteCover {
            color: color.map(String::from),
            image: image.map(String::from),
            ..Default::default()
        })
    }

    /// A style with only a colour.
    fn color_style(color: Option<&str>) -> CoverStyle {
        CoverStyle { color: color.map(String::from), title: None, subtitle: None, icon: None }
    }

    #[test]
    fn a_cover_change_keeps_replaces_or_removes_the_picture() {
        let keep = CoverChange::new(color_style(Some("teal")), CoverPicture::Keep).unwrap();
        assert!(keep.added.is_empty());
        assert_eq!(keep.apply(Some("old")), cover(Some("teal"), Some("old")));
        assert_eq!(keep.apply(None), cover(Some("teal"), None));

        let remove = CoverChange::new(color_style(None), CoverPicture::Remove).unwrap();
        assert_eq!(remove.apply(Some("old")), None, "no part left is no cover");

        let data_url = "data:image/jpeg;base64,anBlZw==".to_string();
        let replace =
            CoverChange::new(color_style(None), CoverPicture::Replace { data_url }).unwrap();
        let (id, asset) = replace.added.iter().next().unwrap();
        assert_eq!((asset.mime.as_str(), asset.bytes.as_slice()), ("image/jpeg", &b"jpeg"[..]));
        assert_eq!(replace.apply(Some("old")), cover(None, Some(id)));
    }

    #[test]
    fn a_cover_with_only_text_survives_removing_its_picture() {
        let style = CoverStyle {
            color: None,
            title: Some("Physik".into()),
            subtitle: None,
            icon: Some("flask".into()),
        };
        let remove = CoverChange::new(style, CoverPicture::Remove).unwrap();
        let text = NoteCover {
            title: Some("Physik".into()),
            icon: Some("flask".into()),
            ..Default::default()
        };
        assert_eq!(remove.apply(Some("old")), Some(text), "the text is a cover of its own");
    }

    #[test]
    fn a_colour_change_passes_the_text_through_and_normalises_it() {
        let style = CoverStyle {
            color: Some("blue".into()),
            title: Some("  Physik\u{7}  ".into()),
            subtitle: Some("   ".into()),
            icon: Some("flask".into()),
        };
        let change = CoverChange::new(style, CoverPicture::Keep).unwrap();
        assert_eq!(
            change.apply(Some("old")),
            Some(NoteCover {
                color: Some("blue".into()),
                image: Some("old".into()),
                title: Some("Physik".into()),
                subtitle: None,
                icon: Some("flask".into()),
            })
        );
    }

    #[test]
    fn a_cover_change_refuses_what_the_note_would_not_keep() {
        let replace = |url: &str| CoverPicture::Replace { data_url: url.into() };
        assert!(CoverChange::new(color_style(Some("#cba6f7")), CoverPicture::Keep).is_err());
        assert!(CoverChange::new(color_style(Some("")), CoverPicture::Keep).is_err());
        let icon = |i: &str| CoverStyle { color: None, title: None, subtitle: None, icon: Some(i.into()) };
        assert!(CoverChange::new(icon("Bad_Icon"), CoverPicture::Keep).is_err());
        assert!(CoverChange::new(icon(""), CoverPicture::Keep).is_err());
        assert!(CoverChange::new(color_style(None), replace("data:image/svg+xml;base64,PHN2Zy8+")).is_err());
        assert!(CoverChange::new(color_style(None), replace("not a data url")).is_err());
        let big = common::io::archive::MAX_COVER_BYTES as usize + 1;
        let url = format!(
            "data:image/jpeg;base64,{}",
            base64::Engine::encode(&base64::engine::general_purpose::STANDARD, vec![0u8; big])
        );
        assert!(CoverChange::new(color_style(None), replace(&url)).is_err());
    }

    #[test]
    fn rebases_folders() {
        assert_eq!(rebase("Uni", "Uni", "School").as_deref(), Some("School"));
        assert_eq!(rebase("Uni/Physics", "Uni", "School").as_deref(), Some("School/Physics"));
        assert_eq!(rebase("University", "Uni", "School"), None, "only whole segments");
        assert_eq!(rebase("Work", "Uni", "School"), None);
    }

    /// A cover change is refused only for a note another live window holds open;
    /// the window that holds it, and a note nobody holds, are not refused.
    #[test]
    fn a_cover_change_is_refused_only_for_a_note_another_live_window_holds() {
        let path = std::env::temp_dir().join("rn-library-cover-missing.rnpf");
        let path = path.to_string_lossy().into_owned();
        let reg = WindowRegistry::default();
        let alive = |_: &str| true;
        assert!(held_elsewhere(&reg, &path, "main", alive).is_none(), "nobody holds it");

        reg.register_file("note-1", &path);
        assert_eq!(held_elsewhere(&reg, &path, "main", alive).map(|f| f.label), Some("note-1".into()));
        assert!(held_elsewhere(&reg, &path, "note-1", alive).is_none(), "the holder's own window");
        assert!(held_elsewhere(&reg, &path, "main", |_| false).is_none(), "a window that is gone");
    }
}
