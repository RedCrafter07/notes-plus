use serde::{Deserialize, Deserializer, Serialize};
use serde_with::{DisplayFromStr, serde_as};
use specta::Type;

use crate::io::{archive::is_valid_asset_id, index::normalize_folder};

#[serde_as]
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Meta {
    // u64 seconds can exceed JS's safe integer range in principle, so they
    // travel as strings (serde) and are typed as strings (specta).
    #[serde_as(as = "DisplayFromStr")]
    #[specta(type = String)]
    pub created_at: u64,
    #[serde_as(as = "DisplayFromStr")]
    #[specta(type = String)]
    pub edited_at: u64,
    pub id: String,
    pub folder: Option<String>,
    pub tags: Vec<String>,
    pub title: String,
    /// How the notebook looks in the library. Absent in notes without a
    /// cover and in every note before covers. Read leniently: a value this
    /// build does not understand reads as none, so it never hides the note.
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "lenient_cover")]
    #[specta(optional)]
    pub cover: Option<NoteCover>,
}

/// How a notebook looks in the library. Both parts are optional; a cover
/// with neither is stored as no cover.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct NoteCover {
    /// A key of the cover palette ("mauve", "teal", ...), never a colour
    /// value. A key this build does not know is kept and drawn as none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub color: Option<String>,
    /// The attachment id of the cover picture: a 3:4 raster. It is the one
    /// attachment meta refers to, so `NoteData::used_assets` counts it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub image: Option<String>,
}

/// Whether `key` may be stored as a cover colour: 1 to 32 letters a to z.
/// Whether the app knows the colour is the frontend's business.
pub fn is_valid_cover_color(key: &str) -> bool {
    (1..=32).contains(&key.len()) && key.bytes().all(|b| b.is_ascii_lowercase())
}

/// Reads `cover` so that nothing in it fails the note: a value of the wrong
/// shape, an invalid attachment id or a colour that is not a key reads as
/// absent, and a cover left with neither part reads as none. A strict read
/// would make the note unreadable and move it to the Problems page.
fn lenient_cover<'de, D>(de: D) -> Result<Option<NoteCover>, D::Error>
where
    D: Deserializer<'de>,
{
    let raw: Option<serde_json::Value> = Option::deserialize(de)?;
    let Some(cover) = raw.and_then(|v| serde_json::from_value::<NoteCover>(v).ok()) else {
        return Ok(None);
    };
    let cover = NoteCover {
        color: cover.color.filter(|c| is_valid_cover_color(c)),
        image: cover.image.filter(|id| is_valid_asset_id(id)),
    };
    Ok((cover.color.is_some() || cover.image.is_some()).then_some(cover))
}

impl Meta {
    pub fn new(title: String) -> Self {
        Self {
            created_at: duration_now(),
            edited_at: duration_now(),
            folder: None,
            id: uuid::Uuid::new_v4().to_string(),
            tags: Vec::new(),
            title,
            cover: None,
        }
    }

    /// The meta of a copy of this note that is a new note of its own (a
    /// duplicate, a version opened as a copy): a new id and times and the
    /// given title, with this note's folder, tags and cover.
    pub fn copy_as(&self, title: String) -> Self {
        Self {
            folder: self.folder.clone(),
            tags: self.tags.clone(),
            cover: self.cover.clone(),
            ..Self::new(title)
        }
    }

    /// The attachment meta refers to (the cover picture), if any. Every set
    /// of "the attachments a note uses" must count it, or a save drops it.
    pub fn cover_asset(&self) -> Option<&str> {
        self.cover.as_ref()?.image.as_deref()
    }

    pub fn update_edited_at(&mut self) {
        self.edited_at = duration_now();
    }

    pub fn normalize_folder(&mut self) {
        if let Some(folder) = self.folder.take() {
            let normalized = normalize_folder(folder);
            if !normalized.is_empty() {
                self.folder = Some(normalized);
            }
        }
    }
}

impl Default for Meta {
    fn default() -> Self {
        Self::new(chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string())
    }
}

fn duration_now() -> u64 {
    chrono::Utc::now().timestamp().max(0) as u64
}

/// Tags as stored: trimmed, without a leading "#", no empty ones, and each
/// only once (ignoring case; the first spelling wins), in the given order.
pub fn normalize_tags(tags: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for t in tags {
        let t = t.trim().trim_start_matches('#').trim().to_string();
        if !t.is_empty() && !out.iter().any(|o| o.to_lowercase() == t.to_lowercase()) {
            out.push(t);
        }
    }
    out
}

#[cfg(test)]
mod tag_tests {
    use super::normalize_tags;

    #[test]
    fn cleans_up_tags() {
        let tags = ["  Mathe ", "#exam", "", "mathe", "Exam", "Physik"].map(String::from).to_vec();
        assert_eq!(normalize_tags(tags), ["Mathe", "exam", "Physik"]);
    }
}

#[cfg(test)]
mod cover_tests {
    use super::{Meta, NoteCover};

    /// Meta JSON as stored, with `cover` set to `cover` (or left out).
    fn meta_with(cover: Option<&str>) -> String {
        let cover = cover.map(|c| format!(r#","cover":{c}"#)).unwrap_or_default();
        format!(
            r#"{{"created_at":"1","edited_at":"2","id":"n","folder":null,"tags":["a"],"title":"T"{cover}}}"#
        )
    }

    #[test]
    fn a_note_without_a_cover_reads_and_writes_as_before() {
        let meta: Meta = serde_json::from_str(&meta_with(None)).unwrap();
        assert_eq!(meta.cover, None);
        let json = serde_json::to_string(&Meta::new("New".into())).unwrap();
        assert!(!json.contains("cover"), "{json}");
    }

    #[test]
    fn a_cover_reads_and_its_picture_is_the_asset_meta_uses() {
        let meta: Meta =
            serde_json::from_str(&meta_with(Some(r#"{"color":"mauve","image":"pic-1"}"#))).unwrap();
        assert_eq!(
            meta.cover,
            Some(NoteCover { color: Some("mauve".into()), image: Some("pic-1".into()) })
        );
        assert_eq!(meta.cover_asset(), Some("pic-1"));

        // An unknown key is kept: only the frontend decides what it draws.
        let meta: Meta = serde_json::from_str(&meta_with(Some(r#"{"color":"chartreuse"}"#))).unwrap();
        assert_eq!(meta.cover.unwrap().color.as_deref(), Some("chartreuse"));
    }

    #[test]
    fn a_copy_keeps_folder_tags_and_cover_under_a_new_id() {
        let mut meta = Meta::new("Physics".into());
        meta.folder = Some("Uni".into());
        meta.tags = vec!["exam".into()];
        meta.cover = Some(NoteCover { color: Some("blue".into()), image: Some("pic".into()) });

        let copy = meta.copy_as("Physics (copy)".into());
        assert_ne!(copy.id, meta.id);
        assert_eq!(copy.title, "Physics (copy)");
        assert_eq!((&copy.folder, &copy.tags, &copy.cover), (&meta.folder, &meta.tags, &meta.cover));
    }

    #[test]
    fn a_cover_this_build_does_not_understand_reads_as_none() {
        for bad in ["5", "null", "\"mauve\"", "[]", "{}", r#"{"image":"../x"}"#, r##"{"color":"#fff"}"##,
            r#"{"color":"Mauve"}"#, r#"{"color":""}"#, r#"{"image":5}"#]
        {
            let meta: Meta = serde_json::from_str(&meta_with(Some(bad)))
                .unwrap_or_else(|e| panic!("{bad} fails meta: {e}"));
            assert_eq!(meta.cover, None, "{bad}");
            assert_eq!(meta.title, "T", "the rest of meta still reads");
        }

        // A valid part survives an invalid one beside it.
        let meta: Meta =
            serde_json::from_str(&meta_with(Some(r##"{"color":"#fff","image":"pic-1"}"##))).unwrap();
        assert_eq!(meta.cover, Some(NoteCover { color: None, image: Some("pic-1".into()) }));
    }
}
