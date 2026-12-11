//! Backlinks: the pages of other notes that link to a note. They come from
//! each note's `text` entry (see `io::search`), so the library never reads a
//! page to find them.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::io::search::Searchable;

/// One link to the note asked about, from the page it is on.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
pub struct Backlink {
    pub path: String,
    pub note_id: String,
    pub title: String,
    pub folder: Option<String>,
    /// The page the link is on.
    pub page_id: String,
    /// Its index in the linking note.
    pub page_index: u32,
    pub page_name: String,
    /// The page the link goes to; `None` when it goes to the note as a whole.
    pub target_page: Option<String>,
}

/// The links in `notes` that point at the note `note_id`, one row per target
/// page of each linking page, in the order given, then page by page. At most
/// `limit` rows.
///
/// A link with no note id points at its own note, so a note's links to its
/// own pages are backlinks of it too. `(no note, X)` and `(own id, X)` on one
/// page are one row: the duplicates are dropped before the limit is counted.
pub fn backlinks(notes: &[Searchable], note_id: &str, limit: usize) -> Vec<Backlink> {
    let mut out = Vec::new();
    if note_id.is_empty() {
        return out;
    }
    for n in notes {
        for (index, page) in n.text.pages.iter().enumerate() {
            let mut seen: HashSet<Option<&str>> = HashSet::new();
            for link in page.links.iter().flatten() {
                let target = link.note.as_deref().unwrap_or(&n.meta.id);
                if target != note_id {
                    continue;
                }
                if !seen.insert(link.page.as_deref()) {
                    continue;
                }
                if out.len() >= limit {
                    return out;
                }
                out.push(Backlink {
                    path: n.path.to_string(),
                    note_id: n.meta.id.clone(),
                    title: n.meta.title.clone(),
                    folder: n.meta.folder.clone(),
                    page_id: page.id.clone(),
                    page_index: index as u32,
                    page_name: page.name.clone(),
                    target_page: link.page.clone(),
                });
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        io::search::{LinkRef, NoteText, PageText},
        structs::data::Meta,
    };

    fn page(id: &str, links: Vec<LinkRef>) -> PageText {
        PageText {
            id: id.into(),
            name: format!("Page {id}"),
            section: None,
            text: String::new(),
            links: Some(links),
        }
    }

    fn to(note: Option<&str>, page: Option<&str>) -> LinkRef {
        LinkRef {
            note: note.map(Into::into),
            page: page.map(Into::into),
        }
    }

    fn meta(id: &str, title: &str) -> Meta {
        Meta {
            id: id.into(),
            title: title.into(),
            ..Meta::default()
        }
    }

    #[test]
    fn finds_page_and_note_targets_and_self_links() {
        let a = meta("A", "Lecture");
        let b = meta("B", "Summary");
        let text_a = NoteText {
            pages: vec![
                page("a1", vec![to(None, Some("a2"))]),
                page("a2", vec![to(None, None), to(Some("B"), None)]),
            ],
        };
        let text_b = NoteText {
            pages: vec![page(
                "b1",
                vec![to(Some("A"), Some("a2")), to(Some("A"), None)],
            )],
        };
        let notes = [
            Searchable {
                path: "a.rnpf",
                meta: &a,
                text: &text_a,
            },
            Searchable {
                path: "b.rnpf",
                meta: &b,
                text: &text_b,
            },
        ];

        let rows = backlinks(&notes, "A", 10);
        let got: Vec<(&str, &str, Option<&str>)> = rows
            .iter()
            .map(|r| {
                (
                    r.path.as_str(),
                    r.page_id.as_str(),
                    r.target_page.as_deref(),
                )
            })
            .collect();
        // The self links of A (a1 to a2, a2 to A) come first, then B's links to A.
        assert_eq!(
            got,
            vec![
                ("a.rnpf", "a1", Some("a2")),
                ("a.rnpf", "a2", None),
                ("b.rnpf", "b1", Some("a2")),
                ("b.rnpf", "b1", None),
            ]
        );
        assert_eq!(rows[2].title, "Summary");
        assert_eq!(rows[2].note_id, "B");
        assert_eq!(rows[2].page_index, 0);
        assert_eq!(rows[2].page_name, "Page b1");
    }

    #[test]
    fn a_note_with_no_links_to_it_has_no_backlinks() {
        let a = meta("A", "Lecture");
        let text = NoteText {
            pages: vec![page("a1", vec![to(Some("C"), None)])],
        };
        let notes = [Searchable {
            path: "a.rnpf",
            meta: &a,
            text: &text,
        }];
        assert!(backlinks(&notes, "A", 10).is_empty());
        assert_eq!(backlinks(&notes, "C", 10).len(), 1);
    }

    #[test]
    fn stops_at_the_limit_in_order() {
        let a = meta("A", "One");
        let b = meta("B", "Two");
        let text_a = NoteText {
            pages: vec![
                page("a1", vec![to(Some("X"), None)]),
                page("a2", vec![to(Some("X"), None)]),
            ],
        };
        let text_b = NoteText {
            pages: vec![page("b1", vec![to(Some("X"), Some("x1"))])],
        };
        let notes = [
            Searchable {
                path: "a.rnpf",
                meta: &a,
                text: &text_a,
            },
            Searchable {
                path: "b.rnpf",
                meta: &b,
                text: &text_b,
            },
        ];
        let rows = backlinks(&notes, "X", 2);
        let pages: Vec<&str> = rows.iter().map(|r| r.page_id.as_str()).collect();
        assert_eq!(pages, ["a1", "a2"]);
        assert!(backlinks(&notes, "X", 0).is_empty());
        assert_eq!(backlinks(&notes, "X", 10).len(), 3);
    }

    #[test]
    fn a_note_without_an_id_is_not_linked_to_by_its_own_links() {
        let a = meta("", "Untitled");
        let text = NoteText {
            pages: vec![page("a1", vec![to(None, None)])],
        };
        let notes = [Searchable {
            path: "a.rnpf",
            meta: &a,
            text: &text,
        }];
        assert!(backlinks(&notes, "", 10).is_empty());
    }

    #[test]
    fn one_row_per_target_page_of_a_linking_page() {
        // Note X links to its own page x1 both as "no note" and as "X": one row.
        let x = meta("X", "Lecture");
        let text = NoteText {
            pages: vec![page(
                "x2",
                vec![
                    to(None, Some("x1")),
                    to(Some("X"), Some("x1")),
                    to(Some("X"), None),
                ],
            )],
        };
        let notes = [Searchable {
            path: "x.rnpf",
            meta: &x,
            text: &text,
        }];
        let rows = backlinks(&notes, "X", 10);
        let got: Vec<Option<&str>> = rows.iter().map(|r| r.target_page.as_deref()).collect();
        assert_eq!(got, [Some("x1"), None]);
    }

    #[test]
    fn duplicates_do_not_use_up_the_limit() {
        let x = meta("X", "Lecture");
        let text = NoteText {
            pages: vec![page(
                "x2",
                vec![
                    to(None, Some("x1")),
                    to(Some("X"), Some("x1")),
                    to(None, Some("x3")),
                ],
            )],
        };
        let notes = [Searchable {
            path: "x.rnpf",
            meta: &x,
            text: &text,
        }];
        let rows = backlinks(&notes, "X", 2);
        let got: Vec<Option<&str>> = rows.iter().map(|r| r.target_page.as_deref()).collect();
        assert_eq!(got, [Some("x1"), Some("x3")]);
    }

    #[test]
    fn entries_from_before_links_were_indexed_give_no_links() {
        let a = meta("A", "Old");
        let mut old = page("a1", Vec::new());
        old.links = None;
        let text = NoteText { pages: vec![old] };
        let notes = [Searchable {
            path: "a.rnpf",
            meta: &a,
            text: &text,
        }];
        assert!(backlinks(&notes, "A", 10).is_empty());
    }
}
