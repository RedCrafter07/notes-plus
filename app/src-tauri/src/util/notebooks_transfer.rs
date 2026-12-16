//! Copying and moving the notebooks when the notebooks folder changes.
//!
//! The library owns the `.rnpf` files at the top level of its folder: the
//! index lists no other file, and folders exist only as `Meta.folder` inside
//! the notes. So a transfer copies those files and nothing else. Versions live
//! in the app data folder and attachments inside each notebook.
//!
//! Everything here works on paths. The command in `commands/data.rs` decides
//! when the folder switches and which stored paths follow a moved notebook.
//!
//! Safety rules:
//! - Nothing is overwritten. A name taken by an identical file counts as already
//!   there; a name taken by a different file is a conflict and is left alone.
//! - A copy is written under a hidden temporary name, checked against its
//!   source byte for byte, and only then renamed into place.
//! - A copy that fails undoes the copies this run made, so the target is as it
//!   was. The originals are never touched by the copy.
//! - A move removes an original only after its copy is verified, and only if
//!   the original still looks the way it did when it was copied.

use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use common::io::atomic::atomic_replace;
use serde::{Deserialize, Serialize};
use specta::Type;
use uuid::Uuid;

/// What the user chose for the notebooks of the old folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum NotebooksTransfer {
    /// Switch only: the old notebooks stay where they are, out of the library.
    Keep,
    /// Copy them; the old folder keeps its files and stored paths.
    Copy,
    /// Copy them, then remove the verified originals and follow the moved paths.
    Move,
}

/// How the new folder sits next to the current one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum FolderRelation {
    Separate,
    /// The same folder.
    Same,
    /// The new folder is inside the current one.
    Inside,
    /// The new folder contains the current one.
    Contains,
}

/// Compares two folders by their canonical paths (the parts that exist).
pub fn relation(current: &Path, target: &Path) -> FolderRelation {
    let current = canonical(current);
    let target = canonical(target);
    if current == target {
        FolderRelation::Same
    } else if target.starts_with(&current) {
        FolderRelation::Inside
    } else if current.starts_with(&target) {
        FolderRelation::Contains
    } else {
        FolderRelation::Separate
    }
}

/// Refuses a change the transfer cannot do safely. A move also needs every
/// notebook of the old folder closed in tabs and windows, because an open tab
/// would save into the old folder again and recreate the file.
pub fn check_change(relation: FolderRelation, transfer: NotebooksTransfer, open_in_current: usize) -> Result<(), String> {
    if matches!(relation, FolderRelation::Inside | FolderRelation::Contains) {
        return Err("The new notebooks folder cannot be inside the current one or contain it.".into());
    }
    if transfer == NotebooksTransfer::Move && open_in_current > 0 {
        return Err(format!(
            "{open_in_current} notebook(s) from the current folder are open. Close them in every window before moving."
        ));
    }
    Ok(())
}

fn canonical(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

/// The names of the `.rnpf` files at the top level of `dir`, sorted. Folders
/// inside `dir` are not notebooks and are not listed.
pub fn notebook_names(dir: &Path) -> io::Result<Vec<String>> {
    let mut names = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let is_note = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("rnpf"));
        if !is_note || !path.is_file() {
            continue;
        }
        match entry.file_name().into_string() {
            Ok(name) => names.push(name),
            Err(raw) => {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("the file name {raw:?} is not valid text"),
                ));
            }
        }
    }
    names.sort();
    Ok(names)
}

/// What a file looked like when it was copied. A move removes the original
/// only while it still looks like this.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Snapshot {
    len: u64,
    modified: Option<SystemTime>,
}

fn snapshot(path: &Path) -> io::Result<Snapshot> {
    let meta = fs::metadata(path)?;
    Ok(Snapshot {
        len: meta.len(),
        modified: meta.modified().ok(),
    })
}

/// A notebook that now has a verified copy in the new folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Placed {
    pub name: String,
    /// The original as it was before the copy.
    source: Snapshot,
    /// `false` when the new folder already held an identical file.
    pub copied: bool,
}

/// The result of `copy_notebooks`. `undo` removes the files it wrote, so a
/// caller whose next step fails can leave the target as it was.
#[derive(Debug, Default)]
pub struct CopyReport {
    pub placed: Vec<Placed>,
    /// Names the new folder holds as a different file. They are not copied.
    pub conflicts: Vec<String>,
    created: Vec<PathBuf>,
}

impl CopyReport {
    pub fn undo(&self) {
        for path in &self.created {
            // Best effort: the file was written by this run, under a name it
            // checked was free.
            let _ = fs::remove_file(path);
        }
    }
}

/// Copies every notebook of `from` into `to`. On the first failure the copies
/// already made are removed and the error names the file; nothing is left
/// behind in `to`, and `from` is not changed.
pub fn copy_notebooks(from: &Path, to: &Path) -> Result<CopyReport, String> {
    copy_notebooks_with(from, to, &mut |_| {})
}

/// `copy_notebooks`, calling `before` with each name just before it is placed.
/// Tests use it to change the source part way through a copy.
fn copy_notebooks_with(from: &Path, to: &Path, before: &mut dyn FnMut(&str)) -> Result<CopyReport, String> {
    let names = notebook_names(from).map_err(|e| format!("Could not read {}: {e}", from.display()))?;
    let mut report = CopyReport::default();
    for name in names {
        before(&name);
        if let Err(reason) = place(from, to, &name, &mut report) {
            report.undo();
            return Err(format!("Could not copy {name}: {reason}. Nothing was changed."));
        }
    }
    Ok(report)
}

fn place(from: &Path, to: &Path, name: &str, report: &mut CopyReport) -> Result<(), String> {
    let source_path = from.join(name);
    let target_path = to.join(name);
    let source = snapshot(&source_path).map_err(|e| e.to_string())?;

    if fs::symlink_metadata(&target_path).is_ok() {
        // Never overwrite. An identical file already there is the same notebook.
        let identical = target_path.is_file() && same_bytes(&source_path, &target_path).map_err(|e| e.to_string())?;
        if identical {
            report.placed.push(Placed {
                name: name.to_string(),
                source,
                copied: false,
            });
        } else {
            report.conflicts.push(name.to_string());
        }
        return Ok(());
    }

    let temp = to.join(format!(".{name}.{}.part", Uuid::new_v4()));
    let written = copy_to(&source_path, &temp).and_then(|()| {
        if same_bytes(&source_path, &temp).map_err(|e| e.to_string())? {
            Ok(())
        } else {
            Err("the copy does not match the original".to_string())
        }
    });
    if let Err(reason) = written {
        let _ = fs::remove_file(&temp);
        return Err(reason);
    }

    // The name was free a moment ago. `atomic_replace` overwrites, so look again.
    if fs::symlink_metadata(&target_path).is_ok() {
        let _ = fs::remove_file(&temp);
        report.conflicts.push(name.to_string());
        return Ok(());
    }
    // `atomic_replace` syncs the temporary file and removes it when the rename fails.
    atomic_replace(&temp, &target_path).map_err(|e| format!("could not write it: {e}"))?;
    report.created.push(target_path);
    report.placed.push(Placed {
        name: name.to_string(),
        source,
        copied: true,
    });
    Ok(())
}

fn copy_to(source: &Path, temp: &Path) -> Result<(), String> {
    let mut input = File::open(source).map_err(|e| format!("could not read it: {e}"))?;
    let mut output = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(temp)
        .map_err(|e| format!("could not create a file in the new folder: {e}"))?;
    io::copy(&mut input, &mut output).map_err(|e| format!("could not write it: {e}"))?;
    output.flush().map_err(|e| format!("could not write it: {e}"))
}

/// Whether two files have the same bytes, compared in chunks.
fn same_bytes(a: &Path, b: &Path) -> io::Result<bool> {
    if fs::metadata(a)?.len() != fs::metadata(b)?.len() {
        return Ok(false);
    }
    let mut fa = File::open(a)?;
    let mut fb = File::open(b)?;
    let mut buf_a = vec![0u8; 1 << 16];
    let mut buf_b = vec![0u8; 1 << 16];
    loop {
        let n = fill(&mut fa, &mut buf_a)?;
        let m = fill(&mut fb, &mut buf_b)?;
        if n != m || buf_a[..n] != buf_b[..m] {
            return Ok(false);
        }
        if n == 0 {
            return Ok(true);
        }
    }
}

/// Reads until `buf` is full or the file ends, so short reads do not look like
/// differences.
fn fill(file: &mut File, buf: &mut [u8]) -> io::Result<usize> {
    let mut total = 0;
    while total < buf.len() {
        match file.read(&mut buf[total..])? {
            0 => break,
            n => total += n,
        }
    }
    Ok(total)
}

/// Removes the originals of `placed` from `from` once their copies are
/// verified. An original that changed since it was copied, or that cannot be
/// removed, stays; the returned pairs are `(name, reason)` for those. Nothing
/// else in `from` is touched, and the folder itself is never removed.
pub fn remove_originals(from: &Path, to: &Path, placed: &[Placed]) -> Vec<(String, String)> {
    let mut left = Vec::new();
    for item in placed {
        let original = from.join(&item.name);
        let copy_len = fs::metadata(to.join(&item.name)).map(|m| m.len());
        match snapshot(&original) {
            Ok(now) if now != item.source => {
                left.push((item.name.clone(), "it changed after it was copied".to_string()));
            }
            Ok(_) if copy_len.ok() != Some(item.source.len) => {
                left.push((item.name.clone(), "its copy in the new folder is missing".to_string()));
            }
            Ok(_) => {
                if let Err(e) = fs::remove_file(&original) {
                    left.push((item.name.clone(), e.to_string()));
                }
            }
            Err(e) => left.push((item.name.clone(), e.to_string())),
        }
    }
    left
}

/// The stored path `entry` after its notebook moved from `from` to `to`, or
/// `None` when `entry` is not one of the `moved` notebooks in `from`.
pub fn follow_moved(entry: &str, from: &Path, to: &Path, moved: &HashSet<String>) -> Option<String> {
    let path = Path::new(entry);
    let name = path.file_name()?.to_str()?;
    if !moved.contains(name) {
        return None;
    }
    (canonical(path.parent()?) == canonical(from)).then(|| to.join(name).to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A scratch folder that is removed on drop.
    struct Scratch(PathBuf);

    impl Scratch {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("rn-transfer-{}", Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            Scratch(dir)
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// Two folders: `old` with notebooks, `new` empty.
    fn folders(scratch: &Scratch) -> (PathBuf, PathBuf) {
        let old = scratch.0.join("old");
        let new = scratch.0.join("new");
        fs::create_dir_all(&old).unwrap();
        fs::create_dir_all(&new).unwrap();
        (old, new)
    }

    fn names_in(dir: &Path) -> Vec<String> {
        notebook_names(dir).unwrap()
    }

    #[test]
    fn copy_keeps_contents_and_skips_what_is_not_a_notebook() {
        let scratch = Scratch::new();
        let (old, new) = folders(&scratch);
        fs::write(old.join("a.rnpf"), b"alpha").unwrap();
        fs::write(old.join("B.RNPF"), b"beta").unwrap();
        fs::write(old.join("notes.txt"), b"not a notebook").unwrap();
        fs::create_dir_all(old.join("Sub")).unwrap();
        fs::write(old.join("Sub/c.rnpf"), b"inside a folder").unwrap();

        let report = copy_notebooks(&old, &new).unwrap();

        assert_eq!(names_in(&new), vec!["B.RNPF", "a.rnpf"]);
        assert_eq!(fs::read(new.join("a.rnpf")).unwrap(), b"alpha");
        assert_eq!(fs::read(new.join("B.RNPF")).unwrap(), b"beta");
        assert!(!new.join("notes.txt").exists());
        assert!(!new.join("Sub").exists());
        assert!(report.conflicts.is_empty());
        assert_eq!(report.placed.len(), 2);
        assert!(report.placed.iter().all(|p| p.copied));
        // The originals are untouched.
        assert_eq!(fs::read(old.join("a.rnpf")).unwrap(), b"alpha");
        assert!(old.join("Sub/c.rnpf").exists());
    }

    #[test]
    fn never_overwrites_a_different_file_and_counts_an_identical_one() {
        let scratch = Scratch::new();
        let (old, new) = folders(&scratch);
        fs::write(old.join("same.rnpf"), b"one").unwrap();
        fs::write(old.join("clash.rnpf"), b"old version").unwrap();
        fs::write(old.join("fresh.rnpf"), b"three").unwrap();
        fs::write(new.join("same.rnpf"), b"one").unwrap();
        fs::write(new.join("clash.rnpf"), b"new version").unwrap();

        let report = copy_notebooks(&old, &new).unwrap();

        assert_eq!(fs::read(new.join("clash.rnpf")).unwrap(), b"new version", "not overwritten");
        assert_eq!(report.conflicts, vec!["clash.rnpf"]);
        let identical: Vec<_> = report.placed.iter().filter(|p| !p.copied).map(|p| p.name.as_str()).collect();
        assert_eq!(identical, vec!["same.rnpf"]);
        assert!(report.placed.iter().any(|p| p.name == "fresh.rnpf" && p.copied));
        assert_eq!(fs::read(new.join("fresh.rnpf")).unwrap(), b"three");
    }

    #[test]
    fn a_failure_part_way_undoes_the_copies_and_changes_nothing() {
        let scratch = Scratch::new();
        let (old, new) = folders(&scratch);
        fs::write(old.join("a.rnpf"), b"first").unwrap();
        fs::write(old.join("b.rnpf"), b"second").unwrap();
        fs::write(old.join("c.rnpf"), b"third").unwrap();

        // `b` vanishes from the source once `a` is already copied.
        let mut seen = 0;
        let result = copy_notebooks_with(&old, &new, &mut |name| {
            seen += 1;
            if name == "b.rnpf" {
                fs::remove_file(old.join("b.rnpf")).unwrap();
            }
        });

        let err = result.expect_err("the copy must fail");
        assert!(err.contains("b.rnpf"), "names the file: {err}");
        assert!(names_in(&new).is_empty(), "the copy of a.rnpf is removed again");
        assert!(fs::read_dir(&new).unwrap().next().is_none(), "no temporary files left");
        assert_eq!(fs::read(old.join("a.rnpf")).unwrap(), b"first");
        assert_eq!(fs::read(old.join("c.rnpf")).unwrap(), b"third");
        assert_eq!(seen, 2);
    }

    #[test]
    fn a_failure_in_an_unwritable_target_leaves_the_originals() {
        let scratch = Scratch::new();
        let (old, _new) = folders(&scratch);
        fs::write(old.join("a.rnpf"), b"first").unwrap();
        // The target is a file, so no copy can be created in it.
        let not_a_folder = scratch.0.join("file-not-folder");
        fs::write(&not_a_folder, b"x").unwrap();

        assert!(copy_notebooks(&old, &not_a_folder).is_err());
        assert_eq!(fs::read(old.join("a.rnpf")).unwrap(), b"first");
        assert_eq!(fs::read(&not_a_folder).unwrap(), b"x");
    }

    #[test]
    fn a_move_removes_only_verified_copies() {
        let scratch = Scratch::new();
        let (old, new) = folders(&scratch);
        fs::write(old.join("a.rnpf"), b"alpha").unwrap();
        fs::write(old.join("b.rnpf"), b"beta").unwrap();
        fs::write(old.join("clash.rnpf"), b"old").unwrap();
        fs::write(new.join("clash.rnpf"), b"other").unwrap();
        fs::write(old.join("notes.txt"), b"keep me").unwrap();

        let report = copy_notebooks(&old, &new).unwrap();
        let left = remove_originals(&old, &new, &report.placed);

        assert!(left.is_empty());
        assert_eq!(names_in(&old), vec!["clash.rnpf"], "the conflict stays in the old folder");
        assert_eq!(fs::read(new.join("a.rnpf")).unwrap(), b"alpha");
        assert_eq!(fs::read(new.join("b.rnpf")).unwrap(), b"beta");
        assert!(old.join("notes.txt").exists(), "files that are not notebooks stay");
        assert!(old.exists(), "the old folder itself is kept");
    }

    #[test]
    fn a_move_keeps_an_original_that_changed_after_it_was_copied() {
        let scratch = Scratch::new();
        let (old, new) = folders(&scratch);
        fs::write(old.join("a.rnpf"), b"alpha").unwrap();
        fs::write(old.join("b.rnpf"), b"beta").unwrap();

        let report = copy_notebooks(&old, &new).unwrap();
        // A note saved again after the copy: different length, so the change is seen.
        fs::write(old.join("b.rnpf"), b"beta, edited after the copy").unwrap();
        let left = remove_originals(&old, &new, &report.placed);

        assert_eq!(left.len(), 1);
        assert_eq!(left[0].0, "b.rnpf");
        assert_eq!(fs::read(old.join("b.rnpf")).unwrap(), b"beta, edited after the copy");
        assert!(!old.join("a.rnpf").exists());
    }

    #[test]
    fn follows_only_the_moved_notebooks_of_the_old_folder() {
        let scratch = Scratch::new();
        let (old, new) = folders(&scratch);
        let sibling = scratch.0.join("old-copy");
        fs::create_dir_all(&sibling).unwrap();
        let moved: HashSet<String> = ["a.rnpf".to_string()].into_iter().collect();

        let inside = old.join("a.rnpf").to_string_lossy().into_owned();
        assert_eq!(
            follow_moved(&inside, &old, &new, &moved),
            Some(new.join("a.rnpf").to_string_lossy().into_owned())
        );
        let other_name = old.join("z.rnpf").to_string_lossy().into_owned();
        assert_eq!(follow_moved(&other_name, &old, &new, &moved), None);
        let elsewhere = sibling.join("a.rnpf").to_string_lossy().into_owned();
        assert_eq!(follow_moved(&elsewhere, &old, &new, &moved), None, "same name, other folder");
        let nested = old.join("Sub/a.rnpf").to_string_lossy().into_owned();
        assert_eq!(follow_moved(&nested, &old, &new, &moved), None, "inside a subfolder");
    }

    #[test]
    fn relates_folders_and_refuses_nesting_and_open_moves() {
        let scratch = Scratch::new();
        let (old, new) = folders(&scratch);
        let inner = old.join("inner");
        fs::create_dir_all(&inner).unwrap();

        assert_eq!(relation(&old, &old), FolderRelation::Same);
        assert_eq!(relation(&old, &new), FolderRelation::Separate);
        assert_eq!(relation(&old, &inner), FolderRelation::Inside);
        assert_eq!(relation(&inner, &old), FolderRelation::Contains);

        assert!(check_change(FolderRelation::Inside, NotebooksTransfer::Keep, 0).is_err());
        assert!(check_change(FolderRelation::Contains, NotebooksTransfer::Copy, 0).is_err());
        assert!(check_change(FolderRelation::Separate, NotebooksTransfer::Move, 1).is_err());
        assert!(check_change(FolderRelation::Separate, NotebooksTransfer::Copy, 1).is_ok());
        assert!(check_change(FolderRelation::Separate, NotebooksTransfer::Move, 0).is_ok());
    }
}
