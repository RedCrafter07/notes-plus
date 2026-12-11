//! Search and backlinks across the notebooks folder (`common::io::search`,
//! `common::io::links`). Each note's searchable text is read once and kept in
//! memory with the file's modification time; a later search only re-reads
//! files that changed (a save, or a note copied in), and forgets files that
//! are gone.

use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    sync::Mutex,
    time::SystemTime,
};

use common::{
    io::{
        archive::Rnpf,
        links::{Backlink, backlinks},
        search::{NoteText, SearchHit, Searchable, search},
    },
    structs::data::Meta,
    util::is_rnpf,
};

struct Entry {
    modified: SystemTime,
    len: u64,
    path: String,
    meta: Meta,
    text: NoteText,
}

#[derive(Default)]
pub struct SearchCache {
    notes: Mutex<HashMap<PathBuf, Entry>>,
}

impl SearchCache {
    /// Searches every note in `dir` (not in subfolders: folders are metadata,
    /// as in the notebook index). Unreadable files are skipped; the notebook
    /// list reports them.
    pub fn search(&self, dir: &Path, query: &str, limit: usize) -> Vec<SearchHit> {
        if !self.refresh(dir) {
            return Vec::new();
        }
        let notes = self.notes.lock().unwrap();
        let list = most_recent_first(&notes);
        search(&searchable(&list), query, limit)
    }

    /// The pages of the notes in `dir` that link to `note_id`, at most `limit`.
    /// See `common::io::links`.
    pub fn backlinks(&self, dir: &Path, note_id: &str, limit: usize) -> Vec<Backlink> {
        if !self.refresh(dir) {
            return Vec::new();
        }
        let notes = self.notes.lock().unwrap();
        let list = most_recent_first(&notes);
        backlinks(&searchable(&list), note_id, limit)
    }

    /// Brings the cache in line with `dir`: reads the files that are new or
    /// changed, and forgets those that are gone. False if `dir` cannot be read.
    fn refresh(&self, dir: &Path) -> bool {
        let Ok(read) = dir.read_dir() else {
            return false;
        };

        // Snapshot known file stamps under the lock, then do disk I/O outside
        // so concurrent search calls don't pile up on the mutex.
        let known: HashMap<PathBuf, (SystemTime, u64)> = {
            let notes = self.notes.lock().unwrap();
            notes.iter().map(|(p, e)| (p.clone(), (e.modified, e.len))).collect()
        };

        let mut seen = HashSet::new();
        let mut updates: Vec<(PathBuf, Option<Entry>)> = Vec::new();

        for entry in read.flatten() {
            let path = entry.path();
            if !is_rnpf(&path) {
                continue;
            }
            let Ok(meta_fs) = entry.metadata() else {
                continue;
            };
            let Ok(modified) = meta_fs.modified() else {
                continue;
            };
            let len = meta_fs.len();
            seen.insert(path.clone());
            if known.get(&path) == Some(&(modified, len)) {
                continue;
            }
            let read = Rnpf::new(&path).and_then(|r| Ok((r.get_meta()?, r.get_text()?)));
            match read {
                Ok((meta, text)) => {
                    let shown = path.to_string_lossy().into_owned();
                    updates.push((path, Some(Entry { modified, len, path: shown, meta, text })));
                }
                Err(_) => {
                    updates.push((path, None));
                }
            }
        }

        let mut notes = self.notes.lock().unwrap();
        for (path, entry) in updates {
            match entry {
                Some(e) => {
                    notes.insert(path, e);
                }
                None => {
                    notes.remove(&path);
                }
            }
        }
        notes.retain(|p, _| seen.contains(p));
        true
    }
}

/// The cached notes, most recently edited first, like the dashboard.
fn most_recent_first(notes: &HashMap<PathBuf, Entry>) -> Vec<&Entry> {
    let mut list: Vec<&Entry> = notes.values().collect();
    list.sort_by_key(|e| std::cmp::Reverse(e.meta.edited_at));
    list
}

fn searchable<'a>(list: &[&'a Entry]) -> Vec<Searchable<'a>> {
    list.iter()
        .map(|e| Searchable { path: &e.path, meta: &e.meta, text: &e.text })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use common::{
        io::archive::AssetSources,
        structs::data::{Block, BlockLink, NoteData, TextBlock},
    };

    fn note(id: &str, title: &str, link_to: Option<&str>) -> NoteData {
        let mut note = NoteData::default();
        note.meta.id = id.into();
        note.meta.title = title.into();
        if let Some(target) = link_to {
            note.content.pages[0].layers.last_mut().unwrap().blocks.push(Block::Text(TextBlock {
                id: "t".into(),
                x: 0.0,
                y: 0.0,
                width: 100.0,
                text: "words".into(),
                font_size: 16.0,
                color: "#000".into(),
                rotation: None,
                font_family: None,
                align: None,
                runs: None,
                link: Some(BlockLink {
                    id: "g".into(),
                    note: Some(target.into()),
                    page: None,
                    label: "Target".into(),
                }),
            }));
        }
        note
    }

    /// Backlinks come from the saved files, and follow a note's edits: a link
    /// saved in and then removed again is no longer listed.
    #[test]
    fn backlinks_follow_the_saved_notes() {
        let dir = std::env::temp_dir().join(format!("rn-backlinks-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let no_assets = AssetSources::NONE;
        Rnpf::create_from_data(&dir.join("lecture.rnpf"), &note("target", "Lecture", None), None, no_assets).unwrap();
        let summary = dir.join("summary.rnpf");
        Rnpf::create_from_data(&summary, &note("source", "Summary", Some("target")), None, no_assets).unwrap();

        let cache = SearchCache::default();
        let rows = cache.backlinks(&dir, "target", 200);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].title, "Summary");
        assert_eq!(rows[0].note_id, "source");
        assert_eq!(rows[0].path, summary.to_string_lossy());

        Rnpf::create_from_data(&summary, &note("source", "Summary", None), None, no_assets).unwrap();
        assert!(cache.backlinks(&dir, "target", 200).is_empty());

        std::fs::remove_dir_all(dir).unwrap();
    }
}
