//! Incremental saves (format v11): a save writes only the pages that changed.
//!
//! The caller passes the note's new page order, the pages that are new or
//! edited (whole), and the revision of the file it last read. Every other page
//! is copied from the file as it is: its entry is copied raw, its attachments
//! are the ones its manifest lists, and its text comes from the old `text`
//! entry (a page is parsed only when that entry does not cover it).
//!
//! A save that would not be exact says so with `SaveOutcome::NeedsFull`, and
//! the caller writes the whole note instead, which also heals the file. All of
//! this is checked before the new file is created:
//! - the file is format `CURRENT_VERSION`; older files are never copied raw;
//! - its manifest revision is the one the caller expects;
//! - every page of the new order is changed or listed in the manifest, and
//!   every changed page is in the order;
//! - each unchanged page's entry reads through the zip reader, which checks its
//!   CRC, and every attachment the new order uses is in a source.
//!
//! Errors (`RnpfError`) are for what a full save refuses too: a note over the
//! page cap, a note whose pages are over the size limit (`NoteTooLarge`), an
//! attachment in no source, an invalid attachment id.
//!
//! The new file is written beside the note and renamed over it
//! (`io::atomic`), so the note is either the old one or the new one.

use std::{
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    fs::{self, File},
    io::{Seek, Write},
    path::Path,
};

use serde::{Deserialize, Serialize};
use specta::Type;
use uuid::Uuid;
use zip::{ZipWriter, result::ZipError};

use crate::{
    io::{
        archive::{
            self, AssetFile, DATA, MAX_SMALL_ENTRY_BYTES, PAGE_LIMITS, PREVIEW, PageLimits, Rnpf,
            RnpfError, TEXT,
        },
        atomic::atomic_replace,
        ink,
        manifest::{self, Manifest, PageRef},
        migrate::CURRENT_VERSION,
        search::{NoteText, PageText},
    },
    structs::data::{Meta, Page, State},
};

/// A save that writes only the pages that changed. See the module docs.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct PagesSave {
    /// The note's metadata, written as it is.
    pub meta: Meta,
    /// The note's state, written as it is: the view, and the study progress
    /// of its flashcards (`cards`).
    pub state: State,
    /// Every page id of the note, in its new order.
    pub page_order: Vec<String>,
    /// The pages that are new or edited, whole. Each id is in `page_order`.
    pub changed: Vec<Page>,
    /// The manifest revision of the file when the caller last read or wrote it.
    pub expected_revision: String,
    /// The first page as a `data:image/png;base64,...` URL. Without one, the
    /// file keeps the preview it has, as a full save over it does.
    pub preview: Option<String>,
}

/// What a partial save did.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum SaveOutcome {
    /// The note was written; `revision` is its new manifest revision.
    Saved { revision: String },
    /// Nothing was written. The caller writes the whole note instead.
    NeedsFull(NeedsFull),
}

/// Why a partial save would not be exact. Each one is a reason to write the
/// whole note.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum NeedsFull {
    /// The file is this format version, not the current one.
    NotCurrentVersion(u32),
    /// The file cannot be opened as a note: missing, not an archive, or a
    /// version this app cannot read.
    Unreadable(String),
    /// The manifest is missing, or fails the reader's checks.
    DamagedManifest(String),
    /// The file was saved again since the caller read it.
    RevisionChanged,
    /// The caller has no revision to check the file against: it has not read
    /// or written this file, or the note is new. Only the app's session knows
    /// this; `save_pages` itself never reports it.
    UnknownRevision,
    /// The page order names a page that is neither changed nor in the file.
    UnknownPage(String),
    /// A changed page is not in the page order.
    PageNotInOrder(String),
    /// The page order is empty, or an id is empty or listed twice.
    BadPageOrder(String),
    /// An entry the file lists is not in it.
    MissingEntry(String),
    /// An unchanged page fails its checksum, or does not read back as its page.
    DamagedEntry(String),
}

/// Why a save stops before its file is complete: a reason to write the whole
/// note, or an error.
enum Stop {
    Full(NeedsFull),
    Error(RnpfError),
}

impl From<NeedsFull> for Stop {
    fn from(reason: NeedsFull) -> Self {
        Stop::Full(reason)
    }
}

impl From<RnpfError> for Stop {
    fn from(e: RnpfError) -> Self {
        Stop::Error(e)
    }
}

/// One page of the new order.
enum Planned<'a> {
    /// New or edited: written whole, under an entry of its own.
    Changed(&'a Page),
    /// Unchanged: the file's own entry, copied as it is.
    Kept(&'a PageRef),
}

/// What the new file holds, worked out before the file is created.
struct Prepared<'a> {
    plan: Vec<Planned<'a>>,
    text: NoteText,
    used: BTreeSet<String>,
}

impl Rnpf {
    /// Saves `save` into the note at `path`, writing only the pages it changes.
    ///
    /// `files` are the loose attachments of this save, the ones the changed
    /// pages use that the file does not have yet (as `AssetSources::files`).
    /// The file at `path` is both the source of the unchanged pages and the
    /// target.
    pub fn save_pages(
        path: &Path,
        save: &PagesSave,
        files: &BTreeMap<String, AssetFile>,
    ) -> Result<SaveOutcome, RnpfError> {
        Self::save_pages_with(path, save, files, |_| Ok(()))
    }

    /// `save_pages`, with `before_replace` run once the new file is complete
    /// and before it replaces the note. It gets the attachments the new file
    /// holds, and runs only for a save that writes: a `NeedsFull` or an error
    /// never reaches it, so it may keep a version of the note or copy
    /// attachments the save drops. An error from it stops the save and leaves
    /// the note as it was.
    pub fn save_pages_with(
        path: &Path,
        save: &PagesSave,
        files: &BTreeMap<String, AssetFile>,
        before_replace: impl FnOnce(&BTreeSet<String>) -> Result<(), RnpfError>,
    ) -> Result<SaveOutcome, RnpfError> {
        Self::save_pages_limited(path, save, files, before_replace, PAGE_LIMITS)
    }

    /// `save_pages_with` with the page limit given, so a test can save over a
    /// small one.
    pub(crate) fn save_pages_limited(
        path: &Path,
        save: &PagesSave,
        files: &BTreeMap<String, AssetFile>,
        before_replace: impl FnOnce(&BTreeSet<String>) -> Result<(), RnpfError>,
        limits: PageLimits,
    ) -> Result<SaveOutcome, RnpfError> {
        // A note over the cap is refused, as a full save refuses it.
        manifest::check_page_count(save.page_order.len()).map_err(RnpfError::DamagedPages)?;
        let preview = save
            .preview
            .as_deref()
            .map(archive::decode_data_url)
            .transpose()?
            .map(|(_, bytes)| bytes);

        let tmp_path = archive::tmp_path_for(path);
        let written = write_new_file(path, &tmp_path, save, files, preview.as_deref(), limits).and_then(
            |(revision, used)| {
                before_replace(&used).map_err(Stop::Error)?;
                atomic_replace(&tmp_path, path)
                    .map(|()| revision)
                    .map_err(|e| Stop::Error(e.into()))
            },
        );
        match written {
            Ok(revision) => Ok(SaveOutcome::Saved { revision }),
            Err(stop) => {
                let _ = fs::remove_file(&tmp_path);
                match stop {
                    Stop::Full(reason) => Ok(SaveOutcome::NeedsFull(reason)),
                    Stop::Error(e) => Err(e),
                }
            }
        }
    }
}

/// Writes the new note to `tmp_path`, once everything is checked, and returns
/// its revision and the attachments it holds. The old file is open only in
/// here, so the caller can replace it.
fn write_new_file(
    path: &Path,
    tmp_path: &Path,
    save: &PagesSave,
    files: &BTreeMap<String, AssetFile>,
    preview: Option<&[u8]>,
    limits: PageLimits,
) -> Result<(String, BTreeSet<String>), Stop> {
    let (old, manifest) = open_old(path)?;
    if manifest.revision != save.expected_revision {
        return Err(NeedsFull::RevisionChanged.into());
    }
    let plan = plan_order(&save.page_order, &save.changed, &manifest)?;
    let (text, page_budget) = new_text(&old, &manifest, &plan, limits)?;
    let used = used_assets(&plan, &save.meta);
    check_asset_sources(&old, &used, files)?;
    let prepared = Prepared { plan, text, used };

    let file = File::options()
        .write(true)
        .create_new(true)
        .open(tmp_path)
        .map_err(RnpfError::from)?;
    let revision = write_partial(file, &old, save, &prepared, files, preview, page_budget)
        .map_err(Stop::from)?;
    Ok((revision, prepared.used))
}

/// The file at `path` as an open note with its manifest, if a partial save may
/// copy from it: a current note whose manifest the reader accepts.
fn open_old(path: &Path) -> Result<(Rnpf, Manifest), NeedsFull> {
    let file = File::open(path).map_err(|e| NeedsFull::Unreadable(e.to_string()))?;
    let old = Rnpf::from_reader(file).map_err(|e| NeedsFull::Unreadable(e.to_string()))?;
    if old.version() != CURRENT_VERSION {
        return Err(NeedsFull::NotCurrentVersion(old.version()));
    }
    let manifest: Manifest = old
        .read_data(DATA, MAX_SMALL_ENTRY_BYTES)
        .map_err(|e| NeedsFull::DamagedManifest(e.to_string()))?;
    manifest::check(&manifest).map_err(NeedsFull::DamagedManifest)?;
    Ok((old, manifest))
}

/// The new order, each page either changed or kept from the manifest. An order
/// the file cannot take exactly is refused, so a full save can repair it.
fn plan_order<'a>(
    page_order: &[String],
    changed: &'a [Page],
    manifest: &'a Manifest,
) -> Result<Vec<Planned<'a>>, NeedsFull> {
    if page_order.is_empty() {
        return Err(NeedsFull::BadPageOrder("the note has no pages".into()));
    }
    let mut order = HashSet::new();
    for id in page_order {
        if id.is_empty() {
            return Err(NeedsFull::BadPageOrder("a page has no id".into()));
        }
        if !order.insert(id.as_str()) {
            return Err(NeedsFull::BadPageOrder(format!(
                "page {id} is listed twice"
            )));
        }
    }

    let mut by_id: HashMap<&str, &'a Page> = HashMap::new();
    for page in changed {
        if !order.contains(page.id.as_str()) {
            return Err(NeedsFull::PageNotInOrder(page.id.clone()));
        }
        if by_id.insert(page.id.as_str(), page).is_some() {
            return Err(NeedsFull::BadPageOrder(format!(
                "page {} is changed twice",
                page.id
            )));
        }
    }
    let kept: HashMap<&str, &'a PageRef> = manifest
        .pages
        .iter()
        .map(|page_ref| (page_ref.id.as_str(), page_ref))
        .collect();

    page_order
        .iter()
        .map(|id| {
            if let Some(page) = by_id.get(id.as_str()) {
                Ok(Planned::Changed(page))
            } else if let Some(page_ref) = kept.get(id.as_str()) {
                Ok(Planned::Kept(page_ref))
            } else {
                Err(NeedsFull::UnknownPage(id.clone()))
            }
        })
        .collect()
}

/// The searchable text of every page of the new order. A changed page's comes
/// from its content. An unchanged one's comes from the old `text` entry, where
/// that covers the page; otherwise the page is parsed from its own entry. Every
/// unchanged entry is read on the way, which checks its CRC, and its size (the
/// manifest's, or its bytes when those are more) is taken off the page budget.
/// Returns the text and what the budget has left for the changed pages.
fn new_text(
    old: &Rnpf,
    manifest: &Manifest,
    plan: &[Planned],
    limits: PageLimits,
) -> Result<(NoteText, u64), Stop> {
    let mut known = aligned_text(read_text(old)?, manifest);
    let mut budget = limits.total;
    let mut pages = Vec::with_capacity(plan.len());
    for item in plan {
        match item {
            Planned::Changed(page) => pages.push(PageText::from_page(page)),
            Planned::Kept(page_ref) => {
                // Read against the whole limit, not what is left: an entry that
                // does not fit the rest is then counted below as NoteTooLarge,
                // not reported as damage.
                let bytes = read_unchanged(old, page_ref, limits.total)?;
                // The size the manifest recorded, but never less than the entry
                // holds: a file that understates it cannot push the note over.
                let size = page_ref.size.max(bytes.len() as u64);
                budget = budget.checked_sub(size).ok_or(RnpfError::NoteTooLarge)?;
                match known.remove(&page_ref.id) {
                    Some(text) => pages.push(text),
                    None => {
                        let max_points = limits.total / ink::MIN_VERBOSE_POINT_BYTES;
                        let page = archive::check_page(&bytes, page_ref, max_points)
                            .map_err(|_| NeedsFull::DamagedEntry(page_ref.id.clone()))?;
                        pages.push(PageText::from_page(&page));
                    }
                }
            }
        }
    }
    Ok((NoteText { pages }, budget))
}

fn read_text(old: &Rnpf) -> Result<Option<NoteText>, NeedsFull> {
    old.read_optional_data(TEXT, MAX_SMALL_ENTRY_BYTES)
        .map_err(|_| NeedsFull::DamagedEntry(TEXT.into()))
}

/// The old `text` entry by page id, if it has one entry per page of the
/// manifest, in the same order. Otherwise none of it is used. An entry from
/// before links were indexed is left out too, so its page is parsed.
fn aligned_text(text: Option<NoteText>, manifest: &Manifest) -> HashMap<String, PageText> {
    let Some(text) = text else {
        return HashMap::new();
    };
    let lines_up = text.pages.len() == manifest.pages.len()
        && text
            .pages
            .iter()
            .zip(&manifest.pages)
            .all(|(t, page_ref)| t.id == page_ref.id);
    if !lines_up {
        return HashMap::new();
    }
    text.pages
        .into_iter()
        .filter(|t| t.links.is_some())
        .map(|t| (t.id.clone(), t))
        .collect()
}

/// An unchanged page's entry, read through the zip reader so its CRC is
/// checked. The page is not parsed here: the checksum is what a raw copy needs.
fn read_unchanged(old: &Rnpf, page_ref: &PageRef, limit: u64) -> Result<Vec<u8>, NeedsFull> {
    old.read_entry(&page_ref.entry, limit)
        .map_err(|e| match e {
            RnpfError::ArchiveError(ZipError::FileNotFound) => {
                NeedsFull::MissingEntry(page_ref.entry.clone())
            }
            _ => NeedsFull::DamagedEntry(page_ref.id.clone()),
        })
}

/// Every attachment the new file uses: those of the changed pages, those the
/// manifest lists for the unchanged ones, and the cover picture, which belongs
/// to no page (the same set as `NoteData::used_assets`).
fn used_assets(plan: &[Planned], meta: &Meta) -> BTreeSet<String> {
    let mut used: BTreeSet<String> = meta.cover_asset().map(str::to_string).into_iter().collect();
    for item in plan {
        match item {
            Planned::Changed(page) => used.extend(page.used_assets()),
            Planned::Kept(page_ref) => used.extend(page_ref.assets.iter().cloned()),
        }
    }
    used
}

/// Each attachment must come from this save's loose files or from the file. One
/// the file lists but does not hold is damage; one it does not list at all is
/// missing, which a full save refuses as well.
fn check_asset_sources(
    old: &Rnpf,
    used: &BTreeSet<String>,
    files: &BTreeMap<String, AssetFile>,
) -> Result<(), Stop> {
    let listed = old.asset_index()?;
    for id in used {
        if !archive::is_valid_asset_id(id) {
            return Err(RnpfError::InvalidAsset.into());
        }
        if files.contains_key(id) {
            continue;
        }
        if !listed.contains_key(id) {
            return Err(RnpfError::MissingAsset(id.clone()).into());
        }
        let entry = format!("assets/{id}");
        if !old.has_entry(&entry) {
            return Err(NeedsFull::MissingEntry(entry).into());
        }
    }
    Ok(())
}

/// Writes the new file: the note's own parts, the attachments, the pages in
/// their new order, the manifest, the preview and the version. Returns the new
/// revision.
fn write_partial(
    file: File,
    old: &Rnpf,
    save: &PagesSave,
    prepared: &Prepared,
    files: &BTreeMap<String, AssetFile>,
    preview: Option<&[u8]>,
    page_budget: u64,
) -> Result<String, RnpfError> {
    let mut zip = ZipWriter::new(file);
    Rnpf::write_vec(&mut zip, "meta", &save.meta)?;
    Rnpf::write_vec(&mut zip, "state", &save.state)?;
    Rnpf::write_vec(&mut zip, TEXT, &prepared.text)?;
    Rnpf::write_assets(
        &mut zip,
        &prepared.used,
        save.meta.cover_asset(),
        |id, zip, options| archive::write_loose_file(files, id, zip, options),
        Some(old),
    )?;
    let pages = write_page_entries(&mut zip, old, &prepared.plan, page_budget)?;

    let revision = Uuid::new_v4().to_string();
    let new_manifest = Manifest {
        revision: revision.clone(),
        pages,
    };
    manifest::check(&new_manifest).map_err(RnpfError::DamagedPages)?;
    Rnpf::write_vec(&mut zip, DATA, &new_manifest)?;

    match preview {
        Some(png) => archive::write_preview_entry(&mut zip, png)?,
        None => {
            archive::copy_raw_entry(old, &mut zip, PREVIEW)?;
        }
    }
    Rnpf::write_version(&mut zip)?;
    zip.finish()?;
    Ok(revision)
}

/// The page entries of the new file, in the new order. A changed page is
/// written under a new entry name. An unchanged one is copied raw under the
/// name it has, so the bytes are the ones that were checked. `budget` is what
/// the unchanged pages leave of the limit: the changed pages' sizes must fit it.
fn write_page_entries<W: Write + Seek>(
    zip: &mut ZipWriter<W>,
    old: &Rnpf,
    plan: &[Planned],
    mut budget: u64,
) -> Result<Vec<PageRef>, RnpfError> {
    let mut refs = Vec::with_capacity(plan.len());
    for item in plan {
        match item {
            Planned::Changed(page) => {
                let entry = manifest::new_page_entry(ink::has_ink(page));
                let bytes = ink::encode_page(page)?;
                let size = ink::page_size(page, &bytes)?;
                budget = budget.checked_sub(size).ok_or(RnpfError::NoteTooLarge)?;
                Rnpf::write_bytes(zip, &entry, &bytes)?;
                refs.push(PageRef {
                    id: page.id.clone(),
                    entry,
                    assets: page.used_assets().into_iter().collect(),
                    size,
                });
            }
            Planned::Kept(page_ref) => {
                // Verified before the file was created, so this does not fail
                // unless the file changed under us.
                if !archive::copy_raw_entry(old, zip, &page_ref.entry)? {
                    return Err(RnpfError::DamagedPages(format!(
                        "page {} is missing from the file",
                        page_ref.id
                    )));
                }
                refs.push((*page_ref).clone());
            }
        }
    }
    Ok(refs)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        io::index::index_file,
        structs::data::{
            Block, BlockLink, CardProgress, ImageBlock, MathBlock, NoteData, PageSection, Point,
            Stroke, TapeBlock, TextBlock, TextRun,
        },
    };
    use std::{
        io::{Cursor, Read},
        path::PathBuf,
    };
    use zip::{CompressionMethod, ZipArchive, write::SimpleFileOptions};

    const PNG_A: &str = "data:image/png;base64,aGk=";
    const PNG_B: &str = "data:image/png;base64,Ynll";

    struct TempDir(PathBuf);
    impl TempDir {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("rnpf-partial-{}", Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn path(&self, name: &str) -> PathBuf {
            self.0.join(name)
        }
        fn file(&self, name: &str, bytes: &[u8], mime: &str) -> (String, AssetFile) {
            let path = self.path(name);
            fs::write(&path, bytes).unwrap();
            (
                name.into(),
                AssetFile {
                    mime: mime.into(),
                    path,
                },
            )
        }
        /// Temporary files left in the directory.
        fn temp_files(&self) -> usize {
            fs::read_dir(&self.0)
                .unwrap()
                .filter(|e| {
                    e.as_ref()
                        .unwrap()
                        .file_name()
                        .to_string_lossy()
                        .contains(".tmp-")
                })
                .count()
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn text_block(id: &str, text: &str) -> Block {
        Block::Text(TextBlock {
            id: id.into(),
            x: 0.0,
            y: 0.0,
            width: 100.0,
            text: text.into(),
            font_size: 16.0,
            color: "#000".into(),
            rotation: None,
            font_family: None,
            align: None,
            runs: None,
            link: None,
        })
    }

    fn image_block(id: &str, asset: &str) -> Block {
        Block::Image(ImageBlock {
            id: id.into(),
            x: 0.0,
            y: 0.0,
            width: 10.0,
            height: 10.0,
            asset: asset.into(),
            crop: None,
            rotation: None,
            flip_x: None,
            flip_y: None,
            link: None,
        })
    }

    /// A page with this id and these blocks on its drawing layer.
    fn page(id: &str, blocks: Vec<Block>) -> Page {
        let mut page = Page {
            id: id.into(),
            name: format!("Page {id}"),
            ..Page::default()
        };
        page.layers.last_mut().unwrap().blocks = blocks;
        page
    }

    fn note_with(pages: Vec<Page>) -> NoteData {
        let mut note = NoteData::default();
        note.meta.title = "Partial".into();
        note.content.pages = pages;
        note
    }

    fn save(page_order: &[&str], changed: Vec<Page>, expected_revision: &str) -> PagesSave {
        PagesSave {
            meta: Meta::new("Saved".into()),
            state: State::default(),
            page_order: page_order.iter().map(|id| id.to_string()).collect(),
            changed,
            expected_revision: expected_revision.into(),
            preview: None,
        }
    }

    fn to_json<T: Serialize>(value: &T) -> serde_json::Value {
        serde_json::to_value(value).unwrap()
    }

    /// One entry of the archive at `path`, decompressed, read without `Rnpf`.
    fn entry_bytes(path: &Path, name: &str) -> Vec<u8> {
        let mut zip = ZipArchive::new(File::open(path).unwrap()).unwrap();
        let mut out = Vec::new();
        zip.by_name(name).unwrap().read_to_end(&mut out).unwrap();
        out
    }

    fn manifest_of(path: &Path) -> Manifest {
        serde_json::from_slice(&entry_bytes(path, "data")).unwrap()
    }

    /// Every entry as it is stored (compressed), by name.
    fn raw_entries(path: &Path) -> BTreeMap<String, Vec<u8>> {
        let mut zip = ZipArchive::new(File::open(path).unwrap()).unwrap();
        let mut out = BTreeMap::new();
        for i in 0..zip.len() {
            let mut entry = zip.by_index_raw(i).unwrap();
            let name = entry.name().unwrap().into_owned();
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes).unwrap();
            out.insert(name, bytes);
        }
        out
    }

    fn zip_of(entries: Vec<(String, Vec<u8>)>) -> Vec<u8> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        for (name, bytes) in entries {
            zip.start_file(name, options).unwrap();
            zip.write_all(&bytes).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    /// A format v11 note written by hand, its entries stored: `pages` in order
    /// as `pages/e<i>`, the `text` entry as given (raw bytes), and each
    /// attachment as `(id, body)`, listed in the index whatever its body.
    fn v11_by_hand(
        path: &Path,
        pages: &[Page],
        text: Option<Vec<u8>>,
        assets: &[(&str, Option<&[u8]>)],
    ) {
        let refs = pages
            .iter()
            .enumerate()
            .map(|(i, p)| PageRef {
                id: p.id.clone(),
                entry: format!("pages/e{i}"),
                assets: p.used_assets().into_iter().collect(),
                size: 0,
            })
            .collect();
        let manifest = Manifest {
            revision: "r0".into(),
            pages: refs,
        };
        let index: BTreeMap<&str, &str> = assets.iter().map(|(id, _)| (*id, "image/png")).collect();
        let mut entries = vec![
            ("version".to_string(), b"11".to_vec()),
            (
                "meta".to_string(),
                serde_json::to_vec(&Meta::new("By hand".into())).unwrap(),
            ),
            (
                "state".to_string(),
                serde_json::to_vec(&State::default()).unwrap(),
            ),
            ("data".to_string(), serde_json::to_vec(&manifest).unwrap()),
            (
                "assets/index".to_string(),
                serde_json::to_vec(&index).unwrap(),
            ),
        ];
        for (i, p) in pages.iter().enumerate() {
            entries.push((format!("pages/e{i}"), serde_json::to_vec(p).unwrap()));
        }
        if let Some(text) = text {
            entries.push((TEXT.to_string(), text));
        }
        for (id, body) in assets {
            if let Some(body) = body {
                entries.push((format!("assets/{id}"), body.to_vec()));
            }
        }
        fs::write(path, zip_of(entries)).unwrap();
    }

    /// The file has no orphans: every entry is a fixed one, a page the manifest
    /// lists, or an attachment the index lists, and each listed one is there.
    fn assert_no_orphans(path: &Path) {
        let names: BTreeSet<String> = raw_entries(path).into_keys().collect();
        let manifest = manifest_of(path);
        let index = Rnpf::new(path).unwrap().asset_index().unwrap();

        let mut known: BTreeSet<String> = [
            "version",
            "meta",
            "state",
            "text",
            "data",
            "assets/index",
            "preview",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        known.extend(manifest.pages.iter().map(|r| r.entry.clone()));
        known.extend(index.keys().map(|id| format!("assets/{id}")));
        let orphans: Vec<&String> = names.difference(&known).collect();
        assert!(orphans.is_empty(), "entries nothing lists: {orphans:?}");

        for page_ref in &manifest.pages {
            assert!(
                names.contains(&page_ref.entry),
                "{} is listed but missing",
                page_ref.entry
            );
        }
        for id in index.keys() {
            assert!(
                names.contains(&format!("assets/{id}")),
                "asset {id} is listed but missing"
            );
        }
    }

    fn needs_full(outcome: SaveOutcome) -> NeedsFull {
        match outcome {
            SaveOutcome::NeedsFull(reason) => reason,
            other => panic!("expected NeedsFull, got {other:?}"),
        }
    }

    #[test]
    fn unchanged_pages_are_copied_as_they_are() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let note = note_with(vec![
            page("p0", vec![text_block("t0", "kept")]),
            page("p1", vec![image_block("i1", "b")]),
            page("p2", vec![image_block("i2", "c")]),
        ]);
        let files = BTreeMap::from([
            dir.file("b", b"png-b", "image/png"),
            dir.file("c", b"png-c", "image/png"),
        ]);
        Rnpf::create_from_data(
            &path,
            &note,
            None,
            archive::AssetSources {
                files: &files,
                archive: None,
            },
        )
        .unwrap();
        let before = raw_entries(&path);
        let old = manifest_of(&path);
        let entry_of = |id: &str| old.pages.iter().find(|r| r.id == id).unwrap().entry.clone();

        let changed = page("p3", vec![text_block("t3", "new")]);
        let expected = changed.clone();
        let outcome = Rnpf::save_pages(
            &path,
            &save(&["p0", "p2", "p3"], vec![changed], &old.revision),
            &BTreeMap::new(),
        )
        .unwrap();
        let revision = match outcome {
            SaveOutcome::Saved { revision } => revision,
            other => panic!("expected a partial save, got {other:?}"),
        };

        let after = raw_entries(&path);
        let new = manifest_of(&path);
        assert_eq!(new.revision, revision);
        assert_ne!(revision, old.revision, "a save has a revision of its own");
        let ids: Vec<&str> = new.pages.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, ["p0", "p2", "p3"]);
        for id in ["p0", "p2"] {
            let entry = entry_of(id);
            assert_eq!(after[&entry], before[&entry], "{id} is copied as it is");
            assert_eq!(new.pages.iter().find(|r| r.id == id).unwrap().entry, entry);
        }
        assert!(
            !before.contains_key(&new.pages[2].entry),
            "the changed page has an entry of its own"
        );
        assert!(
            !after.contains_key(&entry_of("p1")),
            "a deleted page's entry is dropped"
        );
        assert_no_orphans(&path);

        let read = Rnpf::new(&path).unwrap().get_data().unwrap();
        assert_eq!(to_json(&read.pages[2]), to_json(&expected));
    }

    #[test]
    fn a_save_with_no_changed_page_writes_the_new_state() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let tape = Block::Tape(TapeBlock {
            id: "k".into(),
            card_id: "c".into(),
            x: 0.0,
            y: 0.0,
            width: 30.0,
            height: 60.0,
            rotation: None,
            color: "#ffcc00".into(),
        });
        let note = note_with(vec![page("p0", vec![tape])]);
        Rnpf::create_from_data(
            &path,
            &note,
            None,
            archive::AssetSources {
                files: &BTreeMap::new(),
                archive: None,
            },
        )
        .unwrap();

        // Grading a card changes only the state: no page is in `changed`.
        let graded = CardProgress { level: 3, due: 9.0 };
        let state = State {
            cards: [("c".to_string(), graded)].into(),
            ..State::default()
        };
        let old = manifest_of(&path);
        let outcome = Rnpf::save_pages(
            &path,
            &PagesSave {
                state,
                ..save(&["p0"], vec![], &old.revision)
            },
            &BTreeMap::new(),
        )
        .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "got {outcome:?}");

        let read = Rnpf::new(&path).unwrap().build_data().unwrap();
        assert_eq!(read.state.cards.get("c").copied(), Some(graded));
        assert_no_orphans(&path);
    }

    /// A page with the v11 blocks between its strokes: a linked stroke, a tape,
    /// a formula, a linked text box with a formula run, and a plain stroke.
    fn mixed_page(id: &str) -> Page {
        let stroke = |sid: &str, link: Option<BlockLink>| {
            Block::Stroke(Stroke {
                id: sid.into(),
                points: (0..6)
                    .map(|i| Point {
                        x: i as f32 * 1.5,
                        y: 10.0 + i as f32,
                        pressure: 0.5,
                    })
                    .collect(),
                color: "#000000".into(),
                thickness: 2.0,
                opacity: 1.0,
                smoothed: None,
                thinning: None,
                fill: None,
                fill_opacity: None,
                link,
            })
        };
        let tape = Block::Tape(TapeBlock {
            id: "k".into(),
            card_id: "c".into(),
            x: 1.0,
            y: 2.0,
            width: 30.0,
            height: 60.0,
            rotation: None,
            color: "#ffcc00".into(),
        });
        let math = Block::Math(MathBlock {
            id: "m".into(),
            x: 4.0,
            y: 5.0,
            width: 50.0,
            height: 20.0,
            latex: r"\int_0^1 x\,dx".into(),
            font_size: 18.0,
            color: "#000000".into(),
            rotation: None,
            inline: Some(false),
        });
        let run = |text: &str, math: bool| TextRun {
            text: text.into(),
            bold: false,
            italic: false,
            underline: false,
            strikethrough: false,
            color: None,
            font_size: None,
            font_family: None,
            math,
        };
        let text = Block::Text(TextBlock {
            id: "t".into(),
            x: 0.0,
            y: 0.0,
            width: 100.0,
            text: "area=".into(),
            font_size: 16.0,
            color: "#000000".into(),
            rotation: None,
            font_family: None,
            align: None,
            runs: Some(vec![run("area=", false), run(r"\int_0^1 x\,dx", true)]),
            link: Some(BlockLink {
                id: "g2".into(),
                note: Some("other-note".into()),
                page: None,
                label: "Other note".into(),
            }),
        });
        let link = BlockLink {
            id: "g".into(),
            note: None,
            page: Some("p9".into()),
            label: "Elsewhere".into(),
        };
        page(
            id,
            vec![
                stroke("a", Some(link)),
                tape,
                math,
                text,
                stroke("b", None),
            ],
        )
    }

    /// An unchanged page with the v11 blocks is copied as it is, and it reads
    /// back with its links, its blocks and their order.
    #[test]
    fn an_unchanged_page_with_v11_blocks_is_copied_raw_in_order() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let kept = mixed_page("p0");
        let note = note_with(vec![kept.clone(), page("p1", vec![text_block("t1", "old")])]);
        Rnpf::create_from_data(&path, &note, None, archive::AssetSources::NONE).unwrap();
        let before = raw_entries(&path);
        let old = manifest_of(&path);
        let kept_entry = old.pages[0].entry.clone();
        assert!(kept_entry.ends_with(".i"), "{kept_entry} holds strokes");

        let outcome = Rnpf::save_pages(
            &path,
            &save(
                &["p0", "p1"],
                vec![page("p1", vec![text_block("t1", "new")])],
                &old.revision,
            ),
            &BTreeMap::new(),
        )
        .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");

        let after = raw_entries(&path);
        let new = manifest_of(&path);
        let ids: Vec<&str> = new.pages.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, ["p0", "p1"], "the order is kept");
        assert_eq!(new.pages[0].entry, kept_entry);
        assert_eq!(after[&kept_entry], before[&kept_entry], "copied as it is");
        assert_no_orphans(&path);

        let read = Rnpf::new(&path).unwrap().get_data().unwrap();
        assert_eq!(to_json(&read.pages[0]), to_json(&kept));
        let blocks = &read.pages[0].layers.last().unwrap().blocks;
        assert_eq!(blocks[0].link().unwrap().page.as_deref(), Some("p9"));
        assert_eq!(blocks[3].link().unwrap().note.as_deref(), Some("other-note"));
    }

    #[test]
    fn attachments_of_unchanged_pages_are_kept_and_unused_ones_dropped() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let note = note_with(vec![
            page("p0", vec![image_block("i0", "a")]),
            page("p1", vec![image_block("i1", "b"), image_block("i2", "c")]),
        ]);
        let files = BTreeMap::from([
            dir.file("a", b"png-a", "image/png"),
            dir.file("b", b"png-b", "image/png"),
            dir.file("c", b"png-c", "image/png"),
        ]);
        Rnpf::create_from_data(
            &path,
            &note,
            None,
            archive::AssetSources {
                files: &files,
                archive: None,
            },
        )
        .unwrap();
        let revision = manifest_of(&path).revision;

        // p1 now uses only the new attachment "d", so "b" and "c" go. "a" is
        // used by p0 alone, and p0 is unchanged: it must be kept from the file.
        let changed = vec![page("p1", vec![image_block("i3", "d")])];
        let new_files = BTreeMap::from([dir.file("d", b"png-d", "image/png")]);
        let outcome =
            Rnpf::save_pages(&path, &save(&["p0", "p1"], changed, &revision), &new_files).unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");

        let archive = Rnpf::new(&path).unwrap();
        let index = archive.asset_index().unwrap();
        assert_eq!(
            index.keys().map(String::as_str).collect::<Vec<_>>(),
            ["a", "d"]
        );
        assert_eq!(
            archive.asset("a").unwrap().as_deref(),
            Some(&b"png-a"[..]),
            "kept from the file"
        );
        assert_eq!(archive.asset("d").unwrap().as_deref(), Some(&b"png-d"[..]));
        assert_no_orphans(&path);
    }

    fn cover(image: &str) -> Option<crate::structs::data::NoteCover> {
        Some(crate::structs::data::NoteCover {
            color: Some("teal".into()),
            image: Some(image.into()),
            ..Default::default()
        })
    }

    /// The cover picture belongs to no page, so a partial save must count it
    /// itself: a save with no changed page used to drop it.
    #[test]
    fn a_partial_save_keeps_the_cover_picture_and_drops_a_replaced_one() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let mut note = note_with(vec![page("p0", vec![image_block("i0", "a")])]);
        note.meta.cover = cover("old-cover");
        let files = BTreeMap::from([
            dir.file("a", b"png-a", "image/png"),
            dir.file("old-cover", b"jpeg-old", "image/jpeg"),
        ]);
        Rnpf::create_from_data(
            &path,
            &note,
            None,
            archive::AssetSources {
                files: &files,
                archive: None,
            },
        )
        .unwrap();

        // No page changed, no loose files: the cover comes from the file.
        let mut kept = save(&["p0"], vec![], &manifest_of(&path).revision);
        kept.meta = note.meta.clone();
        let mut held = BTreeSet::new();
        let outcome = Rnpf::save_pages_with(&path, &kept, &BTreeMap::new(), |used| {
            held = used.clone();
            Ok(())
        })
        .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        assert!(held.contains("old-cover"), "the hook does not see it as dropped");
        let archive = Rnpf::new(&path).unwrap();
        assert_eq!(archive.asset("old-cover").unwrap().as_deref(), Some(&b"jpeg-old"[..]));
        assert_eq!(archive.build_data().unwrap().meta.cover, note.meta.cover);
        drop(archive);

        // A new picture from a loose file replaces it; the old one goes.
        let mut replaced = save(&["p0"], vec![], &manifest_of(&path).revision);
        replaced.meta.cover = cover("new-cover");
        let new_files = BTreeMap::from([dir.file("new-cover", b"jpeg-new", "image/jpeg")]);
        let outcome = Rnpf::save_pages(&path, &replaced, &new_files).unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        let archive = Rnpf::new(&path).unwrap();
        assert_eq!(
            archive.asset_index().unwrap().keys().map(String::as_str).collect::<Vec<_>>(),
            ["a", "new-cover"]
        );
        assert_eq!(archive.asset("new-cover").unwrap().as_deref(), Some(&b"jpeg-new"[..]));
        drop(archive);
        assert_no_orphans(&path);

        // A cover picture in no source is refused, as a page's would be.
        let before = fs::read(&path).unwrap();
        let mut missing = save(&["p0"], vec![], &manifest_of(&path).revision);
        missing.meta.cover = cover("nowhere");
        let err = Rnpf::save_pages(&path, &missing, &BTreeMap::new()).unwrap_err();
        assert!(matches!(&err, RnpfError::MissingAsset(id) if id == "nowhere"), "{err:?}");
        assert_eq!(fs::read(&path).unwrap(), before, "the note is as it was");

        // So is one over the cap, before the note is replaced.
        let mut too_large = save(&["p0"], vec![], &manifest_of(&path).revision);
        too_large.meta.cover = cover("huge");
        let huge = vec![0u8; archive::MAX_COVER_BYTES as usize + 1];
        let huge_files = BTreeMap::from([dir.file("huge", &huge, "image/jpeg")]);
        let err = Rnpf::save_pages(&path, &too_large, &huge_files).unwrap_err();
        assert!(matches!(err, RnpfError::CoverTooLarge), "{err:?}");
        assert_eq!(fs::read(&path).unwrap(), before, "the note is as it was");
        assert_eq!(dir.temp_files(), 0);
    }

    #[test]
    fn a_stale_revision_needs_a_full_save() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let note = note_with(vec![page("p0", vec![])]);
        Rnpf::create_from_data(&path, &note, None, archive::AssetSources::NONE).unwrap();
        let before = fs::read(&path).unwrap();

        let outcome = Rnpf::save_pages(
            &path,
            &save(&["p0"], vec![], "saved-by-someone-else"),
            &BTreeMap::new(),
        )
        .unwrap();
        assert_eq!(needs_full(outcome), NeedsFull::RevisionChanged);
        assert_eq!(fs::read(&path).unwrap(), before, "nothing is written");
        assert_eq!(dir.temp_files(), 0);
    }

    #[test]
    fn an_older_file_needs_a_full_save() {
        let dir = TempDir::new();
        let path = dir.path("old.rnpf");
        let note = note_with(vec![page("p0", vec![])]);
        let bytes = zip_of(vec![
            ("version".into(), b"10".to_vec()),
            ("meta".into(), serde_json::to_vec(&note.meta).unwrap()),
            ("state".into(), serde_json::to_vec(&note.state).unwrap()),
            ("data".into(), serde_json::to_vec(&note.content).unwrap()),
        ]);
        fs::write(&path, &bytes).unwrap();

        let outcome =
            Rnpf::save_pages(&path, &save(&["p0"], vec![], "any"), &BTreeMap::new()).unwrap();
        assert_eq!(needs_full(outcome), NeedsFull::NotCurrentVersion(10));
        assert_eq!(
            fs::read(&path).unwrap(),
            bytes,
            "older files are not touched"
        );
    }

    #[test]
    fn a_missing_or_unreadable_file_needs_a_full_save() {
        let dir = TempDir::new();
        let missing = dir.path("missing.rnpf");
        let outcome =
            Rnpf::save_pages(&missing, &save(&["p0"], vec![], "any"), &BTreeMap::new()).unwrap();
        assert!(matches!(needs_full(outcome), NeedsFull::Unreadable(_)));
        assert!(
            !missing.exists(),
            "a missing note is not created by a partial save"
        );

        let plain = dir.path("plain.rnpf");
        fs::write(&plain, b"not a zip").unwrap();
        let outcome =
            Rnpf::save_pages(&plain, &save(&["p0"], vec![], "any"), &BTreeMap::new()).unwrap();
        assert!(matches!(needs_full(outcome), NeedsFull::Unreadable(_)));
        assert_eq!(fs::read(&plain).unwrap(), b"not a zip");
    }

    #[test]
    fn a_manifest_entry_missing_from_the_file_needs_a_full_save() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let manifest = Manifest {
            revision: "r0".into(),
            pages: vec![PageRef {
                id: "p0".into(),
                entry: "pages/gone".into(),
                assets: vec![],
                size: 0,
            }],
        };
        fs::write(
            &path,
            zip_of(vec![
                ("version".into(), b"11".to_vec()),
                (
                    "meta".into(),
                    serde_json::to_vec(&Meta::new("x".into())).unwrap(),
                ),
                (
                    "state".into(),
                    serde_json::to_vec(&State::default()).unwrap(),
                ),
                ("data".into(), serde_json::to_vec(&manifest).unwrap()),
            ]),
        )
        .unwrap();

        let outcome =
            Rnpf::save_pages(&path, &save(&["p0"], vec![], "r0"), &BTreeMap::new()).unwrap();
        assert_eq!(
            needs_full(outcome),
            NeedsFull::MissingEntry("pages/gone".into())
        );
    }

    /// The CRC is what catches it: the flipped byte keeps the page valid JSON,
    /// with the same text entry, so only the checksum can refuse the copy.
    #[test]
    fn a_damaged_unchanged_page_needs_a_full_save() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let p0 = page("p0", vec![text_block("t0", "first")]);
        let p1 = page("p1", vec![text_block("t1", "second")]);
        let text = NoteText::from_pages(&[p0.clone(), p1.clone()]);
        v11_by_hand(
            &path,
            &[p0, p1.clone()],
            Some(serde_json::to_vec(&text).unwrap()),
            &[],
        );

        // Stored entries are not compressed, so the bytes in the file are the
        // page's JSON. Turn the "p1" of its id into "p0".
        let json = serde_json::to_vec(&p1).unwrap();
        let at = json.windows(4).position(|w| w == b"\"p1\"").unwrap() + 2;
        let mut bytes = fs::read(&path).unwrap();
        let start = {
            let mut zip = ZipArchive::new(Cursor::new(&bytes)).unwrap();
            zip.by_name_raw(b"pages/e1").unwrap().data_start().unwrap() as usize
        };
        assert_eq!(bytes[start + at], b'1');
        bytes[start + at] ^= 0x01;
        fs::write(&path, &bytes).unwrap();

        let outcome = Rnpf::save_pages(
            &path,
            &save(&["p0", "p1", "p2"], vec![page("p2", vec![])], "r0"),
            &BTreeMap::new(),
        )
        .unwrap();
        assert_eq!(needs_full(outcome), NeedsFull::DamagedEntry("p1".into()));
        assert_eq!(
            fs::read(&path).unwrap(),
            bytes,
            "the damaged note is left as it was"
        );
        assert_eq!(dir.temp_files(), 0);
    }

    #[test]
    fn a_damaged_text_entry_needs_a_full_save() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        v11_by_hand(
            &path,
            &[page("p0", vec![])],
            Some(b"{not json".to_vec()),
            &[],
        );

        let outcome =
            Rnpf::save_pages(&path, &save(&["p0"], vec![], "r0"), &BTreeMap::new()).unwrap();
        assert_eq!(needs_full(outcome), NeedsFull::DamagedEntry(TEXT.into()));
    }

    #[test]
    fn a_page_order_the_file_cannot_take_needs_a_full_save() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let note = note_with(vec![page("p0", vec![]), page("p1", vec![])]);
        Rnpf::create_from_data(&path, &note, None, archive::AssetSources::NONE).unwrap();
        let before = fs::read(&path).unwrap();
        let revision = manifest_of(&path).revision;
        let none = BTreeMap::new();

        let unknown =
            Rnpf::save_pages(&path, &save(&["p0", "ghost"], vec![], &revision), &none).unwrap();
        assert_eq!(needs_full(unknown), NeedsFull::UnknownPage("ghost".into()));

        let stray = Rnpf::save_pages(
            &path,
            &save(&["p0"], vec![page("p9", vec![])], &revision),
            &none,
        )
        .unwrap();
        assert_eq!(needs_full(stray), NeedsFull::PageNotInOrder("p9".into()));

        let repeated =
            Rnpf::save_pages(&path, &save(&["p0", "p0"], vec![], &revision), &none).unwrap();
        assert!(matches!(needs_full(repeated), NeedsFull::BadPageOrder(_)));

        let empty_id = Rnpf::save_pages(&path, &save(&[""], vec![], &revision), &none).unwrap();
        assert!(matches!(needs_full(empty_id), NeedsFull::BadPageOrder(_)));

        let no_pages = Rnpf::save_pages(&path, &save(&[], vec![], &revision), &none).unwrap();
        assert!(matches!(needs_full(no_pages), NeedsFull::BadPageOrder(_)));

        let twice = Rnpf::save_pages(
            &path,
            &save(
                &["p0", "p1"],
                vec![page("p1", vec![]), page("p1", vec![])],
                &revision,
            ),
            &none,
        )
        .unwrap();
        assert!(matches!(needs_full(twice), NeedsFull::BadPageOrder(_)));

        assert_eq!(fs::read(&path).unwrap(), before);
        assert_eq!(dir.temp_files(), 0);
    }

    #[test]
    fn too_many_pages_are_refused_before_anything_is_read() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let note = note_with(vec![page("p0", vec![])]);
        Rnpf::create_from_data(&path, &note, None, archive::AssetSources::NONE).unwrap();
        let before = fs::read(&path).unwrap();

        let order: Vec<String> = (0..=manifest::MAX_PAGE_REFS)
            .map(|i| format!("p{i}"))
            .collect();
        let request = PagesSave {
            page_order: order,
            ..save(&[], vec![], &manifest_of(&path).revision)
        };
        let err = Rnpf::save_pages(&path, &request, &BTreeMap::new()).unwrap_err();
        assert!(
            matches!(&err, RnpfError::DamagedPages(m) if m.contains("more than 10000 pages")),
            "{err}"
        );
        assert_eq!(fs::read(&path).unwrap(), before);
    }

    #[test]
    fn an_attachment_in_no_source_fails_the_save_and_leaves_the_note() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let note = note_with(vec![page("p0", vec![])]);
        Rnpf::create_from_data(&path, &note, None, archive::AssetSources::NONE).unwrap();
        let before = fs::read(&path).unwrap();
        let revision = manifest_of(&path).revision;

        let changed = vec![page("p1", vec![image_block("i", "zz")])];
        let err = Rnpf::save_pages(
            &path,
            &save(&["p0", "p1"], changed, &revision),
            &BTreeMap::new(),
        )
        .unwrap_err();
        assert!(
            matches!(&err, RnpfError::MissingAsset(id) if id == "zz"),
            "{err}"
        );
        assert_eq!(fs::read(&path).unwrap(), before);
        assert_eq!(dir.temp_files(), 0);
    }

    #[test]
    fn an_attachment_the_file_lists_but_does_not_hold_needs_a_full_save() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        v11_by_hand(
            &path,
            &[page("p0", vec![image_block("i0", "a")])],
            None,
            &[("a", None)],
        );
        let revision = manifest_of(&path).revision;

        let outcome =
            Rnpf::save_pages(&path, &save(&["p0"], vec![], &revision), &BTreeMap::new()).unwrap();
        assert_eq!(
            needs_full(outcome),
            NeedsFull::MissingEntry("assets/a".into())
        );
    }

    #[test]
    fn the_preview_is_kept_unless_the_save_brings_one() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let note = note_with(vec![page("p0", vec![]), page("p1", vec![])]);
        Rnpf::create_from_data(&path, &note, Some(PNG_A), archive::AssetSources::NONE).unwrap();
        let revision = manifest_of(&path).revision;

        let kept =
            Rnpf::save_pages(&path, &save(&["p0"], vec![], &revision), &BTreeMap::new()).unwrap();
        let revision = match kept {
            SaveOutcome::Saved { revision } => revision,
            other => panic!("{other:?}"),
        };
        assert_eq!(
            Rnpf::new(&path).unwrap().get_preview().as_deref(),
            Some(PNG_A)
        );

        let replaced = PagesSave {
            preview: Some(PNG_B.into()),
            ..save(&["p0"], vec![], &revision)
        };
        let outcome = Rnpf::save_pages(&path, &replaced, &BTreeMap::new()).unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        assert_eq!(
            Rnpf::new(&path).unwrap().get_preview().as_deref(),
            Some(PNG_B)
        );
    }

    /// An unchanged page's text comes from the old `text` entry: the entry says
    /// something the page does not, and the save keeps that.
    #[test]
    fn unchanged_text_comes_from_the_old_text_entry() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let old_text = NoteText {
            pages: vec![
                PageText {
                    id: "p0".into(),
                    name: "Page p0".into(),
                    section: None,
                    text: "from the text entry".into(),
                    links: Some(Vec::new()),
                },
                PageText {
                    id: "p1".into(),
                    name: "Page p1".into(),
                    section: None,
                    text: "second".into(),
                    links: Some(Vec::new()),
                },
            ],
        };
        v11_by_hand(
            &path,
            &[
                page("p0", vec![text_block("t0", "from the page")]),
                page("p1", vec![]),
            ],
            Some(serde_json::to_vec(&old_text).unwrap()),
            &[],
        );

        let changed = vec![page("p2", vec![text_block("t2", "new")])];
        let outcome = Rnpf::save_pages(
            &path,
            &save(&["p0", "p1", "p2"], changed, "r0"),
            &BTreeMap::new(),
        )
        .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");

        let text = Rnpf::new(&path).unwrap().get_text().unwrap();
        assert_eq!(text.pages[0].text, "from the text entry");
        assert_eq!(text.pages[1].text, "second");
        assert_eq!(
            text.pages[2].text, "new",
            "a changed page's text is its content"
        );
    }

    /// A text entry from before links were indexed says nothing about its
    /// pages' links. An unchanged page is then parsed again, so its link is
    /// indexed in the new entry.
    #[test]
    fn an_old_text_entry_without_links_is_not_trusted_for_its_pages() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let mut linked = text_block("t0", "from the page");
        if let Block::Text(t) = &mut linked {
            t.link = Some(BlockLink {
                id: "g".into(),
                note: None,
                page: Some("p1".into()),
                label: "Page two".into(),
            });
        }
        let old_text = NoteText {
            pages: vec![
                PageText {
                    id: "p0".into(),
                    name: "Page p0".into(),
                    section: None,
                    text: "stale".into(),
                    links: None,
                },
                PageText {
                    id: "p1".into(),
                    name: "Page p1".into(),
                    section: None,
                    text: "second".into(),
                    links: Some(Vec::new()),
                },
            ],
        };
        v11_by_hand(
            &path,
            &[page("p0", vec![linked]), page("p1", vec![])],
            Some(serde_json::to_vec(&old_text).unwrap()),
            &[],
        );

        let outcome = Rnpf::save_pages(
            &path,
            &save(&["p0", "p1", "p2"], vec![page("p2", vec![])], "r0"),
            &BTreeMap::new(),
        )
        .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");

        let text = Rnpf::new(&path).unwrap().get_text().unwrap();
        assert_eq!(text.pages[0].text, "from the page");
        assert_eq!(
            text.pages[0].links,
            Some(vec![crate::io::search::LinkRef {
                note: None,
                page: Some("p1".into()),
            }])
        );
        assert_eq!(text.pages[1].links, Some(Vec::new()));
    }

    #[test]
    fn text_is_read_from_the_pages_when_the_text_entry_is_absent() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let (p0, p1) = (
            page("p0", vec![text_block("t0", "zero")]),
            page("p1", vec![text_block("t1", "one")]),
        );
        v11_by_hand(&path, &[p0.clone(), p1.clone()], None, &[]);

        let p2 = page("p2", vec![text_block("t2", "two")]);
        let outcome = Rnpf::save_pages(
            &path,
            &save(&["p0", "p1", "p2"], vec![p2.clone()], "r0"),
            &BTreeMap::new(),
        )
        .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        assert_eq!(
            Rnpf::new(&path).unwrap().get_text().unwrap(),
            NoteText::from_pages(&[p0, p1, p2])
        );
    }

    #[test]
    fn text_is_read_from_the_pages_the_text_entry_does_not_cover() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let (p0, p1) = (
            page("p0", vec![text_block("t0", "zero")]),
            page("p1", vec![text_block("t1", "one")]),
        );
        // One entry for two pages: the entry is not trusted, so both are read.
        let partial_text = NoteText::from_pages(std::slice::from_ref(&p0));
        v11_by_hand(
            &path,
            &[p0.clone(), p1.clone()],
            Some(serde_json::to_vec(&partial_text).unwrap()),
            &[],
        );

        let outcome =
            Rnpf::save_pages(&path, &save(&["p0", "p1"], vec![], "r0"), &BTreeMap::new()).unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        assert_eq!(
            Rnpf::new(&path).unwrap().get_text().unwrap(),
            NoteText::from_pages(&[p0, p1])
        );
    }

    /// Repeated ids in the old text entry are not trusted: the text is then read
    /// from each page, so a wrong entry never reaches the new file.
    #[test]
    fn a_text_entry_with_repeated_ids_is_not_trusted() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let (p0, p1) = (
            page("p0", vec![text_block("t0", "zero")]),
            page("p1", vec![text_block("t1", "one")]),
        );
        let repeated = NoteText {
            pages: vec![
                PageText { id: "p0".into(), name: "Page p0".into(), section: None, text: "stale".into(), links: Some(Vec::new()) },
                PageText { id: "p0".into(), name: "Page p0".into(), section: None, text: "stale again".into(), links: Some(Vec::new()) },
            ],
        };
        v11_by_hand(&path, &[p0.clone(), p1.clone()], Some(serde_json::to_vec(&repeated).unwrap()), &[]);

        let outcome = Rnpf::save_pages(&path, &save(&["p0", "p1"], vec![], "r0"), &BTreeMap::new()).unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        assert_eq!(Rnpf::new(&path).unwrap().get_text().unwrap(), NoteText::from_pages(&[p0, p1]));
    }

    #[cfg(windows)]
    /// The hook sees the attachments the new file holds and the old file still
    /// in place, and runs only for a save that writes: not for a `NeedsFull`,
    /// an error from the checks, or a failure of the hook itself.
    #[test]
    fn the_hook_runs_before_the_replace_and_only_for_a_save_that_writes() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let note = note_with(vec![
            page("p0", vec![text_block("t0", "kept")]),
            page("p1", vec![image_block("i1", "b")]),
        ]);
        let files = BTreeMap::from([dir.file("b", b"png-b", "image/png")]);
        Rnpf::create_from_data(
            &path,
            &note,
            None,
            archive::AssetSources {
                files: &files,
                archive: None,
            },
        )
        .unwrap();
        let before = fs::read(&path).unwrap();
        let revision = manifest_of(&path).revision;

        let mut seen = None;
        let changed = vec![page("p1", vec![image_block("i1", "b")])];
        let outcome = Rnpf::save_pages_with(
            &path,
            &save(&["p0", "p1"], changed.clone(), &revision),
            &BTreeMap::new(),
            |used| {
                seen = Some((used.clone(), fs::read(&path).unwrap()));
                Ok(())
            },
        )
        .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        let (used, old) = seen.expect("the hook runs for a save that writes");
        assert_eq!(used, BTreeSet::from(["b".to_string()]));
        assert_eq!(old, before, "the note is still the old file when the hook runs");

        let mut ran = false;
        let outcome = Rnpf::save_pages_with(
            &path,
            &save(&["p0", "p1"], changed.clone(), "saved-by-someone-else"),
            &BTreeMap::new(),
            |_| {
                ran = true;
                Ok(())
            },
        )
        .unwrap();
        assert_eq!(needs_full(outcome), NeedsFull::RevisionChanged);
        assert!(!ran, "a NeedsFull never reaches the hook");

        let revision = manifest_of(&path).revision;
        let missing = vec![page("p1", vec![image_block("i1", "zz")])];
        let before = fs::read(&path).unwrap();
        let mut ran = false;
        let err = Rnpf::save_pages_with(&path, &save(&["p0", "p1"], missing, &revision), &BTreeMap::new(), |_| {
            ran = true;
            Ok(())
        })
        .unwrap_err();
        assert!(matches!(err, RnpfError::MissingAsset(ref id) if id == "zz"), "{err:?}");
        assert!(!ran, "a failed check never reaches the hook");
        assert_eq!(fs::read(&path).unwrap(), before);

        let err = Rnpf::save_pages_with(&path, &save(&["p0", "p1"], changed, &revision), &BTreeMap::new(), |_| {
            Err(RnpfError::InvalidFile)
        })
        .unwrap_err();
        assert!(matches!(err, RnpfError::InvalidFile), "{err:?}");
        assert_eq!(fs::read(&path).unwrap(), before, "a failing hook leaves the note");
        assert_eq!(dir.temp_files(), 0, "and removes the new file");
    }

    // Windows only: it holds the file open with `share_mode`, which other systems lack.
    #[cfg(windows)]
    #[test]
    fn a_save_that_cannot_replace_the_note_keeps_it_and_removes_the_temp_file() {
        use std::os::windows::fs::OpenOptionsExt;

        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let note = note_with(vec![page("p0", vec![])]);
        Rnpf::create_from_data(&path, &note, None, archive::AssetSources::NONE).unwrap();
        let before = fs::read(&path).unwrap();
        let revision = manifest_of(&path).revision;

        // Another program may read the note but not replace it (FILE_SHARE_READ
        // only), so the final rename is refused after its retries.
        let held = File::options()
            .read(true)
            .share_mode(1)
            .open(&path)
            .unwrap();
        let outcome = Rnpf::save_pages(
            &path,
            &save(&["p0", "p1"], vec![page("p1", vec![])], &revision),
            &BTreeMap::new(),
        );
        drop(held);

        assert!(outcome.is_err(), "the replace is refused: {outcome:?}");
        assert_eq!(fs::read(&path).unwrap(), before, "the note is as it was");
        assert_eq!(dir.temp_files(), 0, "the temp file is removed");
    }

    /// A partial save counts the pages it keeps as well as the ones it changes.
    /// Over the limit by one byte it is an error, not a request for a full save,
    /// and the note is left as it was. Exactly the limit saves, and reads back
    /// at that limit; the reader refuses the same note one byte lower.
    #[test]
    fn a_partial_save_over_the_limit_is_refused_and_exact_limit_saves() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let kept = page("p0", vec![text_block("t0", &"k".repeat(3000))]);
        let note = note_with(vec![kept.clone(), page("p1", vec![text_block("t1", "small")])]);
        Rnpf::create_from_data(&path, &note, None, archive::AssetSources::NONE).unwrap();
        let before = fs::read(&path).unwrap();
        let revision = manifest_of(&path).revision;

        // p0 is kept as it is; p1 is replaced by a page of its own size. Each
        // fits the limit alone, together they do not.
        let changed = page("p1", vec![text_block("t1", &"c".repeat(2000))]);
        let kept_size = serde_json::to_vec(&kept).unwrap().len() as u64;
        let changed_size = serde_json::to_vec(&changed).unwrap().len() as u64;
        let total = kept_size + changed_size;
        let request = save(&["p0", "p1"], vec![changed], &revision);

        let err = Rnpf::save_pages_limited(
            &path,
            &request,
            &BTreeMap::new(),
            |_| Ok(()),
            PageLimits { total: total - 1 },
        )
        .unwrap_err();
        assert!(matches!(err, RnpfError::NoteTooLarge), "{err}");
        assert_eq!(fs::read(&path).unwrap(), before, "the note is as it was");
        assert_eq!(dir.temp_files(), 0, "the new file is removed");

        let outcome = Rnpf::save_pages_limited(
            &path,
            &request,
            &BTreeMap::new(),
            |_| Ok(()),
            PageLimits { total },
        )
        .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        let saved = Rnpf::new(&path).unwrap();
        assert_eq!(saved.read_pages(PageLimits { total }).unwrap().pages.len(), 2);
        let err = saved.read_pages(PageLimits { total: total - 1 }).unwrap_err();
        assert!(matches!(&err, RnpfError::DamagedPages(m) if m.contains("too large")), "{err}");
    }

    /// A verbose entry the partial save keeps as it is, next to a changed page
    /// that is written compact: both read back, and the changed one is smaller.
    #[test]
    fn a_partial_save_keeps_verbose_pages_and_writes_compact_ones() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let verbose_kept = ink::sample_stroke_page("p0", 400);
        v11_by_hand(&path, &[verbose_kept.clone(), page("p1", vec![])], None, &[]);
        let kept_entry = manifest_of(&path).pages[0].entry.clone();

        let changed = ink::sample_stroke_page("p2", 400);
        let outcome = Rnpf::save_pages(
            &path,
            &save(&["p0", "p1", "p2"], vec![changed.clone()], "r0"),
            &BTreeMap::new(),
        )
        .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");

        let read = Rnpf::new(&path).unwrap().get_data().unwrap();
        assert_eq!(to_json(&read.pages[0]), to_json(&verbose_kept), "kept as it was");
        let compact = ink::decode_page(&ink::encode_page(&changed).unwrap(), u64::MAX).unwrap();
        assert_eq!(to_json(&read.pages[2]), to_json(&compact), "written compact");
        let saved = manifest_of(&path);
        assert_eq!(saved.pages[0].entry, kept_entry, "a kept entry keeps its name");
        assert!(saved.pages[2].entry.ends_with(".i"), "{}", saved.pages[2].entry);
        let stored = entry_bytes(&path, &saved.pages[2].entry);
        assert!(stored.len() * 3 < serde_json::to_vec(&changed).unwrap().len());
        assert_no_orphans(&path);

        // A second save copies the compact p2 raw, and the verbose p0 again,
        // and changes only p1. Both must still read back as they were.
        let before = raw_entries(&path);
        let manifest = manifest_of(&path);
        let entry_of = |id: &str| manifest.pages.iter().find(|r| r.id == id).unwrap().entry.clone();
        let revision = manifest.revision.clone();
        let changed_p1 = ink::sample_stroke_page("p1", 30);
        let outcome = Rnpf::save_pages(
            &path,
            &save(&["p0", "p1", "p2"], vec![changed_p1.clone()], &revision),
            &BTreeMap::new(),
        )
        .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");

        let after = raw_entries(&path);
        for id in ["p0", "p2"] {
            let entry = entry_of(id);
            assert_eq!(after[&entry], before[&entry], "{id} is copied as it is");
        }
        let read = Rnpf::new(&path).unwrap().get_data().unwrap();
        assert_eq!(to_json(&read.pages[0]), to_json(&verbose_kept), "verbose, again");
        assert_eq!(to_json(&read.pages[2]), to_json(&compact), "compact, again");
        let changed_back = ink::decode_page(&ink::encode_page(&changed_p1).unwrap(), u64::MAX).unwrap();
        assert_eq!(to_json(&read.pages[1]), to_json(&changed_back), "the changed page");
        assert_no_orphans(&path);
    }

    /// A partial save counts the kept page at the size its manifest records,
    /// and the changed page at its verbose size, though both are stored compact.
    /// One byte less refuses the save; exactly the sum saves and reads back.
    #[test]
    fn a_partial_save_counts_verbose_sizes_of_kept_and_changed_pages() {
        let dir = TempDir::new();
        let path = dir.path("note.rnpf");
        let kept = ink::sample_stroke_page("p0", 1500);
        let note = note_with(vec![kept.clone(), page("p1", vec![])]);
        Rnpf::create_from_data(&path, &note, None, archive::AssetSources::NONE).unwrap();
        let before = fs::read(&path).unwrap();
        let revision = manifest_of(&path).revision;

        let changed = ink::sample_stroke_page("p1", 1500);
        let total = serde_json::to_vec(&kept).unwrap().len() as u64
            + serde_json::to_vec(&changed).unwrap().len() as u64;
        let request = save(&["p0", "p1"], vec![changed], &revision);

        let err = Rnpf::save_pages_limited(
            &path,
            &request,
            &BTreeMap::new(),
            |_| Ok(()),
            PageLimits { total: total - 1 },
        )
        .unwrap_err();
        assert!(matches!(err, RnpfError::NoteTooLarge), "{err}");
        assert_eq!(fs::read(&path).unwrap(), before, "the note is as it was");
        assert_eq!(dir.temp_files(), 0);

        let outcome = Rnpf::save_pages_limited(
            &path,
            &request,
            &BTreeMap::new(),
            |_| Ok(()),
            PageLimits { total },
        )
        .unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
        let saved = Rnpf::new(&path).unwrap();
        assert_eq!(saved.read_pages(PageLimits { total }).unwrap().pages.len(), 2);
    }

    /// A small generator with a fixed seed, so a failing run can be replayed.
    struct Rng(u64);
    impl Rng {
        fn next_u64(&mut self) -> u64 {
            // xorshift64*
            self.0 ^= self.0 >> 12;
            self.0 ^= self.0 << 25;
            self.0 ^= self.0 >> 27;
            self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
        }
        fn below(&mut self, n: usize) -> usize {
            (self.next_u64() % n as u64) as usize
        }
        fn chance(&mut self, percent: usize) -> bool {
            self.below(100) < percent
        }
    }

    const WORDS: [&str; 5] = ["lecture", "energy", "proof", "draft", "exam"];
    const POOL: [&str; 4] = ["a", "b", "c", "d"];

    fn random_page(rng: &mut Rng, id: &str) -> Page {
        let mut page = Page {
            id: id.into(),
            name: format!("Page {}", rng.below(50)),
            ..Page::default()
        };
        if rng.chance(30) {
            page.section = Some(PageSection {
                id: format!("s{}", rng.below(3)),
                name: format!("Week {}", rng.below(3)),
            });
        }
        if rng.chance(20) {
            page.background_asset = Some(POOL[rng.below(POOL.len())].into());
        }
        if rng.chance(20) {
            page.background_text = Some(WORDS[rng.below(WORDS.len())].into());
        }
        let count = rng.below(4);
        let blocks = (0..count)
            .map(|k| {
                if rng.chance(50) {
                    text_block(&format!("{id}-t{k}"), WORDS[rng.below(WORDS.len())])
                } else {
                    image_block(&format!("{id}-i{k}"), POOL[rng.below(POOL.len())])
                }
            })
            .collect();
        page.layers.last_mut().unwrap().blocks = blocks;
        page
    }

    /// One random edit of `pages`: some deleted, some rewritten, some added,
    /// the order sometimes shuffled. Returns the new order and the pages that
    /// are new or rewritten.
    fn random_edit(rng: &mut Rng, pages: &[Page], step: usize) -> (Vec<Page>, Vec<Page>) {
        let mut order = Vec::new();
        let mut changed = Vec::new();
        for page in pages {
            if pages.len() > 1 && rng.chance(15) {
                continue;
            }
            if rng.chance(35) {
                let rewritten = random_page(rng, &page.id);
                changed.push(rewritten.clone());
                order.push(rewritten);
            } else {
                order.push(page.clone());
            }
        }
        for k in 0..rng.below(3) {
            let added = random_page(rng, &format!("n{step}-{k}"));
            changed.push(added.clone());
            order.push(added);
        }
        if order.is_empty() {
            let added = random_page(rng, &format!("n{step}-x"));
            changed.push(added.clone());
            order.push(added);
        }
        if rng.chance(30) {
            for i in (1..order.len()).rev() {
                let j = rng.below(i + 1);
                order.swap(i, j);
            }
        }
        (order, changed)
    }

    /// `partial` reads back as the note `full` was written from: its pages,
    /// metadata, view state, text, preview, attachments and index entry.
    fn assert_same_note(partial: &Path, full: &Path, note: &NoteData) {
        let p = Rnpf::new(partial).unwrap();
        let f = Rnpf::new(full).unwrap();
        assert_eq!(
            to_json(&p.get_data().unwrap()),
            to_json(&note.content),
            "pages"
        );

        let (pb, fb) = (p.build_data().unwrap(), f.build_data().unwrap());
        assert_eq!(to_json(&pb.meta), to_json(&fb.meta), "meta");
        assert_eq!(to_json(&pb.state), to_json(&fb.state), "state");

        assert_eq!(
            p.get_text().unwrap(),
            NoteText::from_content(&note.content),
            "search text"
        );
        assert_eq!(
            p.get_text().unwrap(),
            f.get_text().unwrap(),
            "search text against a full save"
        );
        assert_eq!(p.get_preview(), f.get_preview(), "preview");

        let index = f.asset_index().unwrap();
        assert_eq!(p.asset_index().unwrap(), index, "attachment index");
        for id in index.keys() {
            assert_eq!(
                p.asset(id).unwrap(),
                f.asset(id).unwrap(),
                "attachment {id}"
            );
        }
        for id in POOL {
            if !index.contains_key(id) {
                assert_eq!(p.asset(id).unwrap(), None, "unused attachment {id} is gone");
            }
        }

        let (ip, ifl) = (index_file(partial).unwrap(), index_file(full).unwrap());
        assert_eq!(
            (
                ip.title,
                ip.folder,
                ip.tags,
                ip.created_at,
                ip.edited_at,
                ip.preview
            ),
            (
                ifl.title,
                ifl.folder,
                ifl.tags,
                ifl.created_at,
                ifl.edited_at,
                ifl.preview
            ),
            "index entry"
        );
    }

    /// Random sequences of edits (rewrites, deletions, additions, reorders),
    /// each saved partially. After every save the file reads back as a full
    /// save of the same note, through every reader.
    #[test]
    fn partial_saves_read_back_as_a_full_save_of_the_same_note() {
        let dir = TempDir::new();
        let all_files = BTreeMap::from(
            POOL.map(|id| dir.file(id, format!("png-{id}").as_bytes(), "image/png")),
        );

        // What the runs must have covered, or the test proves little.
        let (mut kept, mut deleted, mut from_file) = (0, 0, 0);
        for seed in 1..=25u64 {
            let mut rng = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
            let path = dir.path(&format!("partial-{seed}.rnpf"));
            let full = dir.path(&format!("full-{seed}.rnpf"));
            let first_count = 1 + rng.below(4);
            let mut pages: Vec<Page> = (0..first_count)
                .map(|k| random_page(&mut rng, &format!("p{k}")))
                .collect();
            let note = note_with(pages.clone());
            Rnpf::create_from_data(
                &path,
                &note,
                Some(PNG_A),
                archive::AssetSources {
                    files: &all_files,
                    archive: None,
                },
            )
            .unwrap();

            for step in 1..=8 {
                let (order, changed) = random_edit(&mut rng, &pages, step);
                let mut note = note_with(order.clone());
                note.meta.title = format!("Seed {seed}, step {step}");
                note.state.current_page = rng.below(order.len()) as u32;

                // Loose files only for the attachments the changed pages use;
                // the others must come from the file itself.
                let used_now: BTreeSet<String> =
                    changed.iter().flat_map(Page::used_assets).collect();
                let loose: BTreeMap<String, AssetFile> = all_files
                    .iter()
                    .filter(|(id, _)| used_now.contains(*id))
                    .map(|(id, f)| (id.clone(), f.clone()))
                    .collect();
                let changed_ids: BTreeSet<&str> = changed.iter().map(|p| p.id.as_str()).collect();
                kept += order
                    .iter()
                    .filter(|p| !changed_ids.contains(p.id.as_str()))
                    .count();
                deleted += pages
                    .iter()
                    .filter(|p| !order.iter().any(|o| o.id == p.id))
                    .count();
                from_file += POOL
                    .iter()
                    .filter(|id| !loose.contains_key(**id))
                    .filter(|id| {
                        order.iter().any(|p| {
                            !changed_ids.contains(p.id.as_str()) && p.used_assets().contains(**id)
                        })
                    })
                    .count();
                let request = PagesSave {
                    meta: note.meta.clone(),
                    state: note.state.clone(),
                    page_order: order.iter().map(|p| p.id.clone()).collect(),
                    changed,
                    expected_revision: manifest_of(&path).revision,
                    preview: None,
                };
                let revision = match Rnpf::save_pages(&path, &request, &loose).unwrap() {
                    SaveOutcome::Saved { revision } => revision,
                    other => panic!("seed {seed}, step {step}: a full save was needed: {other:?}"),
                };

                Rnpf::create_from_data(
                    &full,
                    &note,
                    Some(PNG_A),
                    archive::AssetSources {
                        files: &all_files,
                        archive: None,
                    },
                )
                .unwrap();
                assert_same_note(&path, &full, &note);
                assert_eq!(
                    manifest_of(&path).revision,
                    revision,
                    "seed {seed}, step {step}"
                );
                assert_no_orphans(&path);
                pages = order;
            }
        }
        assert!(
            kept > 100 && deleted > 10 && from_file > 10,
            "kept {kept}, deleted {deleted}, from file {from_file}"
        );
    }
}
