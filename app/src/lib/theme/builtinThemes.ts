import type { ThemeScheme } from "#lib/tauri/bindings.ts";

/*
 * The built-in colour themes besides Mocha, which is `mocha.css` (see
 * theme.ts). Each is a palette's official colours, mapped the way Mocha is:
 * base-1 the panels, base-2 a deeper recessed surface, base-3 the desk behind
 * the pages; content-1..3 the text levels; primary the palette's signature
 * accent; status colours from its hues, with a dark or light `-content`; and
 * the cover colours from its coloured hues. Where a palette has no colour for a
 * token, a derived one is used, and where an official colour fails the
 * contrast checks of theme.ts it is nudged; the comment on the line says so.
 *
 * The ids are stored in the settings and listed in Rust (`BUILTIN_THEME_IDS`
 * in structs/theme.rs, checked against this file by a test), so keep them in
 * step. Built-in themes are read-only: a user duplicates one to change it.
 */

export interface BuiltinTheme {
  /** The id the settings store as `theme`. */
  readonly id: string;
  /** The palette's name. A proper name, so it is not translated. */
  readonly name: string;
  readonly scheme: ThemeScheme;
  /** Every token of `THEME_TOKENS`, as `#rrggbb`. */
  readonly colors: Readonly<Record<string, string>>;
}

export const BUILTIN_THEMES: readonly BuiltinTheme[] = [
  {
    id: "macchiato",
    name: "Catppuccin Macchiato",
    scheme: "dark",
    colors: {
      "base-1": "#24273a", // Base
      "base-2": "#1e2030", // Mantle
      "base-3": "#181926", // Crust
      overlay: "#6e738d", // Overlay 0
      "content-1": "#cad3f5", // Text
      "content-2": "#b8c0e0", // Subtext 1
      "content-3": "#a5adcb", // Subtext 0
      primary: "#c6a0f6", // Mauve
      accent: "#f4dbd6", // Rosewater
      cursor: "#f4dbd6", // Rosewater
      selection: "#939ab7", // Overlay 2
      info: "#8aadf4", // Blue
      "info-content": "#181926", // Crust
      success: "#a6da95", // Green
      "success-content": "#181926",
      warning: "#eed49f", // Yellow
      "warning-content": "#181926",
      destructive: "#ed8796", // Red
      "destructive-content": "#181926",
      "cover-red": "#ed8796", // Red
      "cover-peach": "#f5a97f", // Peach
      "cover-yellow": "#eed49f", // Yellow
      "cover-green": "#a6da95", // Green
      "cover-teal": "#8bd5ca", // Teal
      "cover-blue": "#8aadf4", // Blue
      "cover-mauve": "#c6a0f6", // Mauve
      "cover-pink": "#f5bde6", // Pink
      "cover-content": "#181926", // Crust
    },
  },
  {
    id: "frappe",
    name: "Catppuccin Frappé",
    scheme: "dark",
    colors: {
      "base-1": "#303446", // Base
      "base-2": "#292c3c", // Mantle
      "base-3": "#232634", // Crust
      overlay: "#737994", // Overlay 0
      "content-1": "#c6d0f5", // Text
      "content-2": "#b5bfe2", // Subtext 1
      "content-3": "#a5adce", // Subtext 0
      primary: "#ca9ee6", // Mauve
      accent: "#f2d5cf", // Rosewater
      cursor: "#f2d5cf", // Rosewater
      selection: "#949cbb", // Overlay 2
      info: "#8caaee", // Blue
      "info-content": "#232634", // Crust
      success: "#a6d189", // Green
      "success-content": "#232634",
      warning: "#e5c890", // Yellow
      "warning-content": "#232634",
      destructive: "#e78284", // Red
      "destructive-content": "#232634",
      "cover-red": "#e78284", // Red
      "cover-peach": "#ef9f76", // Peach
      "cover-yellow": "#e5c890", // Yellow
      "cover-green": "#a6d189", // Green
      "cover-teal": "#81c8be", // Teal
      "cover-blue": "#8caaee", // Blue
      "cover-mauve": "#ca9ee6", // Mauve
      "cover-pink": "#f4b8e4", // Pink
      "cover-content": "#232634", // Crust
    },
  },
  {
    id: "nord",
    name: "Nord",
    scheme: "dark",
    colors: {
      "base-1": "#3b4252", // nord1
      "base-2": "#2e3440", // nord0
      "base-3": "#272c36", // derived: Nord has no tone under nord0
      overlay: "#4c566a", // nord3
      "content-1": "#eceff4", // nord6
      "content-2": "#e5e9f0", // nord5
      "content-3": "#d8dee9", // nord4
      primary: "#88c0d0", // nord8
      accent: "#8fbcbb", // nord7
      cursor: "#eceff4", // nord6
      selection: "#434c5e", // nord2
      info: "#81a1c1", // nord9
      "info-content": "#2e3440", // nord0
      success: "#a3be8c", // nord14
      "success-content": "#2e3440",
      warning: "#ebcb8b", // nord13
      "warning-content": "#2e3440",
      destructive: "#bf616a", // nord11
      "destructive-content": "#000000", // nudged: nord0 text on nord11 is under 4.5:1
      "cover-red": "#bf616a", // nord11
      "cover-peach": "#d08770", // nord12
      "cover-yellow": "#ebcb8b", // nord13
      "cover-green": "#a3be8c", // nord14
      "cover-teal": "#8fbcbb", // nord7
      "cover-blue": "#81a1c1", // nord9
      "cover-mauve": "#b48ead", // nord15
      "cover-pink": "#d0a0b8", // derived: between nord15 and nord11
      "cover-content": "#000000",
    },
  },
  {
    id: "dracula",
    name: "Dracula",
    scheme: "dark",
    colors: {
      "base-1": "#282a36", // Background
      "base-2": "#21222c", // Darker background
      "base-3": "#191a21", // Darkest background
      overlay: "#6272a4", // Comment
      "content-1": "#f8f8f2", // Foreground
      "content-2": "#d8d8d2", // derived: Foreground, dimmed
      "content-3": "#8a94c2", // nudged: Comment, lightened to 4.5:1 on Background
      primary: "#bd93f9", // Purple
      accent: "#ff79c6", // Pink
      cursor: "#f8f8f2", // Foreground
      selection: "#44475a", // Current Line
      info: "#8be9fd", // Cyan
      "info-content": "#282a36",
      success: "#50fa7b", // Green
      "success-content": "#282a36",
      warning: "#f1fa8c", // Yellow
      "warning-content": "#282a36",
      destructive: "#ff5555", // Red
      "destructive-content": "#282a36",
      "cover-red": "#ff5555", // Red
      "cover-peach": "#ffb86c", // Orange
      "cover-yellow": "#f1fa8c", // Yellow
      "cover-green": "#50fa7b", // Green
      "cover-teal": "#5fd7b6", // derived: between Green and Cyan
      "cover-blue": "#8be9fd", // Cyan (Dracula has no blue)
      "cover-mauve": "#bd93f9", // Purple
      "cover-pink": "#ff79c6", // Pink
      "cover-content": "#000000", // black reads on every cover better than Background
    },
  },
  {
    id: "gruvbox-dark",
    name: "Gruvbox Dark",
    scheme: "dark",
    colors: {
      "base-1": "#282828", // bg0
      "base-2": "#1d2021", // bg0_h
      "base-3": "#141617", // derived: darker than bg0_h
      overlay: "#928374", // gray
      "content-1": "#ebdbb2", // fg1
      "content-2": "#d5c4a1", // fg2
      "content-3": "#a89984", // fg4
      primary: "#fe8019", // bright orange
      accent: "#fabd2f", // bright yellow
      cursor: "#ebdbb2", // fg1
      selection: "#665c54", // bg3
      info: "#83a598", // bright blue
      "info-content": "#1d2021",
      success: "#b8bb26", // bright green
      "success-content": "#1d2021",
      warning: "#fabd2f", // bright yellow
      "warning-content": "#1d2021",
      destructive: "#fb4934", // bright red
      "destructive-content": "#1d2021",
      "cover-red": "#fb4934", // bright red
      "cover-peach": "#fe8019", // bright orange
      "cover-yellow": "#fabd2f", // bright yellow
      "cover-green": "#b8bb26", // bright green
      "cover-teal": "#8ec07c", // bright aqua
      "cover-blue": "#83a598", // bright blue
      "cover-mauve": "#b16286", // purple
      "cover-pink": "#d3869b", // bright purple
      "cover-content": "#000000", // black: reads on every cover better than bg0_h
    },
  },
  {
    id: "tokyo-night",
    name: "Tokyo Night",
    scheme: "dark",
    colors: {
      "base-1": "#1a1b26", // Background
      "base-2": "#16161e", // Background dark
      "base-3": "#101018", // derived: darker than Background dark
      overlay: "#565f89", // Comment
      "content-1": "#c0caf5", // Foreground
      "content-2": "#a9b1d6", // Foreground dark
      "content-3": "#7982a9", // derived: Comment, lightened to 4.5:1 on Background
      primary: "#7aa2f7", // Blue
      accent: "#ff9e64", // Orange
      cursor: "#c0caf5", // Foreground
      selection: "#3d59a1", // Blue 0
      info: "#7dcfff", // Cyan
      "info-content": "#1a1b26",
      success: "#9ece6a", // Green
      "success-content": "#1a1b26",
      warning: "#e0af68", // Yellow
      "warning-content": "#1a1b26",
      destructive: "#f7768e", // Red
      "destructive-content": "#1a1b26",
      "cover-red": "#f7768e", // Red
      "cover-peach": "#ff9e64", // Orange
      "cover-yellow": "#e0af68", // Yellow
      "cover-green": "#9ece6a", // Green
      "cover-teal": "#73daca", // Teal
      "cover-blue": "#7aa2f7", // Blue
      "cover-mauve": "#bb9af7", // Magenta
      "cover-pink": "#ff9ac9", // derived: pink between Magenta and Red
      "cover-content": "#1a1b26",
    },
  },
  {
    id: "true-black",
    name: "True black",
    scheme: "dark",
    // Not a palette: pure black behind the pages and barely lifted panels, for
    // OLED screens; the accents are Mocha's.
    colors: {
      "base-1": "#0d0d0d",
      "base-2": "#050505",
      "base-3": "#000000",
      overlay: "#6b6b6b",
      "content-1": "#ececec",
      "content-2": "#c2c2c2",
      "content-3": "#9c9c9c",
      primary: "#cba6f7",
      accent: "#f5e0dc",
      cursor: "#f5e0dc",
      selection: "#8a8a8a",
      info: "#89b4fa",
      "info-content": "#000000",
      success: "#a6e3a1",
      "success-content": "#000000",
      warning: "#f9e2af",
      "warning-content": "#000000",
      destructive: "#f38ba8",
      "destructive-content": "#000000",
      "cover-red": "#f38ba8",
      "cover-peach": "#fab387",
      "cover-yellow": "#f9e2af",
      "cover-green": "#a6e3a1",
      "cover-teal": "#94e2d5",
      "cover-blue": "#89b4fa",
      "cover-mauve": "#cba6f7",
      "cover-pink": "#f5c2e7",
      "cover-content": "#000000",
    },
  },
  {
    id: "latte",
    name: "Catppuccin Latte",
    scheme: "light",
    colors: {
      "base-1": "#eff1f5", // Base
      "base-2": "#e6e9ef", // Mantle
      "base-3": "#dce0e8", // Crust
      overlay: "#9ca0b0", // Overlay 0
      "content-1": "#4c4f69", // Text
      "content-2": "#5c5f77", // Subtext 1
      "content-3": "#6a6d82", // nudged: Subtext 0, darkened to 4.5:1 on Base
      primary: "#8839ef", // Mauve
      accent: "#dc8a78", // Rosewater
      cursor: "#4c4f69", // Text: Rosewater is too faint on a light base
      selection: "#acb0be", // Surface 2
      info: "#1e66f5", // Blue
      "info-content": "#ffffff",
      success: "#40a02b", // Green
      "success-content": "#000000", // no Latte colour is dark enough for text on Green
      warning: "#df8e1d", // Yellow
      "warning-content": "#000000",
      destructive: "#d20f39", // Red
      "destructive-content": "#ffffff",
      "cover-red": "#d20f39", // Red
      "cover-peach": "#fe640b", // Peach
      "cover-yellow": "#df8e1d", // Yellow
      "cover-green": "#40a02b", // Green
      "cover-teal": "#179299", // Teal
      "cover-blue": "#1e66f5", // Blue
      "cover-mauve": "#8839ef", // Mauve
      "cover-pink": "#ea76cb", // Pink
      "cover-content": "#000000",
    },
  },
  {
    id: "gruvbox-light",
    name: "Gruvbox Light",
    scheme: "light",
    colors: {
      "base-1": "#fbf1c7", // bg0
      "base-2": "#ebdbb2", // bg1
      "base-3": "#d5c4a1", // bg2
      overlay: "#928374", // gray
      "content-1": "#3c3836", // fg1
      "content-2": "#504945", // fg2
      "content-3": "#786b61", // nudged: fg4, darkened to 4.5:1 on bg0
      primary: "#af3a03", // faded orange
      accent: "#9d0006", // faded red
      cursor: "#3c3836", // fg1
      selection: "#bdae93", // bg3
      info: "#076678", // faded blue
      "info-content": "#fbf1c7",
      success: "#74700d", // nudged: faded green, darkened for its text
      "success-content": "#fbf1c7",
      warning: "#ba7915", // nudged: faded yellow, lightened for its text
      "warning-content": "#1d2021",
      destructive: "#9d0006", // faded red
      "destructive-content": "#fbf1c7",
      "cover-red": "#9d0006", // faded red
      "cover-peach": "#af3a03", // faded orange
      "cover-yellow": "#b57614", // faded yellow
      "cover-green": "#79740e", // faded green
      "cover-teal": "#427b58", // faded aqua
      "cover-blue": "#076678", // faded blue
      "cover-mauve": "#8f3f71", // faded purple
      "cover-pink": "#b16286", // purple
      "cover-content": "#fbf1c7",
    },
  },
  {
    id: "solarized-light",
    name: "Solarized Light",
    scheme: "light",
    colors: {
      "base-1": "#fdf6e3", // base3
      "base-2": "#eee8d5", // base2
      "base-3": "#e4dcc4", // derived: deeper than base2
      overlay: "#93a1a1", // base1
      "content-1": "#073642", // base02
      "content-2": "#4f646b", // nudged: base01, darkened to 4.5:1 on all three surfaces
      "content-3": "#5f747b", // nudged: base00, darkened to 4.5:1 on base3
      primary: "#2076b2", // nudged: blue, darkened to 4.5:1 on base3
      accent: "#cb4b16", // orange
      cursor: "#073642", // base02
      selection: "#93a1a1", // base1
      info: "#2076b2", // nudged: blue, as primary
      "info-content": "#fdf6e3",
      success: "#859900", // green
      "success-content": "#002b36", // base03
      warning: "#b58900", // yellow
      "warning-content": "#002b36",
      destructive: "#da2825", // nudged: red, darkened for its text
      "destructive-content": "#fdf6e3",
      "cover-red": "#dc322f", // red
      "cover-peach": "#cb4b16", // orange
      "cover-yellow": "#b58900", // yellow
      "cover-green": "#859900", // green
      "cover-teal": "#2aa198", // cyan
      "cover-blue": "#268bd2", // blue
      "cover-mauve": "#6c71c4", // violet
      "cover-pink": "#d33682", // magenta
      "cover-content": "#000000", // the base is under 3:1 on yellow and green
    },
  },
  {
    id: "rose-pine-dawn",
    name: "Rosé Pine Dawn",
    scheme: "light",
    colors: {
      "base-1": "#faf4ed", // base
      "base-2": "#f2e9e1", // overlay
      "base-3": "#dfdad9", // highlight med
      overlay: "#9893a5", // muted
      "content-1": "#575279", // text
      "content-2": "#5f5a7a", // nudged: subtle, darkened to 4.5:1 on all three surfaces
      "content-3": "#6e6a86", // nudged: muted, darkened to 4.5:1 on base
      primary: "#7e649b", // nudged: iris, darkened to 4.5:1 on base
      accent: "#d7827e", // rose
      cursor: "#575279", // text
      selection: "#cecacd", // highlight high
      info: "#286983", // pine
      "info-content": "#faf4ed",
      success: "#56949f", // foam
      "success-content": "#232136", // derived: the darkest tone of Rosé Pine (Moon's base)
      warning: "#ea9d34", // gold
      "warning-content": "#232136",
      destructive: "#ad546d", // nudged: love, darkened for its text
      "destructive-content": "#faf4ed",
      "cover-red": "#b4637a", // love
      "cover-peach": "#d7827e", // rose
      "cover-yellow": "#ea9d34", // gold
      "cover-green": "#6b9a6b", // derived: Rosé Pine has no green
      "cover-teal": "#56949f", // foam
      "cover-blue": "#286983", // pine
      "cover-mauve": "#907aa9", // iris
      "cover-pink": "#c4789a", // derived: between love and iris
      "cover-content": "#000000", // black: the light base is under 3:1 on gold and foam
    },
  },
];
