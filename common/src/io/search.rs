//! Search across notes. Each saved note carries a small `text` entry (see
//! `Rnpf::create_from_data`) with what is searchable per page: its name,
//! section, typed text and the text of an imported PDF page. Searching reads
//! only that (and `meta`), never the strokes; files from before it existed
//! are read from their data instead.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::structs::data::{Block, Content, Meta, Page};

/// Where a link on a page points, as `BlockLink` gives it. An absent `note`
/// is the page's own note.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub struct LinkRef {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<String>,
}

/// What search sees of one page.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct PageText {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub section: Option<String>,
    /// Typed text blocks, formulas (their LaTeX source) and the PDF page's
    /// text, one per line.
    #[serde(default)]
    pub text: String,
    /// The targets of the page's links, each once, in the order they first
    /// appear. `None` only in a text entry written before links were indexed:
    /// such an entry cannot say what the page links to, so it is not trusted
    /// (see `Rnpf::get_text` and the incremental save).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub links: Option<Vec<LinkRef>>,
}

/// What search sees of one note: its pages, in order.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct NoteText {
    pub pages: Vec<PageText>,
}

impl PageText {
    /// The searchable piece of one page. Incremental saves store it per page,
    /// so the note's `text` entry is just these, in page order.
    pub fn from_page(page: &Page) -> Self {
        let mut lines: Vec<&str> = Vec::new();
        let mut links: Vec<LinkRef> = Vec::new();
        let mut seen: HashSet<LinkRef> = HashSet::new();
        for layer in &page.layers {
            for block in &layer.blocks {
                if let Some(link) = block.link() {
                    let target = LinkRef {
                        note: link.note.clone(),
                        page: link.page.clone(),
                    };
                    if seen.insert(target.clone()) {
                        links.push(target);
                    }
                }
                match block {
                    Block::Text(t) => lines.push(&t.text),
                    // A formula is searched by its source, so "frac" finds it.
                    Block::Math(m) => lines.push(&m.latex),
                    Block::Stroke(_) | Block::Image(_) | Block::Tape(_) => {}
                }
            }
        }
        if let Some(pdf) = &page.background_text {
            lines.push(pdf);
        }
        PageText {
            id: page.id.clone(),
            name: page.name.clone(),
            section: page.section.as_ref().map(|s| s.name.clone()),
            text: lines.join("\n"),
            links: Some(links),
        }
    }
}

impl NoteText {
    pub fn from_content(content: &Content) -> Self {
        Self::from_pages(&content.pages)
    }

    pub fn from_pages(pages: &[Page]) -> Self {
        Self {
            pages: pages.iter().map(PageText::from_page).collect(),
        }
    }
}

/// One search result: a note, and the page the match is on (none when only
/// the note's title, folder or tags matched).
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
pub struct SearchHit {
    pub path: String,
    pub title: String,
    pub folder: Option<String>,
    /// Index of the page, in the note's order.
    pub page: Option<u32>,
    pub page_name: Option<String>,
    /// The text around the first match, on one line.
    pub snippet: Option<String>,
}

fn push_folded(c: char, out: &mut String) {
    for lc in c.to_lowercase() {
        match lc {
            'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' => out.push('a'),
            'ç' | 'ć' | 'č' => out.push('c'),
            'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ę' | 'ě' => out.push('e'),
            'ì' | 'í' | 'î' | 'ï' | 'ī' => out.push('i'),
            'ñ' | 'ń' | 'ň' => out.push('n'),
            'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' => out.push('o'),
            'ù' | 'ú' | 'û' | 'ü' | 'ū' | 'ů' => out.push('u'),
            'ý' | 'ÿ' => out.push('y'),
            'ś' | 'š' => out.push('s'),
            'ź' | 'ż' | 'ž' => out.push('z'),
            'ł' => out.push('l'),
            'ř' => out.push('r'),
            'ß' => out.push_str("ss"),
            _ => out.push(lc),
        }
    }
}

/// Lowercase without accents, so "Uber" finds "Über" and "francais" "Français".
/// Covers the Latin letters notes are written in; others pass through.
pub fn fold(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        push_folded(c, &mut out);
    }
    out
}

/// Characters of context on each side of a match in a snippet.
const SNIPPET_CONTEXT: usize = 40;

/// The text around the first place `word` (folded) occurs in `text`, or none.
fn snippet(text: &str, word: &str) -> Option<String> {
    let chars: Vec<char> = text.chars().collect();
    // The folded text, remembering where each original character starts in
    // it, so a match found there maps back to the original.
    let mut joined = String::with_capacity(text.len());
    let mut starts = Vec::with_capacity(chars.len());
    for &c in &chars {
        starts.push(joined.len());
        push_folded(c, &mut joined);
    }
    let at = joined.find(word)?;
    let i = starts.partition_point(|&s| s <= at).saturating_sub(1);
    let from = i.saturating_sub(SNIPPET_CONTEXT);
    let to = (i + word.chars().count() + SNIPPET_CONTEXT).min(chars.len());
    let mut s = chars[from..to]
        .iter()
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if from > 0 {
        s.insert(0, '…');
    }
    if to < chars.len() {
        s.push('…');
    }
    Some(s)
}

/// A note as search sees it.
pub struct Searchable<'a> {
    pub path: &'a str,
    pub meta: &'a Meta,
    pub text: &'a NoteText,
}

/// Searches `notes` for every word of `query`: notes whose title, folder or
/// tags hold them all come first, then pages that hold them all (the note's
/// title counting for each of its pages, as long as one word is on the page
/// itself). At most `limit` hits.
pub fn search(notes: &[Searchable], query: &str, limit: usize) -> Vec<SearchHit> {
    let words: Vec<String> = fold(query).split_whitespace().map(str::to_string).collect();
    if words.is_empty() || limit == 0 {
        return Vec::new();
    }

    let mut by_note = Vec::new();
    let mut by_page = Vec::new();
    for n in notes {
        let about = fold(&format!(
            "{} {} {}",
            n.meta.title,
            n.meta.folder.as_deref().unwrap_or(""),
            n.meta.tags.join(" ")
        ));
        let hit = |page: Option<(usize, &PageText)>, snippet: Option<String>| SearchHit {
            path: n.path.to_string(),
            title: n.meta.title.clone(),
            folder: n.meta.folder.clone(),
            page: page.map(|(i, _)| i as u32),
            page_name: page.map(|(_, p)| p.name.clone()),
            snippet,
        };
        if words.iter().all(|w| about.contains(w.as_str())) {
            by_note.push(hit(None, None));
            if by_note.len() >= limit {
                break;
            }
        }
        if by_page.len() >= limit {
            continue;
        }
        for (i, p) in n.text.pages.iter().enumerate() {
            let header = fold(&format!("{} {}", p.name, p.section.as_deref().unwrap_or("")));
            let body = fold(&p.text);
            let on_page = words.iter().any(|w| header.contains(w.as_str()) || body.contains(w.as_str()));
            if on_page
                && words
                    .iter()
                    .all(|w| header.contains(w.as_str()) || body.contains(w.as_str()) || about.contains(w.as_str()))
            {
                let first = words.iter().find(|w| body.contains(w.as_str()));
                by_page.push(hit(Some((i, p)), first.and_then(|w| snippet(&p.text, w))));
                if by_page.len() >= limit {
                    break;
                }
            }
        }
    }
    by_note.into_iter().chain(by_page).take(limit).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(title: &str, pages: &[(&str, &str)]) -> (Meta, NoteText) {
        let meta = Meta {
            title: title.into(),
            ..Meta::default()
        };
        let text = NoteText {
            pages: pages
                .iter()
                .enumerate()
                .map(|(i, (name, text))| PageText {
                    id: format!("p{i}"),
                    name: name.to_string(),
                    section: None,
                    text: text.to_string(),
                    links: Some(Vec::new()),
                })
                .collect(),
        };
        (meta, text)
    }

    fn run(notes: &[(Meta, NoteText)], q: &str) -> Vec<SearchHit> {
        let list: Vec<Searchable> = notes
            .iter()
            .map(|(meta, text)| Searchable { path: "x.rnpf", meta, text })
            .collect();
        search(&list, q, 50)
    }

    #[test]
    fn folds_case_and_accents() {
        assert_eq!(fold("Über Straße"), "uber strasse");
        assert_eq!(fold("Français"), "francais");
    }

    #[test]
    fn finds_titles_then_pages_with_snippets() {
        let notes = [
            note("Deutsch", &[("Page 1", "Kritik am Sprachwandel, ein Freund der Sprache")]),
            note("Sprachwandel Notizen", &[("Page 1", "nothing here")]),
        ];
        let hits = run(&notes, "sprachwandel");
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].title, "Sprachwandel Notizen");
        assert_eq!(hits[0].page, None);
        assert_eq!(hits[1].page, Some(0));
        assert!(hits[1].snippet.as_deref().unwrap().contains("Sprachwandel"));
    }

    #[test]
    fn needs_every_word_and_counts_the_title_for_its_pages() {
        let notes = [note("Mathe", &[("Page 1", "Integral von x"), ("Page 2", "Ableitung")])];
        assert_eq!(run(&notes, "mathe integral").len(), 1);
        assert_eq!(run(&notes, "integral ableitung").len(), 0);
        assert!(run(&notes, "   ").is_empty());
    }

    /// The note's `text` entry is the per-page pieces, in order. The JSON is
    /// the exact form written to files, so a change in the output shows here.
    #[test]
    fn note_text_is_the_pages_text_in_order() {
        use crate::structs::data::{Layer, PageSection, TextBlock};

        let text_block = |id: &str, text: &str| {
            Block::Text(TextBlock {
                id: id.into(),
                x: 0.0,
                y: 0.0,
                width: 10.0,
                text: text.into(),
                font_size: 12.0,
                color: "#000000".into(),
                rotation: None,
                font_family: None,
                align: None,
                runs: None,
                link: None,
            })
        };
        let mut first = Page {
            id: "p1".into(),
            name: "Page 1".into(),
            section: Some(PageSection { id: "s".into(), name: "Week".into() }),
            background_text: Some("PDF".into()),
            ..Page::default()
        };
        first.layers = vec![
            Layer { blocks: vec![text_block("a", "First")], ..Layer::default() },
            Layer { blocks: vec![text_block("b", "Second")], ..Layer::default() },
        ];
        let second = Page { id: "p2".into(), name: "Page 2".into(), ..Page::default() };
        let content = Content { pages: vec![first.clone(), second.clone()] };

        assert_eq!(PageText::from_page(&first).text, "First\nSecond\nPDF");
        assert_eq!(
            serde_json::to_string(&NoteText::from_content(&content)).unwrap(),
            concat!(
                r#"{"pages":[{"id":"p1","name":"Page 1","section":"Week","text":"First\nSecond\nPDF","links":[]},"#,
                r#"{"id":"p2","name":"Page 2","text":"","links":[]}]}"#
            )
        );
    }

    /// A page lists each link target once, in order of first appearance, across
    /// all its layers. The link's label is not searched text.
    #[test]
    fn from_page_lists_each_link_target_once_in_order() {
        use crate::structs::data::{BlockLink, Layer, TextBlock};
        let link = |note: Option<&str>, page: Option<&str>| BlockLink {
            id: "g".into(),
            note: note.map(Into::into),
            page: page.map(Into::into),
            label: "Shown only when the target is gone".into(),
        };
        let text_block = |id: &str, link: Option<BlockLink>| {
            Block::Text(TextBlock {
                id: id.into(),
                x: 0.0,
                y: 0.0,
                width: 10.0,
                text: "typed".into(),
                font_size: 12.0,
                color: "#000000".into(),
                rotation: None,
                font_family: None,
                align: None,
                runs: None,
                link,
            })
        };
        let page = Page {
            id: "p1".into(),
            name: "Page 1".into(),
            layers: vec![
                Layer { blocks: vec![text_block("a", Some(link(None, Some("p2"))))], ..Layer::default() },
                Layer {
                    blocks: vec![
                        text_block("b", Some(link(Some("other"), None))),
                        text_block("c", Some(link(None, Some("p2")))),
                        text_block("d", None),
                    ],
                    ..Layer::default()
                },
            ],
            ..Page::default()
        };

        let got = PageText::from_page(&page);
        assert_eq!(
            got.links,
            Some(vec![
                LinkRef { note: None, page: Some("p2".into()) },
                LinkRef { note: Some("other".into()), page: None },
            ])
        );
        assert_eq!(got.text, "typed\ntyped\ntyped\ntyped");
        assert!(!got.text.contains("Shown only"));
    }

    /// A formula's source is one search line, in block order among the text.
    #[test]
    fn a_formula_is_searched_by_its_latex_on_its_own_line() {
        use crate::structs::data::{Layer, MathBlock, TapeBlock, TextBlock};

        let mut page = Page {
            id: "p".into(),
            name: "Maths".into(),
            ..Page::default()
        };
        page.layers = vec![
            Layer {
                blocks: vec![
                    Block::Text(TextBlock {
                        id: "t1".into(),
                        x: 0.0,
                        y: 0.0,
                        width: 10.0,
                        text: "Before".into(),
                        font_size: 12.0,
                        color: "#000000".into(),
                        rotation: None,
                        font_family: None,
                        align: None,
                        runs: None,
                        link: None,
                    }),
                    Block::Math(MathBlock {
                        id: "m1".into(),
                        x: 0.0,
                        y: 0.0,
                        width: 40.0,
                        height: 20.0,
                        latex: r"\frac{1}{2}".into(),
                        font_size: 24.0,
                        color: "#000000".into(),
                        rotation: None,
                        inline: None,
                    }),
                ],
                ..Layer::default()
            },
            Layer {
                blocks: vec![Block::Tape(TapeBlock {
                    id: "k".into(),
                    card_id: "c".into(),
                    x: 0.0,
                    y: 0.0,
                    width: 10.0,
                    height: 10.0,
                    rotation: None,
                    color: "#000000".into(),
                })],
                ..Layer::default()
            },
        ];

        assert_eq!(PageText::from_page(&page).text, "Before\n\\frac{1}{2}");
        let notes = [(Meta::new("Maths".into()), NoteText::from_pages(&[page]))];
        assert_eq!(run(&notes, "frac").len(), 1);
    }

    #[test]
    fn snippets_trim_long_text_and_keep_accents() {
        let long = format!("{} Prüfung {}", "a ".repeat(100), "b ".repeat(100));
        let s = snippet(&long, "prufung").unwrap();
        assert!(s.starts_with('…') && s.ends_with('…'));
        assert!(s.contains("Prüfung"));
        assert!(s.chars().count() < 100);
    }
}
