use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use specta::Type;

use super::theme::{take_custom_themes, CustomTheme, MOCHA_THEME};

/// Which edge of the editor the toolbar is docked to.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToolbarDock {
    #[default]
    Top,
    Bottom,
    Left,
    Right,
}

/// How strongly pen pressure changes the pen's stroke width.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PenPressure {
    /// Even width, whatever the pressure.
    Off,
    #[default]
    Light,
    Strong,
}

/// What the stylus's barrel (side) button does.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BarrelButton {
    /// Switches to the lasso, which stays until nothing is selected.
    #[default]
    Lasso,
    /// Erases while held; the tool comes back when the pen lifts.
    Eraser,
    /// Highlights while held, with the highlighter's own colour and width.
    Highlighter,
}

/// What double-pressing the stylus's barrel (side) button does.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BarrelDoublePress {
    /// Flips between the current and previous tool.
    #[default]
    LastTool,
    /// Swaps between the two tools in `barrel_tool_a` and `barrel_tool_b`.
    TwoTools,
    /// Cycles through saved pen presets.
    CyclePresets,
    /// Undoes the last edit.
    Undo,
    /// Toggles Hide Toolbars (focus mode).
    FocusMode,
    /// Disabled.
    Off,
}

/// Where the page switcher bar sits: on the edge the writing hand does not
/// rest on. Off, the pages change from the page counter and the overview.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PageRailMode {
    #[default]
    Off,
    /// The right edge, for a left-handed writer (moves left when the toolbar is docked right).
    LeftHand,
    /// The left edge, for a right-handed writer (moves right when the toolbar is docked left).
    RightHand,
}

/// The language of the interface. `System` follows the operating system:
/// German if its language starts with "de", English otherwise.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    #[default]
    System,
    En,
    De,
}

/// The tools a pen preset can switch to.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PresetTool {
    Pen,
    Highlighter,
}

/// A saved pen: tool, colour and width, switched to with one tap.
#[derive(Clone, Debug, PartialEq, Type, Serialize, Deserialize)]
pub struct PenPreset {
    pub tool: PresetTool,
    pub color: String,
    pub size: f32,
}

#[derive(Clone, Debug, Type, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub sidebar_collapsed: bool,
    pub use_last_page_settings: bool,
    /// Swatches for the pen and text tools.
    pub colors: Vec<String>,
    /// Swatches for the highlighter, which has its own set (like OneNote).
    pub highlighter_colors: Vec<String>,
    pub shift_swaps_scroll_axes: bool,
    pub disable_tool_switch: bool,
    /// Save open notes automatically a moment after each change.
    pub autosave: bool,
    /// Use the operating system's title bar instead of merging the window
    /// controls into the tab bar (e.g. for tiling window managers).
    pub system_title_bar: bool,
    /// The interface language; `System` follows the operating system.
    pub language: Language,
    /// Where the editor toolbar sits; left-handed writers often prefer left.
    pub toolbar_dock: ToolbarDock,
    /// The page switcher bar along the side of the editor (off by default).
    pub page_rail: PageRailMode,
    /// Presenter mode on a second display: full screen (true), or a normal
    /// window on that display (false). Without a second display the audience
    /// view is always a window, opened behind the editor.
    pub present_fullscreen: bool,
    /// Pressure response of the pen (not the highlighter, which stays even).
    pub pen_pressure: PenPressure,
    /// With a lasso selection, dragging anywhere moves it (a tap outside
    /// still deselects) and two fingers pinch/twist it instead of the view.
    pub transform_anywhere: bool,
    /// Saved pens shown in the toolbar, in order.
    pub pen_presets: Vec<PenPreset>,
    /// What the stylus's barrel button does (with stylus tool switching on).
    pub barrel_button: BarrelButton,
    /// What double-pressing the stylus's barrel button does.
    pub barrel_double_press: BarrelDoublePress,
    /// The first of the two tools that `BarrelDoublePress::TwoTools` swaps
    /// between: a tool id from the editor's registry.
    pub barrel_tool_a: String,
    /// The second of the two tools (see `barrel_tool_a`).
    pub barrel_tool_b: String,
    /// Resting the pen at the end of a stroke turns it into the line,
    /// rectangle, triangle or ellipse it resembles.
    pub shape_snap: bool,
    /// Show light pages dark in the editor (ink adapted to match); exports,
    /// thumbnails and the presenter view keep the real colours.
    pub dark_pages: bool,
    /// Show the date and time a page was added in its top margin (also in
    /// exports, thumbnails and the presenter view).
    pub page_dates: bool,
    /// The Pages panel lists pages without thumbnails, for a quicker glance.
    pub compact_page_list: bool,
    /// On grid and dot paper, the ruler counts grid boxes and snaps onto the
    /// grid lines, so lines drawn along it lie on the grid.
    pub ruler_grid: bool,
    /// One finger draws with the current tool, as the pen does; two fingers
    /// still pan and zoom. For screens without a stylus. Toggled from the
    /// toolbar.
    pub touch_draw: bool,
    /// Open the "Save to library…" dialog automatically when opening a
    /// notebook from outside the notebooks folder.
    pub prompt_save_external: bool,
    /// Check for updates on start. `None` until the user has been asked
    /// (once, on the home page); off, the app never contacts the network by
    /// itself, and "Check for updates" in About still works.
    pub update_checks: Option<bool>,
    /// Place newly inserted images and PDF-as-images on a dedicated
    /// "Attachments" layer (below the Background pattern layer) instead of
    /// the currently active layer.
    pub attachments_own_layer: bool,
    /// Three customizable toolbar width presets for the pen tool.
    pub pen_size_presets: Vec<f32>,
    /// Three customizable toolbar width presets for the highlighter tool.
    pub highlighter_size_presets: Vec<f32>,
    /// Three customizable toolbar width presets for the shapes tool.
    pub shape_size_presets: Vec<f32>,
    /// Keep periodic backup versions of notes as they are saved.
    pub version_history: bool,
    /// How many days to keep earlier versions (`0` = keep forever, within the size budget).
    pub version_history_days: u32,
    /// Optional custom `iroh-relay` URL for live collaboration and P2P sharing
    /// (`None` = n0 public relays).
    pub collab_relay_url: Option<String>,
    /// Display name shown to peers in a collaborative session.
    pub collab_name: String,
    /// The file name of exports, as a template: `{notebook}`, `{page}` and
    /// `{date}` are filled in, other text stays (see `fileName.ts`).
    pub export_name: String,
    /// The colour theme in use: `"mocha"` or another built-in id (see
    /// `BUILTIN_THEME_IDS`), otherwise the id of one of `custom_themes`. An id
    /// that matches none is Mocha.
    pub theme: String,
    /// The colour themes the user made (Settings > Appearance).
    pub custom_themes: Vec<CustomTheme>,
}

impl Settings {
    /// Reads the settings object as it is stored. A value from an older
    /// version is migrated first, because an unknown enum value would fail
    /// the whole object and reset every setting. `None` if it does not parse.
    pub fn from_stored(mut value: Value) -> Option<Self> {
        migrate_legacy(&mut value);
        let custom_themes = take_custom_themes(&mut value);
        let mut settings: Self = serde_json::from_value(value).ok()?;
        settings.custom_themes = custom_themes;
        Some(settings.sanitized())
    }
}

/// The removed `pen_highlighter` double-press always swapped pen and
/// highlighter, which is what `two_tools` over those two does now.
fn migrate_legacy(value: &mut Value) {
    let Some(map) = value.as_object_mut() else {
        return;
    };
    if map.get("barrel_double_press").and_then(Value::as_str) != Some("pen_highlighter") {
        return;
    }
    map.insert("barrel_double_press".into(), json!("two_tools"));
    map.insert("barrel_tool_a".into(), json!("pen"));
    map.insert("barrel_tool_b".into(), json!("highlighter"));
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            sidebar_collapsed: false,
            use_last_page_settings: true,
            colors: vec!["#000000".into(), "#f22e2e".into(), "#55ea41".into()],
            highlighter_colors: ["#ffe600", "#7ae25b", "#4cd6ff", "#ff6fb5", "#ff9f40"]
                .map(String::from)
                .to_vec(),
            shift_swaps_scroll_axes: true,
            disable_tool_switch: false,
            autosave: true,
            system_title_bar: false,
            language: Language::System,
            toolbar_dock: ToolbarDock::Top,
            page_rail: PageRailMode::Off,
            present_fullscreen: true,
            pen_pressure: PenPressure::Light,
            transform_anywhere: false,
            pen_presets: Vec::new(),
            barrel_button: BarrelButton::Lasso,
            barrel_double_press: BarrelDoublePress::LastTool,
            barrel_tool_a: "pen".into(),
            barrel_tool_b: "lasso".into(),
            shape_snap: true,
            dark_pages: false,
            page_dates: false,
            compact_page_list: false,
            ruler_grid: true,
            touch_draw: false,
            prompt_save_external: false,
            update_checks: None,
            attachments_own_layer: false,
            pen_size_presets: vec![2.0, 4.0, 8.0],
            highlighter_size_presets: vec![12.0, 20.0, 32.0],
            shape_size_presets: vec![2.0, 3.0, 6.0],
            version_history: true,
            version_history_days: 30,
            collab_relay_url: None,
            collab_name: String::new(),
            export_name: "{notebook}".into(),
            theme: MOCHA_THEME.into(),
            custom_themes: Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A settings file from before the page rail and two-tools fields keeps
    /// working: the missing fields take their defaults.
    #[test]
    fn an_old_settings_file_loads_with_the_new_defaults() {
        let s: Settings = serde_json::from_str(r#"{"barrel_double_press":"last_tool"}"#).unwrap();
        assert_eq!(s.page_rail, PageRailMode::Off);
        assert_eq!(s.barrel_tool_a, "pen");
        assert_eq!(s.barrel_tool_b, "lasso");
    }

    /// A file from before the export name existed gets the notebook name,
    /// which is what exports were always named.
    #[test]
    fn a_missing_export_name_is_the_notebook_name_template() {
        let s: Settings = serde_json::from_str(r#"{"collab_name":"Ada"}"#).unwrap();
        assert_eq!(s.export_name, "{notebook}");
        assert_eq!(Settings::default().export_name, "{notebook}");
        let s = Settings::from_stored(stored(json!({ "export_name": "{date} {notebook}" }))).unwrap();
        assert_eq!(s.export_name, "{date} {notebook}");
    }

    #[test]
    fn the_language_codes_are_lowercase_and_a_missing_one_follows_the_system() {
        let s: Settings = serde_json::from_str(r#"{"language":"de"}"#).unwrap();
        assert_eq!(s.language, Language::De);
        let s: Settings = serde_json::from_str(r#"{}"#).unwrap();
        assert_eq!(s.language, Language::System);
    }

    #[test]
    fn the_new_values_use_their_snake_case_names() {
        let s: Settings =
            serde_json::from_str(r#"{"page_rail":"right_hand","barrel_double_press":"two_tools"}"#).unwrap();
        assert_eq!(s.page_rail, PageRailMode::RightHand);
        assert_eq!(s.barrel_double_press, BarrelDoublePress::TwoTools);
    }

    /// Every field of a stored file, as `set_settings` writes it.
    fn stored(extra: Value) -> Value {
        let mut value = json!(Settings::default());
        value.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        value
    }

    #[test]
    fn the_removed_pen_highlighter_loads_as_two_tools_over_pen_and_highlighter() {
        let s = Settings::from_stored(stored(json!({
            "barrel_double_press": "pen_highlighter",
            "barrel_tool_a": "lasso",
            "barrel_tool_b": "text",
        })))
        .expect("a legacy value must not fail the file");
        assert_eq!(s.barrel_double_press, BarrelDoublePress::TwoTools);
        assert_eq!(s.barrel_tool_a, "pen");
        assert_eq!(s.barrel_tool_b, "highlighter");
    }

    #[test]
    fn the_other_settings_survive_the_migration() {
        let s = Settings::from_stored(stored(json!({
            "barrel_double_press": "pen_highlighter",
            "page_rail": "right_hand",
            "pen_pressure": "strong",
            "barrel_button": "eraser",
            "colors": ["#123456"],
            "collab_name": "Ada",
        })))
        .unwrap();
        assert_eq!(s.page_rail, PageRailMode::RightHand);
        assert_eq!(s.pen_pressure, PenPressure::Strong);
        assert_eq!(s.barrel_button, BarrelButton::Eraser);
        assert_eq!(s.colors, vec!["#123456".to_string()]);
        assert_eq!(s.collab_name, "Ada");
    }

    #[test]
    fn other_double_press_values_are_left_alone() {
        let s = Settings::from_stored(stored(json!({
            "barrel_double_press": "two_tools",
            "barrel_tool_a": "text",
            "barrel_tool_b": "eraser",
        })))
        .unwrap();
        assert_eq!(s.barrel_double_press, BarrelDoublePress::TwoTools);
        assert_eq!(s.barrel_tool_a, "text");
        assert_eq!(s.barrel_tool_b, "eraser");

        let s = Settings::from_stored(stored(json!({ "barrel_double_press": "last_tool" }))).unwrap();
        assert_eq!(s.barrel_double_press, BarrelDoublePress::LastTool);
        assert_eq!(s.barrel_tool_a, "pen");
        assert_eq!(s.barrel_tool_b, "lasso");
    }
}
