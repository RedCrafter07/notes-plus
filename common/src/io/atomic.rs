//! Replacing a note or version file without leaving it half written.
//!
//! A writer builds the new file under a temporary name in the same directory,
//! then renames it over the old one. The rename is atomic, but only the data
//! that was synced first is guaranteed to be on disk: after a power cut the
//! rename can survive while the data does not, leaving an empty note. So the
//! temporary file is synced before the rename, and its directory after it.
//!
//! Windows refuses to replace a file another program has open, and antivirus,
//! indexers and OneDrive do that for a moment, so the rename is retried.

use std::{
    fs::{self, OpenOptions},
    io,
    path::Path,
    time::Duration,
};

/// Waits before each retry of a rename that met a sharing conflict. The rename
/// is tried once, then again after each of these waits, so six tries in all.
const RETRY_WAITS: [Duration; 5] = [
    Duration::from_millis(50),
    Duration::from_millis(100),
    Duration::from_millis(200),
    Duration::from_millis(400),
    Duration::from_millis(800),
];

/// Moves `tmp` over `target`. `tmp` must be fully written, closed, and in the
/// same directory as `target`. It is synced first. If the replace fails, `tmp`
/// is removed and `target` is left as it was.
pub fn atomic_replace(tmp: &Path, target: &Path) -> io::Result<()> {
    replace_with(
        tmp,
        target,
        &RETRY_WAITS,
        &mut sync_file,
        &mut |from: &Path, to: &Path| fs::rename(from, to),
        &mut |wait: Duration| std::thread::sleep(wait),
    )
}

/// Flushes a file's data to disk. Windows needs a handle with write access
/// for that, so the file is opened for writing; it is not changed.
pub fn sync_file(path: &Path) -> io::Result<()> {
    OpenOptions::new().write(true).open(path)?.sync_all()
}

/// `atomic_replace` with the file operations and the waits passed in, so tests
/// can count tries and skip the waits.
fn replace_with(
    tmp: &Path,
    target: &Path,
    waits: &[Duration],
    sync: &mut dyn FnMut(&Path) -> io::Result<()>,
    rename: &mut dyn FnMut(&Path, &Path) -> io::Result<()>,
    pause: &mut dyn FnMut(Duration),
) -> io::Result<()> {
    let moved: io::Result<()> = (|| {
        sync(tmp)?;
        let mut waits = waits.iter();
        loop {
            match rename(tmp, target) {
                Ok(()) => return Ok(()),
                Err(e) if is_sharing_conflict(&e) => match waits.next() {
                    Some(wait) => pause(*wait),
                    None => return Err(e),
                },
                Err(e) => return Err(e),
            }
        }
    })();

    match moved {
        Ok(()) => {
            sync_parent(target);
            Ok(())
        }
        Err(e) => {
            let _ = fs::remove_file(tmp);
            Err(e)
        }
    }
}

/// Another program has the file open right now, so a later try may succeed.
/// Windows reports that as a permission error, or as sharing (32) or lock
/// (33) violations, which Rust does not map to a kind of their own.
fn is_sharing_conflict(e: &io::Error) -> bool {
    e.kind() == io::ErrorKind::PermissionDenied || is_windows_sharing(e)
}

#[cfg(windows)]
fn is_windows_sharing(e: &io::Error) -> bool {
    matches!(e.raw_os_error(), Some(5 | 32 | 33))
}

#[cfg(not(windows))]
fn is_windows_sharing(_: &io::Error) -> bool {
    false
}

/// Makes the rename durable by syncing the directory entry. Failure is
/// ignored: the data is already synced, and some file systems refuse this.
#[cfg(unix)]
fn sync_parent(target: &Path) {
    let dir = match target.parent() {
        Some(d) if !d.as_os_str().is_empty() => d,
        _ => Path::new("."),
    };
    if let Ok(dir) = fs::File::open(dir) {
        let _ = dir.sync_all();
    }
}

/// Windows has no directory sync; the rename itself is the durable step.
#[cfg(not(unix))]
fn sync_parent(_: &Path) {}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        cell::{Cell, RefCell},
        path::PathBuf,
    };

    /// Waits of zero, so a test that exhausts the retries stays fast.
    const NO_WAITS: [Duration; 5] = [Duration::ZERO; 5];

    struct TempDir(PathBuf);
    impl TempDir {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("rnpf-atomic-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn path(&self, name: &str) -> PathBuf {
            self.0.join(name)
        }
        /// The files in the directory, by name.
        fn names(&self) -> Vec<String> {
            let mut names: Vec<String> = fs::read_dir(&self.0)
                .unwrap()
                .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
                .collect();
            names.sort();
            names
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// `replace_with` on real files, with no waiting.
    fn replace_now(tmp: &Path, target: &Path) -> io::Result<()> {
        replace_with(
            tmp,
            target,
            &NO_WAITS,
            &mut sync_file,
            &mut |a: &Path, b: &Path| fs::rename(a, b),
            &mut |_: Duration| {},
        )
    }

    /// An old note and a finished temporary file beside it.
    fn old_and_new(dir: &TempDir) -> (PathBuf, PathBuf) {
        let target = dir.path("note.rnpf");
        let tmp = dir.path("note.rnpf.tmp-test");
        fs::write(&target, b"old note").unwrap();
        fs::write(&tmp, b"new note").unwrap();
        (tmp, target)
    }

    #[test]
    fn replaces_the_target_and_leaves_no_temp_file() {
        let dir = TempDir::new();
        let (tmp, target) = old_and_new(&dir);

        atomic_replace(&tmp, &target).unwrap();

        assert_eq!(fs::read(&target).unwrap(), b"new note");
        assert_eq!(dir.names(), vec!["note.rnpf"]);
    }

    #[test]
    fn a_missing_temp_file_is_an_error_and_the_target_stays() {
        let dir = TempDir::new();
        let (tmp, target) = old_and_new(&dir);
        fs::remove_file(&tmp).unwrap();

        let err = atomic_replace(&tmp, &target).unwrap_err();

        assert_eq!(err.kind(), io::ErrorKind::NotFound);
        assert_eq!(fs::read(&target).unwrap(), b"old note");
    }

    #[test]
    fn a_failed_rename_keeps_the_target_and_removes_the_temp_file() {
        let dir = TempDir::new();
        let (tmp, target) = old_and_new(&dir);
        // A directory in the target's place: the rename cannot replace it.
        fs::remove_file(&target).unwrap();
        fs::create_dir(&target).unwrap();

        assert!(replace_now(&tmp, &target).is_err());

        assert!(target.is_dir(), "the target is left as it was");
        assert_eq!(dir.names(), vec!["note.rnpf"], "no temp file left behind");
    }

    #[test]
    fn the_sync_runs_before_the_rename() {
        let dir = TempDir::new();
        let (tmp, target) = old_and_new(&dir);
        let order = RefCell::new(Vec::new());

        replace_with(
            &tmp,
            &target,
            &NO_WAITS,
            &mut |_: &Path| {
                order.borrow_mut().push("sync");
                Ok(())
            },
            &mut |a: &Path, b: &Path| {
                order.borrow_mut().push("rename");
                fs::rename(a, b)
            },
            &mut |_: Duration| {},
        )
        .unwrap();

        assert_eq!(*order.borrow(), ["sync", "rename"]);
        assert_eq!(fs::read(&target).unwrap(), b"new note");
    }

    #[test]
    fn a_failed_sync_never_renames_and_removes_the_temp_file() {
        let dir = TempDir::new();
        let (tmp, target) = old_and_new(&dir);
        let renames = Cell::new(0);

        let err = replace_with(
            &tmp,
            &target,
            &NO_WAITS,
            &mut |_: &Path| Err(io::Error::other("disk gone")),
            &mut |a: &Path, b: &Path| {
                renames.set(renames.get() + 1);
                fs::rename(a, b)
            },
            &mut |_: Duration| {},
        )
        .unwrap_err();

        assert_eq!(err.to_string(), "disk gone");
        assert_eq!(renames.get(), 0, "an unsynced file is never renamed");
        assert_eq!(fs::read(&target).unwrap(), b"old note");
        assert_eq!(dir.names(), vec!["note.rnpf"]);
    }

    #[test]
    fn a_sharing_conflict_is_retried_with_the_backoff_until_it_passes() {
        let dir = TempDir::new();
        let (tmp, target) = old_and_new(&dir);
        let tries = Cell::new(0);
        let pauses = RefCell::new(Vec::new());

        replace_with(
            &tmp,
            &target,
            &RETRY_WAITS,
            &mut sync_file,
            &mut |a: &Path, b: &Path| {
                tries.set(tries.get() + 1);
                if tries.get() <= 2 {
                    return Err(io::Error::new(io::ErrorKind::PermissionDenied, "held"));
                }
                fs::rename(a, b)
            },
            &mut |wait: Duration| pauses.borrow_mut().push(wait),
        )
        .unwrap();

        assert_eq!(tries.get(), 3);
        assert_eq!(
            *pauses.borrow(),
            [Duration::from_millis(50), Duration::from_millis(100)]
        );
        assert_eq!(fs::read(&target).unwrap(), b"new note");
        assert_eq!(dir.names(), vec!["note.rnpf"]);
    }

    #[test]
    fn a_conflict_that_never_clears_gives_up_and_keeps_the_target() {
        let dir = TempDir::new();
        let (tmp, target) = old_and_new(&dir);
        let tries = Cell::new(0);
        let pauses = RefCell::new(Vec::new());

        let err = replace_with(
            &tmp,
            &target,
            &RETRY_WAITS,
            &mut sync_file,
            &mut |_: &Path, _: &Path| {
                tries.set(tries.get() + 1);
                Err(io::Error::new(io::ErrorKind::PermissionDenied, "held"))
            },
            &mut |wait: Duration| pauses.borrow_mut().push(wait),
        )
        .unwrap_err();

        assert_eq!(err.kind(), io::ErrorKind::PermissionDenied);
        assert_eq!(tries.get(), 6, "one try and five retries");
        assert_eq!(*pauses.borrow(), RETRY_WAITS);
        assert_eq!(fs::read(&target).unwrap(), b"old note");
        assert_eq!(dir.names(), vec!["note.rnpf"], "the temp file is removed");
    }

    #[test]
    fn other_errors_are_not_retried() {
        let dir = TempDir::new();
        let (tmp, target) = old_and_new(&dir);
        let tries = Cell::new(0);
        let pauses = Cell::new(0);

        let err = replace_with(
            &tmp,
            &target,
            &RETRY_WAITS,
            &mut sync_file,
            &mut |_: &Path, _: &Path| {
                tries.set(tries.get() + 1);
                Err(io::Error::new(io::ErrorKind::NotFound, "gone"))
            },
            &mut |_: Duration| pauses.set(pauses.get() + 1),
        )
        .unwrap_err();

        assert_eq!(err.kind(), io::ErrorKind::NotFound);
        assert_eq!(tries.get(), 1);
        assert_eq!(pauses.get(), 0);
        assert_eq!(fs::read(&target).unwrap(), b"old note");
        assert_eq!(dir.names(), vec!["note.rnpf"]);
    }

    #[cfg(windows)]
    mod windows {
        use super::*;
        use std::{fs::File, os::windows::fs::OpenOptionsExt};

        /// Holds `target` open so that no other program may delete or replace
        /// it. Dropping the file releases it.
        fn lock(target: &Path) -> File {
            OpenOptions::new()
                .read(true)
                .share_mode(0)
                .open(target)
                .unwrap()
        }

        #[test]
        fn a_target_held_open_keeps_its_content_and_the_temp_file_is_removed() {
            let dir = TempDir::new();
            let (tmp, target) = old_and_new(&dir);
            let held = lock(&target);
            let tries = Cell::new(0);

            let err = replace_with(
                &tmp,
                &target,
                &NO_WAITS,
                &mut sync_file,
                &mut |a: &Path, b: &Path| {
                    tries.set(tries.get() + 1);
                    fs::rename(a, b)
                },
                &mut |_: Duration| {},
            )
            .unwrap_err();
            drop(held);

            // Real Windows errors: the rename must have been classed as a
            // sharing conflict, or it would not have been tried again.
            assert_eq!(tries.get(), 6, "{err}");
            assert_eq!(fs::read(&target).unwrap(), b"old note");
            assert_eq!(dir.names(), vec!["note.rnpf"]);
        }

        #[test]
        fn a_lock_released_after_one_wait_lets_the_replace_succeed() {
            let dir = TempDir::new();
            let (tmp, target) = old_and_new(&dir);
            let mut held = Some(lock(&target));
            let tries = Cell::new(0);

            replace_with(
                &tmp,
                &target,
                &[Duration::from_millis(50)],
                &mut sync_file,
                &mut |a: &Path, b: &Path| {
                    tries.set(tries.get() + 1);
                    fs::rename(a, b)
                },
                // The other program lets go during the first wait.
                &mut |_: Duration| drop(held.take()),
            )
            .unwrap();

            assert_eq!(tries.get(), 2);
            assert_eq!(fs::read(&target).unwrap(), b"new note");
            assert_eq!(dir.names(), vec!["note.rnpf"]);
        }

        #[test]
        fn windows_sharing_codes_are_retried() {
            for code in [5, 32, 33] {
                let err = io::Error::from_raw_os_error(code);
                assert!(is_sharing_conflict(&err), "code {code}");
            }
            assert!(!is_sharing_conflict(&io::Error::from_raw_os_error(2)), "file not found");
        }
    }
}
