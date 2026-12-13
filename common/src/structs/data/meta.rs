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

/// How a notebook looks in the library. Every part is optional; a cover with
/// none of them is stored as no cover (see `is_empty`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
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
    /// Shown instead of the notebook name. Text, as `normalize_cover_text` keeps it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub title: Option<String>,
    /// A line under the title, as `normalize_cover_text` keeps it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub subtitle: Option<String>,
    /// A Tabler icon name in kebab case (see `is_valid_cover_icon`). A name
    /// this build does not draw is kept; the frontend draws it as none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub icon: Option<String>,
}

impl NoteCover {
    /// Whether no part is set: such a cover is no cover at all. Every check
    /// of "has a cover" goes through here, so a cover with only text counts.
    pub fn is_empty(&self) -> bool {
        self.color.is_none()
            && self.image.is_none()
            && self.title.is_none()
            && self.subtitle.is_none()
            && self.icon.is_none()
    }
}

/// Whether `key` may be stored as a cover colour: 1 to 32 letters a to z.
/// Whether the app knows the colour is the frontend's business.
pub fn is_valid_cover_color(key: &str) -> bool {
    (1..=32).contains(&key.len()) && key.bytes().all(|b| b.is_ascii_lowercase())
}

/// Whether `name` may be stored as a cover icon: 1 to 48 characters of
/// a to z, 0 to 9 and "-" (a Tabler name in kebab case).
pub fn is_valid_cover_icon(name: &str) -> bool {
    (1..=48).contains(&name.len())
        && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Cover text as stored, on read and on write: control characters become
/// spaces, the ends are trimmed and the text is cut at 80 characters (not
/// bytes). Empty is no text. The second trim keeps a cut that ends on a space
/// from changing the text on every read.
pub fn normalize_cover_text(text: &str) -> Option<String> {
    let cleaned: String = text.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let cut: String = cleaned.trim().chars().take(COVER_TEXT_MAX_CHARS).collect();
    let out = cut.trim();
    (!out.is_empty()).then(|| out.to_string())
}

/// The longest cover title or subtitle, in characters.
pub const COVER_TEXT_MAX_CHARS: usize = 80;

/// Reads `cover` so that nothing in it fails the note: each part is read on
/// its own, and a value of the wrong shape, an invalid attachment id, a
/// colour or icon that is not a key, or text that is empty reads as absent.
/// A cover left with no part reads as none. A strict read would make the
/// note unreadable and move it to the Problems page.
fn lenient_cover<'de, D>(de: D) -> Result<Option<NoteCover>, D::Error>
where
    D: Deserializer<'de>,
{
    let raw: Option<serde_json::Value> = Option::deserialize(de)?;
    let Some(raw) = raw else {
        return Ok(None);
    };
    let text = |key: &str| str_field(&raw, key).and_then(|t| normalize_cover_text(&t));
    let cover = NoteCover {
        color: str_field(&raw, "color").filter(|c| is_valid_cover_color(c)),
        image: str_field(&raw, "image").filter(|id| is_valid_asset_id(id)),
        title: text("title"),
        subtitle: text("subtitle"),
        icon: str_field(&raw, "icon").filter(|i| is_valid_cover_icon(i)),
    };
    Ok((!cover.is_empty()).then_some(cover))
}

/// The string at `key` of a JSON value, if it is one.
fn str_field(raw: &serde_json::Value, key: &str) -> Option<String> {
    raw.get(key).and_then(serde_json::Value::as_str).map(str::to_string)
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
            Some(NoteCover {
                color: Some("mauve".into()),
                image: Some("pic-1".into()),
                ..Default::default()
            })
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
        meta.cover = Some(NoteCover {
            color: Some("blue".into()),
            image: Some("pic".into()),
            title: Some("Lab".into()),
            ..Default::default()
        });

        let copy = meta.copy_as("Physics (copy)".into());
        assert_ne!(copy.id, meta.id);
        assert_eq!(copy.title, "Physics (copy)");
        assert_eq!((&copy.folder, &copy.tags, &copy.cover), (&meta.folder, &meta.tags, &meta.cover));
    }

    #[test]
    fn a_cover_with_only_text_or_only_an_icon_is_a_cover() {
        let meta: Meta = serde_json::from_str(&meta_with(Some(r#"{"title":"Physik"}"#))).unwrap();
        assert_eq!(meta.cover, Some(NoteCover { title: Some("Physik".into()), ..Default::default() }));

        let meta: Meta = serde_json::from_str(&meta_with(Some(r#"{"icon":"flask"}"#))).unwrap();
        assert_eq!(meta.cover, Some(NoteCover { icon: Some("flask".into()), ..Default::default() }));

        // Written and read back, a text-only cover keeps only its text.
        let cover = NoteCover { title: Some("Physik".into()), ..Default::default() };
        let json = serde_json::to_string(&cover).unwrap();
        assert_eq!(json, r#"{"title":"Physik"}"#);
        assert!(!cover.is_empty());
        assert!(NoteCover::default().is_empty());
    }

    #[test]
    fn bad_text_or_icon_reads_as_absent_and_the_other_parts_stay() {
        // A title of the wrong type drops only the title.
        let meta: Meta =
            serde_json::from_str(&meta_with(Some(r#"{"color":"teal","title":5}"#))).unwrap();
        assert_eq!(meta.cover, Some(NoteCover { color: Some("teal".into()), ..Default::default() }));

        // Icons: a Tabler kebab-case name of 1 to 48 characters, no more.
        let icon = |i: &str| {
            let cover = format!(r#"{{"icon":"{i}","subtitle":"Sem 3"}}"#);
            let meta: Meta = serde_json::from_str(&meta_with(Some(cover.as_str()))).unwrap();
            meta.cover
        };
        assert_eq!(icon("Bad_Icon"), Some(NoteCover { subtitle: Some("Sem 3".into()), ..Default::default() }));
        assert_eq!(icon(&"a".repeat(49)).unwrap().icon, None, "49 characters");
        assert_eq!(icon(&"a".repeat(48)).unwrap().icon.map(|i| i.len()), Some(48));

        // Text that is only whitespace is absent, so the cover is none.
        let meta: Meta = serde_json::from_str(&meta_with(Some(r#"{"title":" \t\n "}"#))).unwrap();
        assert_eq!(meta.cover, None);
    }

    #[test]
    fn cover_text_is_cleaned_and_cut_at_80_characters() {
        use super::normalize_cover_text;

        assert_eq!(normalize_cover_text("\tPhysik\u{7}").as_deref(), Some("Physik"));
        assert_eq!(normalize_cover_text(" \t\n "), None);
        assert_eq!(normalize_cover_text("").as_deref(), None);

        // 80 characters, not bytes: "é" is two bytes each.
        assert_eq!(normalize_cover_text(&"é".repeat(100)), Some("é".repeat(80)));

        // A cut that ends on a space keeps no space, and a second pass changes nothing.
        let text = format!("{}  x", "a".repeat(79));
        let once = normalize_cover_text(&text).unwrap();
        assert_eq!(once, "a".repeat(79));
        assert_eq!(normalize_cover_text(&once).as_deref(), Some(once.as_str()));

        // Through the reader too: a long title reads cut.
        let cover = format!(r#"{{"title":"{}"}}"#, "é".repeat(100));
        let meta: Meta = serde_json::from_str(&meta_with(Some(cover.as_str()))).unwrap();
        assert_eq!(meta.cover.unwrap().title, Some("é".repeat(80)));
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
        assert_eq!(
            meta.cover,
            Some(NoteCover { image: Some("pic-1".into()), ..Default::default() })
        );
    }
}
