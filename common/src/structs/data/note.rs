use serde::{Deserialize, Serialize};
use specta::Type;

use crate::structs::data::{Block, Content, Layer, LayerKind, Meta, Page, State};

#[derive(Debug, Clone, Serialize, Deserialize, Type, Default)]
pub struct NoteData {
    pub meta: Meta,
    pub content: Content,
    pub state: State,
    // Binary attachments (images, PDF page renders) are not part of this:
    // they can be hundreds of MB, so they stay in the archive (`assets/<id>`)
    // or a cache file, and the frontend loads them by URL. Blocks and pages
    // refer to them by id; see `used_assets`.
}

impl NoteData {
    pub fn normalize(&mut self) {
        if self.content.pages.is_empty() {
            self.state.current_page = 0;
            self.content.pages.push(Page::default());
        }

        if self.state.current_page as usize >= self.content.pages.len() {
            self.state.current_page = 0;
        }
        if !self.state.pan_x.is_finite() {
            self.state.pan_x = 0.0;
        }
        if !self.state.pan_y.is_finite() {
            self.state.pan_y = 0.0;
        }
        if !self.state.zoom.is_finite() || self.state.zoom <= 0.0 {
            self.state.zoom = 1.0;
        }

        // Add layer if no layer is present
        for page in &mut self.content.pages {
            if page.layers.is_empty() {
                page.layers.push(Layer::default());
            }
        }

        // Page ids must be unique (a hand-edited or merged file might repeat one).
        let mut seen = std::collections::HashSet::new();
        for page in &mut self.content.pages {
            if page.id.is_empty() || !seen.insert(page.id.clone()) {
                page.id = uuid::Uuid::new_v4().to_string();
                seen.insert(page.id.clone());
            }
        }

        // The layer each page showed. Entries for pages or layers that are gone,
        // or that are no longer drawing layers, are forgotten. A file from
        // before the map has none, so the page it was saved on takes the layer
        // its old index named. Then `current_layer` is set from the current
        // page's entry, so older versions open on the same layer.
        let pages = &self.content.pages;
        self.state.active_layers.retain(|page_id, layer_id| {
            pages.iter().any(|p| {
                &p.id == page_id && p.layers.iter().any(|l| &l.id == layer_id && is_drawing(l))
            })
        });
        let current = &pages[self.state.current_page as usize];
        let legacy = current
            .layers
            .get(self.state.current_layer as usize)
            .filter(|l| is_drawing(l));
        if let (true, Some(l)) = (self.state.active_layers.is_empty(), legacy) {
            self.state.active_layers.insert(current.id.clone(), l.id.clone());
        }
        let chosen = self.state.active_layers.get(&current.id);
        self.state.current_layer = chosen
            .and_then(|id| current.layers.iter().position(|l| &l.id == id))
            .or_else(|| current.layers.iter().position(is_drawing))
            .unwrap_or(0) as u32;

        // Forget folded sections that no longer exist.
        let sections: std::collections::HashSet<&str> = self
            .content
            .pages
            .iter()
            .filter_map(|p| p.section.as_ref().map(|s| s.id.as_str()))
            .collect();
        self.state
            .collapsed_sections
            .retain(|id| sections.contains(id.as_str()));

        // Tapes that share a card id share one card and its progress. Forget
        // the progress of cards no tape uses.
        let cards: std::collections::HashSet<&str> = self
            .content
            .pages
            .iter()
            .flat_map(|p| &p.layers)
            .flat_map(|l| &l.blocks)
            .filter_map(|b| match b {
                Block::Tape(t) => Some(t.card_id.as_str()),
                _ => None,
            })
            .collect();
        self.state.cards.retain(|id, _| cards.contains(id.as_str()));
    }

    /// Every attachment the note uses: its pages' and the cover picture. A
    /// save writes exactly these, so this is where unused ones are dropped.
    pub fn used_assets(&self) -> std::collections::BTreeSet<String> {
        let mut used: std::collections::BTreeSet<String> =
            self.content.pages.iter().flat_map(Page::used_assets).collect();
        used.extend(self.meta.cover_asset().map(str::to_string));
        used
    }
}

/// A regular drawing layer, as opposed to the page's ruling or PDF background.
fn is_drawing(layer: &Layer) -> bool {
    matches!(layer.kind, None | Some(LayerKind::Content))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::structs::data::{CardProgress, PageSection, TapeBlock};

    /// A page with a Background, a PDF and two drawing layers, like a
    /// PDF page made since format v9.
    fn page(id: &str) -> Page {
        let mut p = Page { id: id.into(), ..Page::default() };
        p.layers = vec![
            Layer { id: format!("{id}-bg"), kind: Some(LayerKind::Pattern), ..Layer::default() },
            Layer { id: format!("{id}-pdf"), kind: Some(LayerKind::Pdf), ..Layer::default() },
            Layer { id: format!("{id}-a"), ..Layer::default() },
            Layer { id: format!("{id}-b"), ..Layer::default() },
        ];
        p
    }

    fn note_with(pages: Vec<Page>, state: State) -> NoteData {
        NoteData { content: Content { pages }, state, ..NoteData::default() }
    }

    #[test]
    fn normalize_fixes_page_ids_and_folded_sections() {
        let mut note = NoteData::default();
        let mut page = note.content.pages[0].clone();
        page.section = Some(PageSection { id: "s1".into(), name: "Week 1".into() });
        note.content.pages = vec![page.clone(), page];
        note.state.collapsed_sections = vec!["s1".into(), "gone".into()];

        note.normalize();

        let [a, b] = &note.content.pages[..] else { panic!() };
        assert_ne!(a.id, b.id, "duplicate page ids are replaced");
        assert_eq!(note.state.collapsed_sections, vec!["s1".to_string()]);
    }

    #[test]
    fn state_from_before_active_layers_takes_the_legacy_index() {
        // A state written before the field existed, on the page it was saved on.
        let json = r#"{"zoom":1.0,"pan_x":0.0,"pan_y":0.0,"current_page":1,"current_layer":3}"#;
        let state: State = serde_json::from_str(json).expect("old state loads");
        assert!(state.active_layers.is_empty());

        let mut note = note_with(vec![page("p0"), page("p1")], state);
        note.normalize();

        assert_eq!(note.state.active_layers.get("p1").map(String::as_str), Some("p1-b"));
        assert_eq!(note.state.current_layer, 3);
        assert!(note.state.cards.is_empty(), "a state from before cards reads with none");
    }

    fn tape(id: &str, card_id: &str) -> Block {
        Block::Tape(TapeBlock {
            id: id.into(),
            card_id: card_id.into(),
            x: 0.0,
            y: 0.0,
            width: 40.0,
            height: 200.0,
            rotation: None,
            color: "#ff0000".into(),
        })
    }

    /// Each tape's block id and card id, in page order.
    fn tapes_of(note: &NoteData) -> Vec<(String, String)> {
        note.content
            .pages
            .iter()
            .flat_map(|p| &p.layers)
            .flat_map(|l| &l.blocks)
            .filter_map(|b| match b {
                Block::Tape(t) => Some((t.id.clone(), t.card_id.clone())),
                _ => None,
            })
            .collect()
    }

    /// Two pages, each with one tape: `b2` on p0 and `b1` on p1, both card `c`.
    fn duplicate_tapes(state: State) -> NoteData {
        let mut p0 = page("p0");
        p0.layers[2].blocks = vec![tape("b2", "c")];
        let mut p1 = page("p1");
        p1.layers[2].blocks = vec![tape("b1", "c")];
        note_with(vec![p0, p1], state)
    }

    #[test]
    fn tapes_sharing_a_card_keep_their_ids_and_the_card_survives() {
        // Both tapes keep `c`, so they share one card and its progress; the
        // progress is not pruned, and normalizing again changes nothing.
        let cards = [("c".to_string(), CardProgress { level: 3, due: 1_000.0 })].into();
        let mut note = duplicate_tapes(State { cards, ..State::default() });
        note.normalize();

        let expected = vec![("b2".to_string(), "c".to_string()), ("b1".to_string(), "c".to_string())];
        assert_eq!(tapes_of(&note), expected);
        assert_eq!(
            note.state.cards.get("c").copied(),
            Some(CardProgress { level: 3, due: 1_000.0 })
        );

        note.normalize();
        assert_eq!(tapes_of(&note), expected, "normalizing twice changes nothing");
    }

    #[test]
    fn normalize_prunes_cards_no_tape_uses() {
        let card = |level| CardProgress { level, due: 0.0 };
        let cards = [("c".to_string(), card(1)), ("gone".to_string(), card(2))].into();
        let mut p0 = page("p0");
        p0.layers[2].blocks = vec![tape("b1", "c")];
        let mut note = note_with(vec![p0], State { cards, ..State::default() });
        note.normalize();

        let kept: Vec<_> = note.state.cards.keys().collect();
        assert_eq!(kept, vec![&"c".to_string()]);
    }

    #[test]
    fn other_pages_entries_do_not_move_the_current_layer() {
        // Page 1 chose its second drawing layer; page 0 chose nothing. Page 0
        // shows its first drawing layer, not the index that page 1's choice sits at.
        let active_layers = [("p1".to_string(), "p1-b".to_string())].into();
        let state = State { current_page: 0, active_layers, ..State::default() };
        let mut note = note_with(vec![page("p0"), page("p1")], state);
        note.normalize();

        assert_eq!(note.state.current_layer, 2, "p0's first drawing layer, index 2");
    }

    #[test]
    fn normalize_prunes_chosen_layers_that_are_gone() {
        let active_layers = [
            ("p0", "p0-a"),   // kept
            ("p1", "p1-bg"),  // not a drawing layer
            ("gone", "x"),    // page is gone
            ("p2", "p0-a"),   // layer is not on that page
        ]
        .into_iter()
        .map(|(p, l)| (p.to_string(), l.to_string()))
        .collect();
        let state = State { current_page: 0, active_layers, ..State::default() };
        let mut note = note_with(vec![page("p0"), page("p1"), page("p2")], state);
        note.normalize();

        let kept: Vec<_> = note.state.active_layers.iter().collect();
        assert_eq!(kept, vec![(&"p0".to_string(), &"p0-a".to_string())]);
    }

    #[test]
    fn used_assets_is_the_union_of_the_pages() {
        use crate::structs::data::content::tests::image;

        let mut p0 = page("p0");
        p0.background_asset = Some("pdf".into());
        p0.layers[3].blocks = vec![image("i0", "a")];
        let mut p1 = page("p1");
        p1.layers[2].blocks = vec![image("i1", "a"), image("i2", "b")];
        let note = note_with(vec![p0, p1], State::default());

        let expected = ["a", "b", "pdf"].map(String::from).into();
        assert_eq!(note.used_assets(), expected);
        assert!(note_with(vec![page("p2")], State::default()).used_assets().is_empty());
    }

    #[test]
    fn used_assets_counts_the_cover_picture() {
        use crate::structs::data::NoteCover;

        let mut note = note_with(vec![page("p0")], State::default());
        note.meta.cover = Some(NoteCover { color: Some("teal".into()), image: Some("cover".into()), ..Default::default() });
        assert_eq!(note.used_assets(), ["cover".to_string()].into());

        note.meta.cover = Some(NoteCover { color: Some("teal".into()), image: None, ..Default::default() });
        assert!(note.used_assets().is_empty(), "a colour is no attachment");
    }

    #[test]
    fn the_legacy_index_is_not_used_once_the_map_has_entries() {
        // The map says p0 shows p0-b; a stale index says layer 2 (p0-a).
        let active_layers = [("p0".to_string(), "p0-b".to_string())].into();
        let state = State { current_layer: 2, active_layers, ..State::default() };
        let mut note = note_with(vec![page("p0")], state);
        note.normalize();

        assert_eq!(note.state.current_layer, 3);
    }
}
