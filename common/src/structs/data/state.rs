use std::collections::BTreeMap;

use serde::{Deserialize, Deserializer, Serialize};
use specta::Type;

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct State {
    pub zoom: f32,
    pub pan_x: f32,
    pub pan_y: f32,
    pub current_page: u32,
    /// The layer each page showed, by page id -> layer id. Kept here and not
    /// in the page: choosing a layer is view state, so it makes no undo step
    /// and no edit to share, and it is left out of every copy for someone
    /// else. Absent in files from before this field (see `normalize`).
    #[serde(default)]
    pub active_layers: BTreeMap<String, String>,
    /// The index of the active layer on the current page, kept for older
    /// versions of the app, which read only this. Newer ones use `active_layers`.
    pub current_layer: u32,
    /// Sections folded away in the page list and overview, by section id.
    /// Absent in files from before sections existed.
    #[serde(default)]
    pub collapsed_sections: Vec<String>,
    /// Scroll mode: the pages one below the other, scrolled through
    /// continuously, instead of one page at a time. Absent means off.
    #[serde(default)]
    pub scroll: bool,
    /// Study progress of each flashcard, by the tape's `card_id` (since format
    /// v11). Always written, so the frontend sees an object even when empty.
    /// `normalize` drops the cards no tape uses.
    #[serde(default, deserialize_with = "lenient_cards")]
    pub cards: BTreeMap<String, CardProgress>,
}

/// How well a flashcard is known: its Leitner box and when it is next due.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, Type)]
pub struct CardProgress {
    /// The box, 1 (new or missed) to 5 (known well).
    pub level: u8,
    /// When the card is next due, in milliseconds since the Unix epoch.
    pub due: f64,
}

/// Reads `cards` one entry at a time: an entry that does not parse, or whose
/// level is outside 1..=5, is dropped rather than failing the whole note. A
/// null map reads as empty.
fn lenient_cards<'de, D>(de: D) -> Result<BTreeMap<String, CardProgress>, D::Error>
where
    D: Deserializer<'de>,
{
    let raw: Option<BTreeMap<String, serde_json::Value>> = Option::deserialize(de)?;
    Ok(raw
        .unwrap_or_default()
        .into_iter()
        .filter_map(|(id, value)| {
            let card: CardProgress = serde_json::from_value(value).ok()?;
            (1..=5).contains(&card.level).then_some((id, card))
        })
        .collect())
}

impl Default for State {
    fn default() -> Self {
        Self {
            zoom: 1.0,
            pan_x: 0.0,
            pan_y: 0.0,
            current_page: 0,
            current_layer: 0,
            active_layers: BTreeMap::new(),
            collapsed_sections: Vec::new(),
            scroll: false,
            cards: BTreeMap::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cards_of(json: &str) -> BTreeMap<String, CardProgress> {
        let state: State = serde_json::from_str(&format!(
            r#"{{"zoom":1.0,"pan_x":0.0,"pan_y":0.0,"current_page":0,"current_layer":0,"cards":{json}}}"#
        ))
        .expect("the state still reads");
        state.cards
    }

    #[test]
    fn a_bad_card_is_dropped_and_the_others_are_read() {
        let cards = cards_of(
            r#"{"good":{"level":3,"due":1000.0},
                "level256":{"level":256,"due":0.0},
                "level2_5":{"level":2.5,"due":0.0},
                "dueNull":{"level":2,"due":null},
                "wrongType":"x",
                "level0":{"level":0,"due":0.0},
                "level9":{"level":9,"due":0.0}}"#,
        );
        let kept: Vec<&str> = cards.keys().map(String::as_str).collect();
        assert_eq!(kept, ["good"]);
        assert_eq!(cards["good"], CardProgress { level: 3, due: 1000.0 });
    }

    #[test]
    fn a_null_or_missing_cards_map_reads_as_empty() {
        assert!(cards_of("null").is_empty());
        let json = r#"{"zoom":1.0,"pan_x":0.0,"pan_y":0.0,"current_page":0,"current_layer":0}"#;
        let state: State = serde_json::from_str(json).expect("a state without cards reads");
        assert!(state.cards.is_empty());
    }
}
