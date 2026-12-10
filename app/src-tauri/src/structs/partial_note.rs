use common::structs::data::{Meta, Page, State};
use serde::Deserialize;
use specta::Type;

/// What a partial save writes: the note's metadata and view state as they
/// are, and its pages in their new order, the changed ones whole. The file
/// revision it must still have is the session's, not sent by the frontend.
#[derive(Debug, Clone, Deserialize, Type)]
pub struct PartialNote {
    pub meta: Meta,
    pub state: State,
    pub page_order: Vec<String>,
    pub changed: Vec<Page>,
}
