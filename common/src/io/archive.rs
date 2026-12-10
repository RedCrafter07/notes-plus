use std::{
    cell::RefCell,
    collections::BTreeMap,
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
    io::migrate::{CURRENT_VERSION, migrate_content, migrate_state, parse_version},
    io::search::NoteText,
    structs::data::{Content, FromToBin, Meta, NoteData, State},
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
}

/// Archive layout (version 4):
///
/// ```text
/// version          "4", stored uncompressed
/// meta             Meta as JSON
/// data             Content as JSON
/// state            State as JSON
/// assets/index     { asset id: mime type } as JSON
/// assets/<id>      raw bytes of each attachment
/// preview          optional PNG of the first page, for file browsers
/// ```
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
const PREVIEW: &str = "preview";
/// What search reads of a note (`io::search::NoteText`), so it never has to
/// load the strokes. Absent in files saved before search existed.
const TEXT: &str = "text";

/// Decompression caps so a crafted archive cannot OOM-crash the app.
const MAX_VERSION_BYTES: u64 = 64;
const MAX_SMALL_ENTRY_BYTES: u64 = 16 * 1024 * 1024; // meta, state, text, preview, asset index
const MAX_DATA_ENTRY_BYTES: u64 = 256 * 1024 * 1024; // note data, individual attachments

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

    /// Writes a note atomically (temp file + rename). `preview` is the
    /// first page as a `data:image/png;base64,...` URL, if available.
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
        let tmp_path = tmp_path_for(path);
        let result = (|| -> Result<(), RnpfError> {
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

            Self::write_archive(
                file,
                note_data,
                preview,
                |id, zip, options| match assets.files.get(id) {
                    Some(f) => {
                        zip.start_file(format!("assets/{id}"), options)?;
                        std::io::copy(&mut File::open(&f.path)?, zip)?;
                        Ok(Some(f.mime.clone()))
                    }
                    None => Ok(None),
                },
                source.as_ref(),
            )?;
            Ok(())
        })();

        if let Err(e) = result.and_then(|()| atomic_replace(&tmp_path, path).map_err(RnpfError::from)) {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(e);
        }

        Ok(())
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
        )
    }

    /// Like `write_to_writer`, falling back to `source` for attachments not
    /// present in `assets` (copied raw without recompressing).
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
        )
    }

    fn write_archive<W, R, F>(
        writer: W,
        note_data: &NoteData,
        preview: Option<&str>,
        write_loose: F,
        source: Option<&Rnpf<R>>,
    ) -> Result<W, RnpfError>
    where
        W: Write + Seek,
        R: Read + Seek,
        F: FnMut(&str, &mut ZipWriter<W>, SimpleFileOptions) -> Result<Option<String>, RnpfError>,
    {
        let mut zip = ZipWriter::new(writer);

        Self::write_vec(&mut zip, "meta", &note_data.meta)?;
        Self::write_vec(&mut zip, "data", &note_data.content)?;
        Self::write_vec(&mut zip, "state", &note_data.state)?;
        Self::write_vec(&mut zip, TEXT, &NoteText::from_content(&note_data.content))?;
        Self::write_assets(&mut zip, note_data, write_loose, source)?;
        if let Some(url) = preview {
            let (_, bytes) = decode_data_url(url)?;
            let options =
                SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
            zip.start_file(PREVIEW, options)?;
            zip.write_all(&bytes)?;
        }
        Self::write_version(&mut zip)?;

        Ok(zip.finish()?)
    }

    /// Rewrites a note with changed metadata (title, folder), keeping its
    /// content, assets and preview. Uses the same atomic temp-file write as a
    /// save. `edited_at` is left alone: renaming or moving a note doesn't make
    /// it "recently edited".
    pub fn update_meta(path: &Path, change: impl FnOnce(&mut Meta)) -> Result<(), RnpfError> {
        let (mut data, preview) = {
            // Scoped so the file is closed before it is replaced (Windows
            // refuses to replace a file that is still open).
            let archive = Self::new(path)?;
            (archive.build_data()?, archive.get_preview())
        };

        change(&mut data.meta);
        data.meta.normalize_folder();
        Self::create_from_data(path, &data, preview.as_deref(), AssetSources::archive(path))
    }

    fn write_vec<T: serde::Serialize + ?Sized, W: Write + Seek>(
        zip: &mut ZipWriter<W>,
        file_name: &str,
        data: &T,
    ) -> Result<(), RnpfError> {
        #[cfg(not(target_arch = "wasm32"))]
        let method = CompressionMethod::Zstd;
        #[cfg(target_arch = "wasm32")]
        let method = CompressionMethod::Deflated;
        let options = SimpleFileOptions::default().compression_method(method);

        zip.start_file(file_name, options)?;
        zip.write_all(&serde_json::to_vec(data)?)?;

        Ok(())
    }

    fn write_assets<W, R, F>(
        zip: &mut ZipWriter<W>,
        note_data: &NoteData,
        mut write_loose: F,
        source: Option<&Rnpf<R>>,
    ) -> Result<(), RnpfError>
    where
        W: Write + Seek,
        R: Read + Seek,
        F: FnMut(&str, &mut ZipWriter<W>, SimpleFileOptions) -> Result<Option<String>, RnpfError>,
    {
        let mut index = BTreeMap::new();
        let src_index = match source {
            Some(s) => Some(s.asset_index()?),
            None => None,
        };
        // Images are already compressed; zstd would only cost time.
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

        for id in note_data.used_assets() {
            if !is_valid_asset_id(&id) {
                return Err(RnpfError::InvalidAsset);
            }

            if let Some(mime) = write_loose(&id, zip, options)? {
                index.insert(id, mime);
                continue;
            }

            let (Some(src), Some(src_index)) = (source, src_index.as_ref()) else {
                return Err(RnpfError::MissingAsset(id));
            };
            let Some(mime) = src_index.get(&id).cloned() else {
                return Err(RnpfError::MissingAsset(id));
            };
            let name = format!("assets/{id}");
            let mut src_zip = src.zip.borrow_mut();
            match src_zip.by_name_raw(name.as_bytes()) {
                Ok(entry) => zip.raw_copy_file(entry)?,
                // Listed but absent: the source was already missing it, and
                // reading skips it too. Nothing left to lose.
                Err(ZipError::FileNotFound) => continue,
                Err(e) => return Err(e.into()),
            }
            index.insert(id, mime);
        }

        Self::write_vec(zip, ASSET_INDEX, &index)
    }

    fn write_version<W: Write + Seek>(zip: &mut ZipWriter<W>) -> Result<(), RnpfError> {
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

    /// The note's data, without attachments (see `asset_index` and `asset`).
    pub fn build_data(&self) -> Result<NoteData, RnpfError> {
        let mut data = NoteData {
            content: self.get_data()?,
            meta: self.get_meta()?,
            state: self.get_state()?,
        };
        migrate_state(&mut data.state, &data.content, self.version);
        data.normalize();

        Ok(data)
    }

    pub fn get_data(&self) -> Result<Content, RnpfError> {
        let raw: serde_json::Value = self.read_data("data", MAX_DATA_ENTRY_BYTES)?;
        let migrated = migrate_content(raw, self.version)?;

        Ok(serde_json::from_value(migrated)?)
    }

    /// The stored first-page preview as a PNG data URL, if the file has one.
    pub fn get_preview(&self) -> Option<String> {
        let bytes = self.read_entry(PREVIEW, MAX_SMALL_ENTRY_BYTES).ok()?;
        Some(format!("data:image/png;base64,{}", BASE64.encode(&bytes)))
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
    /// before it existed, the same built from its data.
    pub fn get_text(&self) -> Result<NoteText, RnpfError> {
        match self.read_optional_data(TEXT, MAX_SMALL_ENTRY_BYTES)? {
            Some(text) => Ok(text),
            None => Ok(NoteText::from_content(&self.get_data()?)),
        }
    }

    pub fn get_meta(&self) -> Result<Meta, RnpfError> {
        self.read_data("meta", MAX_SMALL_ENTRY_BYTES)
    }

    pub fn get_state(&self) -> Result<State, RnpfError> {
        self.read_data("state", MAX_SMALL_ENTRY_BYTES)
    }

    fn read_data<T: FromToBin>(&self, name: &str, limit: u64) -> Result<T, RnpfError> {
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
    fn read_optional_data<T: FromToBin>(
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

    fn read_entry(&self, name: &str, limit: u64) -> Result<Vec<u8>, RnpfError> {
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
) -> Result<Option<String>, RnpfError> {
    let Some(asset) = assets.get(id) else {
        return Ok(None);
    };
    zip.start_file(format!("assets/{id}"), options)?;
    zip.write_all(&asset.bytes)?;
    Ok(Some(asset.mime.clone()))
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

fn tmp_path_for(path: &Path) -> std::path::PathBuf {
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
    use crate::structs::data::{Block, ImageBlock};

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
        }));
        Rnpf::create_from_data(&path, &note, None, AssetSources::NONE).unwrap();
        let text = Rnpf::new(&path).unwrap().get_text().unwrap();
        assert_eq!(text.pages[0].text, "Typed words\nPDF words");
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
}

