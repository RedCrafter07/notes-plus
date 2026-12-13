use std::{io::ErrorKind, path::Path};

use serde::{Deserialize, Serialize};
use serde_with::{DisplayFromStr, serde_as};
use thiserror::Error;

use crate::{
    io::archive::{Rnpf, RnpfError},
    util::is_rnpf,
};

#[derive(Error, Debug)]
pub enum IndexError {
    #[error("An IO error occurred while opening a file or folder")]
    IoError(#[from] std::io::Error),
    #[error("An error occurred while accessing the notebook archive")]
    ArchiveError(#[from] RnpfError),
    #[error("The file has an invalid extension. Expected .rnpf")]
    InvalidExtension,
    #[error("An unknown error occurred")]
    Unknown,
}

/// Timestamps travel as strings, like `Meta`'s, so the JSON matches the
/// TypeScript type (`string`): u64 can exceed JavaScript's safe integers.
/// They used to be sent as numbers while typed as strings.
#[serde_as]
#[derive(specta::Type, Clone, Debug, Deserialize, Serialize)]
pub struct File {
    /// The note's `Meta.id`, which links point at; empty if the note has none.
    #[serde(default)]
    pub id: String,
    pub title: String,
    pub folder: Option<String>,
    pub path: String,
    #[serde_as(as = "DisplayFromStr")]
    #[specta(type = String)]
    pub created_at: u64,
    #[serde_as(as = "DisplayFromStr")]
    #[specta(type = String)]
    pub edited_at: u64,
    /// First page as a PNG data URL, if the file carries one.
    pub preview: Option<String>,
    /// The note's tags, for the dashboard's tag filter.
    pub tags: Vec<String>,
    /// The cover's palette key, if the note has one. A key the app does not
    /// know is passed on as it is.
    #[serde(default)]
    pub cover_color: Option<String>,
    /// The cover picture as a data URL, if it reads within `MAX_COVER_BYTES`.
    #[serde(default)]
    pub cover_image: Option<String>,
    /// The cover's title, subtitle and icon, as the note stores them. A
    /// stored `File` from before them has none.
    #[serde(default)]
    pub cover_title: Option<String>,
    #[serde(default)]
    pub cover_subtitle: Option<String>,
    #[serde(default)]
    pub cover_icon: Option<String>,
}

pub type IndexErrorResult = Vec<(String, IndexError)>;

/// What is wrong with a file, in terms a user can act on.
#[derive(specta::Type, Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ProblemKind {
    /// Made by a newer RedNotes Plus: update the app.
    NewerVersion,
    /// Has a version marker this app does not recognise.
    UnknownVersion,
    /// A note archive whose contents are missing or broken.
    Damaged,
    /// Named .rnpf but not a RedNotes Plus archive at all.
    NotANote,
    /// Could not be read (permissions, locked, vanished).
    Unreadable,
}

/// A note file that could not be indexed, for the Problems page.
#[derive(specta::Type, Clone, Debug, Deserialize, Serialize)]
pub struct FileProblem {
    pub path: String,
    /// File name only, for display.
    pub name: String,
    pub kind: ProblemKind,
    /// The underlying error, for the "details" section.
    pub detail: String,
}

impl FileProblem {
    pub fn new(path: &str, error: &IndexError) -> Self {
        let name = Path::new(path)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.to_string());

        Self {
            path: path.to_string(),
            name,
            kind: classify(error),
            detail: detail(error),
        }
    }
}

fn classify(error: &IndexError) -> ProblemKind {
    match error {
        IndexError::ArchiveError(e) => match e {
            RnpfError::NewerVersion(_) => ProblemKind::NewerVersion,
            RnpfError::InvalidVersion => ProblemKind::UnknownVersion,
            RnpfError::ArchiveError(_) => ProblemKind::NotANote,
            // NoteTooLarge and CoverTooLarge are a save's refusals: indexing
            // never produces them. They sit with the size refusal, AssetsTooLarge.
            RnpfError::FileError(_)
            | RnpfError::InvalidPath
            | RnpfError::AssetsTooLarge
            | RnpfError::NoteTooLarge
            | RnpfError::CoverTooLarge => ProblemKind::Unreadable,
            RnpfError::SerializationError(_)
            | RnpfError::InvalidFile
            | RnpfError::InvalidAsset
            | RnpfError::MissingAsset(_)
            | RnpfError::DamagedPages(_) => ProblemKind::Damaged,
        },
        IndexError::IoError(_) | IndexError::InvalidExtension | IndexError::Unknown => {
            ProblemKind::Unreadable
        }
    }
}

/// The error and its causes, e.g. "invalid Zip archive: Could not find EOCD".
fn detail(error: &IndexError) -> String {
    let mut out = error.to_string();
    let mut source = std::error::Error::source(error);
    while let Some(s) = source {
        let text = s.to_string();
        if !out.contains(&text) {
            out.push_str(": ");
            out.push_str(&text);
        }
        source = s.source();
    }
    out
}

pub fn build_index(path: &Path) -> Result<(Vec<File>, IndexErrorResult), IndexError> {
    // Get files in folder, iterate over files
    if !path.is_dir() {
        return Err(
            err_not_found("File or folder could not be found at the specified location").into(),
        );
    }

    // Split the results into success and errors for better UX
    let mut success = Vec::new();
    let mut errors: IndexErrorResult = Vec::new();

    for entry in path.read_dir()? {
        let entry = match entry {
            Ok(entry) => entry,
            Err(e) => {
                errors.push((path.display().to_string(), e.into()));
                continue;
            }
        };

        let path = entry.path();
        // Skip, path is invalid
        if !is_rnpf(&path) {
            continue;
        }

        let result = index_file(&path);

        // Split the results according to the outcome
        match result {
            Ok(file) => success.push(file),
            Err(e) => errors.push((path.display().to_string(), e)),
        };
    }

    // Return both sides
    Ok((success, errors))
}

fn err_not_found(message: &str) -> std::io::Error {
    std::io::Error::new(ErrorKind::NotFound, message)
}

pub fn index_file(path: &Path) -> Result<File, IndexError> {
    // Ignore non-rnpf files (case-insensitive, matching `build_index`).
    if !is_rnpf(path) {
        return Err(IndexError::InvalidExtension);
    }

    // Get data from file by opening the data file in the archive
    let archive = Rnpf::new(path)?;
    let mut meta = archive.get_meta()?;

    // Redefine data as the actual data, or error otherwise
    let path_str = if let Some(path) = path.to_str() {
        path.to_string()
    } else {
        return Err(IndexError::Unknown);
    };

    let cover_image = archive.cover_image(&meta);
    let cover = meta.cover.take().unwrap_or_default();
    Ok(File {
        cover_color: cover.color,
        cover_image,
        cover_title: cover.title,
        cover_subtitle: cover.subtitle,
        cover_icon: cover.icon,
        id: meta.id,
        path: path_str,
        title: meta.title,
        folder: meta.folder,
        created_at: meta.created_at,
        edited_at: meta.edited_at,
        preview: archive.get_preview(),
        tags: meta.tags,
    })
}

pub fn normalize_folder(folder: String) -> String {
    let mut folder = folder.trim_matches('/').to_string();

    while folder.contains("//") {
        folder = folder.replace("//", "/");
    }

    folder
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_problems() {
        let dir = std::env::temp_dir().join(format!("rn-index-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("not-a-zip.rnpf"), b"hello").unwrap();
        std::fs::write(dir.join("ignored.txt"), b"hello").unwrap();

        let (files, errors) = build_index(&dir).unwrap();
        assert!(files.is_empty());
        assert_eq!(errors.len(), 1, "only .rnpf files are indexed");

        let problem = FileProblem::new(&errors[0].0, &errors[0].1);
        assert_eq!(problem.name, "not-a-zip.rnpf");
        assert_eq!(problem.kind, ProblemKind::NotANote);
        assert!(!problem.detail.is_empty());

        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_damaged_page_is_classified_as_damaged() {
        let error = IndexError::ArchiveError(RnpfError::DamagedPages("page p0 is missing".into()));
        assert_eq!(FileProblem::new("n.rnpf", &error).kind, ProblemKind::Damaged);
    }

    /// The library reads a v11 note's meta, preview and search text, not its
    /// pages. A note whose page entries are gone is still listed; opening it fails.
    #[test]
    fn a_v11_note_is_indexed_and_a_damaged_one_fails_only_on_open() {
        let dir = std::env::temp_dir().join(format!("rn-index-v11-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("lecture.rnpf");
        let mut note = crate::structs::data::NoteData::default();
        note.meta.id = "lecture-id".into();
        note.meta.title = "Lecture".into();
        note.content.pages[0].background_text = Some("words on the page".into());
        let png = "data:image/png;base64,aGk=";
        let no_assets = crate::io::archive::AssetSources::NONE;
        Rnpf::create_from_data(&path, &note, Some(png), no_assets).unwrap();

        let file = index_file(&path).unwrap();
        assert_eq!(file.id, "lecture-id");
        assert_eq!(file.title, "Lecture");
        assert_eq!(file.preview.as_deref(), Some(png));
        let text = Rnpf::new(&path).unwrap().get_text().unwrap();
        assert_eq!(text.pages[0].text, "words on the page");

        // The same note with its page entries dropped.
        let damaged = dir.join("damaged.rnpf");
        {
            let mut src = zip::ZipArchive::new(std::fs::File::open(&path).unwrap()).unwrap();
            let mut out = zip::ZipWriter::new(std::fs::File::create(&damaged).unwrap());
            for i in 0..src.len() {
                let entry = src.by_index_raw(i).unwrap();
                if entry.name().unwrap_or_default().starts_with("pages/") {
                    continue;
                }
                out.raw_copy_file(entry).unwrap();
            }
            out.finish().unwrap();
        }
        assert_eq!(index_file(&damaged).unwrap().title, "Lecture");
        let err = Rnpf::new(&damaged).unwrap().get_data().unwrap_err();
        assert!(matches!(err, RnpfError::DamagedPages(_)), "{err}");

        std::fs::remove_dir_all(dir).unwrap();
    }

    /// A `File` handed in without an id still loads.
    #[test]
    fn a_file_stored_without_an_id_still_loads() {
        let stored = r#"{"title":"Old","folder":null,"path":"/n/old.rnpf","created_at":"1","edited_at":"2","preview":null,"tags":[]}"#;
        let file: File = serde_json::from_str(stored).unwrap();
        assert_eq!(file.id, "");
        assert_eq!(file.title, "Old");
        assert_eq!((file.cover_color, file.cover_image), (None, None), "stored before covers");
        assert_eq!((file.cover_title, file.cover_subtitle, file.cover_icon), (None, None, None));
    }

    /// The listing carries the cover's title, subtitle and icon beside its colour.
    #[test]
    fn a_listing_carries_the_cover_text_and_icon() {
        use crate::io::archive::AssetSources;
        use crate::structs::data::{NoteCover, NoteData};
        use std::collections::BTreeMap;

        let dir = std::env::temp_dir().join(format!("rn-index-text-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("text.rnpf");
        let mut note = NoteData::default();
        note.meta.cover = Some(NoteCover {
            title: Some("Physik".into()),
            subtitle: Some("Sem 3".into()),
            icon: Some("flask".into()),
            ..Default::default()
        });
        Rnpf::create_from_data(&path, &note, None, AssetSources { files: &BTreeMap::new(), archive: None })
            .unwrap();

        let file = index_file(&path).unwrap();
        assert_eq!(file.cover_color, None);
        assert_eq!(
            (file.cover_title.as_deref(), file.cover_subtitle.as_deref(), file.cover_icon.as_deref()),
            (Some("Physik"), Some("Sem 3"), Some("flask"))
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// A cover picture a listing cannot show leaves the note listed, with its
    /// colour and without the picture.
    #[test]
    fn a_cover_is_listed_and_a_bad_picture_never_hides_the_note() {
        use crate::io::archive::{AssetFile, AssetSources, MAX_COVER_BYTES};
        use crate::structs::data::{Block, ImageBlock, NoteData};
        use std::collections::BTreeMap;

        let dir = std::env::temp_dir().join(format!("rn-index-cover-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut files = BTreeMap::new();
        let mut note = NoteData::default();
        let assets: [(&str, Vec<u8>, &str); 4] = [
            ("jpeg", b"jpeg".to_vec(), "image/jpeg"),
            ("big", vec![0; MAX_COVER_BYTES as usize + 1], "image/png"),
            ("svg", b"<svg/>".to_vec(), "image/svg+xml"),
            ("bin", b"bytes".to_vec(), "application/octet-stream"),
        ];
        for (id, bytes, mime) in assets {
            let path = dir.join(id);
            std::fs::write(&path, bytes).unwrap();
            files.insert(id.to_string(), AssetFile { mime: mime.into(), path });
            // Each one is used by a page, so the archive holds it whatever the cover is.
            note.content.pages[0].layers.last_mut().unwrap().blocks.push(Block::Image(ImageBlock {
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
            }));
        }

        for (image, shown) in [("jpeg", true), ("big", false), ("svg", false), ("bin", false), ("missing", false)] {
            let path = dir.join(format!("{image}.rnpf"));
            Rnpf::create_from_data(&path, &note, None, AssetSources { files: &files, archive: None })
                .unwrap();
            // Written by hand: the writers refuse a big or missing cover, but
            // a file from elsewhere may still hold one.
            set_meta_by_hand(&path, image);

            let file = index_file(&path).unwrap_or_else(|e| panic!("{image}: {e}"));
            assert_eq!(file.cover_color.as_deref(), Some("peach"), "{image}");
            assert_eq!(file.cover_image.is_some(), shown, "{image}");
        }

        std::fs::remove_dir_all(dir).unwrap();
    }

    /// Rewrites the `meta` entry of the note at `path` with a cover of `image`,
    /// copying every other entry as it is.
    fn set_meta_by_hand(path: &Path, image: &str) {
        let mut meta = Rnpf::new(path).unwrap().get_meta().unwrap();
        meta.cover = Some(crate::structs::data::NoteCover {
            color: Some("peach".into()),
            image: Some(image.into()),
            ..Default::default()
        });
        let bytes = std::fs::read(path).unwrap();
        let mut src = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        let mut out = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
        out.start_file("meta", zip::write::SimpleFileOptions::default()).unwrap();
        std::io::Write::write_all(&mut out, &serde_json::to_vec(&meta).unwrap()).unwrap();
        for i in 0..src.len() {
            let entry = src.by_index_raw(i).unwrap();
            if entry.name().unwrap_or_default() != "meta" {
                out.raw_copy_file(entry).unwrap();
            }
        }
        out.finish().unwrap();
    }

    #[test]
    fn indexes_uppercase_rnpf() {
        let dir = std::env::temp_dir().join(format!("rn-index-upper-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("LECTURE.RNPF");
        let note = crate::structs::data::NoteData::default();
        Rnpf::create_from_data(&path, &note, None, crate::io::archive::AssetSources::NONE).unwrap();

        let (files, errors) = build_index(&dir).unwrap();
        assert!(errors.is_empty());
        assert_eq!(files.len(), 1);

        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn test_normalize_folder() {
        exec_normalize_test("/folder//subfolder///".into(), "folder/subfolder");
        exec_normalize_test("//Work".into(), "Work");
        exec_normalize_test("Work///Sub".into(), "Work/Sub");
        exec_normalize_test("/Work/".into(), "Work");

        fn exec_normalize_test(input: String, expected: &str) {
            assert_eq!(super::normalize_folder(input), expected);
        }
    }
}
