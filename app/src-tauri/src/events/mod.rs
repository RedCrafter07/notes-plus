use serde::{Deserialize, Serialize};
use specta::Type;
use tauri_specta::Event;

use crate::{
    structs::{OpenData, Settings},
    util::dialog::DialogData,
};

#[derive(Serialize, Deserialize, Debug, Clone, Type, Event)]
pub struct Open(pub OpenData);

#[derive(Serialize, Deserialize, Debug, Clone, Type, Event)]
pub struct SettingsUpdate(pub Settings);

/// Another window followed a link to a page of `path`, which this window has
/// open: show that page. Sent only to the window that has the file open.
#[derive(Serialize, Deserialize, Debug, Clone, Type, Event)]
pub struct GoToPage {
    pub path: String,
    pub page_id: String,
}

#[derive(Serialize, Deserialize, Debug, Clone, Type, Event)]
pub struct DialogEvent(pub DialogData);

/// Files being dragged over the window (both zero when they leave or drop).
#[derive(Serialize, Deserialize, Debug, Clone, Type, Event)]
pub struct DragDropFileEvent {
    /// `.rnpf` notes, which a drop opens.
    pub notebooks: u32,
    /// Images and PDFs, which a drop adds to the open note.
    pub attachments: u32,
    /// Any other files, which a plugin's importer may open as a note.
    pub others: u32,
}

/// One dropped file (an image, a PDF or a file for an importer), copied into `DroppedFiles::session`.
#[derive(Serialize, Deserialize, Debug, Clone, Type)]
pub struct DroppedFile {
    pub id: String,
    pub name: String,
    pub mime: String,
}

/// Files dropped on the window, other than notes. Their bytes wait in a temporary
/// asset session (served by `rnasset://`), which the frontend closes once it
/// has taken them. `x`/`y` is the drop point in CSS pixels of the window.
#[derive(Serialize, Deserialize, Debug, Clone, Type, Event)]
pub struct DroppedFiles {
    pub session: String,
    pub files: Vec<DroppedFile>,
    pub x: f64,
    pub y: f64,
}

/// What the stylus is doing, sent on Linux, where the page cannot tell it from
/// a mouse (`util/stylus.rs`). `active` is false when the last pointer was not a
/// stylus; the rest is only meaningful while it is true.
#[derive(Serialize, Deserialize, Debug, Clone, Copy, Default, PartialEq, Type, Event)]
pub struct StylusState {
    pub active: bool,
    /// The eraser end is the one in use.
    pub eraser: bool,
    /// The barrel button is held.
    pub barrel: bool,
    /// The tip (or eraser end) touches the screen.
    pub tip: bool,
    /// How hard it presses, 0 to 1 and rounded to 1%: WebKitGTK reports a constant 0.5.
    pub pressure: f64,
}

/// A touchpad pinch on Linux, which WebKitGTK would zoom the whole page with
/// (`util/pinch.rs`). `factor` is the zoom since the last event (above 1 spreads
/// the fingers) and `x`/`y` the point between them, in CSS pixels of the window.
#[derive(Serialize, Deserialize, Debug, Clone, Copy, Type, Event)]
pub struct PinchZoom {
    pub factor: f64,
    pub x: f64,
    pub y: f64,
}

/// The audience window was closed (by Escape, the window manager, or Stop).
#[derive(Serialize, Deserialize, Debug, Clone, Type, Event)]
pub struct PresentEnded;
