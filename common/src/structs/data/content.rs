use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Point {
    pub x: f32,
    pub y: f32,
    pub pressure: f32,
}

/// A link from ink, text or an image to a page or a note (since format v11).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct BlockLink {
    /// Shared by the blocks linked in one action, so they get one button.
    pub id: String,
    /// The target note's `Meta.id`. Absent means the note the block is in.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// The target page's id. Absent means the note as a whole.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<String>,
    /// A snapshot of the target's name, shown only when the target is gone.
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Stroke {
    pub id: String,
    pub points: Vec<Point>,
    pub color: String,
    pub thickness: f32,
    /// 1.0 for ink; highlighters use a lower value.
    pub opacity: f32,
    /// The points are already the smoothed centre line, so they are drawn as
    /// they are instead of being smoothed again. Set on the pieces the eraser
    /// leaves: smoothing a piece afresh from its cut would bend it away from
    /// where the ink was. Absent for strokes as drawn. (An `Option` so that
    /// specta types it as optional; `Some(false)` means the same as `None`.)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub smoothed: Option<bool>,
    /// How much pen pressure changes the width (the outline's `thinning`,
    /// 0..1), as set when the stroke was drawn, so changing the
    /// setting later does not alter existing ink. Absent means 0: even width.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thinning: Option<f32>,
    /// Colour filling a closed shape (rectangle, ellipse, triangle), drawn
    /// behind its outline. Absent: not filled. Only closed strokes get one;
    /// the eraser drops it from the pieces it leaves.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill: Option<String>,
    /// Opacity of `fill` (0..1). Absent means 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill_opacity: Option<f32>,
    /// The link this ink points to (since format v11). Absent: not linked.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link: Option<BlockLink>,
}

fn is_false(b: &bool) -> bool {
    !*b
}

/// Horizontal alignment for a [`TextBlock`] (since format v10).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TextAlign {
    Left,
    Center,
    Right,
}

/// A styled span within a [`TextBlock`] (since format v10).
/// Unset `color` / `font_size` / `font_family` inherit from the parent block.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
pub struct TextRun {
    pub text: String,
    #[serde(default, skip_serializing_if = "is_false")]
    pub bold: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub italic: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub underline: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub strikethrough: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_size: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_family: Option<String>,
    /// The run is an inline formula: `text` is its LaTeX source. Only `color`
    /// and `font_size` apply to it (since format v11).
    #[serde(default, skip_serializing_if = "is_false")]
    pub math: bool,
}

/// A block of text, wrapped to `width`. `(x, y)` is the top-left corner.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TextBlock {
    pub id: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub text: String,
    pub font_size: f32,
    pub color: String,
    /// Clockwise rotation around the block's centre, in radians (since format v9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f32>,
    /// Font family key (e.g. `"sans"`, `"serif"`, `"mono"`, `"display"`, `"handwriting"`).
    /// Absent means the default sans font (since format v10).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_family: Option<String>,
    /// Horizontal alignment; absent means left (since format v10).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub align: Option<TextAlign>,
    /// Optional inline rich-text runs; `text` still holds the concatenated plain text
    /// for search and fallback (since format v10).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runs: Option<Vec<TextRun>>,
    /// The link this text points to (since format v11). Absent: not linked.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link: Option<BlockLink>,
}

/// Normalized crop rectangle (`0.0..=1.0` along each axis of the source image).
/// Absent means the full uncropped image.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq)]
pub struct CropRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

/// An image placed on the page. `asset` is an attachment id (`assets/<id>` in the archive).
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ImageBlock {
    pub id: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub asset: String,
    /// Non-destructive crop of the source image (normalized `0..1`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub crop: Option<CropRect>,
    /// Clockwise rotation around the image's centre, in radians (since format v9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f32>,
    /// Horizontal mirror in local image space, before `rotation` (since format v9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flip_x: Option<bool>,
    /// Vertical mirror in local image space, before `rotation` (since format v9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flip_y: Option<bool>,
    /// The link this image points to (since format v11). Absent: not linked.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link: Option<BlockLink>,
}

/// Opaque tape over part of a page, tapped to reveal (since format v11). It is
/// drawn above every layer of its page, and its layer decides only visibility
/// and locking. `card_id` is its flashcard identity: moves, resizes and
/// recolours keep it, and every copy gets a new one.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TapeBlock {
    pub id: String,
    pub card_id: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    /// Clockwise rotation around the centre, in radians (as `ImageBlock`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f32>,
    pub color: String,
}

/// A formula typeset from LaTeX (since format v11). `(x, y)` is the top-left
/// corner of its box. `width` and `height` are the box as typeset at the last
/// edit, so bounds, culling and the lasso never need the typesetting engine.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct MathBlock {
    pub id: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub latex: String,
    /// One em, in content units.
    pub font_size: f32,
    pub color: String,
    /// Clockwise rotation around the centre, in radians (as `ImageBlock`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f32>,
    /// Inline style. Absent means display style.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inline: Option<bool>,
}

/// Internally tagged so TypeScript sees a discriminated union:
/// `{ type: "Stroke", id, points, ... } | { type: "Text", ... } | ...`
/// Every variant carries its own `id`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(tag = "type")]
pub enum Block {
    Stroke(Stroke),
    Text(TextBlock),
    Image(ImageBlock),
    Tape(TapeBlock),
    Math(MathBlock),
}

impl Block {
    pub fn id(&self) -> &str {
        match self {
            Block::Stroke(s) => &s.id,
            Block::Text(t) => &t.id,
            Block::Image(i) => &i.id,
            Block::Tape(t) => &t.id,
            Block::Math(m) => &m.id,
        }
    }

    /// The link this block points to, if any. Tapes and formulas take none.
    pub fn link(&self) -> Option<&BlockLink> {
        match self {
            Block::Stroke(s) => s.link.as_ref(),
            Block::Text(t) => t.link.as_ref(),
            Block::Image(i) => i.link.as_ref(),
            Block::Tape(_) | Block::Math(_) => None,
        }
    }

    /// The asset this block references, if any.
    pub fn asset(&self) -> Option<&str> {
        match self {
            Block::Image(i) => Some(&i.asset),
            Block::Stroke(_) | Block::Text(_) | Block::Tape(_) | Block::Math(_) => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum BackgroundPattern {
    Dots,
    Lines,
    Squares,
    /// Triangle grid for 3D sketches (since format v6).
    Isometric,
    /// Music staves: five lines a third of the spacing apart.
    Staff,
    /// Ruled, with a cue column on the left and a summary area at the bottom.
    Cornell,
    /// Ruled, with a red margin line on the left.
    Margin,
    /// Weekly planner: seven day boxes plus a notes box (since format v8).
    Weekly,
}

/// What a layer renders. Absent (`None`) means `Content`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum LayerKind {
    /// Regular drawing layer holding strokes, text and images.
    Content,
    /// Renders the page's ruling/pattern (`Page.pattern`, `pattern_scale`, `pattern_color`).
    Pattern,
    /// Renders the page's imported PDF background (`Page.background_asset`, `background_crop`).
    Pdf,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Layer {
    pub id: String,
    pub blocks: Vec<Block>,
    pub visible: bool,
    pub locked: bool,
    pub name: String,
    /// Kind of layer (absent = regular content layer; since format v9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<LayerKind>,
}

impl Layer {
    pub fn new(name: String) -> Self {
        Self {
            name,
            ..Layer::default()
        }
    }

    pub fn pattern() -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            blocks: Vec::new(),
            visible: true,
            locked: true,
            name: "Background".to_string(),
            kind: Some(LayerKind::Pattern),
        }
    }

    pub fn pdf() -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            blocks: Vec::new(),
            visible: true,
            locked: true,
            name: "PDF".to_string(),
            kind: Some(LayerKind::Pdf),
        }
    }
}

impl Default for Layer {
    fn default() -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            blocks: Vec::new(),
            visible: true,
            locked: false,
            name: "Layer 1".to_string(),
            kind: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum Orientation {
    Portrait,
    Landscape,
}

/// A rectangle on a page that is exported as one output page, e.g. "this part
/// of my infinite canvas as A4". `format` is a page format id ("a4", "letter",
/// "16:9", ...) whose ratio the rectangle keeps, or "free" for any ratio.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ExportRegion {
    pub id: String,
    pub name: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub format: String,
    pub orientation: Orientation,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Page {
    /// Unique within the note. Stable across edits, unlike the page object
    /// in the frontend, which is replaced on every structural change.
    pub id: String,
    pub layers: Vec<Layer>,
    pub width: f32,
    pub height: f32,
    pub pattern: Option<BackgroundPattern>,
    pub pattern_scale: u16,
    pub background_color: String,
    pub pattern_color: String,
    pub name: String,
    /// An image drawn under the page content, e.g. an imported PDF page.
    /// Attachment id (`assets/<id>` in the archive).
    pub background_asset: Option<String>,
    /// Export regions on this page, in export order.
    pub regions: Vec<ExportRegion>,
    /// The section the page belongs to. A section is a run of consecutive
    /// pages with the same section id; each of them carries the name, so a
    /// section change is a change of the `pages` array (and undoable like
    /// one). Pages before the first section have none.
    pub section: Option<PageSection>,
    /// When the page was added (ms since 1970, the time a lecture was
    /// written), shown on the page with the `page_dates` setting. Copies of
    /// a page get their own; pages moved or pasted keep it. Absent on pages
    /// from before it was recorded.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<f64>,
    /// Starred, to jump to it from the bookmarks list. Absent means not.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bookmarked: Option<bool>,
    /// The text of the imported PDF page in `background_asset`, read at
    /// import, so search finds it (the page itself is stored as an image).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background_text: Option<String>,
    /// Non-destructive crop of `background_asset` (normalized `0..1`; since format v9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background_crop: Option<CropRect>,
}

/// A named group of consecutive pages, e.g. one lecture or chapter.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
pub struct PageSection {
    pub id: String,
    pub name: String,
}

/// A4 at 96 CSS pixels per inch (210 x 297 mm).
// 192 units per inch (see `pageFormats.ts`).
pub const A4_WIDTH: f32 = 1587.0;
pub const A4_HEIGHT: f32 = 2245.0;

impl Page {
    pub fn new(
        name: String,
        width: f32,
        height: f32,
        pattern: Option<BackgroundPattern>,
        pattern_scale: u16,
        pattern_color: String,
        background_color: String,
    ) -> Self {
        Self {
            id: new_id(),
            layers: Vec::new(),
            name,
            width,
            height,
            pattern,
            pattern_scale,
            pattern_color,
            background_color,
            background_asset: None,
            regions: Vec::new(),
            section: None,
            created_at: Some(now_ms()),
            bookmarked: None,
            background_text: None,
            background_crop: None,
        }
    }

    pub fn is_infinite(&self) -> bool {
        self.width < 0.0 || self.height < 0.0
    }

    /// Every attachment id the page refers to: its PDF background and the
    /// images on its layers. A note's attachments are the union over its
    /// pages, so this is the one place that knows what a page holds.
    pub fn used_assets(&self) -> BTreeSet<String> {
        let mut used = BTreeSet::new();
        if let Some(a) = &self.background_asset {
            used.insert(a.clone());
        }
        for layer in &self.layers {
            for block in &layer.blocks {
                if let Some(a) = block.asset() {
                    used.insert(a.to_string());
                }
            }
        }
        used
    }
}

impl Default for Page {
    fn default() -> Self {
        Self {
            id: new_id(),
            layers: vec![Layer::pattern(), Layer::default()],
            name: "Page 1".to_string(),
            // A negative width or height means the page is infinite.
            width: A4_WIDTH,
            height: A4_HEIGHT,
            pattern: None,
            pattern_scale: 48,
            pattern_color: String::from("#dddddd"),
            background_color: String::from("#ffffff"),
            background_asset: None,
            regions: Vec::new(),
            section: None,
            created_at: Some(now_ms()),
            bookmarked: None,
            background_text: None,
            background_crop: None,
        }
    }
}

fn now_ms() -> f64 {
    chrono::Utc::now().timestamp_millis().max(0) as f64
}

fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Content {
    pub pages: Vec<Page>,
}

impl Content {
    pub fn new() -> Self {
        Self {
            pages: vec![Page::default()],
        }
    }
}

impl Default for Content {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) fn image(id: &str, asset: &str) -> Block {
        Block::Image(ImageBlock {
            id: id.into(),
            x: 0.0,
            y: 0.0,
            width: 10.0,
            height: 10.0,
            asset: asset.into(),
            crop: None,
            rotation: None,
            flip_x: None,
            flip_y: None,
            link: None,
        })
    }

    fn text(id: &str) -> Block {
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
            link: None,
        })
    }

    fn link(page: Option<&str>) -> BlockLink {
        BlockLink {
            id: "group".into(),
            note: None,
            page: page.map(str::to_string),
            label: "Notes · Page 2".into(),
        }
    }

    #[test]
    fn v11_blocks_round_trip_and_absent_fields_stay_absent() {
        let stroke = Block::Stroke(Stroke {
            id: "s".into(),
            points: vec![Point {
                x: 1.0,
                y: 2.0,
                pressure: 0.5,
            }],
            color: "#000000".into(),
            thickness: 2.0,
            opacity: 1.0,
            smoothed: None,
            thinning: None,
            fill: None,
            fill_opacity: None,
            link: Some(link(Some("p2"))),
        });
        let tape = Block::Tape(TapeBlock {
            id: "k".into(),
            card_id: "card".into(),
            x: 0.0,
            y: 0.0,
            width: 40.0,
            height: 200.0,
            rotation: Some(0.5),
            color: "#ff0000".into(),
        });
        let math = Block::Math(MathBlock {
            id: "m".into(),
            x: 5.0,
            y: 6.0,
            width: 80.0,
            height: 30.0,
            latex: r"\frac{a}{b}".into(),
            font_size: 24.0,
            color: "#000000".into(),
            rotation: None,
            inline: Some(true),
        });
        let text = Block::Text(TextBlock {
            id: "t".into(),
            x: 0.0,
            y: 0.0,
            width: 10.0,
            text: "E=mc2".into(),
            font_size: 12.0,
            color: "#000000".into(),
            rotation: None,
            font_family: None,
            align: None,
            runs: Some(vec![
                TextRun {
                    text: "E=".into(),
                    bold: false,
                    italic: false,
                    underline: false,
                    strikethrough: false,
                    color: None,
                    font_size: None,
                    font_family: None,
                    math: false,
                },
                TextRun {
                    text: r"mc^2".into(),
                    bold: false,
                    italic: false,
                    underline: false,
                    strikethrough: false,
                    color: None,
                    font_size: None,
                    font_family: None,
                    math: true,
                },
            ]),
            link: Some(link(None)),
        });
        let page = Page {
            layers: vec![Layer {
                blocks: vec![stroke, tape, math, text],
                ..Layer::default()
            }],
            ..Page::default()
        };

        let json = serde_json::to_value(&page).unwrap();
        let back: Page = serde_json::from_value(json.clone()).unwrap();
        assert_eq!(serde_json::to_value(&back).unwrap(), json);
        let blocks = &back.layers[0].blocks;
        assert_eq!(blocks[0].link().unwrap().page.as_deref(), Some("p2"));
        assert!(blocks[1].link().is_none() && blocks[2].link().is_none());
        assert_eq!(blocks[1].id(), "k");
        assert_eq!(blocks[2].id(), "m");
        assert!(blocks[1].asset().is_none() && blocks[2].asset().is_none());
        assert_eq!(blocks[3].link().unwrap().note, None);

        // Plain blocks write no link key, and no math key on a plain run.
        let plain = serde_json::to_string(&text_block_without_link()).unwrap();
        assert!(
            !plain.contains("link") && !plain.contains("math"),
            "{plain}"
        );
    }

    fn text_block_without_link() -> Block {
        Block::Text(TextBlock {
            id: "t".into(),
            x: 0.0,
            y: 0.0,
            width: 10.0,
            text: "plain".into(),
            font_size: 12.0,
            color: "#000000".into(),
            rotation: None,
            font_family: None,
            align: None,
            runs: Some(vec![TextRun {
                text: "plain".into(),
                bold: false,
                italic: false,
                underline: false,
                strikethrough: false,
                color: None,
                font_size: None,
                font_family: None,
                math: false,
            }]),
            link: None,
        })
    }

    #[test]
    fn a_page_uses_each_image_asset_once_and_ignores_text() {
        let mut page = Page::default();
        page.layers[1].blocks = vec![image("i1", "a"), text("t1"), image("i2", "a")];
        page.layers.push(Layer {
            blocks: vec![image("i3", "b")],
            ..Layer::default()
        });

        assert_eq!(page.used_assets(), BTreeSet::from(["a".to_string(), "b".to_string()]));
    }

    #[test]
    fn a_pdf_background_is_used_too() {
        let mut page = Page {
            background_asset: Some("pdf-1".into()),
            ..Page::default()
        };
        page.layers[1].blocks = vec![image("i1", "pdf-1")];

        assert_eq!(page.used_assets(), BTreeSet::from(["pdf-1".to_string()]));

        page.layers[1].blocks.clear();
        assert_eq!(page.used_assets(), BTreeSet::from(["pdf-1".to_string()]), "without images too");
    }

    #[test]
    fn a_page_without_attachments_uses_none() {
        let mut page = Page::default();
        page.layers[1].blocks = vec![text("t1")];

        assert!(page.used_assets().is_empty());
    }
}
