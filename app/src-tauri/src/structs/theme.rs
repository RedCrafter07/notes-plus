use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use specta::Type;

use super::Settings;

/// The id of the built-in theme: the colours in `mocha.css`.
pub const MOCHA_THEME: &str = "mocha";

/// The ids of every built-in theme: Mocha, and the palettes of
/// `lib/theme/builtinThemes.ts`, which a test here checks against this list.
/// A custom theme may not take one of them, and a `theme` setting that names
/// one is kept.
pub const BUILTIN_THEME_IDS: &[&str] = &[
    MOCHA_THEME,
    "macchiato",
    "frappe",
    "nord",
    "dracula",
    "gruvbox-dark",
    "tokyo-night",
    "true-black",
    "latte",
    "gruvbox-light",
    "solarized-light",
    "rose-pine-dawn",
];

/// Most custom themes kept; the rest are dropped on load.
pub const MAX_CUSTOM_THEMES: usize = 20;

/// Longest name of a custom theme, in characters.
pub const MAX_THEME_NAME_CHARS: usize = 40;

/// Longest id of a custom theme, in characters.
const MAX_THEME_ID_CHARS: usize = 64;

/// The colour tokens a theme may set: the CSS variables of `mocha.css`
/// without their `--`. The editor in `lib/theme/theme.ts` lists the same
/// names, and a test here checks this list against `mocha.css`.
pub const THEME_TOKENS: &[&str] = &[
    "primary",
    "accent",
    "base-1",
    "base-2",
    "base-3",
    "content-1",
    "content-2",
    "content-3",
    "overlay",
    "info",
    "success",
    "warning",
    "destructive",
    "info-content",
    "success-content",
    "warning-content",
    "destructive-content",
    "selection",
    "cursor",
    "cover-red",
    "cover-peach",
    "cover-yellow",
    "cover-green",
    "cover-teal",
    "cover-blue",
    "cover-mauve",
    "cover-pink",
    "cover-content",
];

/// Whether a custom theme sits on a dark or a light base. It also sets the
/// window's `color-scheme`, so scrollbars and form controls follow it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeScheme {
    #[default]
    Dark,
    Light,
}

/// A colour theme the user made: a set of colours over the built-in Mocha ones.
#[derive(Clone, Debug, PartialEq, Type, Serialize, Deserialize)]
pub struct CustomTheme {
    /// Stable id, which `Settings::theme` refers to.
    pub id: String,
    /// The name the user gave it; not translated.
    pub name: String,
    pub scheme: ThemeScheme,
    /// Token name (such as `base-1`) to a `#rrggbb` colour. A token that is
    /// left out keeps its Mocha colour.
    pub colors: HashMap<String, String>,
}

/// Keeps the well-formed themes, the first of each id, at most
/// `MAX_CUSTOM_THEMES` of them. A malformed one is dropped, not the file.
pub fn sanitize_themes(themes: Vec<CustomTheme>) -> Vec<CustomTheme> {
    let mut ids = HashSet::new();
    themes
        .into_iter()
        .filter_map(sanitize_theme)
        .filter(|theme| ids.insert(theme.id.clone()))
        .take(MAX_CUSTOM_THEMES)
        .collect()
}

fn sanitize_theme(theme: CustomTheme) -> Option<CustomTheme> {
    if !valid_id(&theme.id) {
        return None;
    }
    let cleaned: String = theme.name.chars().filter(|c| !c.is_control()).collect();
    let capped: String = cleaned.trim().chars().take(MAX_THEME_NAME_CHARS).collect();
    let name = capped.trim_end();
    let name = if name.is_empty() {
        "Custom theme"
    } else {
        name
    }
    .to_string();
    let colors = theme
        .colors
        .into_iter()
        .filter_map(|(token, hex)| {
            if !THEME_TOKENS.contains(&token.as_str()) {
                return None;
            }
            Some((token, normalize_hex(&hex)?))
        })
        .collect();
    Some(CustomTheme {
        id: theme.id,
        name,
        scheme: theme.scheme,
        colors,
    })
}

/// An id is 1 to 64 letters, digits, `-` or `_`, and not a built-in one.
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.chars().count() <= MAX_THEME_ID_CHARS
        && !BUILTIN_THEME_IDS.contains(&id)
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// `#rrggbb` in lower case, or `None` for anything else (`#abc`, `red`).
fn normalize_hex(hex: &str) -> Option<String> {
    let digits = hex.strip_prefix('#')?;
    if digits.len() == 6 && digits.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(format!("#{}", digits.to_ascii_lowercase()))
    } else {
        None
    }
}

impl Settings {
    /// The settings with well-formed custom themes, and the selected theme
    /// one that exists, built in or custom (otherwise Mocha). Applied on load
    /// and on save.
    pub fn sanitized(mut self) -> Self {
        self.custom_themes = sanitize_themes(self.custom_themes);
        let known = BUILTIN_THEME_IDS.contains(&self.theme.as_str())
            || self.custom_themes.iter().any(|t| t.id == self.theme);
        if !known {
            self.theme = MOCHA_THEME.into();
        }
        self
    }
}

/// Takes the custom themes out of a stored settings object and reads them one
/// by one, so a theme with a bad field is dropped rather than the whole file
/// (which would reset every setting).
pub(super) fn take_custom_themes(value: &mut serde_json::Value) -> Vec<CustomTheme> {
    let Some(map) = value.as_object_mut() else {
        return Vec::new();
    };
    let Some(serde_json::Value::Array(entries)) = map.remove("custom_themes") else {
        return Vec::new();
    };
    entries
        .into_iter()
        .filter_map(|entry| serde_json::from_value(entry).ok())
        .collect()
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn theme(id: &str, colors: &[(&str, &str)]) -> CustomTheme {
        CustomTheme {
            id: id.into(),
            name: "Night".into(),
            scheme: ThemeScheme::Dark,
            colors: colors
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
        }
    }

    /// Reads a stored settings object, as `get_settings` does.
    fn stored(value: Value) -> Settings {
        Settings::from_stored(value).expect("the file must parse")
    }

    #[test]
    fn an_old_settings_file_uses_the_built_in_theme() {
        let s = stored(json!({ "barrel_double_press": "last_tool" }));
        assert_eq!(s.theme, MOCHA_THEME);
        assert!(s.custom_themes.is_empty());
    }

    #[test]
    fn a_theme_survives_a_round_trip_through_the_stored_file() {
        let settings = Settings {
            custom_themes: vec![theme(
                "night",
                &[("base-1", "#101010"), ("primary", "#ff8800")],
            )],
            theme: "night".into(),
            ..Settings::default()
        };
        let back = stored(json!(settings));
        assert_eq!(back.theme, "night");
        assert_eq!(back.custom_themes, settings.custom_themes);
    }

    #[test]
    fn the_scheme_is_stored_in_lower_case() {
        assert_eq!(
            serde_json::to_value(ThemeScheme::Light).unwrap(),
            json!("light")
        );
        assert_eq!(
            serde_json::to_value(ThemeScheme::Dark).unwrap(),
            json!("dark")
        );
    }

    #[test]
    fn unknown_tokens_and_bad_colours_are_dropped() {
        let t = sanitize_themes(vec![theme(
            "night",
            &[
                ("base-1", "#101010"),
                ("nav-bar", "#000000"),
                ("base-2", "blue"),
                ("base-3", "#12345g"),
            ],
        )])
        .remove(0);
        assert_eq!(t.colors.len(), 1);
        assert_eq!(t.colors["base-1"], "#101010");
    }

    #[test]
    fn colours_are_kept_as_lower_case_six_digit_hex() {
        let t = sanitize_themes(vec![theme("night", &[("base-1", "#ABCDEF")])]).remove(0);
        assert_eq!(t.colors["base-1"], "#abcdef");
        let t = sanitize_themes(vec![theme("night", &[("base-1", "#abc")])]).remove(0);
        assert!(t.colors.is_empty(), "three-digit hex is not stored");
        let t = sanitize_themes(vec![theme("night", &[("base-1", "abcdef")])]).remove(0);
        assert!(t.colors.is_empty(), "hex without the # is not stored");
    }

    #[test]
    fn a_theme_with_a_bad_id_is_dropped() {
        let long = "a".repeat(65);
        let themes = vec![
            theme("", &[]),
            theme("mocha", &[]),
            theme("a b", &[]),
            theme("../x", &[]),
            theme(&long, &[]),
            theme("ok-1_x", &[]),
        ];
        let kept: Vec<String> = sanitize_themes(themes).into_iter().map(|t| t.id).collect();
        assert_eq!(kept, vec!["ok-1_x".to_string()]);
    }

    #[test]
    fn duplicate_ids_keep_the_first_theme() {
        let mut second = theme("night", &[]);
        second.name = "Second".into();
        let kept = sanitize_themes(vec![theme("night", &[]), second]);
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].name, "Night");
    }

    #[test]
    fn at_most_twenty_themes_are_kept() {
        let themes: Vec<CustomTheme> = (0..25).map(|i| theme(&format!("t{i}"), &[])).collect();
        let kept = sanitize_themes(themes);
        assert_eq!(kept.len(), MAX_CUSTOM_THEMES);
        assert_eq!(kept[0].id, "t0");
    }

    #[test]
    fn names_are_trimmed_and_capped_in_characters() {
        let mut long = theme("night", &[]);
        long.name = format!("  {}  ", "é".repeat(50));
        let name = sanitize_themes(vec![long]).remove(0).name;
        assert_eq!(name.chars().count(), MAX_THEME_NAME_CHARS);
        assert!(name.chars().all(|c| c == 'é'));

        let mut blank = theme("night", &[]);
        blank.name = "   ".into();
        assert_eq!(sanitize_themes(vec![blank]).remove(0).name, "Custom theme");
    }

    #[test]
    fn a_selected_theme_that_is_gone_falls_back_to_mocha() {
        let s = Settings {
            theme: "gone".into(),
            custom_themes: vec![theme("night", &[])],
            ..Settings::default()
        };
        assert_eq!(s.sanitized().theme, MOCHA_THEME);

        let s = Settings {
            theme: "night".into(),
            custom_themes: vec![theme("night", &[])],
            ..Settings::default()
        };
        assert_eq!(s.sanitized().theme, "night");
    }

    #[test]
    fn a_built_in_theme_stays_selected_without_a_custom_entry() {
        let s = Settings {
            theme: "nord".into(),
            ..Settings::default()
        };
        assert_eq!(s.sanitized().theme, "nord");
    }

    #[test]
    fn a_custom_theme_cannot_take_a_built_in_id() {
        let kept = sanitize_themes(vec![theme("nord", &[]), theme("latte", &[]), theme("night", &[])]);
        let ids: Vec<&str> = kept.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids, vec!["night"]);
    }

    /// The built-in ids are the ones `lib/theme/builtinThemes.ts` lists (with
    /// Mocha, which has no entry there because its colours are `mocha.css`).
    #[test]
    fn the_built_in_themes_are_the_ones_the_editor_lists() {
        let ts = include_str!("../../../src/lib/theme/builtinThemes.ts");
        let listed: Vec<&str> = ts
            .lines()
            .filter_map(|line| line.trim().strip_prefix("id: \"")?.strip_suffix("\","))
            .collect();
        assert_eq!(listed.len(), 11, "the table lists eleven themes besides Mocha");
        let mut expected = vec![MOCHA_THEME];
        expected.extend(listed);
        expected.sort_unstable();
        let mut ids = BUILTIN_THEME_IDS.to_vec();
        ids.sort_unstable();
        assert_eq!(ids, expected);
    }

    /// A theme with a field the code does not know (a bad scheme) is dropped
    /// alone; the other settings and themes load.
    #[test]
    fn one_malformed_theme_does_not_reset_the_other_settings() {
        let s = stored(json!({
            "pen_pressure": "strong",
            "theme": "good",
            "custom_themes": [
                { "id": "bad", "name": "Bad", "scheme": "blue", "colors": {} },
                { "id": "good", "name": "Good", "scheme": "light", "colors": { "base-1": "#ffffff" } },
            ],
        }));
        assert_eq!(s.pen_pressure, crate::structs::PenPressure::Strong);
        assert_eq!(s.custom_themes.len(), 1);
        assert_eq!(s.custom_themes[0].id, "good");
        assert_eq!(s.custom_themes[0].scheme, ThemeScheme::Light);
        assert_eq!(s.theme, "good");
    }

    /// The tokens are exactly the colour variables of `mocha.css`, so a new
    /// colour added there cannot be left out of the themes (or the reverse).
    #[test]
    fn the_tokens_are_the_variables_of_mocha_css() {
        let css = include_str!("../../../src/mocha.css");
        let mut declared: Vec<&str> = css
            .lines()
            .filter_map(|line| line.trim().strip_prefix("--"))
            .filter_map(|rest| rest.split(':').next())
            .collect();
        declared.sort_unstable();
        let mut tokens = THEME_TOKENS.to_vec();
        tokens.sort_unstable();
        assert_eq!(declared, tokens);
    }
}
