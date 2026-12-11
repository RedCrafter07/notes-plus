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
    structs::data::{Meta, NoteCover, is_valid_cover_color},
};
use serde::Deserialize;
use specta::Type;

use super::data::{checked_note_path, notebooks_dir};
use crate::util::dialog::show_error;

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

/// Sets the cover of a note that is not open in a tab: `color` is a palette
/// key or `None`. A new picture is stored under a fresh id and the old one
/// dropped, which rewrites the whole note; a colour change alone only
/// rewrites its meta (`Rnpf::update_meta_with_assets`).
#[tauri::command]
#[specta::specta]
pub async fn set_note_cover(
    app: tauri::AppHandle,
    path: String,
    color: Option<String>,
    picture: CoverPicture,
) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = note(&app, &path) else {
            return false;
        };
        let change = match CoverChange::new(color, picture) {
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
    /// `None` keeps the note's picture; `Some(None)` removes it.
    image: Option<Option<String>>,
    /// The new picture under a fresh id, if there is one.
    added: BTreeMap<String, AssetBytes>,
}

impl CoverChange {
    fn new(color: Option<String>, picture: CoverPicture) -> Result<Self, String> {
        if let Some(c) = color.as_deref().filter(|c| !is_valid_cover_color(c)) {
            return Err(format!("\"{c}\" is not a cover colour."));
        }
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
        Ok(Self { color, image, added })
    }

    /// The note's new cover, given the picture it has now. A cover with
    /// neither part is no cover.
    fn apply(&self, current: Option<&str>) -> Option<NoteCover> {
        let image = match &self.image {
            None => current.map(str::to_string),
            Some(image) => image.clone(),
        };
        let color = self.color.clone();
        (color.is_some() || image.is_some()).then_some(NoteCover { color, image })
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

            let fresh = Meta::new(format!("{} (copy)", data.meta.title));
            data.meta = Meta {
                folder: data.meta.folder.take(),
                tags: std::mem::take(&mut data.meta.tags),
                ..fresh
            };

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
    use super::{CoverChange, CoverPicture, rebase};
    use common::structs::data::NoteCover;

    fn cover(color: Option<&str>, image: Option<&str>) -> Option<NoteCover> {
        Some(NoteCover { color: color.map(String::from), image: image.map(String::from) })
    }

    #[test]
    fn a_cover_change_keeps_replaces_or_removes_the_picture() {
        let keep = CoverChange::new(Some("teal".into()), CoverPicture::Keep).unwrap();
        assert!(keep.added.is_empty());
        assert_eq!(keep.apply(Some("old")), cover(Some("teal"), Some("old")));
        assert_eq!(keep.apply(None), cover(Some("teal"), None));

        let remove = CoverChange::new(None, CoverPicture::Remove).unwrap();
        assert_eq!(remove.apply(Some("old")), None, "neither part is no cover");

        let data_url = "data:image/jpeg;base64,anBlZw==".to_string();
        let replace = CoverChange::new(None, CoverPicture::Replace { data_url }).unwrap();
        let (id, asset) = replace.added.iter().next().unwrap();
        assert_eq!((asset.mime.as_str(), asset.bytes.as_slice()), ("image/jpeg", &b"jpeg"[..]));
        assert_eq!(replace.apply(Some("old")), cover(None, Some(id)));
    }

    #[test]
    fn a_cover_change_refuses_what_the_note_would_not_keep() {
        let replace = |url: &str| CoverPicture::Replace { data_url: url.into() };
        assert!(CoverChange::new(Some("#cba6f7".into()), CoverPicture::Keep).is_err());
        assert!(CoverChange::new(Some(String::new()), CoverPicture::Keep).is_err());
        assert!(CoverChange::new(None, replace("data:image/svg+xml;base64,PHN2Zy8+")).is_err());
        assert!(CoverChange::new(None, replace("not a data url")).is_err());
        let big = common::io::archive::MAX_COVER_BYTES as usize + 1;
        let url = format!(
            "data:image/jpeg;base64,{}",
            base64::Engine::encode(&base64::engine::general_purpose::STANDARD, vec![0u8; big])
        );
        assert!(CoverChange::new(None, replace(&url)).is_err());
    }

    #[test]
    fn rebases_folders() {
        assert_eq!(rebase("Uni", "Uni", "School").as_deref(), Some("School"));
        assert_eq!(rebase("Uni/Physics", "Uni", "School").as_deref(), Some("School/Physics"));
        assert_eq!(rebase("University", "Uni", "School"), None, "only whole segments");
        assert_eq!(rebase("Work", "Uni", "School"), None);
    }
}
