//! Format v11 keeps each page in an archive entry of its own. The `data` entry
//! is a manifest that lists them in note order, so a save can later copy the
//! pages it did not change as they are, and the asset list per page says what
//! to keep without reading the pages.
//!
//! ```text
//! data            { "revision": "<uuid>", "pages": [ { "id", "entry", "assets" } ] }
//! pages/<name>    one Page as JSON
//! ```
//!
//! `revision` is fresh on every full write. An entry name is `pages/` and one
//! plain name (see `is_valid_page_entry`); the reader checks it before it reads.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

/// The first format whose `data` entry is a manifest. Older files keep the
/// whole note in `data`.
pub const MANIFEST_VERSION: u32 = 11;

/// The most pages a note can have. A file with more is refused, and a save
/// refuses to write one.
pub const MAX_PAGE_REFS: usize = 10_000;

const PAGES_DIR: &str = "pages/";

/// The `data` entry of a format v11 archive.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Manifest {
    /// A new uuid for every full write.
    pub revision: String,
    /// The pages, in note order.
    pub pages: Vec<PageRef>,
}

/// One page of the note, as the manifest lists it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PageRef {
    /// The page's id, which its entry must hold.
    pub id: String,
    /// Archive entry name, `pages/<name>`.
    pub entry: String,
    /// The attachments the page uses, sorted (`Page::used_assets`).
    pub assets: Vec<String>,
}

/// A fresh entry name for a page. A uuid, so two pages of one write never
/// share one, whatever their ids.
pub fn new_page_entry() -> String {
    format!("{PAGES_DIR}{}", uuid::Uuid::new_v4())
}

/// `pages/` and one name of ASCII letters, digits and `-`, at most 64 long.
/// No separator and no `..`, so the name cannot reach another entry or a path
/// outside the archive.
pub fn is_valid_page_entry(entry: &str) -> bool {
    entry.strip_prefix(PAGES_DIR).is_some_and(|name| {
        !name.is_empty()
            && name.len() <= 64
            && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    })
}

/// The page cap, for a manifest or a save's page order.
pub fn check_page_count(count: usize) -> Result<(), String> {
    if count > MAX_PAGE_REFS {
        return Err(format!("the note has more than {MAX_PAGE_REFS} pages"));
    }
    Ok(())
}

/// What the manifest alone can say: its size, unique non-empty page ids and
/// entries, and valid entry names. The reader runs it before it reads a page,
/// and the writer runs it so it never writes a file the reader would refuse.
pub fn check(manifest: &Manifest) -> Result<(), String> {
    check_page_count(manifest.pages.len())?;
    let mut ids = HashSet::new();
    let mut entries = HashSet::new();
    for page in &manifest.pages {
        if page.id.is_empty() {
            return Err("a page has no id".into());
        }
        if !ids.insert(page.id.as_str()) {
            return Err(format!("page {} is listed twice", page.id));
        }
        if !is_valid_page_entry(&page.entry) {
            return Err(format!("{} is not a page entry name", page.entry));
        }
        if !entries.insert(page.entry.as_str()) {
            return Err(format!("entry {} is listed twice", page.entry));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page_ref(id: usize) -> PageRef {
        PageRef {
            id: format!("p{id}"),
            entry: format!("{PAGES_DIR}e{id}"),
            assets: Vec::new(),
        }
    }

    #[test]
    fn entry_names_are_one_plain_name_under_pages() {
        assert!(is_valid_page_entry(&new_page_entry()));
        assert!(is_valid_page_entry("pages/e1-2"));
        assert!(is_valid_page_entry(&format!("pages/{}", "a".repeat(64))));

        for bad in [
            "pages/",
            "pages/..",
            "pages/../x",
            "pages/a/b",
            "pages/a.b",
            "pages/a\\b",
            "pages//x",
            "pages/a b",
            "pages/é",
            "page/x",
            "data",
            "/pages/x",
            "x",
            "",
        ] {
            assert!(!is_valid_page_entry(bad), "{bad:?} must be refused");
        }
        assert!(!is_valid_page_entry(&format!("pages/{}", "a".repeat(65))), "too long");
    }

    #[test]
    fn entry_names_are_fresh() {
        assert_ne!(new_page_entry(), new_page_entry());
    }

    #[test]
    fn a_note_may_have_up_to_the_page_cap() {
        let at_cap = Manifest {
            revision: "r".into(),
            pages: (0..MAX_PAGE_REFS).map(page_ref).collect(),
        };
        assert!(check(&at_cap).is_ok());

        let over = Manifest {
            revision: "r".into(),
            pages: (0..=MAX_PAGE_REFS).map(page_ref).collect(),
        };
        let err = check(&over).unwrap_err();
        assert!(err.contains("more than 10000 pages"), "{err}");
    }

    #[test]
    fn page_ids_and_entries_are_unique_and_present() {
        let manifest = |pages: Vec<PageRef>| Manifest { revision: "r".into(), pages };
        let mut twice = page_ref(1);
        twice.id = "p0".into();
        assert!(check(&manifest(vec![page_ref(0), twice.clone()])).unwrap_err().contains("listed twice"));

        let mut same_entry = page_ref(1);
        same_entry.entry = page_ref(0).entry;
        assert!(check(&manifest(vec![page_ref(0), same_entry])).unwrap_err().contains("listed twice"));

        let mut no_id = page_ref(0);
        no_id.id.clear();
        assert!(check(&manifest(vec![no_id])).unwrap_err().contains("no id"));

        let mut escape = page_ref(0);
        escape.entry = "pages/../x".into();
        assert!(check(&manifest(vec![escape])).unwrap_err().contains("not a page entry name"));

        assert!(check(&manifest(vec![page_ref(0), page_ref(1)])).is_ok());
    }
}
