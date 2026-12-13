use std::{
    borrow::Cow,
    cell::RefCell,
    collections::{BTreeMap, BTreeSet, HashSet},
    ffi::OsString,
    fs::File,
    io::{Read, Seek, Write},
    path::{Path, PathBuf},
};
use thiserror::Error;
use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use zip::{CompressionMethod, ZipArchive, ZipWriter, result::ZipError, write::SimpleFileOptions};

use crate::{
    io::atomic::atomic_replace,
    io::ink,
    io::manifest::{self, MANIFEST_VERSION, Manifest, PageRef},
    io::migrate::{CURRENT_VERSION, migrate_content, migrate_state, parse_version},
    io::search::NoteText,
    structs::data::{Content, FromToBin, Meta, NoteData, Page, State},
};

#[derive(Error, Debug)]
pub enum RnpfError {
    #[error(transparent)]
    FileError(#[from] std::io::Error),
    #[error(transparent)]
    SerializationError(#[from] serde_json::Error),
    #[error(transparent)]
    ArchiveError(#[from] zip::result::ZipError),
    #[error("The provided file has an unknown version")]
    InvalidVersion,
    #[error("The file uses format version {0}, which is newer than this app supports")]
    NewerVersion(u32),
    #[error("The provided path is not valid UTF-8")]
    InvalidPath,
    #[error("The provided file is invalid")]
    InvalidFile,
    #[error("An attachment in the note is not a valid data URL")]
    InvalidAsset,
    #[error("The attachment {0} is used by the note, but could not be found")]
    MissingAsset(String),
    #[error("The note's attachments are too large to read at once")]
    AssetsTooLarge,
    /// A save whose pages would be over the size a file may hold. Refused
    /// before the note is replaced, so the note is left as it was.
    #[error("The note's pages are over the 256 MB limit. Remove some pages to save it.")]
    NoteTooLarge,
    /// A page, or the list of pages, does not read back as the note it was
    /// saved as. The message says which.
    #[error("The note's pages are invalid: {0}")]
    DamagedPages(String),
    /// A save whose cover picture is over `MAX_COVER_BYTES`, which listings
    /// would not read. Refused before the note is replaced.
    #[error("The notebook's cover picture is over 1 MB. Choose another cover.")]
    CoverTooLarge,
}

/// Archive layout (version 11):
///
/// ```text
/// version          "11", stored uncompressed
/// meta             Meta as JSON
/// state            State as JSON
/// text             NoteText (what search reads) as JSON
/// assets/index     { asset id: mime type } as JSON
/// assets/<id>      raw bytes of each attachment
/// preview          optional PNG of the first page, for file browsers
/// data             the page manifest (io::manifest), listing the entries below
/// pages/<name>     one Page each, in the manifest's order (`io::ink`; a name
/// ending in `.i` holds ink)
/// ```
///
/// Versions up to 10 keep the whole note as Content JSON in `data` (see
/// `io::migrate`); `get_data` reads either layout.
///
/// `preview` is not part of the note's data: it is regenerated on every
/// save, and a file without one is still valid (the explorer shows an icon).
///
/// Attachments can be large (a semester of lecture PDFs), so they are never
/// all loaded at once: `asset` reads one, and a write copies them from loose
/// files or, byte for byte and still compressed as they are, from an existing
/// archive. See `AssetSources`.
pub struct Rnpf<R: Read + Seek = File> {
    zip: RefCell<ZipArchive<R>>,
    version: u32,
}

const ASSET_INDEX: &str = "assets/index";
pub(crate) const PREVIEW: &str = "preview";
/// What search reads of a note (`io::search::NoteText`), so it never has to
/// load the strokes. Absent in files saved before search existed.
pub(crate) const TEXT: &str = "text";
/// The whole note before v11, the page manifest from v11.
pub(crate) const DATA: &str = "data";

/// Decompression caps so a crafted archive cannot OOM-crash the app.
const MAX_VERSION_BYTES: u64 = 64;
pub(crate) const MAX_SMALL_ENTRY_BYTES: u64 = 16 * 1024 * 1024; // meta, state, text, preview, asset index, manifest
const MAX_DATA_ENTRY_BYTES: u64 = 256 * 1024 * 1024; // note data before v11, individual attachments
/// The pages of a whole note, all together: what a write may count (each page's
/// `ink::page_size`) and a read may count (`ink::read_size`). A write over it is
/// refused before the note is replaced, so a saved note always reads back.
const MAX_PAGES_TOTAL_BYTES: u64 = 256 * 1024 * 1024;
/// The cover picture, uncompressed: what a listing reads (`cover_image`) and a
/// write may store (`write_assets`), so a saved cover always shows. The app
/// makes covers of about 60 to 150 KB; `library/cover.ts` mirrors this.
pub const MAX_COVER_BYTES: u64 = 1024 * 1024;
/// The mime types a cover picture is shown for: rasters a webview draws.
const COVER_MIMES: [&str; 4] = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/// Whether a cover picture of this mime type is shown (and may be set).
pub fn is_cover_mime(mime: &str) -> bool {
    COVER_MIMES.contains(&mime)
}

/// How much of a note's pages a read or a write may count, all pages together
/// (see `MAX_PAGES_TOTAL_BYTES`). Tests pass smaller ones.
#[derive(Debug, Clone, Copy)]
pub(crate) struct PageLimits {
    pub(crate) total: u64,
}

pub(crate) const PAGE_LIMITS: PageLimits = PageLimits {
    total: MAX_PAGES_TOTAL_BYTES,
};

/// Attachment ids end up in archive entries, cache file paths and URLs, so
/// they must be plain ASCII identifiers without path separators or `..`.
pub fn is_valid_asset_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn read_bounded(reader: impl Read, limit: u64) -> Result<Vec<u8>, RnpfError> {
    let mut buf = Vec::new();
    let n = reader.take(limit + 1).read_to_end(&mut buf)?;
    if n as u64 > limit {
        return Err(RnpfError::InvalidFile);
    }
    Ok(buf)
}

/// An attachment kept as a loose file (e.g. one not saved into a note yet).
#[derive(Debug, Clone)]
pub struct AssetFile {
    pub mime: String,
    pub path: PathBuf,
}

/// An attachment kept in memory (for reader/writer and WASM archive writes).
#[derive(Debug, Clone)]
pub struct AssetBytes {
    pub mime: String,
    pub bytes: Vec<u8>,
}

/// Where `create_from_data` finds the bytes of the attachments a note uses.
/// `files` is checked first, then `archive`.
#[derive(Clone, Copy)]
pub struct AssetSources<'a> {
    pub files: &'a BTreeMap<String, AssetFile>,
    /// An existing archive (often the file being replaced) to copy from.
    pub archive: Option<&'a Path>,
}

const NO_FILES: &BTreeMap<String, AssetFile> = &BTreeMap::new();

impl<'a> AssetSources<'a> {
    /// No attachments at all: for notes that don't use any.
    pub const NONE: AssetSources<'static> = AssetSources {
        files: NO_FILES,
        archive: None,
    };

    /// Everything from one archive, e.g. when rewriting a note's metadata.
    pub fn archive(path: &'a Path) -> Self {
        Self {
            files: NO_FILES,
            archive: Some(path),
        }
    }
}

impl Rnpf {
    pub fn new(path: &Path) -> Result<Self, RnpfError> {
        let file = File::options().read(true).open(path)?;
        let mut zip = match ZipArchive::new(file) {
            Ok(zip) => zip,
            // Not an archive: maybe a note from alpha.3 or earlier, which is
            // converted on the spot (the file is closed by now, so Windows
            // lets it be replaced).
            Err(e) => {
                if !crate::io::legacy::upgrade_in_place(path)? {
                    return Err(e.into());
                }
                ZipArchive::new(File::open(path)?)?
            }
        };
        let version = Self::read_version(&mut zip)?;

        Ok(Self {
            zip: RefCell::new(zip),
            version,
        })
    }

    /// Writes a note atomically (temp file, synced, then renamed over the
    /// note; see `io::atomic`). `preview` is the first page as a
    /// `data:image/png;base64,...` URL, if available.
    ///
    /// Every attachment the note uses is taken from `assets`; one that is in
    /// none of its sources is an error, not a silent loss. Unused ones are
    /// left out: this is where attachments get garbage-collected.
    pub fn create_from_data(
        path: &Path,
        note_data: &NoteData,
        preview: Option<&str>,
        assets: AssetSources,
    ) -> Result<(), RnpfError> {
        Self::create_from_data_revised(path, note_data, preview, assets).map(|_| ())
    }

    /// `create_from_data`, returning the manifest revision of the note it
    /// wrote. The app keeps it to check its next partial save against.
    pub fn create_from_data_revised(
        path: &Path,
        note_data: &NoteData,
        preview: Option<&str>,
        assets: AssetSources,
    ) -> Result<String, RnpfError> {
        Self::create_from_data_limited(path, note_data, preview, assets, PAGE_LIMITS)
    }

    /// `create_from_data_revised` with the page limit given, so a test can
    /// save over a small one.
    pub(crate) fn create_from_data_limited(
        path: &Path,
        note_data: &NoteData,
        preview: Option<&str>,
        assets: AssetSources,
        limits: PageLimits,
    ) -> Result<String, RnpfError> {
        let tmp_path = tmp_path_for(path);
        let result = (|| -> Result<String, RnpfError> {
            // Scoped so both files are closed before the rename (Windows
            // refuses to replace a file that is still open).
            let source = match assets.archive {
                Some(p) if p.exists() => Some(Rnpf::new(p)?),
                _ => None,
            };
            let file = File::options()
                .write(true)
                .create_new(true)
                .open(&tmp_path)?;

            let (_, revision) = Self::write_archive(
                file,
                note_data,
                preview,
                |id, zip, options| write_loose_file(assets.files, id, zip, options),
                source.as_ref(),
                // Without a new preview, the note's own file keeps its old one.
                // Another file (a copy, a version) has its own first page.
                assets.archive == Some(path),
                limits,
            )?;
            Ok(revision)
        })();

        // `atomic_replace` syncs the finished file and removes it if the
        // replace fails; the removal here covers a failed write.
        match result.and_then(|revision| atomic_replace(&tmp_path, path).map(|()| revision).map_err(RnpfError::from)) {
            Ok(revision) => Ok(revision),
            Err(e) => {
                let _ = std::fs::remove_file(&tmp_path);
                Err(e)
            }
        }
    }

    /// Writes a note archive to any `Write + Seek` destination (e.g. an
    /// in-memory `Cursor<Vec<u8>>`) using in-memory `assets`.
    pub fn write_to_writer<W: Write + Seek>(
        writer: W,
        note_data: &NoteData,
        preview: Option<&str>,
        assets: &BTreeMap<String, AssetBytes>,
    ) -> Result<W, RnpfError> {
        Self::write_archive::<W, std::io::Cursor<&[u8]>, _>(
            writer,
            note_data,
            preview,
            |id, zip, options| write_loose_bytes(assets, id, zip, options),
            None,
            false,
            PAGE_LIMITS,
        )
        .map(|(writer, _)| writer)
    }

    /// Like `write_to_writer`, falling back to `source` for attachments not
    /// present in `assets` (copied raw without recompressing). `source` is the
    /// note being replaced, so a missing `preview` is kept from it.
    pub fn write_to_writer_with_source<W: Write + Seek, R: Read + Seek>(
        writer: W,
        note_data: &NoteData,
        preview: Option<&str>,
        assets: &BTreeMap<String, AssetBytes>,
        source: &Rnpf<R>,
    ) -> Result<W, RnpfError> {
        Self::write_archive(
            writer,
            note_data,
            preview,
            |id, zip, options| write_loose_bytes(assets, id, zip, options),
            Some(source),
            true,
            PAGE_LIMITS,
        )
        .map(|(writer, _)| writer)
    }

    /// `keep_preview`: with no `preview`, copy the one `source` has (if any)
    /// instead of leaving the file without one. Returns the writer and the
    /// revision the archive's manifest has.
    fn write_archive<W, R, F>(
        writer: W,
        note_data: &NoteData,
        preview: Option<&str>,
        write_loose: F,
        source: Option<&Rnpf<R>>,
        keep_preview: bool,
        limits: PageLimits,
    ) -> Result<(W, String), RnpfError>
    where
        W: Write + Seek,
        R: Read + Seek,
        F: FnMut(&str, &mut ZipWriter<W>, SimpleFileOptions) -> Result<Option<(String, u64)>, RnpfError>,
    {
        let mut zip = ZipWriter::new(writer);
        // The text and the manifest must name the same page ids, so both come
        // from the pages after repair.
        let pages = repaired_pages(&note_data.content.pages);

        Self::write_vec(&mut zip, "meta", &note_data.meta)?;
        Self::write_vec(&mut zip, "state", &note_data.state)?;
        Self::write_vec(&mut zip, TEXT, &NoteText::from_pages(&pages))?;
        Self::write_assets(
            &mut zip,
            &note_data.used_assets(),
            note_data.meta.cover_asset(),
            write_loose,
            source,
        )?;
        let revision = Self::write_pages(&mut zip, &pages, limits)?;
        match preview {
            Some(url) => {
                let (_, bytes) = decode_data_url(url)?;
                write_preview_entry(&mut zip, &bytes)?;
            }
            None if keep_preview => {
                if let Some(source) = source {
                    copy_raw_entry(source, &mut zip, PREVIEW)?;
                }
            }
            None => {}
        }
        Self::write_version(&mut zip)?;

        Ok((zip.finish()?, revision))
    }

    /// Rewrites a note with changed metadata (title, folder), keeping its
    /// content, assets and preview. Uses the same atomic temp-file write as a
    /// save. `edited_at` is left alone: renaming or moving a note doesn't make
    /// it "recently edited". See `update_meta_with_assets`.
    pub fn update_meta(path: &Path, change: impl FnOnce(&mut Meta)) -> Result<(), RnpfError> {
        Self::update_meta_with_assets(path, change, &BTreeMap::new())
    }

    /// `update_meta` that may also change which attachment meta refers to (the
    /// cover picture). `added` holds new attachments by id.
    ///
    /// From v11, a change that adds nothing and keeps the cover picture only
    /// changes `meta`: the other entries are copied raw and the revision stays,
    /// so pages are not read, parsed or recompressed. Otherwise, and for older
    /// files (which this upgrades), the note is written whole from itself and
    /// `added`, which drops a cover picture no longer used and keeps the
    /// preview. A cover picture in neither fails with `MissingAsset` and leaves
    /// the note as it was, so meta never names a picture the file lacks.
    pub fn update_meta_with_assets(
        path: &Path,
        change: impl FnOnce(&mut Meta),
        added: &BTreeMap<String, AssetBytes>,
    ) -> Result<(), RnpfError> {
        // Scoped so the file is closed before it is replaced (Windows refuses
        // to replace a file that is still open).
        let archive = Self::new(path)?;
        let mut meta = archive.get_meta()?;
        let cover_before = meta.cover_asset().map(str::to_string);
        change(&mut meta);
        meta.normalize_folder();
        let raw = archive.version == CURRENT_VERSION
            && added.is_empty()
            && meta.cover_asset() == cover_before.as_deref();

        let tmp_path = tmp_path_for(path);
        let written = if raw {
            archive.copy_with_meta(&tmp_path, &meta)
        } else {
            archive.rewrite_with_meta(&tmp_path, meta, added)
        };
        drop(archive);
        if let Err(e) = written.and_then(|()| atomic_replace(&tmp_path, path).map_err(RnpfError::from)) {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(e);
        }
        Ok(())
    }

    /// Writes this note whole to a new file at `tmp_path`, with `meta` in place
    /// of its own: pages, state and preview from the note, attachments from
    /// `added` or the note. The caller replaces the note with it and removes
    /// `tmp_path` on error.
    fn rewrite_with_meta(
        &self,
        tmp_path: &Path,
        meta: Meta,
        added: &BTreeMap<String, AssetBytes>,
    ) -> Result<(), RnpfError> {
        let data = NoteData { meta, ..self.build_data()? };
        let file = File::options().write(true).create_new(true).open(tmp_path)?;
        Self::write_archive(
            file,
            &data,
            None,
            |id, zip, options| write_loose_bytes(added, id, zip, options),
            Some(self),
            true,
            PAGE_LIMITS,
        )?;
        Ok(())
    }

    /// Writes this note to a new file at `tmp_path` with `meta` in place of
    /// its own, every other entry copied as it is stored. The caller replaces
    /// the note with it (`atomic_replace`) and removes `tmp_path` on error.
    fn copy_with_meta(&self, tmp_path: &Path, meta: &Meta) -> Result<(), RnpfError> {
        let file = File::options().write(true).create_new(true).open(tmp_path)?;
        let mut zip = ZipWriter::new(file);
        Self::write_vec(&mut zip, "meta", meta)?;
        let mut source = self.zip.borrow_mut();
        for i in 0..source.len() {
            let entry = source.by_index_raw(i)?;
            if entry.name()? == "meta" {
                continue;
            }
            zip.raw_copy_file(entry)?;
        }
        drop(source);
        zip.finish()?;
        Ok(())
    }

    pub(crate) fn write_vec<T: serde::Serialize + ?Sized, W: Write + Seek>(
        zip: &mut ZipWriter<W>,
        file_name: &str,
        data: &T,
    ) -> Result<(), RnpfError> {
        Self::write_bytes(zip, file_name, &serde_json::to_vec(data)?)
    }

    /// Writes `bytes` as the entry `file_name`, compressed as `write_vec` does.
    /// A page is serialized once and written with this, so the bytes a write
    /// counts against the limit are the bytes it stores.
    pub(crate) fn write_bytes<W: Write + Seek>(
        zip: &mut ZipWriter<W>,
        file_name: &str,
        bytes: &[u8],
    ) -> Result<(), RnpfError> {
        #[cfg(not(target_arch = "wasm32"))]
        let method = CompressionMethod::Zstd;
        #[cfg(target_arch = "wasm32")]
        let method = CompressionMethod::Deflated;
        let options = SimpleFileOptions::default().compression_method(method);

        zip.start_file(file_name, options)?;
        zip.write_all(bytes)?;

        Ok(())
    }

    /// Writes the attachments in `used`: from `write_loose` if it has them
    /// (it returns the mime and the bytes it wrote), else copied raw from
    /// `source`, then the index of what was written. An id that is in neither
    /// is an error; one the source lists but does not hold is left out of the
    /// index. The `cover` picture over `MAX_COVER_BYTES` is refused, so every
    /// writer (whole and partial saves, copies, wasm) checks it.
    pub(crate) fn write_assets<W, R, F>(
        zip: &mut ZipWriter<W>,
        used: &BTreeSet<String>,
        cover: Option<&str>,
        mut write_loose: F,
        source: Option<&Rnpf<R>>,
    ) -> Result<(), RnpfError>
    where
        W: Write + Seek,
        R: Read + Seek,
        F: FnMut(&str, &mut ZipWriter<W>, SimpleFileOptions) -> Result<Option<(String, u64)>, RnpfError>,
    {
        let mut index = BTreeMap::new();
        let src_index = match source {
            Some(s) => Some(s.asset_index()?),
            None => None,
        };
        // Images are already compressed; zstd would only cost time.
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

        for id in used {
            if !is_valid_asset_id(id) {
                return Err(RnpfError::InvalidAsset);
            }

            let is_cover = cover == Some(id.as_str());
            if let Some((mime, size)) = write_loose(id.as_str(), zip, options)? {
                if is_cover && size > MAX_COVER_BYTES {
                    return Err(RnpfError::CoverTooLarge);
                }
                index.insert(id.clone(), mime);
                continue;
            }

            let (Some(src), Some(src_index)) = (source, src_index.as_ref()) else {
                return Err(RnpfError::MissingAsset(id.clone()));
            };
            let Some(mime) = src_index.get(id).cloned() else {
                return Err(RnpfError::MissingAsset(id.clone()));
            };
            let name = format!("assets/{id}");
            if is_cover && raw_entry_size(src, &name)?.is_some_and(|size| size > MAX_COVER_BYTES) {
                return Err(RnpfError::CoverTooLarge);
            }
            // Listed but absent: the source was already missing it, and
            // reading skips it too. Nothing left to lose.
            if !copy_raw_entry(src, zip, &name)? {
                continue;
            }
            index.insert(id.clone(), mime);
        }

        Self::write_vec(zip, ASSET_INDEX, &index)
    }

    /// Writes every page as an entry of its own, then the manifest listing
    /// them. `pages` must have unique, non-empty ids (`repaired_pages`).
    /// Returns the new manifest revision. The pages' sizes (`ink::page_size`),
    /// all together, must fit `limits`. The reader counts `ink::read_size`,
    /// which never exceeds a page's size, so a saved note always reads back.
    pub(crate) fn write_pages<W: Write + Seek>(
        zip: &mut ZipWriter<W>,
        pages: &[Page],
        limits: PageLimits,
    ) -> Result<String, RnpfError> {
        let mut budget = limits.total;
        let mut refs = Vec::with_capacity(pages.len());
        for page in pages {
            let entry = manifest::new_page_entry(ink::has_ink(page));
            let bytes = ink::encode_page(page)?;
            let size = ink::page_size(page, &bytes)?;
            budget = budget.checked_sub(size).ok_or(RnpfError::NoteTooLarge)?;
            Self::write_bytes(zip, &entry, &bytes)?;
            refs.push(PageRef {
                id: page.id.clone(),
                entry,
                assets: page.used_assets().into_iter().collect(),
                size,
            });
        }

        let revision = uuid::Uuid::new_v4().to_string();
        let manifest = Manifest {
            revision: revision.clone(),
            pages: refs,
        };
        // The same rules the reader applies, so a save that passes them reads back.
        manifest::check(&manifest).map_err(RnpfError::DamagedPages)?;
        Self::write_vec(zip, DATA, &manifest)?;
        Ok(revision)
    }

    pub(crate) fn write_version<W: Write + Seek>(zip: &mut ZipWriter<W>) -> Result<(), RnpfError> {
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

        zip.start_file("version", options)?;
        zip.write_all(CURRENT_VERSION.to_string().as_bytes())?;

        Ok(())
    }
}

impl<R: Read + Seek> Rnpf<R> {
    /// Opens an `.rnpf` archive from any `Read + Seek` source (e.g. a file or
    /// an in-memory `Cursor<Vec<u8>>`). Does not upgrade legacy alpha.3 files;
    /// call `io::legacy::read_from_reader` when a caller wants legacy fallback.
    pub fn from_reader(reader: R) -> Result<Self, RnpfError> {
        let mut zip = ZipArchive::new(reader)?;
        let version = Self::read_version(&mut zip)?;
        Ok(Self {
            zip: RefCell::new(zip),
            version,
        })
    }

    /// The format version the file says it is.
    pub(crate) fn version(&self) -> u32 {
        self.version
    }

    /// Whether the archive holds an entry called `name`, without reading it.
    pub(crate) fn has_entry(&self, name: &str) -> bool {
        self.zip.borrow().index_for_name(name).is_some()
    }

    /// The manifest revision of a v11 note: new on every full write, and kept
    /// by `update_meta` and by a copy, which change no page. `None` for an
    /// older file, which has no manifest.
    pub fn revision(&self) -> Result<Option<String>, RnpfError> {
        if self.version < MANIFEST_VERSION {
            return Ok(None);
        }
        let manifest: Manifest = self.read_data(DATA, MAX_SMALL_ENTRY_BYTES)?;
        Ok(Some(manifest.revision))
    }

    /// The note's data, without attachments (see `asset_index` and `asset`).
    pub fn build_data(&self) -> Result<NoteData, RnpfError> {
        let mut data = NoteData {
            content: self.get_data()?,
            meta: self.get_meta()?,
            state: self.get_state()?,
        };
        migrate_state(&mut data.state, &data.content, self.version);
        data.normalize();
        self.drop_dangling_cover(&mut data.meta);

        Ok(data)
    }

    /// Clears a cover picture a save would refuse: one the file does not hold
    /// (hand-edited, or a bug), or one over `MAX_COVER_BYTES` or not a cover
    /// type. Every save would refuse it, and autosave would keep trying. The
    /// colour, title, subtitle and icon stay.
    fn drop_dangling_cover(&self, meta: &mut Meta) {
        let Some(id) = meta.cover_asset() else {
            return;
        };
        if self.cover_would_save(id) {
            return;
        }
        if let Some(cover) = meta.cover.as_mut() {
            cover.image = None;
            if cover.is_empty() {
                meta.cover = None;
            }
        }
    }

    /// Whether a save keeps the cover picture `id`: the index lists it as a
    /// cover type and its entry states a size within `MAX_COVER_BYTES`, the
    /// checks `write_assets` makes. Reads no picture data.
    fn cover_would_save(&self, id: &str) -> bool {
        let listed = self.asset_index().is_ok_and(|index| index.get(id).is_some_and(|m| is_cover_mime(m)));
        listed
            && matches!(
                raw_entry_size(self, &format!("assets/{id}")),
                Ok(Some(size)) if size <= MAX_COVER_BYTES
            )
    }

    /// The note's pages. This is the one place that reads `data`: the manifest
    /// and its page entries from v11, the whole note before that (migrated in
    /// memory, as it always was).
    pub fn get_data(&self) -> Result<Content, RnpfError> {
        if self.version >= MANIFEST_VERSION {
            return self.read_pages(PAGE_LIMITS);
        }
        let raw: serde_json::Value = self.read_data(DATA, MAX_DATA_ENTRY_BYTES)?;
        let migrated = migrate_content(raw, self.version)?;

        Ok(serde_json::from_value(migrated)?)
    }

    /// Reads a v11 note: the manifest, then each page entry in its order. Each
    /// page counts `ink::read_size` against `limits`, all pages together.
    pub(crate) fn read_pages(&self, limits: PageLimits) -> Result<Content, RnpfError> {
        let manifest: Manifest = self.read_data(DATA, MAX_SMALL_ENTRY_BYTES)?;
        manifest::check(&manifest).map_err(RnpfError::DamagedPages)?;

        let mut budget = limits.total;
        let mut pages = Vec::with_capacity(manifest.pages.len());
        for page_ref in &manifest.pages {
            let bytes = self.read_page_entry(page_ref, budget)?;
            // The most points the rest of the budget can count, so a page is
            // refused before its points are built.
            let max_points = budget / ink::MIN_VERBOSE_POINT_BYTES;
            let page = check_page(&bytes, page_ref, max_points)?;
            let size = ink::read_size(&page, &bytes);
            budget = budget.checked_sub(size).ok_or_else(|| {
                RnpfError::DamagedPages(format!("page {} is too large to read", page_ref.id))
            })?;
            pages.push(page);
        }

        Ok(Content { pages })
    }

    fn read_page_entry(&self, page_ref: &PageRef, limit: u64) -> Result<Vec<u8>, RnpfError> {
        self.read_entry(&page_ref.entry, limit).map_err(|e| match e {
            RnpfError::ArchiveError(ZipError::FileNotFound) => {
                RnpfError::DamagedPages(format!("page {} is missing from the file", page_ref.id))
            }
            // Over the limit, or an entry that does not decompress: either way
            // the file is not what was saved.
            RnpfError::ArchiveError(_) | RnpfError::FileError(_) | RnpfError::InvalidFile => {
                RnpfError::DamagedPages(format!(
                    "page {} is damaged, or too large to read",
                    page_ref.id
                ))
            }
            other => other,
        })
    }

    /// The stored first-page preview as a PNG data URL, if the file has one.
    pub fn get_preview(&self) -> Option<String> {
        let bytes = self.read_entry(PREVIEW, MAX_SMALL_ENTRY_BYTES).ok()?;
        Some(format!("data:image/png;base64,{}", BASE64.encode(&bytes)))
    }

    /// The cover picture `meta` names, as a data URL, for listings. Read up to
    /// `MAX_COVER_BYTES` and only for a raster type; `None` on any problem (too
    /// large, missing, not a raster, damaged), so a bad cover never turns the
    /// note into a problem.
    pub fn cover_image(&self, meta: &Meta) -> Option<String> {
        let asset = self.cover_bytes(meta)?;
        Some(format!("data:{};base64,{}", asset.mime, BASE64.encode(&asset.bytes)))
    }

    /// The cover picture `meta` names, read as `cover_image` reads it, for
    /// writing it into another file (a restore keeps today's cover).
    pub fn cover_bytes(&self, meta: &Meta) -> Option<AssetBytes> {
        let id = meta.cover_asset()?;
        if !is_valid_asset_id(id) {
            return None;
        }
        let index = self.asset_index().ok()?;
        let mime = index.get(id).filter(|m| is_cover_mime(m))?;
        let bytes = self.read_entry(&format!("assets/{id}"), MAX_COVER_BYTES).ok()?;
        Some(AssetBytes { mime: mime.clone(), bytes })
    }

    /// `{ asset id: mime type }` for every attachment listed in the file.
    /// Entries with invalid ids (e.g. path-traversal strings) are ignored.
    pub fn asset_index(&self) -> Result<BTreeMap<String, String>, RnpfError> {
        if self.version < 3 {
            return Ok(BTreeMap::new());
        }
        let mut map: BTreeMap<String, String> = self
            .read_optional_data(ASSET_INDEX, MAX_SMALL_ENTRY_BYTES)?
            .unwrap_or_default();
        map.retain(|id, _| is_valid_asset_id(id));
        Ok(map)
    }

    /// One attachment's bytes, or `None` if the file doesn't have it.
    pub fn asset(&self, id: &str) -> Result<Option<Vec<u8>>, RnpfError> {
        if !is_valid_asset_id(id) {
            return Err(RnpfError::InvalidAsset);
        }
        match self.read_entry(&format!("assets/{id}"), MAX_DATA_ENTRY_BYTES) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(RnpfError::ArchiveError(ZipError::FileNotFound)) => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// What search sees of the note: the `text` entry, or for a file saved
    /// before it existed, the same built from its data. An entry written
    /// before links were indexed is rebuilt from the data too, since it cannot
    /// say what the note links to. If the data cannot be read, the old entry
    /// is still used, so the note stays searchable.
    pub fn get_text(&self) -> Result<NoteText, RnpfError> {
        match self.read_optional_data::<NoteText>(TEXT, MAX_SMALL_ENTRY_BYTES)? {
            Some(text) if text.pages.iter().all(|p| p.links.is_some()) => Ok(text),
            Some(stale) => Ok(self
                .get_data()
                .map(|data| NoteText::from_content(&data))
                .unwrap_or(stale)),
            None => Ok(NoteText::from_content(&self.get_data()?)),
        }
    }

    pub fn get_meta(&self) -> Result<Meta, RnpfError> {
        self.read_data("meta", MAX_SMALL_ENTRY_BYTES)
    }

    pub fn get_state(&self) -> Result<State, RnpfError> {
        self.read_data("state", MAX_SMALL_ENTRY_BYTES)
    }

    pub(crate) fn read_data<T: FromToBin>(&self, name: &str, limit: u64) -> Result<T, RnpfError> {
        let file_data = match self.read_entry(name, limit) {
            Ok(data) => data,
            Err(RnpfError::ArchiveError(ZipError::FileNotFound)) => {
                return Err(RnpfError::InvalidFile);
            }
            Err(e) => return Err(e),
        };
        Ok(T::from_bytes(&file_data)?)
    }

    /// Like `read_data`, but an entry the file does not have is `Ok(None)`.
    /// Only a missing entry counts as that: a damaged or over-limit one is an
    /// error, so corruption is never mistaken for an old file.
    pub(crate) fn read_optional_data<T: FromToBin>(
        &self,
        name: &str,
        limit: u64,
    ) -> Result<Option<T>, RnpfError> {
        match self.read_entry(name, limit) {
            Ok(data) => Ok(Some(T::from_bytes(&data)?)),
            Err(RnpfError::ArchiveError(ZipError::FileNotFound)) => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// One entry's bytes, read through the zip reader, which checks its CRC
    /// once it has read to the end. Errors as the zip crate reports them.
    pub(crate) fn read_entry(&self, name: &str, limit: u64) -> Result<Vec<u8>, RnpfError> {
        let mut zip = self.zip.borrow_mut();
        read_zip_entry(&mut zip, name, limit)
    }

    fn read_version(archive: &mut ZipArchive<R>) -> Result<u32, RnpfError> {
        let bytes = read_zip_entry(archive, "version", MAX_VERSION_BYTES)?;
        let version = std::str::from_utf8(&bytes).map_err(|_| RnpfError::InvalidVersion)?;

        parse_version(version)
    }
}

fn read_zip_entry<R: Read + Seek>(
    zip: &mut ZipArchive<R>,
    name: &str,
    limit: u64,
) -> Result<Vec<u8>, RnpfError> {
    #[cfg(target_arch = "wasm32")]
    {
        let raw = zip.by_name_raw(name.as_bytes())?;
        if raw.compression() == CompressionMethod::ZSTD {
            return decode_raw_zstd(raw, limit);
        }
        drop(raw);
    }

    let file = zip.by_name(name)?;
    read_bounded(file, limit)
}

/// A Zstd frame magic number, and the skippable-frame range (little endian).
#[cfg(any(target_arch = "wasm32", test))]
const ZSTD_MAGIC: u32 = 0xFD2F_B528;
#[cfg(any(target_arch = "wasm32", test))]
const ZSTD_SKIPPABLE_MAGIC: std::ops::RangeInclusive<u32> = 0x184D_2A50..=0x184D_2A5F;

/// The largest window a frame may declare. ruzstd sizes its buffer from the
/// window before it returns a byte, so a crafted header could make it allocate
/// gigabytes in WASM. Desktop writes at level 3 (2 MiB windows).
#[cfg(any(target_arch = "wasm32", test))]
const MAX_ZSTD_WINDOW: u64 = 16 * 1024 * 1024;

/// Reads a Zstd entry the zip crate could not decode (wasm32 has no zstd there).
/// Checks the size and CRC the archive states, and refuses more than `limit` bytes.
#[cfg(any(target_arch = "wasm32", test))]
fn decode_raw_zstd<R: Read>(
    raw: zip::read::ZipFile<'_, R>,
    limit: u64,
) -> Result<Vec<u8>, RnpfError> {
    if raw.encrypted() {
        return Err(ZipError::UnsupportedArchive("Password required to decrypt file").into());
    }
    let expected_crc = raw.crc32();
    let expected_size = raw.size();
    if expected_size > limit {
        return Err(RnpfError::InvalidFile);
    }
    let bytes = decode_zstd_frames(raw, limit)?;
    if bytes.len() as u64 != expected_size || crc32fast::hash(&bytes) != expected_crc {
        return Err(RnpfError::InvalidFile);
    }
    Ok(bytes)
}

/// Decodes every frame of a Zstd stream, in order, and skips skippable frames.
/// Writers may put several frames in one stream; ruzstd's `StreamingDecoder`
/// only reads the first. Output past `limit` is an error.
#[cfg(any(target_arch = "wasm32", test))]
fn decode_zstd_frames(mut source: impl Read, limit: u64) -> Result<Vec<u8>, RnpfError> {
    let mut out = Vec::new();
    let mut decoder = ruzstd::decoding::FrameDecoder::new();
    let mut frames = 0usize;

    while let Some(magic) = read_u32_or_eof(&mut source)? {
        if ZSTD_SKIPPABLE_MAGIC.contains(&magic) {
            let size = read_u32_or_eof(&mut source)?.ok_or(RnpfError::InvalidFile)?;
            let skipped = std::io::copy(
                &mut (&mut source).take(u64::from(size)),
                &mut std::io::sink(),
            )
            .map_err(damaged_io)?;
            if skipped != u64::from(size) {
                return Err(RnpfError::InvalidFile);
            }
            continue;
        }
        if magic != ZSTD_MAGIC {
            return Err(RnpfError::InvalidFile);
        }

        // The decoder reads the header again, so it gets the bytes back in
        // front of the rest of the stream.
        let header = read_zstd_header(magic, &mut source, limit)?;
        let mut frame = std::io::Cursor::new(header).chain(&mut source);
        decoder
            .reset(&mut frame)
            .map_err(|_| RnpfError::InvalidFile)?;
        while !decoder.is_finished() {
            decoder
                .decode_blocks(
                    &mut frame,
                    ruzstd::decoding::BlockDecodingStrategy::UptoBlocks(1),
                )
                .map_err(|_| RnpfError::InvalidFile)?;
            if let Some(chunk) = decoder.collect() {
                push_bounded(&mut out, &chunk, limit)?;
            }
        }
        // Whatever the last block left behind.
        if let Some(chunk) = decoder.collect() {
            push_bounded(&mut out, &chunk, limit)?;
        }
        frames += 1;
    }

    if frames == 0 {
        return Err(RnpfError::InvalidFile);
    }
    Ok(out)
}

#[cfg(any(target_arch = "wasm32", test))]
fn push_bounded(out: &mut Vec<u8>, chunk: &[u8], limit: u64) -> Result<(), RnpfError> {
    if (out.len() + chunk.len()) as u64 > limit {
        return Err(RnpfError::InvalidFile);
    }
    out.extend_from_slice(chunk);
    Ok(())
}

/// Reads the rest of a Zstd frame header, whose magic number has been read,
/// and returns all of its bytes. Refuses a window the decoder should not
/// size its buffer for. A single-segment frame's window is its content size,
/// so that content may be at most `MAX_ZSTD_WINDOW` as well as fit in `limit`.
/// Our zip writer streams without a pledged size, so it never writes such a
/// frame, and the tighter bound refuses only crafted headers.
#[cfg(any(target_arch = "wasm32", test))]
fn read_zstd_header(magic: u32, source: &mut impl Read, limit: u64) -> Result<Vec<u8>, RnpfError> {
    // RFC 8878 section 3.1.1: descriptor, optional window, optional dictionary
    // id, optional content size.
    let mut header = magic.to_le_bytes().to_vec();
    let mut descriptor = [0u8; 1];
    source.read_exact(&mut descriptor).map_err(damaged_io)?;
    header.push(descriptor[0]);
    let single_segment = descriptor[0] & 0x20 != 0;
    let content_size_flag = descriptor[0] >> 6;
    let dict_bytes = [0usize, 1, 2, 4][usize::from(descriptor[0] & 0x03)];
    let window_bytes = usize::from(!single_segment);
    let content_size_bytes = match content_size_flag {
        0 => usize::from(single_segment),
        1 => 2,
        2 => 4,
        _ => 8,
    };

    let start = header.len();
    header.resize(start + window_bytes + dict_bytes + content_size_bytes, 0);
    source
        .read_exact(&mut header[start..])
        .map_err(damaged_io)?;

    let (window, max) = if single_segment {
        let mut value = [0u8; 8];
        let content = &header[start + dict_bytes..];
        value[..content.len()].copy_from_slice(content);
        // A 2-byte content size is stored minus 256.
        let size = u64::from_le_bytes(value) + if content_size_flag == 1 { 256 } else { 0 };
        (size, limit.min(MAX_ZSTD_WINDOW))
    } else {
        let wd = header[start];
        let base = 1u64 << (10 + u64::from(wd >> 3));
        (base + base / 8 * u64::from(wd & 7), MAX_ZSTD_WINDOW)
    };
    if window > max {
        return Err(RnpfError::InvalidFile);
    }
    Ok(header)
}

/// A little-endian u32, or `None` if the stream ends before its first byte.
/// Ending part way through the four bytes is a damaged stream.
#[cfg(any(target_arch = "wasm32", test))]
fn read_u32_or_eof(source: &mut impl Read) -> Result<Option<u32>, RnpfError> {
    let mut buf = [0u8; 4];
    let mut filled = 0;
    while filled < buf.len() {
        match source.read(&mut buf[filled..]) {
            Ok(0) => break,
            Ok(n) => filled += n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
            Err(e) => return Err(damaged_io(e)),
        }
    }
    match filled {
        0 => Ok(None),
        4 => Ok(Some(u32::from_le_bytes(buf))),
        _ => Err(RnpfError::InvalidFile),
    }
}

/// A read that fails part way through a stream means the stream is damaged,
/// which the caller reports as an invalid file, not as an unreadable one.
pub(crate) fn damaged_io(e: std::io::Error) -> RnpfError {
    match e.kind() {
        std::io::ErrorKind::UnexpectedEof | std::io::ErrorKind::InvalidData => {
            RnpfError::InvalidFile
        }
        _ => RnpfError::FileError(e),
    }
}

fn write_loose_bytes<W: Write + Seek>(
    assets: &BTreeMap<String, AssetBytes>,
    id: &str,
    zip: &mut ZipWriter<W>,
    options: SimpleFileOptions,
) -> Result<Option<(String, u64)>, RnpfError> {
    let Some(asset) = assets.get(id) else {
        return Ok(None);
    };
    zip.start_file(format!("assets/{id}"), options)?;
    zip.write_all(&asset.bytes)?;
    Ok(Some((asset.mime.clone(), asset.bytes.len() as u64)))
}

/// Writes attachment `id` from a loose file in `files`, if there is one, and
/// returns its mime and size.
pub(crate) fn write_loose_file<W: Write + Seek>(
    files: &BTreeMap<String, AssetFile>,
    id: &str,
    zip: &mut ZipWriter<W>,
    options: SimpleFileOptions,
) -> Result<Option<(String, u64)>, RnpfError> {
    let Some(f) = files.get(id) else {
        return Ok(None);
    };
    zip.start_file(format!("assets/{id}"), options)?;
    let size = std::io::copy(&mut File::open(&f.path)?, zip)?;
    Ok(Some((f.mime.clone(), size)))
}

/// Writes the preview entry: the PNG bytes of the first page.
pub(crate) fn write_preview_entry<W: Write + Seek>(zip: &mut ZipWriter<W>, png: &[u8]) -> Result<(), RnpfError> {
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    zip.start_file(PREVIEW, options)?;
    zip.write_all(png)?;
    Ok(())
}

/// The pages with an empty or repeated id given a fresh one: the reader
/// refuses such a note, and a save must not write one. A page that needs no
/// repair is borrowed as it is.
pub(crate) fn repaired_pages(pages: &[Page]) -> Cow<'_, [Page]> {
    let mut seen = HashSet::new();
    let unique = pages
        .iter()
        .all(|page| !page.id.is_empty() && seen.insert(page.id.as_str()));
    if unique {
        return Cow::Borrowed(pages);
    }

    let mut seen = HashSet::new();
    Cow::Owned(
        pages
            .iter()
            .map(|page| {
                let id = if page.id.is_empty() || seen.contains(&page.id) {
                    uuid::Uuid::new_v4().to_string()
                } else {
                    page.id.clone()
                };
                seen.insert(id.clone());
                Page { id, ..page.clone() }
            })
            .collect(),
    )
}

/// The uncompressed size the entry `name` of `source` states, or `None` if
/// `source` does not have it.
fn raw_entry_size<R: Read + Seek>(source: &Rnpf<R>, name: &str) -> Result<Option<u64>, RnpfError> {
    match source.zip.borrow_mut().by_name_raw(name.as_bytes()) {
        Ok(entry) => Ok(Some(entry.size())),
        Err(ZipError::FileNotFound) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// Copies the entry `name` of `source` into `zip` as it is stored, without
/// recompressing. `Ok(false)` if `source` does not have it.
pub(crate) fn copy_raw_entry<W: Write + Seek, R: Read + Seek>(
    source: &Rnpf<R>,
    zip: &mut ZipWriter<W>,
    name: &str,
) -> Result<bool, RnpfError> {
    let mut src_zip = source.zip.borrow_mut();
    match src_zip.by_name_raw(name.as_bytes()) {
        Ok(entry) => {
            zip.raw_copy_file(entry)?;
            Ok(true)
        }
        Err(ZipError::FileNotFound) => Ok(false),
        Err(e) => Err(e.into()),
    }
}

/// Parses one page entry and checks that it is the page its manifest entry
/// names, and uses the attachments the manifest lists for it. A page with more
/// than `max_points` points is refused before its points are built.
pub(crate) fn check_page(
    bytes: &[u8],
    page_ref: &PageRef,
    max_points: u64,
) -> Result<Page, RnpfError> {
    let page = ink::decode_page(bytes, max_points)
        .map_err(|e| RnpfError::DamagedPages(format!("page {} does not read: {e}", page_ref.id)))?;
    if page.id != page_ref.id {
        return Err(RnpfError::DamagedPages(format!(
            "the entry for page {} holds page {}",
            page_ref.id, page.id
        )));
    }
    let used: Vec<String> = page.used_assets().into_iter().collect();
    if used != page_ref.assets {
        return Err(RnpfError::DamagedPages(format!(
            "page {} does not list the attachments it uses",
            page_ref.id
        )));
    }
    Ok(page)
}

/// Splits `data:<mime>;base64,<payload>` into its mime type and decoded bytes.
pub fn decode_data_url(url: &str) -> Result<(&str, Vec<u8>), RnpfError> {
    let rest = url.strip_prefix("data:").ok_or(RnpfError::InvalidAsset)?;
    let (header, payload) = rest.split_once(',').ok_or(RnpfError::InvalidAsset)?;
    let mime = header
        .strip_suffix(";base64")
        .ok_or(RnpfError::InvalidAsset)?;

    let bytes = BASE64
        .decode(payload)
        .map_err(|_| RnpfError::InvalidAsset)?;

    Ok((mime, bytes))
}

/// A temporary name beside `path`, unique to this process and call.
pub(crate) fn tmp_path_for(path: &Path) -> std::path::PathBuf {
    let mut file_name = path
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_else(|| OsString::from("note"));

    file_name.push(format!(".tmp-{}-{}", std::process::id(), uuid::Uuid::new_v4()));

    path.with_file_name(file_name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::structs::data::{Block, ImageBlock, MathBlock, TapeBlock};

    #[test]
    fn decodes_data_urls() {
        let (mime, bytes) = decode_data_url("data:image/png;base64,aGk=").unwrap();
        assert_eq!(mime, "image/png");
        assert_eq!(bytes, b"hi");

        assert!(decode_data_url("image/png;base64,aGk=").is_err());
        assert!(decode_data_url("data:image/png,hi").is_err());
    }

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
                    width: 10.0,
                    height: 10.0,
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

    struct TempDir(PathBuf);
    impl TempDir {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("rnpf-test-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn file(&self, name: &str, bytes: &[u8], mime: &str) -> (String, AssetFile) {
            let path = self.0.join(name);
            std::fs::write(&path, bytes).unwrap();
            (name.into(), AssetFile { mime: mime.into(), path })
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn writes_used_assets_and_drops_unused_ones() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let files = BTreeMap::from([
            dir.file("used", b"hi", "image/png"),
            dir.file("unused", b"yo", "image/png"),
        ]);

        let note = note_with_images(&["used"]);
        let sources = AssetSources { files: &files, archive: None };
        Rnpf::create_from_data(&path, &note, Some("data:image/png;base64,aGk="), sources)
            .unwrap();

        let archive = Rnpf::new(&path).unwrap();
        assert_eq!(archive.get_preview().as_deref(), Some("data:image/png;base64,aGk="));
        assert_eq!(archive.asset_index().unwrap().len(), 1);
        assert_eq!(archive.asset("used").unwrap().as_deref(), Some(&b"hi"[..]));
        assert_eq!(archive.asset("unused").unwrap(), None);

        Rnpf::update_meta(&path, |m| {
            m.title = "Renamed".into();
            m.folder = Some("/Uni//Physics/".into());
        })
        .unwrap();
        let archive = Rnpf::new(&path).unwrap();
        let updated = archive.build_data().unwrap();
        assert_eq!(updated.meta.title, "Renamed");
        assert_eq!(updated.meta.folder.as_deref(), Some("Uni/Physics"), "normalised");
        assert_eq!(archive.asset("used").unwrap().as_deref(), Some(&b"hi"[..]), "kept");
        assert!(archive.get_preview().is_some(), "preview kept");
    }

    #[test]
    fn copies_assets_from_the_source_archive() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");

        let files = BTreeMap::from([dir.file("a", b"hi", "image/png")]);
        let sources = AssetSources { files: &files, archive: None };
        Rnpf::create_from_data(&path, &note_with_images(&["a"]), None, sources).unwrap();

        // A later save: "b" is new (a loose file), "a" comes from the archive.
        let files = BTreeMap::from([dir.file("b", b"yo", "image/jpeg")]);
        let sources = AssetSources { files: &files, archive: Some(&path) };
        Rnpf::create_from_data(&path, &note_with_images(&["a", "b"]), None, sources).unwrap();

        let archive = Rnpf::new(&path).unwrap();
        assert_eq!(archive.asset("a").unwrap().as_deref(), Some(&b"hi"[..]), "copied");
        assert_eq!(archive.asset("b").unwrap().as_deref(), Some(&b"yo"[..]), "from file");
        assert_eq!(archive.asset_index().unwrap()["b"], "image/jpeg");

        // Used, but in none of the sources: refuse rather than lose it.
        let note = note_with_images(&["a", "c"]);
        let err = Rnpf::create_from_data(&path, &note, None, AssetSources::archive(&path))
            .unwrap_err();
        assert!(matches!(err, RnpfError::MissingAsset(id) if id == "c"));
        assert_eq!(
            Rnpf::new(&path).unwrap().asset_index().unwrap().len(),
            2,
            "a failed save leaves the file as it was"
        );
        let leftovers = std::fs::read_dir(&dir.0)
            .unwrap()
            .filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().contains(".tmp-"))
            .count();
        assert_eq!(leftovers, 0, "no temp file left behind");
    }

    /// A note another program holds open for a moment (antivirus, an indexer)
    /// is still saved: the rename waits for it instead of failing.
    #[cfg(windows)]
    #[test]
    fn a_save_waits_for_a_note_another_program_holds_briefly() {
        use std::os::windows::fs::OpenOptionsExt;

        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        Rnpf::create_from_data(&path, &NoteData::default(), None, AssetSources::NONE).unwrap();

        // Tries are at 0, 50, 150 and 350 ms: the lock goes at 250 ms, so the
        // third try fails and the fourth succeeds.
        let held = File::options().read(true).share_mode(0).open(&path).unwrap();
        let release = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(250));
            drop(held);
        });

        let mut note = NoteData::default();
        note.meta.title = "Saved while held".into();
        Rnpf::create_from_data(&path, &note, None, AssetSources::NONE).unwrap();
        release.join().unwrap();

        assert_eq!(Rnpf::new(&path).unwrap().get_meta().unwrap().title, "Saved while held");
        let leftovers = std::fs::read_dir(&dir.0)
            .unwrap()
            .filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().contains(".tmp-"))
            .count();
        assert_eq!(leftovers, 0, "no temp file left behind");
    }

    #[test]
    fn stores_searchable_text() {
        use crate::structs::data::TextBlock;
        let dir = std::env::temp_dir().join(format!("rnpf-text-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("n.rnpf");
        let mut note = NoteData::default();
        note.content.pages[0].background_text = Some("PDF words".into());
        note.content.pages[0].layers.last_mut().unwrap().blocks.push(Block::Text(TextBlock {
            id: "t".into(),
            x: 0.0,
            y: 0.0,
            width: 100.0,
            text: "Typed words".into(),
            font_size: 16.0,
            color: "#000".into(),
            rotation: None,
            font_family: None,
            align: None,
            runs: None,
            link: None,
        }));
        Rnpf::create_from_data(&path, &note, None, AssetSources::NONE).unwrap();
        let text = Rnpf::new(&path).unwrap().get_text().unwrap();
        assert_eq!(text.pages[0].text, "Typed words\nPDF words");
        std::fs::remove_dir_all(dir).unwrap();
    }

    fn link_block(id: &str, link: Option<crate::structs::data::BlockLink>) -> Block {
        use crate::structs::data::TextBlock;
        Block::Text(TextBlock {
            id: id.into(),
            x: 0.0,
            y: 0.0,
            width: 100.0,
            text: "words".into(),
            font_size: 16.0,
            color: "#000".into(),
            rotation: None,
            font_family: None,
            align: None,
            runs: None,
            link,
        })
    }

    fn link_to(note: Option<&str>, page: Option<&str>) -> crate::structs::data::BlockLink {
        crate::structs::data::BlockLink {
            id: "g".into(),
            note: note.map(Into::into),
            page: page.map(Into::into),
            label: "Label".into(),
        }
    }

    /// The text entry says where each page links, each target once. A link's
    /// label is not searched.
    #[test]
    fn the_text_entry_lists_where_each_page_links() {
        use crate::io::search::LinkRef;
        let dir = std::env::temp_dir().join(format!("rnpf-links-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("n.rnpf");
        let mut note = NoteData::default();
        let blocks = &mut note.content.pages[0].layers.last_mut().unwrap().blocks;
        blocks.push(link_block("t1", Some(link_to(Some("B"), None))));
        blocks.push(link_block("t2", Some(link_to(Some("B"), None))));
        blocks.push(link_block("t3", Some(link_to(None, Some("p9")))));
        blocks.push(link_block("t4", None));
        Rnpf::create_from_data(&path, &note, None, AssetSources::NONE).unwrap();

        let text = Rnpf::new(&path).unwrap().get_text().unwrap();
        assert_eq!(
            text.pages[0].links,
            Some(vec![
                LinkRef { note: Some("B".into()), page: None },
                LinkRef { note: None, page: Some("p9".into()) },
            ])
        );
        assert_eq!(text.pages[0].text, "words\nwords\nwords\nwords");
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// Copies the archive at `from` to `to`, with the entry `name` replaced by
    /// `bytes` and the entries under `skip` left out.
    fn rewrite_archive(from: &Path, to: &Path, name: &str, bytes: &[u8], skip: Option<&str>) {
        let mut src = ZipArchive::new(File::open(from).unwrap()).unwrap();
        let mut out = ZipWriter::new(File::create(to).unwrap());
        for i in 0..src.len() {
            let entry = src.by_index_raw(i).unwrap();
            let entry_name = entry.name().unwrap().to_string();
            if entry_name == name || skip.is_some_and(|s| entry_name.starts_with(s)) {
                continue;
            }
            out.raw_copy_file(entry).unwrap();
        }
        out.start_file(name, SimpleFileOptions::default()).unwrap();
        std::io::Write::write_all(&mut out, bytes).unwrap();
        out.finish().unwrap();
    }

    /// A text entry from before links were indexed cannot say where the pages
    /// link, so it is rebuilt from the pages. If the pages cannot be read, the
    /// old entry still searches the note.
    #[test]
    fn an_old_text_entry_is_rebuilt_with_the_links_of_its_pages() {
        use crate::io::search::{LinkRef, NoteText, PageText};
        let dir = std::env::temp_dir().join(format!("rnpf-old-text-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("n.rnpf");
        let mut note = NoteData::default();
        let page_id = note.content.pages[0].id.clone();
        note.content.pages[0].layers.last_mut().unwrap().blocks.push(link_block("t1", Some(link_to(Some("B"), None))));
        Rnpf::create_from_data(&path, &note, None, AssetSources::NONE).unwrap();

        let old = NoteText {
            pages: vec![PageText {
                id: page_id,
                name: "Page 1".into(),
                section: None,
                text: "words".into(),
                links: None,
            }],
        };
        let old_bytes = serde_json::to_vec(&old).unwrap();
        let rebuilt = dir.join("rebuilt.rnpf");
        rewrite_archive(&path, &rebuilt, TEXT, &old_bytes, None);
        let text = Rnpf::new(&rebuilt).unwrap().get_text().unwrap();
        assert_eq!(
            text.pages[0].links,
            Some(vec![LinkRef { note: Some("B".into()), page: None }])
        );
        assert_eq!(text.pages[0].text, "words");

        // The same note with its pages gone: the old entry is still searched.
        let damaged = dir.join("damaged.rnpf");
        rewrite_archive(&path, &damaged, TEXT, &old_bytes, Some("pages/"));
        let text = Rnpf::new(&damaged).unwrap().get_text().unwrap();
        assert_eq!(text.pages[0].text, "words");
        assert_eq!(text.pages[0].links, None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn round_trips_in_memory_via_reader_and_writer() {
        use std::io::Cursor;

        let mut note = note_with_images(&["a"]);
        note.meta.title = "In-memory note".into();
        let assets = BTreeMap::from([
            (
                "a".into(),
                AssetBytes {
                    mime: "image/png".into(),
                    bytes: b"png-a".to_vec(),
                },
            ),
            (
                "unused".into(),
                AssetBytes {
                    mime: "image/png".into(),
                    bytes: b"drop-me".to_vec(),
                },
            ),
        ]);

        let cursor = Rnpf::write_to_writer(
            Cursor::new(Vec::new()),
            &note,
            Some("data:image/png;base64,aGk="),
            &assets,
        )
        .unwrap();

        let archive = Rnpf::from_reader(Cursor::new(cursor.into_inner())).unwrap();
        let loaded = archive.build_data().unwrap();
        assert_eq!(loaded.meta.title, "In-memory note");
        assert_eq!(
            archive.get_preview().as_deref(),
            Some("data:image/png;base64,aGk=")
        );
        assert_eq!(archive.asset_index().unwrap().len(), 1);
        assert_eq!(archive.asset("a").unwrap().as_deref(), Some(&b"png-a"[..]));
        assert_eq!(archive.asset("unused").unwrap(), None);

        // Rewrite with source: keep "a" from source, add "b" from memory.
        let new_assets = BTreeMap::from([(
            "b".into(),
            AssetBytes {
                mime: "image/jpeg".into(),
                bytes: b"jpg-b".to_vec(),
            },
        )]);
        let cursor2 = Rnpf::write_to_writer_with_source(
            Cursor::new(Vec::new()),
            &note_with_images(&["a", "b"]),
            None,
            &new_assets,
            &archive,
        )
        .unwrap();
        let archive2 = Rnpf::from_reader(Cursor::new(cursor2.into_inner())).unwrap();
        assert_eq!(archive2.asset("a").unwrap().as_deref(), Some(&b"png-a"[..]));
        assert_eq!(archive2.asset("b").unwrap().as_deref(), Some(&b"jpg-b"[..]));
        assert_eq!(archive2.asset_index().unwrap()["b"], "image/jpeg");
        assert_eq!(archive2.get_text().unwrap().pages.len(), 1);

        // In-memory asset overrides an existing asset id in source.
        let override_assets = BTreeMap::from([(
            "a".into(),
            AssetBytes {
                mime: "image/webp".into(),
                bytes: b"webp-a".to_vec(),
            },
        )]);
        let cursor3 = Rnpf::write_to_writer_with_source(
            Cursor::new(Vec::new()),
            &note_with_images(&["a", "b"]),
            None,
            &override_assets,
            &archive2,
        )
        .unwrap();
        let archive3 = Rnpf::from_reader(Cursor::new(cursor3.into_inner())).unwrap();
        assert_eq!(archive3.asset("a").unwrap().as_deref(), Some(&b"webp-a"[..]));
        assert_eq!(archive3.asset_index().unwrap()["a"], "image/webp");
        assert_eq!(archive3.asset("b").unwrap().as_deref(), Some(&b"jpg-b"[..]));

        // Missing asset with source still fails rather than dropping it.
        let err = Rnpf::write_to_writer_with_source(
            Cursor::new(Vec::new()),
            &note_with_images(&["a", "nope"]),
            None,
            &BTreeMap::new(),
            &archive3,
        )
        .unwrap_err();
        assert!(matches!(err, RnpfError::MissingAsset(id) if id == "nope"));
    }

    #[test]
    fn decodes_desktop_zstd_entries_via_wasm_ruzstd_path() {
        use std::io::Cursor;

        let mut note = NoteData::default();
        note.meta.title = "Zstd round-trip".into();
        let bytes = Rnpf::write_to_writer(Cursor::new(Vec::new()), &note, None, &BTreeMap::new())
            .unwrap()
            .into_inner();

        let mut zip = ZipArchive::new(Cursor::new(&bytes)).unwrap();
        let raw_meta = zip.by_name_raw(b"meta").unwrap();
        assert_eq!(raw_meta.compression(), CompressionMethod::ZSTD);
        let decoded = decode_raw_zstd(raw_meta, MAX_SMALL_ENTRY_BYTES).unwrap();
        let meta: Meta = serde_json::from_slice(&decoded).unwrap();
        assert_eq!(meta.title, "Zstd round-trip");

        // Over-limit rejection.
        let raw_meta = zip.by_name_raw(b"meta").unwrap();
        assert!(matches!(
            decode_raw_zstd(raw_meta, 4),
            Err(RnpfError::InvalidFile)
        ));

        // Corrupt mid-stream Zstd payload maps to InvalidFile (Damaged), not FileError.
        let mut corrupt_bytes = bytes.clone();
        let mut raw_data = zip.by_name_raw(b"data").unwrap();
        let data_start = raw_data.data_start().unwrap() as usize;
        let data_len = raw_data.compressed_size() as usize;
        let mut orig = Vec::new();
        raw_data.read_to_end(&mut orig).unwrap();
        drop(raw_data);
        // Flip a byte near the end of the compressed Zstd body (past the frame header).
        let flip_at = data_start + data_len.saturating_sub(2);
        corrupt_bytes[flip_at] ^= 0xFF;
        let mut corrupt_zip = ZipArchive::new(Cursor::new(&corrupt_bytes)).unwrap();
        let raw_corrupt = corrupt_zip.by_name_raw(b"data").unwrap();
        assert!(matches!(
            decode_raw_zstd(raw_corrupt, MAX_DATA_ENTRY_BYTES),
            Err(RnpfError::InvalidFile)
        ));
    }

    #[test]
    fn in_memory_failure_paths() {
        use std::io::Cursor;

        // Missing asset refuses rather than dropping silently.
        let err = Rnpf::write_to_writer(
            Cursor::new(Vec::new()),
            &note_with_images(&["missing"]),
            None,
            &BTreeMap::new(),
        )
        .unwrap_err();
        assert!(matches!(err, RnpfError::MissingAsset(id) if id == "missing"));

        // Invalid asset id is rejected on write.
        let err = Rnpf::write_to_writer(
            Cursor::new(Vec::new()),
            &note_with_images(&["../escape"]),
            None,
            &BTreeMap::new(),
        )
        .unwrap_err();
        assert!(matches!(err, RnpfError::InvalidAsset));

        // Invalid preview data URL is rejected.
        let err = Rnpf::write_to_writer(
            Cursor::new(Vec::new()),
            &NoteData::default(),
            Some("not-a-data-url"),
            &BTreeMap::new(),
        )
        .unwrap_err();
        assert!(matches!(err, RnpfError::InvalidAsset));

        // Non-zip bytes fail with ArchiveError.
        let err = Rnpf::from_reader(Cursor::new(b"not a zip".to_vec()))
            .err()
            .unwrap();
        assert!(matches!(err, RnpfError::ArchiveError(_)));

        // Plain zip without a `version` entry fails with ArchiveError(FileNotFound)
        // so index classification stays NotANote (not Damaged).
        let mut plain = ZipWriter::new(Cursor::new(Vec::new()));
        plain
            .start_file("hello.txt", SimpleFileOptions::default())
            .unwrap();
        plain.write_all(b"hi").unwrap();
        let plain_bytes = plain.finish().unwrap().into_inner();
        let err = Rnpf::from_reader(Cursor::new(plain_bytes)).err().unwrap();
        assert!(matches!(err, RnpfError::ArchiveError(ZipError::FileNotFound)));
    }

    /// A zip archive holding `entries`, stored uncompressed.
    fn zip_of(entries: &[(&str, &[u8])]) -> Vec<u8> {
        use std::io::Cursor;

        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        for (name, bytes) in entries {
            zip.start_file(*name, options).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn damaged_index_and_text_are_errors_not_missing() {
        use std::io::Cursor;

        let archive = |entries: &[(&str, &[u8])]| {
            Rnpf::from_reader(Cursor::new(zip_of(entries))).unwrap()
        };

        // Missing entries are old files, and read as empty.
        let bare = archive(&[("version", b"10")]);
        assert!(bare.asset_index().unwrap().is_empty());

        // Entries that are there but broken must not look missing.
        let broken = archive(&[("version", b"10"), ("assets/index", b"{not json")]);
        assert!(broken.asset_index().is_err());
        let broken = archive(&[("version", b"10"), ("text", b"{not json")]);
        assert!(broken.get_text().is_err());
    }

    fn header_of(tail: &[u8], limit: u64) -> Result<Vec<u8>, RnpfError> {
        read_zstd_header(ZSTD_MAGIC, &mut &tail[..], limit)
    }

    #[test]
    fn refuses_zstd_windows_too_big_to_allocate() {
        // Window descriptor: exponent 14 with no mantissa is exactly the cap;
        // one mantissa step adds an eighth of it and goes over.
        assert!(header_of(&[0x00, 14 << 3], 0).is_ok());
        assert!(matches!(
            header_of(&[0x00, (14 << 3) | 1], 0),
            Err(RnpfError::InvalidFile)
        ));

        // Single segment: the window is the content, which must fit the limit.
        assert!(header_of(&[0x20, 200], 1 << 20).is_ok());
        let mut big = vec![0xE0u8];
        big.extend_from_slice(&(1u64 << 30).to_le_bytes());
        assert!(matches!(header_of(&big, 1 << 20), Err(RnpfError::InvalidFile)));
    }

    #[test]
    fn decodes_every_zstd_frame_and_skips_skippable_ones() {
        use ruzstd::encoding::{CompressionLevel, compress_to_vec};

        let mut stream = compress_to_vec(&b"hello "[..], CompressionLevel::Uncompressed);
        // A skippable frame: its magic, its size, then the bytes to skip.
        stream.extend_from_slice(&0x184D_2A51u32.to_le_bytes());
        stream.extend_from_slice(&4u32.to_le_bytes());
        stream.extend_from_slice(b"junk");
        stream.extend(compress_to_vec(&b"world"[..], CompressionLevel::Uncompressed));

        assert_eq!(decode_zstd_frames(&stream[..], 1024).unwrap(), b"hello world");
        assert!(matches!(
            decode_zstd_frames(&stream[..], 8),
            Err(RnpfError::InvalidFile)
        ), "output past the limit");
        assert!(matches!(
            decode_zstd_frames(&b""[..], 8),
            Err(RnpfError::InvalidFile)
        ), "no frame at all");
        assert!(matches!(
            decode_zstd_frames(&stream[..10], 1024),
            Err(RnpfError::InvalidFile)
        ), "cut short");
    }

    #[test]
    fn the_decoder_itself_rejects_a_damaged_block() {
        use ruzstd::encoding::{CompressionLevel, compress_to_vec};

        let stream = compress_to_vec(&b"hello world"[..], CompressionLevel::Uncompressed);
        assert_eq!(decode_zstd_frames(&stream[..], 1024).unwrap(), b"hello world");

        // Set the first block's type to 3, which Zstd reserves, after the frame
        // header. The error then comes from the decoder, not from the size or CRC
        // checks that follow it, which would also turn a flipped byte into InvalidFile.
        let header_len = read_zstd_header(ZSTD_MAGIC, &mut &stream[4..], u64::MAX)
            .unwrap()
            .len();
        let mut damaged = stream.clone();
        damaged[header_len] |= 0b110;
        assert!(matches!(
            decode_zstd_frames(&damaged[..], 1024),
            Err(RnpfError::InvalidFile)
        ));
    }

    #[test]
    fn a_single_segment_window_is_capped_like_any_other() {
        // Content size 32 MiB, single segment: over `MAX_ZSTD_WINDOW`, so refused
        // even though the limit would allow it.
        let mut big = vec![0xE0u8];
        big.extend_from_slice(&(32u64 << 20).to_le_bytes());
        assert!(matches!(
            header_of(&big, 256 << 20),
            Err(RnpfError::InvalidFile)
        ));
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

    /// Three pages: a PDF background and an image on the first, two images
    /// (one shared with the first) on the second, nothing on the third.
    fn three_page_note() -> NoteData {
        let mut note = NoteData::default();
        note.meta.title = "Three pages".into();
        let mut first = Page { id: "p0".into(), name: "Page 1".into(), ..Page::default() };
        first.background_asset = Some("pdf".into());
        first.layers.last_mut().unwrap().blocks = vec![image_block("i0", "a")];
        let mut second = Page { id: "p1".into(), name: "Page 2".into(), ..Page::default() };
        second.layers.last_mut().unwrap().blocks = vec![image_block("i1", "a"), image_block("i2", "b")];
        let third = Page { id: "p2".into(), name: "Page 3".into(), ..Page::default() };
        note.content.pages = vec![first, second, third];
        note
    }

    fn three_page_files(dir: &TempDir) -> BTreeMap<String, AssetFile> {
        BTreeMap::from([
            dir.file("a", b"png-a", "image/png"),
            dir.file("b", b"png-b", "image/png"),
            dir.file("pdf", b"%PDF", "application/pdf"),
        ])
    }

    fn to_json<T: serde::Serialize>(value: &T) -> serde_json::Value {
        serde_json::to_value(value).unwrap()
    }

    /// One entry of the archive file at `path`, read without `Rnpf`.
    fn entry_bytes(path: &Path, name: &str) -> Option<Vec<u8>> {
        let mut zip = ZipArchive::new(File::open(path).unwrap()).unwrap();
        let mut entry = zip.by_name(name).ok()?;
        let mut out = Vec::new();
        entry.read_to_end(&mut out).unwrap();
        Some(out)
    }

    fn manifest_of(path: &Path) -> Manifest {
        serde_json::from_slice(&entry_bytes(path, "data").unwrap()).unwrap()
    }

    /// A zip of owned entries, stored uncompressed, for hand-made archives.
    fn zip_owned(entries: Vec<(String, Vec<u8>)>) -> Vec<u8> {
        let refs: Vec<(&str, &[u8])> =
            entries.iter().map(|(n, b)| (n.as_str(), b.as_slice())).collect();
        zip_of(&refs)
    }

    fn page_bytes(id: &str) -> Vec<u8> {
        serde_json::to_vec(&Page { id: id.into(), ..Page::default() }).unwrap()
    }

    fn page_ref(id: &str, entry: &str, assets: &[&str]) -> PageRef {
        PageRef {
            id: id.into(),
            entry: entry.into(),
            assets: assets.iter().map(|a| a.to_string()).collect(),
            size: 0,
        }
    }

    fn manifest_of_refs(pages: Vec<PageRef>) -> Manifest {
        Manifest { revision: "r".into(), pages }
    }

    /// A format v11 archive built by hand: `data` is `manifest`, and the
    /// entries are exactly the ones given.
    fn v11_by_hand(manifest: &Manifest, pages: Vec<(String, Vec<u8>)>) -> Vec<u8> {
        let mut entries = vec![
            ("version".to_string(), b"11".to_vec()),
            ("meta".to_string(), serde_json::to_vec(&Meta::default()).unwrap()),
            ("state".to_string(), serde_json::to_vec(&State::default()).unwrap()),
            ("data".to_string(), serde_json::to_vec(manifest).unwrap()),
        ];
        entries.extend(pages);
        zip_owned(entries)
    }

    /// A format v10 archive: the whole note as Content JSON in `data`, with
    /// the given PNG attachments.
    fn v10_archive(note: &NoteData, assets: &[(&str, &[u8])]) -> Vec<u8> {
        let index: BTreeMap<&str, &str> = assets.iter().map(|(id, _)| (*id, "image/png")).collect();
        let mut entries = vec![
            ("version".to_string(), b"10".to_vec()),
            ("meta".to_string(), serde_json::to_vec(&note.meta).unwrap()),
            ("data".to_string(), serde_json::to_vec(&note.content).unwrap()),
            ("state".to_string(), serde_json::to_vec(&note.state).unwrap()),
            ("assets/index".to_string(), serde_json::to_vec(&index).unwrap()),
        ];
        entries.extend(assets.iter().map(|(id, bytes)| (format!("assets/{id}"), bytes.to_vec())));
        zip_owned(entries)
    }

    #[test]
    fn v11_round_trips_pages_and_assets() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let note = three_page_note();
        let files = three_page_files(&dir);
        let sources = AssetSources { files: &files, archive: None };
        Rnpf::create_from_data(&path, &note, Some("data:image/png;base64,aGk="), sources).unwrap();

        let archive = Rnpf::new(&path).unwrap();
        assert_eq!(archive.version, 11);
        let manifest = manifest_of(&path);
        let ids: Vec<&str> = manifest.pages.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, ["p0", "p1", "p2"], "the manifest is in note order");
        let assets: Vec<Vec<&str>> = manifest
            .pages
            .iter()
            .map(|p| p.assets.iter().map(String::as_str).collect())
            .collect();
        assert_eq!(assets, [vec!["a", "pdf"], vec!["a", "b"], vec![]]);
        for page in &manifest.pages {
            assert!(entry_bytes(&path, &page.entry).is_some(), "{} is in the file", page.entry);
        }

        let loaded = archive.build_data().unwrap();
        assert_eq!(to_json(&loaded.content), to_json(&note.content));
        assert_eq!(loaded.meta.title, "Three pages");
        assert_eq!(archive.asset("b").unwrap().as_deref(), Some(&b"png-b"[..]));
        assert_eq!(archive.asset_index().unwrap().len(), 3);
        assert_eq!(archive.get_text().unwrap().pages.len(), 3);
        assert!(archive.get_preview().is_some());
    }

    #[test]
    fn v10_files_read_and_migrate() {
        use std::io::Cursor;

        let note = three_page_note();
        let bytes = v10_archive(&note, &[("a", b"png-a"), ("b", b"png-b"), ("pdf", b"%PDF")]);
        let archive = Rnpf::from_reader(Cursor::new(bytes)).unwrap();

        assert_eq!(archive.version, 10);
        let loaded = archive.build_data().unwrap();
        assert_eq!(to_json(&loaded.content), to_json(&note.content));
        assert_eq!(archive.get_text().unwrap().pages.len(), 3, "search reads the data instead");
        assert_eq!(archive.asset("pdf").unwrap().as_deref(), Some(&b"%PDF"[..]));
    }

    #[test]
    fn v10_saved_again_is_v11_and_reads_equal() {
        let dir = TempDir::new();
        let old = dir.0.join("old.rnpf");
        let note = three_page_note();
        let assets: [(&str, &[u8]); 3] = [("a", b"png-a"), ("b", b"png-b"), ("pdf", b"%PDF")];
        std::fs::write(&old, v10_archive(&note, &assets)).unwrap();
        let before = Rnpf::new(&old).unwrap().build_data().unwrap();

        let new = dir.0.join("new.rnpf");
        Rnpf::create_from_data(&new, &before, None, AssetSources::archive(&old)).unwrap();
        let saved = Rnpf::new(&new).unwrap();
        assert_eq!(saved.version, 11);
        let after = saved.build_data().unwrap();
        assert_eq!(to_json(&after.content), to_json(&before.content));
        assert_eq!(to_json(&after.meta), to_json(&before.meta));
        // A reload fills in the layer each page shows from `current_layer`, the
        // layer that index already named, so only the position is compared.
        assert_eq!(after.state.current_page, before.state.current_page);
        assert_eq!(after.state.current_layer, before.state.current_layer);
        assert_eq!(saved.asset("a").unwrap().as_deref(), Some(&b"png-a"[..]), "copied from v10");

        // Every full write gets a revision of its own.
        let again = dir.0.join("again.rnpf");
        Rnpf::create_from_data(&again, &after, None, AssetSources::archive(&new)).unwrap();
        assert_ne!(manifest_of(&new).revision, manifest_of(&again).revision);
    }

    #[test]
    fn a_manifest_entry_missing_from_the_archive_is_damaged() {
        use std::io::Cursor;

        let manifest = manifest_of_refs(vec![page_ref("p0", "pages/gone", &[])]);
        let archive = Rnpf::from_reader(Cursor::new(v11_by_hand(&manifest, vec![]))).unwrap();
        let err = archive.get_data().unwrap_err();
        assert!(matches!(&err, RnpfError::DamagedPages(m) if m.contains("missing")), "{err}");
    }

    #[test]
    fn duplicate_page_ids_are_damaged() {
        use std::io::Cursor;

        let manifest = manifest_of_refs(vec![
            page_ref("p0", "pages/a1", &[]),
            page_ref("p0", "pages/a2", &[]),
        ]);
        let pages = vec![
            ("pages/a1".to_string(), page_bytes("p0")),
            ("pages/a2".to_string(), page_bytes("p0")),
        ];
        let archive = Rnpf::from_reader(Cursor::new(v11_by_hand(&manifest, pages))).unwrap();
        let err = archive.get_data().unwrap_err();
        assert!(matches!(&err, RnpfError::DamagedPages(m) if m.contains("listed twice")), "{err}");
    }

    /// Each name exists in the archive, so only the name check can refuse it.
    #[test]
    fn page_entry_names_cannot_leave_the_pages_folder() {
        use std::io::Cursor;

        for name in ["pages/../escape", "../escape", "escape", "assets/index", "pages/a/b"] {
            let manifest = manifest_of_refs(vec![page_ref("p0", name, &[])]);
            let pages = vec![(name.to_string(), page_bytes("p0"))];
            let archive = Rnpf::from_reader(Cursor::new(v11_by_hand(&manifest, pages))).unwrap();
            let err = archive.get_data().unwrap_err();
            assert!(
                matches!(&err, RnpfError::DamagedPages(m) if m.contains("not a page entry name")),
                "{name}: {err}"
            );
        }
    }

    #[test]
    fn too_many_pages_are_refused_before_any_page_is_read() {
        use std::io::Cursor;

        let pages = (0..=manifest::MAX_PAGE_REFS)
            .map(|i| page_ref(&format!("p{i}"), &format!("pages/e{i}"), &[]))
            .collect();
        let bytes = v11_by_hand(&manifest_of_refs(pages), vec![]);
        let err = Rnpf::from_reader(Cursor::new(bytes)).unwrap().get_data().unwrap_err();
        assert!(matches!(&err, RnpfError::DamagedPages(m) if m.contains("more than 10000 pages")), "{err}");
    }

    /// One page may take the whole budget: there is no per-page share to run
    /// out of first. The limit is passed in, so the page stays small.
    #[test]
    fn one_page_may_take_the_whole_budget() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let mut note = NoteData::default();
        note.content.pages[0].background_text = Some("x".repeat(5000));
        Rnpf::create_from_data(&path, &note, None, AssetSources::NONE).unwrap();

        let archive = Rnpf::new(&path).unwrap();
        let size = serde_json::to_vec(&note.content.pages[0]).unwrap().len() as u64;
        let whole = PageLimits { total: size };
        assert_eq!(archive.read_pages(whole).unwrap().pages.len(), 1);
        assert_eq!(archive.read_pages(PAGE_LIMITS).unwrap().pages.len(), 1);
    }

    #[test]
    fn the_pages_share_one_total_budget() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let note = three_page_note();
        let files = three_page_files(&dir);
        Rnpf::create_from_data(&path, &note, None, AssetSources { files: &files, archive: None })
            .unwrap();

        let archive = Rnpf::new(&path).unwrap();
        let total: u64 = note
            .content
            .pages
            .iter()
            .map(|p| serde_json::to_vec(p).unwrap().len() as u64)
            .sum();
        let exact = PageLimits { total };
        assert!(archive.read_pages(exact).is_ok(), "exactly the total fits");

        let one_short = PageLimits { total: total - 1 };
        let err = archive.read_pages(one_short).unwrap_err();
        assert!(matches!(&err, RnpfError::DamagedPages(m) if m.contains("too large")), "{err}");
    }

    /// The pages of `note` as JSON, the way a write counts them.
    fn pages_json_total(note: &NoteData) -> u64 {
        note.content
            .pages
            .iter()
            .map(|p| serde_json::to_vec(p).unwrap().len() as u64)
            .sum()
    }

    /// A full save over the limit is refused before the note is replaced: the
    /// old file is byte for byte as it was, with the same revision and no temp
    /// file. Saving at exactly the limit works, and reads back at that limit;
    /// one byte less refuses the same note on the read side too.
    #[test]
    fn a_full_save_over_the_limit_leaves_the_note_and_exact_limit_saves() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let old = three_page_note();
        let files = three_page_files(&dir);
        Rnpf::create_from_data(&path, &old, None, AssetSources { files: &files, archive: None })
            .unwrap();
        let before = std::fs::read(&path).unwrap();
        let revision = Rnpf::new(&path).unwrap().revision().unwrap();

        // Three pages, each about the same size: together they need `total`.
        let mut bigger = three_page_note();
        bigger.content.pages[1].background_text = Some("x".repeat(2000));
        let total = pages_json_total(&bigger);

        let err = Rnpf::create_from_data_limited(
            &path,
            &bigger,
            None,
            AssetSources::archive(&path),
            PageLimits { total: total - 1 },
        )
        .unwrap_err();
        assert!(matches!(err, RnpfError::NoteTooLarge), "{err}");
        assert_eq!(std::fs::read(&path).unwrap(), before, "the note is as it was");
        assert_eq!(Rnpf::new(&path).unwrap().revision().unwrap(), revision);
        let leftovers = std::fs::read_dir(&dir.0)
            .unwrap()
            .filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().contains(".tmp-"))
            .count();
        assert_eq!(leftovers, 0, "no temp file left behind");

        // Exactly the limit: saved, and read back at that limit.
        Rnpf::create_from_data_limited(
            &path,
            &bigger,
            None,
            AssetSources::archive(&path),
            PageLimits { total },
        )
        .unwrap();
        let saved = Rnpf::new(&path).unwrap();
        assert_eq!(saved.read_pages(PageLimits { total }).unwrap().pages.len(), 3);
        // The reader counts the same bytes: one byte less refuses the note.
        let err = saved.read_pages(PageLimits { total: total - 1 }).unwrap_err();
        assert!(matches!(&err, RnpfError::DamagedPages(m) if m.contains("too large")), "{err}");
    }

    /// A stroke page is stored compact, but counts for the limit as its
    /// verbose JSON: the manifest records that size, and the reader's count is
    /// the stored bytes, so a full save at the verbose size reads back.
    #[test]
    fn a_stroke_page_is_stored_compact_and_counts_as_verbose() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let mut note = NoteData::default();
        note.content.pages = vec![ink::sample_stroke_page("p0", 2000)];
        let verbose = serde_json::to_vec(&note.content.pages[0]).unwrap().len() as u64;
        let stored = ink::encode_page(&note.content.pages[0]).unwrap().len() as u64;
        assert!(stored * 3 < verbose, "stored {stored}, verbose {verbose}");

        let err = Rnpf::create_from_data_limited(
            &path,
            &note,
            None,
            AssetSources::NONE,
            PageLimits { total: verbose - 1 },
        )
        .unwrap_err();
        assert!(matches!(err, RnpfError::NoteTooLarge), "{err}");
        assert!(!path.exists(), "a refused save writes nothing");

        Rnpf::create_from_data_limited(
            &path,
            &note,
            None,
            AssetSources::NONE,
            PageLimits { total: verbose },
        )
        .unwrap();
        let manifest = manifest_of(&path);
        assert_eq!(manifest.pages[0].size, verbose);
        let entry = entry_bytes(&path, &manifest.pages[0].entry).unwrap();
        assert_eq!(entry.len() as u64, stored);

        // A read counts each point at its verbose size at least, so the stored
        // bytes are not the limit: the verbose size reads back, and a limit one
        // point short of the 2000 points does not.
        let archive = Rnpf::new(&path).unwrap();
        assert!(
            archive.read_pages(PageLimits { total: verbose }).is_ok(),
            "verbose size reads back"
        );
        let short = ink::MIN_VERBOSE_POINT_BYTES * 2000 - 1;
        assert!(
            matches!(
                archive.read_pages(PageLimits { total: short }),
                Err(RnpfError::DamagedPages(_))
            ),
            "a limit of {short} is refused"
        );
        let read = archive.get_data().unwrap();
        let expected =
            ink::decode_page(&ink::encode_page(&note.content.pages[0]).unwrap(), u64::MAX).unwrap();
        assert_eq!(to_json(&read.pages[0]), to_json(&expected));
    }

    /// A page with strokes is named with the ink suffix, and one without is not.
    #[test]
    fn a_page_with_ink_is_named_with_the_suffix() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let mut note = NoteData::default();
        let plain = Page {
            id: "plain".into(),
            name: "Plain".into(),
            ..Page::default()
        };
        note.content.pages = vec![ink::sample_stroke_page("p0", 5), plain];
        Rnpf::create_from_data(&path, &note, None, AssetSources::NONE).unwrap();

        let manifest = manifest_of(&path);
        assert!(manifest.pages[0].entry.ends_with(".i"), "{}", manifest.pages[0].entry);
        assert!(!manifest.pages[1].entry.contains('.'), "{}", manifest.pages[1].entry);
    }

    /// Tapes and formulas are not ink: a page holding only them keeps the plain
    /// entry name and reads back as it was, while a stroke page is suffixed.
    #[test]
    fn a_tape_or_formula_page_keeps_the_plain_name() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let mut note = NoteData::default();
        let mut maths = Page {
            id: "maths".into(),
            name: "Maths".into(),
            ..Page::default()
        };
        maths.layers.last_mut().unwrap().blocks = vec![
            Block::Tape(TapeBlock {
                id: "k".into(),
                card_id: "c".into(),
                x: 0.0,
                y: 0.0,
                width: 40.0,
                height: 120.0,
                rotation: None,
                color: "#ffcc00".into(),
            }),
            Block::Math(MathBlock {
                id: "m".into(),
                x: 0.0,
                y: 200.0,
                width: 90.0,
                height: 30.0,
                latex: r"\frac{1}{2}".into(),
                font_size: 24.0,
                color: "#000000".into(),
                rotation: None,
                inline: None,
            }),
        ];
        note.content.pages = vec![maths, ink::sample_stroke_page("p1", 5)];
        Rnpf::create_from_data(&path, &note, None, AssetSources::NONE).unwrap();

        let manifest = manifest_of(&path);
        assert!(!manifest.pages[0].entry.contains('.'), "{}", manifest.pages[0].entry);
        assert!(manifest.pages[1].entry.ends_with(".i"), "{}", manifest.pages[1].entry);
        let read = Rnpf::new(&path).unwrap().get_data().unwrap();
        assert_eq!(to_json(&read.pages[0]), to_json(&note.content.pages[0]));
    }

    /// Zero-delta points take six bytes stored, far under their verbose size, so a
    /// read counts them as points: a limit below that refuses the page as damaged.
    #[test]
    fn a_read_refuses_zero_delta_points_past_its_limit() {
        use crate::structs::data::{Point, Stroke};
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let mut note = NoteData::default();
        let mut page = Page {
            id: "p0".into(),
            name: "Zeros".into(),
            ..Page::default()
        };
        let zeros = vec![Point { x: 0.0, y: 0.0, pressure: 0.0 }; 1000];
        page.layers.last_mut().unwrap().blocks = vec![Block::Stroke(Stroke {
            id: "s".into(),
            points: zeros,
            color: "#000000".into(),
            thickness: 2.0,
            opacity: 1.0,
            smoothed: None,
            thinning: None,
            fill: None,
            fill_opacity: None,
            link: None,
        })];
        note.content.pages = vec![page];
        Rnpf::create_from_data(&path, &note, None, AssetSources::NONE).unwrap();

        let archive = Rnpf::new(&path).unwrap();
        let below = 1000 * ink::MIN_VERBOSE_POINT_BYTES - 1;
        assert!(
            matches!(
                archive.read_pages(PageLimits { total: below }),
                Err(RnpfError::DamagedPages(_))
            ),
            "{below}"
        );
        assert!(archive.read_pages(PageLimits { total: below + 1 }).is_ok());
    }

    #[test]
    fn a_verbose_page_entry_still_reads() {
        use std::io::Cursor;

        let page = ink::sample_stroke_page("p0", 50);
        let manifest = manifest_of_refs(vec![page_ref("p0", "pages/a1", &[])]);
        let bytes = v11_by_hand(
            &manifest,
            vec![("pages/a1".to_string(), serde_json::to_vec(&page).unwrap())],
        );
        let read = Rnpf::from_reader(Cursor::new(bytes)).unwrap().get_data().unwrap();
        assert_eq!(to_json(&read.pages[0]), to_json(&page));
    }

    #[test]
    fn an_entry_whose_ink_does_not_match_its_strokes_is_damaged() {
        use std::io::Cursor;

        let page = ink::sample_stroke_page("p0", 4);
        let mut doc: serde_json::Value =
            serde_json::from_slice(&ink::encode_page(&page).unwrap()).unwrap();
        doc["ink"] = serde_json::json!([[1, 2]]);
        let manifest = manifest_of_refs(vec![page_ref("p0", "pages/a1", &[])]);
        let bytes = v11_by_hand(
            &manifest,
            vec![("pages/a1".to_string(), serde_json::to_vec(&doc).unwrap())],
        );
        let err = Rnpf::from_reader(Cursor::new(bytes)).unwrap().get_data().unwrap_err();
        assert!(matches!(&err, RnpfError::DamagedPages(m) if m.contains("does not read")), "{err}");
    }

    #[test]
    fn a_damaged_page_is_an_error_not_a_panic() {
        use std::io::Cursor;

        // An entry that is not JSON.
        let manifest = manifest_of_refs(vec![page_ref("p0", "pages/a1", &[])]);
        let bytes = v11_by_hand(&manifest, vec![("pages/a1".to_string(), b"{not json".to_vec())]);
        let err = Rnpf::from_reader(Cursor::new(bytes)).unwrap().get_data().unwrap_err();
        assert!(matches!(&err, RnpfError::DamagedPages(m) if m.contains("does not read")), "{err}");

        // A flipped byte inside a stored page: its checksum or its decoder refuses it.
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let files = three_page_files(&dir);
        let sources = AssetSources { files: &files, archive: None };
        Rnpf::create_from_data(&path, &three_page_note(), None, sources).unwrap();
        let mut bytes = std::fs::read(&path).unwrap();
        let entry = manifest_of(&path).pages[1].entry.clone();
        let (start, len) = {
            let mut zip = ZipArchive::new(Cursor::new(&bytes)).unwrap();
            let raw = zip.by_name_raw(entry.as_bytes()).unwrap();
            (raw.data_start().unwrap() as usize, raw.compressed_size() as usize)
        };
        bytes[start + len / 2] ^= 0xFF;
        let flipped = Rnpf::from_reader(Cursor::new(bytes)).unwrap();
        let err = flipped.build_data().unwrap_err();
        assert!(matches!(&err, RnpfError::DamagedPages(m) if m.contains("p1")), "{err}");

        // A file cut short: it is not an archive any more.
        let whole = std::fs::read(&path).unwrap();
        let cut = Rnpf::from_reader(Cursor::new(whole[..whole.len() / 2].to_vec()))
            .and_then(|a| a.build_data());
        assert!(cut.is_err(), "a truncated file is refused");
    }

    #[test]
    fn a_page_must_be_the_one_its_manifest_entry_names() {
        use std::io::Cursor;

        let manifest = manifest_of_refs(vec![page_ref("p0", "pages/a1", &[])]);
        let other = vec![("pages/a1".to_string(), page_bytes("other"))];
        let archive = Rnpf::from_reader(Cursor::new(v11_by_hand(&manifest, other))).unwrap();
        let err = archive.get_data().unwrap_err();
        assert!(matches!(&err, RnpfError::DamagedPages(m) if m.contains("holds page other")), "{err}");

        let manifest = manifest_of_refs(vec![page_ref("p0", "pages/a1", &["x"])]);
        let same = vec![("pages/a1".to_string(), page_bytes("p0"))];
        let archive = Rnpf::from_reader(Cursor::new(v11_by_hand(&manifest, same))).unwrap();
        let err = archive.get_data().unwrap_err();
        assert!(matches!(&err, RnpfError::DamagedPages(m) if m.contains("does not list")), "{err}");
    }

    #[test]
    fn a_save_without_a_preview_keeps_the_notes_own_one() {
        use std::io::Cursor;

        const PNG: &str = "data:image/png;base64,aGk=";
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let note = three_page_note();
        let files = three_page_files(&dir);
        Rnpf::create_from_data(&path, &note, Some(PNG), AssetSources { files: &files, archive: None })
            .unwrap();

        // The note's own file: a save with no preview keeps the old one.
        Rnpf::create_from_data(&path, &note, None, AssetSources::archive(&path)).unwrap();
        assert_eq!(Rnpf::new(&path).unwrap().get_preview().as_deref(), Some(PNG));

        // Another file has its own first page: a copy saved without one has none.
        let copy = dir.0.join("copy.rnpf");
        Rnpf::create_from_data(&copy, &note, None, AssetSources::archive(&path)).unwrap();
        assert_eq!(Rnpf::new(&copy).unwrap().get_preview(), None);

        // In memory, a save over its source keeps the preview too.
        let source = Rnpf::from_reader(Cursor::new(std::fs::read(&path).unwrap())).unwrap();
        let out = Rnpf::write_to_writer_with_source(
            Cursor::new(Vec::new()),
            &note,
            None,
            &BTreeMap::new(),
            &source,
        )
        .unwrap();
        let back = Rnpf::from_reader(Cursor::new(out.into_inner())).unwrap();
        assert_eq!(back.get_preview().as_deref(), Some(PNG));
    }

    #[test]
    fn a_save_writes_unique_page_ids_even_if_the_note_repeats_them() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let page = Page::default();
        let mut note = NoteData::default();
        note.content.pages = vec![
            page.clone(),
            page.clone(),
            Page { id: String::new(), ..Page::default() },
        ];
        Rnpf::create_from_data(&path, &note, None, AssetSources::NONE).unwrap();

        let pages = Rnpf::new(&path).unwrap().get_data().unwrap().pages;
        assert_eq!(pages[0].id, page.id, "the first keeps its id");
        let ids: HashSet<&str> = pages.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids.len(), 3);
        assert!(ids.iter().all(|id| !id.is_empty()));
    }

    #[test]
    fn a_note_over_the_page_cap_is_not_written() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let mut note = NoteData::default();
        note.content.pages = (0..=manifest::MAX_PAGE_REFS).map(|_| Page::default()).collect();

        let err = Rnpf::create_from_data(&path, &note, None, AssetSources::NONE).unwrap_err();
        assert!(matches!(&err, RnpfError::DamagedPages(m) if m.contains("more than")), "{err}");
        assert!(!path.exists(), "no file is left that the reader would refuse");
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

    /// The search text names the pages the manifest does, also when a page id
    /// had to be repaired: both come from the pages after repair.
    #[test]
    fn the_text_names_the_pages_the_manifest_does_after_repair() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let page = Page::default();
        let mut note = NoteData::default();
        note.content.pages = vec![
            page.clone(),
            page.clone(),
            Page { id: String::new(), ..Page::default() },
        ];
        Rnpf::create_from_data(&path, &note, None, AssetSources::NONE).unwrap();

        let manifest_ids: Vec<String> = manifest_of(&path).pages.into_iter().map(|p| p.id).collect();
        let text_ids: Vec<String> = Rnpf::new(&path)
            .unwrap()
            .get_text()
            .unwrap()
            .pages
            .into_iter()
            .map(|p| p.id)
            .collect();
        assert_eq!(text_ids, manifest_ids);
    }

    /// The revision `create_from_data_revised` returns is the one the file
    /// holds. Every full write makes a new one; `update_meta` keeps it, as it
    /// changes no page; an older file has none.
    #[test]
    fn the_revision_a_write_reports_is_the_one_the_file_holds() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let note = NoteData::default();

        let first = Rnpf::create_from_data_revised(&path, &note, None, AssetSources::NONE).unwrap();
        assert_eq!(Rnpf::new(&path).unwrap().revision().unwrap(), Some(first.clone()));

        let second = Rnpf::create_from_data_revised(&path, &note, None, AssetSources::archive(&path)).unwrap();
        assert_ne!(first, second, "every full write has a revision of its own");
        assert_eq!(Rnpf::new(&path).unwrap().revision().unwrap(), Some(second.clone()));

        Rnpf::update_meta(&path, |m| m.title = "Renamed".into()).unwrap();
        assert_eq!(Rnpf::new(&path).unwrap().revision().unwrap(), Some(second));

        let old = dir.0.join("old.rnpf");
        std::fs::write(&old, v10_archive(&note, &[])).unwrap();
        assert_eq!(Rnpf::new(&old).unwrap().revision().unwrap(), None);
    }

    #[test]
    fn update_meta_changes_only_the_meta_entry() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let files = three_page_files(&dir);
        let sources = AssetSources { files: &files, archive: None };
        Rnpf::create_from_data(&path, &three_page_note(), Some("data:image/png;base64,aGk="), sources)
            .unwrap();
        let before = raw_entries(&path);

        Rnpf::update_meta(&path, |m| {
            m.title = "Renamed".into();
            m.folder = Some("/Uni//Physics/".into());
        })
        .unwrap();

        let after = raw_entries(&path);
        assert_eq!(after.keys().collect::<Vec<_>>(), before.keys().collect::<Vec<_>>());
        for (name, bytes) in &before {
            if name != "meta" {
                assert_eq!(&after[name], bytes, "{name} is copied as it is, revision included");
            }
        }
        assert_ne!(after["meta"], before["meta"]);

        let archive = Rnpf::new(&path).unwrap();
        let meta = archive.get_meta().unwrap();
        assert_eq!(meta.title, "Renamed");
        assert_eq!(meta.folder.as_deref(), Some("Uni/Physics"), "normalised");
        assert_eq!(archive.get_preview().as_deref(), Some("data:image/png;base64,aGk="));
    }

    #[test]
    fn update_meta_on_an_older_file_still_rewrites_it_whole() {
        let dir = TempDir::new();
        let path = dir.0.join("old.rnpf");
        let note = three_page_note();
        let assets: [(&str, &[u8]); 3] = [("a", b"png-a"), ("b", b"png-b"), ("pdf", b"%PDF")];
        std::fs::write(&path, v10_archive(&note, &assets)).unwrap();

        Rnpf::update_meta(&path, |m| m.title = "Upgraded".into()).unwrap();

        let archive = Rnpf::new(&path).unwrap();
        assert_eq!(archive.version, 11, "the rewrite upgrades it");
        assert_eq!(archive.get_meta().unwrap().title, "Upgraded");
        assert_eq!(to_json(&archive.get_data().unwrap()), to_json(&note.content));
        assert_eq!(archive.asset("pdf").unwrap().as_deref(), Some(&b"%PDF"[..]));
    }

    #[test]
    fn update_meta_on_a_note_without_meta_leaves_it_alone() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let manifest = manifest_of_refs(vec![page_ref("p0", "pages/a1", &[])]);
        let bytes = v11_by_hand(&manifest, vec![("pages/a1".to_string(), page_bytes("p0"))]);
        // v11_by_hand writes a meta entry; this one is cut out of the archive.
        let without_meta = zip_owned(
            raw_entries_of_bytes(&bytes)
                .into_iter()
                .filter(|(name, _)| name != "meta")
                .collect(),
        );
        std::fs::write(&path, &without_meta).unwrap();

        assert!(Rnpf::update_meta(&path, |m| m.title = "x".into()).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), without_meta, "the note is as it was");
        let leftovers = std::fs::read_dir(&dir.0)
            .unwrap()
            .filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().contains(".tmp-"))
            .count();
        assert_eq!(leftovers, 0, "no temp file left behind");
    }

    fn with_cover(mut note: NoteData, color: Option<&str>, image: Option<&str>) -> NoteData {
        note.meta.cover = Some(crate::structs::data::NoteCover {
            color: color.map(String::from),
            image: image.map(String::from),
            ..Default::default()
        });
        note
    }

    #[test]
    fn a_save_keeps_the_cover_picture_and_drops_a_replaced_one() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let files = BTreeMap::from([
            dir.file("page", b"png-page", "image/png"),
            dir.file("old-cover", b"jpeg-old", "image/jpeg"),
            dir.file("new-cover", b"jpeg-new", "image/jpeg"),
        ]);
        let note = with_cover(note_with_images(&["page"]), Some("teal"), Some("old-cover"));
        Rnpf::create_from_data(&path, &note, None, AssetSources { files: &files, archive: None })
            .unwrap();

        // A later save that only brings the page's attachment from a loose file
        // still copies the cover from the file.
        let page_only = BTreeMap::from([dir.file("page", b"png-page", "image/png")]);
        let sources = AssetSources { files: &page_only, archive: Some(&path) };
        Rnpf::create_from_data(&path, &note, None, sources).unwrap();
        let archive = Rnpf::new(&path).unwrap();
        assert_eq!(archive.asset("old-cover").unwrap().as_deref(), Some(&b"jpeg-old"[..]));
        assert_eq!(archive.build_data().unwrap().meta.cover, note.meta.cover);
        drop(archive);

        let replaced = with_cover(note_with_images(&["page"]), Some("teal"), Some("new-cover"));
        Rnpf::create_from_data(&path, &replaced, None, AssetSources { files: &files, archive: Some(&path) })
            .unwrap();
        let archive = Rnpf::new(&path).unwrap();
        assert_eq!(archive.asset("new-cover").unwrap().as_deref(), Some(&b"jpeg-new"[..]));
        assert_eq!(archive.asset("old-cover").unwrap(), None, "the replaced picture is dropped");
        assert_eq!(
            archive.asset_index().unwrap().keys().collect::<Vec<_>>(),
            ["new-cover", "page"]
        );
    }

    #[test]
    fn opening_clears_a_cover_picture_the_file_does_not_hold() {
        let dir = TempDir::new();
        let files = BTreeMap::from([dir.file("cover", b"jpeg", "image/jpeg")]);
        let path = dir.0.join("note.rnpf");
        let note = with_cover(NoteData::default(), Some("mauve"), Some("cover"));
        Rnpf::create_from_data(&path, &note, None, AssetSources { files: &files, archive: None })
            .unwrap();
        let entries: BTreeMap<String, Vec<u8>> =
            raw_entries_of_bytes(&std::fs::read(&path).unwrap()).into_iter().collect();

        // Meta names a picture the index does not list.
        let mut unlisted = entries.clone();
        let dangling = with_cover(NoteData::default(), Some("mauve"), Some("gone"));
        unlisted.insert("meta".into(), serde_json::to_vec(&dangling.meta).unwrap());
        // The index lists the picture, but its entry is not in the file.
        let mut absent = entries.clone();
        absent.remove("assets/cover");
        // A picture with no colour leaves no cover at all.
        let mut picture_only = unlisted.clone();
        let dangling = with_cover(NoteData::default(), None, Some("gone"));
        picture_only.insert("meta".into(), serde_json::to_vec(&dangling.meta).unwrap());

        for (name, entries, expected) in [
            ("unlisted", unlisted, Some("mauve")),
            ("absent", absent, Some("mauve")),
            ("picture only", picture_only, None),
        ] {
            let bytes = zip_owned(entries.into_iter().collect());
            let data = Rnpf::from_reader(std::io::Cursor::new(bytes)).unwrap().build_data().unwrap();
            let cover = data.meta.cover.clone();
            assert_eq!(cover.as_ref().and_then(|c| c.image.as_deref()), None, "{name}");
            assert_eq!(cover.as_ref().and_then(|c| c.color.as_deref()), expected, "{name}");
            assert!(data.used_assets().is_empty(), "{name}: a save no longer needs it");
        }

        // A held picture is left alone.
        let data = Rnpf::new(&path).unwrap().build_data().unwrap();
        assert_eq!(data.meta.cover_asset(), Some("cover"));
    }

    /// A picture the file does not hold is dropped on open, and the colour,
    /// title, subtitle and icon stay: only the picture goes.
    #[test]
    fn opening_clears_a_dangling_picture_and_keeps_the_text() {
        use crate::structs::data::NoteCover;

        let dir = TempDir::new();
        let files = BTreeMap::from([dir.file("cover", b"jpeg", "image/jpeg")]);
        let path = dir.0.join("note.rnpf");
        let mut note = NoteData::default();
        note.meta.cover = Some(NoteCover {
            color: Some("teal".into()),
            image: Some("cover".into()),
            title: Some("Physik".into()),
            subtitle: Some("Sem 3".into()),
            icon: Some("flask".into()),
        });
        Rnpf::create_from_data(&path, &note, None, AssetSources { files: &files, archive: None })
            .unwrap();
        let mut entries: BTreeMap<String, Vec<u8>> =
            raw_entries_of_bytes(&std::fs::read(&path).unwrap()).into_iter().collect();
        entries.remove("assets/cover");

        let bytes = zip_owned(entries.into_iter().collect());
        let data = Rnpf::from_reader(std::io::Cursor::new(bytes)).unwrap().build_data().unwrap();
        let cover = data.meta.cover.unwrap();
        assert_eq!(cover.image, None);
        assert_eq!(
            (cover.color.as_deref(), cover.title.as_deref(), cover.subtitle.as_deref(), cover.icon.as_deref()),
            (Some("teal"), Some("Physik"), Some("Sem 3"), Some("flask"))
        );
    }

    /// A cover that is only text, or only an icon, is written and read back
    /// as it was: a cover is a cover with any one part.
    #[test]
    fn a_text_or_icon_only_cover_survives_a_save_and_reopen() {
        use crate::structs::data::NoteCover;

        let dir = TempDir::new();
        let files = BTreeMap::new();
        for cover in [
            NoteCover { title: Some("Physik".into()), ..Default::default() },
            NoteCover { icon: Some("flask".into()), ..Default::default() },
            NoteCover { subtitle: Some("Sem 3".into()), ..Default::default() },
        ] {
            let path = dir.0.join("note.rnpf");
            let mut note = NoteData::default();
            note.meta.cover = Some(cover.clone());
            Rnpf::create_from_data(&path, &note, None, AssetSources { files: &files, archive: None })
                .unwrap();
            let reopened = Rnpf::new(&path).unwrap().build_data().unwrap();
            assert_eq!(reopened.meta.cover, Some(cover.clone()));

            // A save of the note as it was read keeps it too.
            Rnpf::create_from_data(&path, &reopened, None, AssetSources::archive(&path)).unwrap();
            assert_eq!(Rnpf::new(&path).unwrap().build_data().unwrap().meta.cover, Some(cover));
        }
    }

    /// A picture the save would refuse (over the cap, or not a cover type) is
    /// dropped on open like a missing one, so the note saves again and keeps its
    /// colour. The files are hand-built: this build never writes them.
    #[test]
    fn opening_clears_a_cover_picture_a_save_would_refuse() {
        let dir = TempDir::new();
        let cap = MAX_COVER_BYTES as usize;
        let files = BTreeMap::from([dir.file("cover", &vec![1u8; cap], "image/jpeg")]);
        let path = dir.0.join("note.rnpf");
        let note = with_cover(NoteData::default(), Some("mauve"), Some("cover"));
        Rnpf::create_from_data(&path, &note, None, AssetSources { files: &files, archive: None })
            .unwrap();
        let entries: BTreeMap<String, Vec<u8>> =
            raw_entries_of_bytes(&std::fs::read(&path).unwrap()).into_iter().collect();
        // A picture of exactly the cap is held, so it is kept.
        assert_eq!(Rnpf::new(&path).unwrap().build_data().unwrap().meta.cover_asset(), Some("cover"));

        let mut over = entries.clone();
        over.insert("assets/cover".into(), vec![2u8; cap + 1]);
        let mut not_image = entries.clone();
        let index = BTreeMap::from([("cover".to_string(), "application/octet-stream".to_string())]);
        not_image.insert("assets/index".into(), serde_json::to_vec(&index).unwrap());

        for (name, entries) in [("over the cap", over), ("not an image", not_image)] {
            std::fs::write(&path, zip_owned(entries.into_iter().collect())).unwrap();
            let data = Rnpf::new(&path).unwrap().build_data().unwrap();
            // The save that used to fail on every autosave.
            Rnpf::create_from_data(&path, &data, None, AssetSources::archive(&path))
                .unwrap_or_else(|e| panic!("{name}: the save failed: {e}"));

            let saved = Rnpf::new(&path).unwrap();
            assert_eq!(saved.asset("cover").unwrap(), None, "{name}");
            let cover = saved.build_data().unwrap().meta.cover;
            assert_eq!(cover.as_ref().and_then(|c| c.image.as_deref()), None, "{name}");
            assert_eq!(cover.as_ref().and_then(|c| c.color.as_deref()), Some("mauve"), "{name}");
        }
    }

    #[test]
    fn a_save_refuses_a_cover_picture_over_the_cap_and_keeps_the_note() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let cap = MAX_COVER_BYTES as usize;
        let files = BTreeMap::from([
            dir.file("exact", &vec![1u8; cap], "image/jpeg"),
            dir.file("over", &vec![2u8; cap + 1], "image/jpeg"),
        ]);
        let sources = AssetSources { files: &files, archive: None };

        // A cover of exactly the cap saves; a page may use the larger one.
        let note = with_cover(note_with_images(&["over"]), None, Some("exact"));
        Rnpf::create_from_data(&path, &note, None, sources).unwrap();
        let before = std::fs::read(&path).unwrap();

        // Over the cap from a loose file, and copied raw from the note itself.
        let from_file = with_cover(NoteData::default(), None, Some("over"));
        let err = Rnpf::create_from_data(&path, &from_file, None, sources).unwrap_err();
        assert!(matches!(err, RnpfError::CoverTooLarge), "{err}");
        let from_note = with_cover(note_with_images(&["over"]), None, Some("over"));
        let err = Rnpf::create_from_data(&path, &from_note, None, AssetSources::archive(&path))
            .unwrap_err();
        assert!(matches!(err, RnpfError::CoverTooLarge), "{err}");
        // In memory, as the web writes.
        let assets = BTreeMap::from([(
            "over".to_string(),
            AssetBytes { mime: "image/jpeg".into(), bytes: vec![2u8; cap + 1] },
        )]);
        let err = Rnpf::write_to_writer(std::io::Cursor::new(Vec::new()), &from_file, None, &assets)
            .unwrap_err();
        assert!(matches!(err, RnpfError::CoverTooLarge), "{err}");

        assert_eq!(std::fs::read(&path).unwrap(), before, "the note is as it was");
        let leftovers = std::fs::read_dir(&dir.0)
            .unwrap()
            .filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().contains(".tmp-"))
            .count();
        assert_eq!(leftovers, 0, "no temp file left behind");
    }

    #[test]
    fn a_listing_reads_a_cover_picture_only_when_it_is_a_small_raster() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let cap = MAX_COVER_BYTES as usize;
        let files = BTreeMap::from([
            dir.file("jpeg", b"jpeg", "image/jpeg"),
            dir.file("big", &vec![0u8; cap + 1], "image/png"),
            dir.file("svg", b"<svg/>", "image/svg+xml"),
            dir.file("bin", b"bytes", "application/octet-stream"),
        ]);
        let note = note_with_images(&["jpeg", "big", "svg", "bin"]);
        Rnpf::create_from_data(&path, &note, None, AssetSources { files: &files, archive: None })
            .unwrap();
        let archive = Rnpf::new(&path).unwrap();
        let cover = |image: &str| with_cover(NoteData::default(), Some("teal"), Some(image)).meta;

        assert_eq!(archive.cover_image(&cover("jpeg")).as_deref(), Some("data:image/jpeg;base64,anBlZw=="));
        for image in ["big", "svg", "bin", "missing"] {
            assert_eq!(archive.cover_image(&cover(image)), None, "{image}");
        }
        assert_eq!(archive.cover_image(&NoteData::default().meta), None, "no cover");
    }

    /// `added` holding one JPEG under `id`.
    fn added(id: &str, bytes: &[u8]) -> BTreeMap<String, AssetBytes> {
        BTreeMap::from([(id.into(), AssetBytes { mime: "image/jpeg".into(), bytes: bytes.to_vec() })])
    }

    fn set_cover(m: &mut Meta, color: Option<&str>, image: Option<&str>) {
        m.cover = Some(crate::structs::data::NoteCover {
            color: color.map(String::from),
            image: image.map(String::from),
            ..Default::default()
        });
    }

    fn asset_ids(archive: &Rnpf) -> Vec<String> {
        archive.asset_index().unwrap().into_keys().collect()
    }

    #[test]
    fn setting_a_cover_picture_rewrites_the_note_and_keeps_everything_else() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let files = three_page_files(&dir);
        let note = three_page_note();
        Rnpf::create_from_data(&path, &note, Some("data:image/png;base64,aGk="), AssetSources { files: &files, archive: None })
            .unwrap();
        let before = Rnpf::new(&path).unwrap();
        // The state as a save writes it: normalised, as on open.
        let (text, state, revision) =
            (before.get_text().unwrap(), before.build_data().unwrap().state, before.revision().unwrap());
        drop(before);

        Rnpf::update_meta_with_assets(&path, |m| set_cover(m, Some("teal"), Some("c1")), &added("c1", b"one"))
            .unwrap();
        let archive = Rnpf::new(&path).unwrap();
        let data = archive.build_data().unwrap();
        assert_eq!(to_json(&data.content), to_json(&note.content), "pages");
        assert_eq!(to_json(&archive.get_text().unwrap()), to_json(&text), "text");
        assert_eq!(to_json(&archive.get_state().unwrap()), to_json(&state), "state");
        assert_eq!(archive.get_preview().as_deref(), Some("data:image/png;base64,aGk="), "preview");
        assert_eq!(asset_ids(&archive), ["a", "b", "c1", "pdf"]);
        assert_eq!(archive.asset("c1").unwrap().as_deref(), Some(&b"one"[..]));
        assert_eq!(archive.asset_index().unwrap()["c1"], "image/jpeg");
        assert_eq!(data.meta.cover_asset(), Some("c1"));
        assert_eq!(data.meta.title, note.meta.title);
        assert_ne!(archive.revision().unwrap(), revision, "a whole write is a new revision");
        drop(archive);

        // A colour change keeping the picture only changes meta.
        let revision = Rnpf::new(&path).unwrap().revision().unwrap();
        let entries = raw_entries(&path);
        Rnpf::update_meta(&path, |m| set_cover(m, Some("pink"), Some("c1"))).unwrap();
        let after = raw_entries(&path);
        for (name, bytes) in &entries {
            if name != "meta" {
                assert_eq!(&after[name], bytes, "{name} is copied as it is");
            }
        }
        let archive = Rnpf::new(&path).unwrap();
        assert_eq!(archive.revision().unwrap(), revision);
        assert_eq!(archive.get_meta().unwrap().cover.unwrap().color.as_deref(), Some("pink"));
        drop(archive);

        // Replace drops the old picture, Remove drops the new one.
        Rnpf::update_meta_with_assets(&path, |m| set_cover(m, Some("pink"), Some("c2")), &added("c2", b"two"))
            .unwrap();
        assert_eq!(asset_ids(&Rnpf::new(&path).unwrap()), ["a", "b", "c2", "pdf"]);
        Rnpf::update_meta(&path, |m| set_cover(m, Some("pink"), None)).unwrap();
        let archive = Rnpf::new(&path).unwrap();
        assert_eq!(asset_ids(&archive), ["a", "b", "pdf"]);
        assert_eq!(archive.get_meta().unwrap().cover_asset(), None);
        assert_eq!(to_json(&archive.get_data().unwrap()), to_json(&note.content));
    }

    #[test]
    fn a_meta_change_naming_a_picture_the_note_lacks_leaves_the_note_alone() {
        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let files = three_page_files(&dir);
        Rnpf::create_from_data(&path, &three_page_note(), None, AssetSources { files: &files, archive: None })
            .unwrap();
        let before = std::fs::read(&path).unwrap();

        let err = Rnpf::update_meta(&path, |m| set_cover(m, None, Some("absent"))).unwrap_err();
        assert!(matches!(&err, RnpfError::MissingAsset(id) if id == "absent"), "{err}");
        // `added` under another id does not help.
        let err = Rnpf::update_meta_with_assets(&path, |m| set_cover(m, None, Some("absent")), &added("other", b"x"))
            .unwrap_err();
        assert!(matches!(&err, RnpfError::MissingAsset(id) if id == "absent"), "{err}");
        // Nor does a picture over the cap.
        let big = vec![0u8; MAX_COVER_BYTES as usize + 1];
        let err = Rnpf::update_meta_with_assets(&path, |m| set_cover(m, None, Some("big")), &added("big", &big))
            .unwrap_err();
        assert!(matches!(err, RnpfError::CoverTooLarge), "{err}");

        assert_eq!(std::fs::read(&path).unwrap(), before, "the note is byte for byte as it was");
        let leftovers = std::fs::read_dir(&dir.0)
            .unwrap()
            .filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().contains(".tmp-"))
            .count();
        assert_eq!(leftovers, 0, "no temp file left behind");
    }

    #[test]
    fn a_cover_picture_can_be_set_on_an_older_file() {
        let dir = TempDir::new();
        let path = dir.0.join("old.rnpf");
        let note = three_page_note();
        let assets: [(&str, &[u8]); 3] = [("a", b"png-a"), ("b", b"png-b"), ("pdf", b"%PDF")];
        std::fs::write(&path, v10_archive(&note, &assets)).unwrap();

        Rnpf::update_meta_with_assets(&path, |m| set_cover(m, Some("blue"), Some("c1")), &added("c1", b"one"))
            .unwrap();

        let archive = Rnpf::new(&path).unwrap();
        assert_eq!(archive.version, 11, "the rewrite upgrades it");
        assert_eq!(to_json(&archive.get_data().unwrap()), to_json(&note.content));
        assert_eq!(asset_ids(&archive), ["a", "b", "c1", "pdf"]);
        assert_eq!(archive.get_meta().unwrap().cover_asset(), Some("c1"));
    }

    /// What a restore does: an older file takes today's meta, whose cover
    /// picture it does not hold, with the picture's bytes supplied.
    #[test]
    fn an_older_version_takes_todays_cover_with_its_bytes() {
        let dir = TempDir::new();
        let today = dir.0.join("today.rnpf");
        let older = dir.0.join("older.rnpf");
        let files = BTreeMap::from([dir.file("cover", b"jpeg", "image/jpeg"), dir.file("a", b"png-a", "image/png")]);
        let sources = AssetSources { files: &files, archive: None };
        let current = with_cover(note_with_images(&["a"]), Some("green"), Some("cover"));
        Rnpf::create_from_data(&today, &current, None, sources).unwrap();
        let old_note = note_with_images(&["a"]);
        Rnpf::create_from_data(&older, &old_note, None, sources).unwrap();

        let archive = Rnpf::new(&today).unwrap();
        let meta = archive.get_meta().unwrap();
        let picture = archive.cover_bytes(&meta).unwrap();
        assert_eq!((picture.mime.as_str(), picture.bytes.as_slice()), ("image/jpeg", &b"jpeg"[..]));
        drop(archive);

        // Without the bytes the older file cannot take the cover.
        let before = std::fs::read(&older).unwrap();
        let err = Rnpf::update_meta(&older, |m| *m = meta.clone()).unwrap_err();
        assert!(matches!(&err, RnpfError::MissingAsset(id) if id == "cover"), "{err}");
        assert_eq!(std::fs::read(&older).unwrap(), before);

        let added = BTreeMap::from([("cover".to_string(), picture)]);
        Rnpf::update_meta_with_assets(&older, |m| *m = meta.clone(), &added).unwrap();
        let restored = Rnpf::new(&older).unwrap();
        assert_eq!(restored.get_meta().unwrap().cover, current.meta.cover);
        assert_eq!(restored.asset("cover").unwrap().as_deref(), Some(&b"jpeg"[..]));
        assert_eq!(to_json(&restored.get_data().unwrap()), to_json(&old_note.content), "the older pages");
    }

    /// Entries of an archive held in memory, stored, by name.
    fn raw_entries_of_bytes(bytes: &[u8]) -> Vec<(String, Vec<u8>)> {
        let mut zip = ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        let mut out = Vec::new();
        for i in 0..zip.len() {
            let mut entry = zip.by_index(i).unwrap();
            let name = entry.name().unwrap().into_owned();
            let mut data = Vec::new();
            entry.read_to_end(&mut data).unwrap();
            out.push((name, data));
        }
        out
    }

    #[cfg(windows)]
    #[test]
    fn update_meta_that_cannot_replace_the_note_keeps_it_and_removes_the_temp_file() {
        use std::os::windows::fs::OpenOptionsExt;

        let dir = TempDir::new();
        let path = dir.0.join("note.rnpf");
        let files = three_page_files(&dir);
        let sources = AssetSources { files: &files, archive: None };
        Rnpf::create_from_data(&path, &three_page_note(), None, sources).unwrap();
        let before = std::fs::read(&path).unwrap();

        // Readable by others, but not replaceable (FILE_SHARE_READ only).
        let held = File::options().read(true).share_mode(1).open(&path).unwrap();
        let result = Rnpf::update_meta(&path, |m| m.title = "Refused".into());
        drop(held);

        assert!(result.is_err());
        assert_eq!(std::fs::read(&path).unwrap(), before, "the note is as it was");
        let leftovers = std::fs::read_dir(&dir.0)
            .unwrap()
            .filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().contains(".tmp-"))
            .count();
        assert_eq!(leftovers, 0, "no temp file left behind");
    }
}

