use std::{collections::BTreeMap, io::Cursor};

use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use common::{
    io::{
        archive::{AssetBytes, Rnpf, RnpfError, is_cover_mime, is_valid_asset_id},
        index::{File, FileProblem, IndexError, normalize_folder as common_normalize_folder},
        legacy,
        links::{Backlink, backlinks as common_backlinks},
        organize_index::EntryType,
        search::{NoteText, SearchHit, Searchable, search as common_search},
    },
    structs::{
        data::{
            Meta, NoteCover, NoteData, is_valid_cover_color, is_valid_cover_icon,
            normalize_cover_text, normalize_tags as common_normalize_tags,
        },
        defaults::Defaults,
    },
};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct ParsedNote {
    data: NoteData,
    preview: Option<String>,
    assets: BTreeMap<String, String>,
}

#[derive(Serialize)]
struct InspectedNote {
    meta: Meta,
    preview: Option<String>,
    /// The cover picture as a data URL (`Rnpf::cover_image`); the colour is in `meta`.
    cover_image: Option<String>,
    text: NoteText,
}

/// What a listing needs. Unlike `InspectedNote` it never reads the `text`
/// entry, so a damaged one does not hide the note.
#[derive(Serialize)]
struct InspectedMeta {
    meta: Meta,
    preview: Option<String>,
    /// As in `InspectedNote`.
    cover_image: Option<String>,
}

#[derive(Deserialize)]
struct AssetInput {
    mime: String,
    base64: String,
}

#[derive(Deserialize)]
struct MetaPatch {
    title: Option<String>,
    /// Omitted = leave unchanged; `null` = clear folder; `"a/b"` = set folder.
    #[serde(default, deserialize_with = "deserialize_present_option")]
    folder: Option<Option<String>>,
    tags: Option<Vec<String>>,
    /// Omitted = leave unchanged; `null` = no cover; an object = this cover.
    #[serde(default, deserialize_with = "deserialize_present_option")]
    cover: Option<Option<NoteCover>>,
    /// The new cover picture, stored under the id `cover.image` names (the
    /// caller picks a fresh one). Only with a cover that has an image.
    cover_image: Option<AssetInput>,
}

fn deserialize_present_option<'de, T, D>(deserializer: D) -> Result<Option<T>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

#[derive(Deserialize)]
struct SearchEntry {
    path: String,
    meta: Meta,
    text: NoteText,
}

fn to_js_err(err: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&err.to_string())
}

fn parse_rnpf_inner(bytes: &[u8]) -> Result<ParsedNote, RnpfError> {
    match Rnpf::from_reader(Cursor::new(bytes)) {
        Ok(archive) => Ok(ParsedNote {
            data: archive.build_data()?,
            preview: archive.get_preview(),
            assets: archive.asset_index()?,
        }),
        Err(err) => {
            if let Some(data) = legacy::read_from_reader(Cursor::new(bytes), None)? {
                Ok(ParsedNote {
                    data,
                    preview: None,
                    assets: BTreeMap::new(),
                })
            } else {
                Err(err)
            }
        }
    }
}

fn inspect_rnpf_inner(bytes: &[u8]) -> Result<InspectedNote, RnpfError> {
    match Rnpf::from_reader(Cursor::new(bytes)) {
        Ok(archive) => {
            let meta = archive.get_meta()?;
            Ok(InspectedNote {
                cover_image: archive.cover_image(&meta),
                meta,
                preview: archive.get_preview(),
                text: archive.get_text()?,
            })
        }
        Err(err) => {
            if let Some(data) = legacy::read_from_reader(Cursor::new(bytes), None)? {
                let text = NoteText::from_content(&data.content);
                Ok(InspectedNote {
                    meta: data.meta,
                    preview: None,
                    cover_image: None,
                    text,
                })
            } else {
                Err(err)
            }
        }
    }
}

fn inspect_rnpf_meta_inner(bytes: &[u8]) -> Result<InspectedMeta, RnpfError> {
    match Rnpf::from_reader(Cursor::new(bytes)) {
        Ok(archive) => {
            let meta = archive.get_meta()?;
            Ok(InspectedMeta {
                cover_image: archive.cover_image(&meta),
                meta,
                preview: archive.get_preview(),
            })
        }
        Err(err) => {
            if let Some(data) = legacy::read_from_reader(Cursor::new(bytes), None)? {
                Ok(InspectedMeta {
                    meta: data.meta,
                    preview: None,
                    cover_image: None,
                })
            } else {
                Err(err)
            }
        }
    }
}

fn write_rnpf_inner(
    note_json: &str,
    preview: Option<&str>,
    assets_json: &str,
    source_bytes: Option<&[u8]>,
) -> Result<Vec<u8>, RnpfError> {
    let note: NoteData = serde_json::from_str(note_json)?;
    let raw_assets: BTreeMap<String, AssetInput> = serde_json::from_str(assets_json)?;
    let mut assets = BTreeMap::new();
    for (id, input) in raw_assets {
        let bytes = BASE64
            .decode(&input.base64)
            .map_err(|_| RnpfError::InvalidAsset)?;
        assets.insert(
            id,
            AssetBytes {
                mime: input.mime,
                bytes,
            },
        );
    }

    let cursor = match source_bytes {
        Some(src) => match Rnpf::from_reader(Cursor::new(src)) {
            Ok(source) => Rnpf::write_to_writer_with_source(
                Cursor::new(Vec::new()),
                &note,
                preview,
                &assets,
                &source,
            )?,
            Err(err) => {
                // Legacy alpha.3 notes have no attachments; rewrite as current format.
                if legacy::has_legacy_header(Cursor::new(src)) {
                    Rnpf::write_to_writer(Cursor::new(Vec::new()), &note, preview, &assets)?
                } else {
                    return Err(err);
                }
            }
        },
        None => Rnpf::write_to_writer(Cursor::new(Vec::new()), &note, preview, &assets)?,
    };
    Ok(cursor.into_inner())
}

fn update_rnpf_meta_inner(bytes: &[u8], patch_json: &str) -> Result<Vec<u8>, RnpfError> {
    let patch: MetaPatch = serde_json::from_str(patch_json)?;
    let (mut data, preview, source) = match Rnpf::from_reader(Cursor::new(bytes)) {
        Ok(src) => {
            let d = src.build_data()?;
            let p = src.get_preview();
            (d, p, Some(src))
        }
        Err(err) => {
            if let Some(d) = legacy::read_from_reader(Cursor::new(bytes), None)? {
                (d, None, None)
            } else {
                return Err(err);
            }
        }
    };

    if let Some(title) = patch.title {
        data.meta.title = title;
    }
    if let Some(folder) = patch.folder {
        data.meta.folder = folder;
        data.meta.normalize_folder();
    }
    if let Some(tags) = patch.tags {
        data.meta.tags = common_normalize_tags(tags);
    }
    let mut assets = BTreeMap::new();
    if let Some(cover) = patch.cover {
        // The text is cleaned as it is on read and on write.
        data.meta.cover = cover
            .map(|c| NoteCover {
                title: c.title.as_deref().and_then(normalize_cover_text),
                subtitle: c.subtitle.as_deref().and_then(normalize_cover_text),
                ..c
            })
            .filter(|c| !c.is_empty());
    }
    let cover = data.meta.cover.as_ref();
    if cover
        .and_then(|c| c.color.as_deref())
        .is_some_and(|c| !is_valid_cover_color(c))
    {
        return Err(bad_patch("the cover colour is not a palette key"));
    }
    if cover
        .and_then(|c| c.icon.as_deref())
        .is_some_and(|i| !is_valid_cover_icon(i))
    {
        return Err(bad_patch("the cover icon is not an icon name"));
    }
    if let Some(input) = patch.cover_image {
        // A picture nothing would use, or under an id the patch does not name,
        // would be dropped by the write: refuse it instead.
        let Some(id) = data.meta.cover_asset().filter(|id| is_valid_asset_id(id)) else {
            return Err(bad_patch("a cover picture needs a cover image id"));
        };
        if !is_cover_mime(&input.mime) {
            return Err(bad_patch("the cover picture is not a JPEG, PNG, WebP or GIF image"));
        }
        let bytes = BASE64
            .decode(&input.base64)
            .map_err(|_| RnpfError::InvalidAsset)?;
        assets.insert(id.to_string(), AssetBytes { mime: input.mime, bytes });
    }

    // The write takes the cover picture from `assets` or the source and
    // refuses one in neither (`MissingAsset`) or over `MAX_COVER_BYTES`.
    let cursor = match source.as_ref() {
        Some(src) => Rnpf::write_to_writer_with_source(
            Cursor::new(Vec::new()),
            &data,
            preview.as_deref(),
            &assets,
            src,
        )?,
        None => Rnpf::write_to_writer(
            Cursor::new(Vec::new()),
            &data,
            preview.as_deref(),
            &assets,
        )?,
    };
    Ok(cursor.into_inner())
}

/// A meta patch the note would not keep.
fn bad_patch(reason: &str) -> RnpfError {
    <serde_json::Error as serde::de::Error>::custom(reason).into()
}

#[derive(Serialize)]
struct AssetOutput {
    mime: String,
    base64: String,
}

/// Raw attachment bytes `read_rnpf_all_assets` returns in one call. They go
/// out as base64 inside JSON, in 32-bit WASM memory, which grows them again.
const MAX_ALL_ASSETS_BYTES: u64 = 256 * 1024 * 1024;

fn read_rnpf_all_assets_inner(bytes: &[u8]) -> Result<BTreeMap<String, AssetOutput>, RnpfError> {
    let archive = match Rnpf::from_reader(Cursor::new(bytes)) {
        Ok(a) => a,
        Err(err) => {
            if legacy::has_legacy_header(Cursor::new(bytes)) {
                return Ok(BTreeMap::new());
            }
            return Err(err);
        }
    };
    read_assets_capped(&archive, MAX_ALL_ASSETS_BYTES)
}

/// Every attachment of `archive`, failing once their raw bytes pass `max_bytes`.
fn read_assets_capped<R: std::io::Read + std::io::Seek>(
    archive: &Rnpf<R>,
    max_bytes: u64,
) -> Result<BTreeMap<String, AssetOutput>, RnpfError> {
    let index = archive.asset_index()?;
    let mut out = BTreeMap::new();
    let mut total = 0u64;
    for (id, mime) in index {
        if let Some(raw) = archive.asset(&id)? {
            // Checked per asset, so the bytes held stay near the cap.
            total += raw.len() as u64;
            if total > max_bytes {
                return Err(RnpfError::AssetsTooLarge);
            }
            out.insert(
                id,
                AssetOutput {
                    mime,
                    base64: BASE64.encode(raw),
                },
            );
        }
    }
    Ok(out)
}

fn read_rnpf_asset_inner(bytes: &[u8], id: &str) -> Result<Option<Vec<u8>>, RnpfError> {
    if !is_valid_asset_id(id) {
        return Err(RnpfError::InvalidAsset);
    }
    match Rnpf::from_reader(Cursor::new(bytes)) {
        Ok(archive) => archive.asset(id),
        Err(err) => {
            // Legacy alpha.3 notes have no attachments.
            if legacy::has_legacy_header(Cursor::new(bytes)) {
                Ok(None)
            } else {
                Err(err)
            }
        }
    }
}

#[wasm_bindgen]
pub fn new_note_json() -> Result<String, JsValue> {
    serde_json::to_string(&NoteData::default()).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn defaults_json() -> Result<String, JsValue> {
    serde_json::to_string(&Defaults::new()).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn parse_rnpf(bytes: &[u8]) -> Result<String, JsValue> {
    let parsed = parse_rnpf_inner(bytes).map_err(to_js_err)?;
    serde_json::to_string(&parsed).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn inspect_rnpf(bytes: &[u8]) -> Result<String, JsValue> {
    let inspected = inspect_rnpf_inner(bytes).map_err(to_js_err)?;
    serde_json::to_string(&inspected).map_err(to_js_err)
}

/// `{ meta, preview, cover_image }` only: the listings' read, which leaves the
/// `text` entry alone.
#[wasm_bindgen]
pub fn inspect_rnpf_meta(bytes: &[u8]) -> Result<String, JsValue> {
    let inspected = inspect_rnpf_meta_inner(bytes).map_err(to_js_err)?;
    serde_json::to_string(&inspected).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn classify_rnpf_error(path: &str, bytes: &[u8]) -> Result<Option<String>, JsValue> {
    match inspect_rnpf_meta_inner(bytes) {
        Ok(_) => Ok(None),
        Err(err) => {
            let problem = FileProblem::new(path, &IndexError::ArchiveError(err));
            serde_json::to_string(&problem).map(Some).map_err(to_js_err)
        }
    }
}

#[wasm_bindgen]
pub fn read_rnpf_asset(bytes: &[u8], id: &str) -> Result<Option<Vec<u8>>, JsValue> {
    read_rnpf_asset_inner(bytes, id).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn read_rnpf_all_assets(bytes: &[u8]) -> Result<String, JsValue> {
    let map = read_rnpf_all_assets_inner(bytes).map_err(to_js_err)?;
    serde_json::to_string(&map).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn write_rnpf(
    note_json: &str,
    preview: Option<String>,
    assets_json: &str,
    source_bytes: Option<Vec<u8>>,
) -> Result<Vec<u8>, JsValue> {
    write_rnpf_inner(
        note_json,
        preview.as_deref(),
        assets_json,
        source_bytes.as_deref(),
    )
    .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn update_rnpf_meta(bytes: &[u8], patch_json: &str) -> Result<Vec<u8>, JsValue> {
    update_rnpf_meta_inner(bytes, patch_json).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn organize_index_json(files_json: &str) -> Result<String, JsValue> {
    let files: Vec<File> = serde_json::from_str(files_json).map_err(to_js_err)?;
    let root = EntryType::from_index(files);
    serde_json::to_string(&root).map_err(to_js_err)
}

fn searchables(entries: &[SearchEntry]) -> Vec<Searchable<'_>> {
    entries
        .iter()
        .map(|e| Searchable {
            path: &e.path,
            meta: &e.meta,
            text: &e.text,
        })
        .collect()
}

#[wasm_bindgen]
pub fn search_notes_json(entries_json: &str, query: &str, limit: usize) -> Result<String, JsValue> {
    let entries: Vec<SearchEntry> = serde_json::from_str(entries_json).map_err(to_js_err)?;
    let hits: Vec<SearchHit> = common_search(&searchables(&entries), query, limit);
    serde_json::to_string(&hits).map_err(to_js_err)
}

/// The backlinks of `note_id` among `entries_json` (what `search_notes_json`
/// takes), as the desktop's `note_backlinks` gives them: most recently edited
/// note first, as the desktop's `most_recent_first` orders them.
#[wasm_bindgen]
pub fn backlinks_json(entries_json: &str, note_id: &str, limit: usize) -> Result<String, JsValue> {
    let mut entries: Vec<SearchEntry> = serde_json::from_str(entries_json).map_err(to_js_err)?;
    entries.sort_by_key(|e| std::cmp::Reverse(e.meta.edited_at));
    let rows: Vec<Backlink> = common_backlinks(&searchables(&entries), note_id, limit);
    serde_json::to_string(&rows).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn normalize_folder(folder: &str) -> String {
    common_normalize_folder(folder.to_string())
}

#[wasm_bindgen]
pub fn normalize_tags_json(tags_json: &str) -> Result<String, JsValue> {
    let tags: Vec<String> = serde_json::from_str(tags_json).map_err(to_js_err)?;
    serde_json::to_string(&common_normalize_tags(tags)).map_err(to_js_err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use common::structs::data::{Block, ImageBlock};

    #[test]
    fn round_trips_note_and_meta_updates() {
        let mut note = NoteData::default();
        note.meta.title = "Physics 101".into();
        note.content.pages[0]
            .layers
            .last_mut()
            .unwrap()
            .blocks
            .push(Block::Image(ImageBlock {
                id: "img1".into(),
                x: 0.0,
                y: 0.0,
                width: 10.0,
                height: 10.0,
                asset: "a1".into(),
                crop: None,
                rotation: None,
                flip_x: None,
                flip_y: None,
                link: None,
            }));

        let note_json = serde_json::to_string(&note).unwrap();
        let assets_json = serde_json::json!({
            "a1": { "mime": "image/png", "base64": BASE64.encode(b"png-bytes") }
        })
        .to_string();

        let bytes = write_rnpf_inner(
            &note_json,
            Some("data:image/png;base64,aGk="),
            &assets_json,
            None,
        )
        .unwrap();

        let parsed = parse_rnpf_inner(&bytes).unwrap();
        assert_eq!(parsed.data.meta.title, "Physics 101");
        assert_eq!(parsed.assets.get("a1").map(String::as_str), Some("image/png"));
        assert_eq!(
            parsed.preview.as_deref(),
            Some("data:image/png;base64,aGk=")
        );

        let updated = update_rnpf_meta_inner(
            &bytes,
            r##"{"title":"Physics 102","folder":"/Uni//Physics/","tags":["#exam","Exam"]}"##,
        )
        .unwrap();
        let inspected = inspect_rnpf_inner(&updated).unwrap();
        assert_eq!(inspected.meta.title, "Physics 102");
        assert_eq!(inspected.meta.folder.as_deref(), Some("Uni/Physics"));
        assert_eq!(inspected.meta.tags, vec!["exam"]);
        assert!(inspected.preview.is_some());

        let archive = Rnpf::from_reader(Cursor::new(&updated)).unwrap();
        assert_eq!(archive.asset("a1").unwrap().as_deref(), Some(&b"png-bytes"[..]));

        // Explicit `null` clears folder; omitted `folder` leaves it unchanged.
        let kept_folder = update_rnpf_meta_inner(&updated, r#"{"title":"Physics 103"}"#).unwrap();
        assert_eq!(
            inspect_rnpf_inner(&kept_folder).unwrap().meta.folder.as_deref(),
            Some("Uni/Physics")
        );
        let cleared_folder = update_rnpf_meta_inner(&kept_folder, r#"{"folder":null}"#).unwrap();
        assert_eq!(inspect_rnpf_inner(&cleared_folder).unwrap().meta.folder, None);
    }

    #[test]
    fn rejects_invalid_base64_and_corrupt_archive() {
        let note_json = serde_json::to_string(&NoteData::default()).unwrap();
        let err = write_rnpf_inner(
            &note_json,
            None,
            r#"{"a1":{"mime":"image/png","base64":"!!!not-base64!!!"}}"#,
            None,
        )
        .unwrap_err();
        assert!(matches!(err, RnpfError::InvalidAsset));

        assert!(parse_rnpf_inner(b"corrupt").is_err());

        // Single-pass asset extraction returns all stored assets.
        let mut note = NoteData::default();
        note.content.pages[0]
            .layers
            .last_mut()
            .unwrap()
            .blocks
            .push(Block::Image(ImageBlock {
                id: "img".into(),
                x: 0.0,
                y: 0.0,
                width: 10.0,
                height: 10.0,
                asset: "x1".into(),
                crop: None,
                rotation: None,
                flip_x: None,
                flip_y: None,
                link: None,
            }));
        let err = write_rnpf_inner(&serde_json::to_string(&note).unwrap(), None, "{}", None)
            .unwrap_err();
        assert!(matches!(err, RnpfError::MissingAsset(id) if id == "x1"));

        let saved = write_rnpf_inner(
            &serde_json::to_string(&note).unwrap(),
            None,
            &serde_json::json!({ "x1": { "mime": "image/png", "base64": BASE64.encode(b"ok") } })
                .to_string(),
            None,
        )
        .unwrap();
        let all = read_rnpf_all_assets_inner(&saved).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all["x1"].mime, "image/png");
        assert_eq!(BASE64.decode(&all["x1"].base64).unwrap(), b"ok");
    }

    /// A note with an image block for each of `ids`, and the assets JSON that
    /// stores `bytes` for each of them.
    fn note_with_assets(ids: &[&str], bytes: &[u8]) -> Vec<u8> {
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
        let assets: serde_json::Map<String, serde_json::Value> = ids
            .iter()
            .map(|id| {
                let input =
                    serde_json::json!({ "mime": "image/png", "base64": BASE64.encode(bytes) });
                ((*id).to_string(), input)
            })
            .collect();
        write_rnpf_inner(
            &serde_json::to_string(&note).unwrap(),
            None,
            &serde_json::Value::Object(assets).to_string(),
            None,
        )
        .unwrap()
    }

    #[test]
    fn caps_the_raw_bytes_of_all_assets_at_once() {
        // Two assets of 8 bytes: 16 in all.
        let bytes = note_with_assets(&["a1", "a2"], b"12345678");
        let archive = Rnpf::from_reader(Cursor::new(&bytes)).unwrap();

        assert!(matches!(
            read_assets_capped(&archive, 15),
            Err(RnpfError::AssetsTooLarge)
        ));
        assert_eq!(read_assets_capped(&archive, 16).unwrap().len(), 2);
    }

    #[test]
    fn reads_one_asset_by_a_valid_id_only() {
        let bytes = note_with_assets(&["a1"], b"ok");

        assert_eq!(read_rnpf_asset_inner(&bytes, "a1").unwrap(), Some(b"ok".to_vec()));
        assert_eq!(read_rnpf_asset_inner(&bytes, "nope").unwrap(), None);
        assert!(matches!(
            read_rnpf_asset_inner(&bytes, "../a1"),
            Err(RnpfError::InvalidAsset)
        ));
        assert!(read_rnpf_asset_inner(b"corrupt", "a1").is_err());
    }

    /// Flips the stored bytes of the archive's `name` entry, found by its local
    /// file header, so its CRC and contents no longer match.
    fn damage_entry(bytes: &mut [u8], name: &str) {
        let mut at = 0;
        while at + 30 <= bytes.len() {
            if &bytes[at..at + 4] == b"PK\x03\x04" {
                let size = u32::from_le_bytes(bytes[at + 18..at + 22].try_into().unwrap()) as usize;
                let name_len = u16::from_le_bytes([bytes[at + 26], bytes[at + 27]]) as usize;
                let extra_len = u16::from_le_bytes([bytes[at + 28], bytes[at + 29]]) as usize;
                let data = at + 30 + name_len + extra_len;
                if bytes.get(at + 30..at + 30 + name_len) == Some(name.as_bytes()) {
                    for b in &mut bytes[data..data + size] {
                        *b ^= 0xFF;
                    }
                    return;
                }
            }
            at += 1;
        }
        panic!("no entry named {name}");
    }

    #[test]
    fn listings_read_the_meta_past_a_damaged_text_entry() {
        let mut note = NoteData::default();
        note.meta.title = "Lecture".into();
        let note_json = serde_json::to_string(&note).unwrap();
        let mut bytes =
            write_rnpf_inner(&note_json, Some("data:image/png;base64,aGk="), "{}", None).unwrap();
        damage_entry(&mut bytes, "text");

        // The damage reaches the full read, which the listings must not need.
        assert!(inspect_rnpf_inner(&bytes).is_err());
        let listed = inspect_rnpf_meta_inner(&bytes).unwrap();
        assert_eq!(listed.meta.title, "Lecture");
        assert!(listed.preview.is_some());
    }

    #[test]
    fn a_meta_patch_sets_replaces_and_clears_the_cover() {
        let note = NoteData::default();
        let bytes =
            write_rnpf_inner(&serde_json::to_string(&note).unwrap(), Some("data:image/png;base64,aGk="), "{}", None)
                .unwrap();
        let assets_of = |bytes: &[u8]| -> Vec<String> {
            Rnpf::from_reader(Cursor::new(bytes)).unwrap().asset_index().unwrap().into_keys().collect()
        };

        let patch = r#"{"cover":{"color":"mauve","image":"c1"},"cover_image":{"mime":"image/jpeg","base64":"b25l"}}"#;
        let set = update_rnpf_meta_inner(&bytes, patch).unwrap();
        let listed = inspect_rnpf_meta_inner(&set).unwrap();
        assert_eq!(listed.meta.cover.as_ref().and_then(|c| c.color.as_deref()), Some("mauve"));
        assert_eq!(listed.cover_image.as_deref(), Some("data:image/jpeg;base64,b25l"));
        assert!(listed.preview.is_some(), "the preview is kept");
        assert_eq!(assets_of(&set), ["c1"]);

        // A rename keeps the cover and its picture.
        let renamed = update_rnpf_meta_inner(&set, r#"{"title":"Renamed"}"#).unwrap();
        assert_eq!(assets_of(&renamed), ["c1"]);

        let replaced = update_rnpf_meta_inner(
            &renamed,
            r#"{"cover":{"image":"c2"},"cover_image":{"mime":"image/png","base64":"dHdv"}}"#,
        )
        .unwrap();
        assert_eq!(assets_of(&replaced), ["c2"], "the old picture is dropped");

        let cleared = update_rnpf_meta_inner(&replaced, r#"{"cover":null}"#).unwrap();
        assert_eq!(inspect_rnpf_meta_inner(&cleared).unwrap().meta.cover, None);
        assert!(assets_of(&cleared).is_empty());

        // Refused: a picture with no id to go under, an id the note lacks, a
        // colour that is not a key, an SVG.
        for bad in [
            r#"{"cover_image":{"mime":"image/jpeg","base64":"b25l"}}"#,
            r#"{"cover":{"image":"absent"}}"#,
            r##"{"cover":{"color":"#fff"}}"##,
            r#"{"cover":{"image":"c3"},"cover_image":{"mime":"image/svg+xml","base64":"b25l"}}"#,
        ] {
            assert!(update_rnpf_meta_inner(&bytes, bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn listings_read_the_cover() {
        use common::structs::data::NoteCover;

        let mut note = NoteData::default();
        note.meta.cover =
            Some(NoteCover { color: Some("mauve".into()), image: Some("cover".into()), ..Default::default() });
        let assets = serde_json::json!({ "cover": { "mime": "image/jpeg", "base64": "anBlZw==" } });
        let bytes =
            write_rnpf_inner(&serde_json::to_string(&note).unwrap(), None, &assets.to_string(), None)
                .unwrap();

        let listed = inspect_rnpf_meta_inner(&bytes).unwrap();
        assert_eq!(listed.meta.cover, note.meta.cover);
        assert_eq!(listed.cover_image.as_deref(), Some("data:image/jpeg;base64,anBlZw=="));
        let inspected = inspect_rnpf_inner(&bytes).unwrap();
        assert_eq!(inspected.cover_image, listed.cover_image);
        let json: serde_json::Value =
            serde_json::from_str(&inspect_rnpf_meta(&bytes).unwrap_or_else(|_| panic!())).unwrap();
        assert_eq!(json["meta"]["cover"]["color"], "mauve");
        assert_eq!(json["cover_image"], "data:image/jpeg;base64,anBlZw==");
    }

    #[test]
    fn backlinks_list_the_most_recently_edited_note_first() {
        use common::structs::data::{BlockLink, TextBlock};

        let link_to_target = |id: &str| {
            Block::Text(TextBlock {
                id: id.into(),
                x: 0.0,
                y: 0.0,
                width: 10.0,
                text: "words".into(),
                font_size: 12.0,
                color: "#000000".into(),
                rotation: None,
                font_family: None,
                align: None,
                runs: None,
                link: Some(BlockLink {
                    id: "g".into(),
                    note: Some("target".into()),
                    page: None,
                    label: "Target".into(),
                }),
            })
        };
        // Two notes that link to "target", the older one listed first in the input.
        let entry = |path: &str, id: &str, edited_at: u64| {
            let mut note = NoteData::default();
            note.meta.id = id.into();
            note.meta.title = id.into();
            note.meta.edited_at = edited_at;
            note.content.pages[0].layers.last_mut().unwrap().blocks.push(link_to_target("t"));
            let bytes = write_rnpf_inner(&serde_json::to_string(&note).unwrap(), None, "{}", None).unwrap();
            let inspected = inspect_rnpf_inner(&bytes).unwrap();
            serde_json::json!({ "path": path, "meta": inspected.meta, "text": inspected.text })
        };
        let entries = serde_json::Value::Array(vec![
            entry("old.rnpf", "old", 1),
            entry("new.rnpf", "new", 2),
        ]);

        let rows: Vec<Backlink> =
            serde_json::from_str(&backlinks_json(&entries.to_string(), "target", 10).unwrap()).unwrap();
        let paths: Vec<&str> = rows.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, ["new.rnpf", "old.rnpf"]);
    }
}
