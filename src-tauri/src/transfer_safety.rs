use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::SystemTime,
};

pub(super) fn rename_exclusive(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::MoveFileExW;
    let wide = |p: &Path| {
        p.as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>()
    };
    let (from, to) = (wide(from), wide(to));
    // SAFETY: both buffers are terminated and live until the call returns.
    // Zero flags forbid replacement and implicit cross-volume copies.
    if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) } == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

pub(super) fn publish(source: &Path, requested: &Path, exact: bool) -> io::Result<PathBuf> {
    let name = requested
        .file_name()
        .ok_or(io::ErrorKind::InvalidInput)?
        .to_string_lossy();
    for index in 0..=1_000_000 {
        let candidate = requested.with_file_name(super::unique_child_name(&name, index));
        match rename_exclusive(source, &candidate) {
            Ok(()) => return Ok(candidate),
            Err(e)
                if e.kind() == io::ErrorKind::AlreadyExists
                    || fs::symlink_metadata(&candidate).is_ok() =>
            {
                if exact {
                    return Err(io::ErrorKind::AlreadyExists.into());
                }
            }
            Err(e) => return Err(e),
        }
    }
    Err(io::ErrorKind::AlreadyExists.into())
}

pub(super) fn describe(e: io::Error, exact: bool) -> String {
    if exact && e.kind() == io::ErrorKind::AlreadyExists {
        "UNDO_DESTINATION_CONFLICT".into()
    } else {
        e.to_string()
    }
}

struct Stage(PathBuf);
impl Drop for Stage {
    fn drop(&mut self) {
        // Only remove the exclusively created scratch directory, never a published path.
        if let Err(e) = fs::remove_dir_all(&self.0) {
            eprintln!("Transfer cleanup failed for {}: {e}", self.0.display());
        }
    }
}

pub(super) fn staged_copy(
    requested: &Path,
    exact: bool,
    copy: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<PathBuf, String> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let parent = requested
        .parent()
        .ok_or_else(|| io::ErrorKind::InvalidInput.to_string())?;
    let stage = loop {
        let dir = parent.join(format!(
            ".cyberfiles-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        if dir == requested {
            continue;
        }
        match fs::create_dir(&dir) {
            Ok(()) => break Stage(dir),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    };
    let payload = stage.0.join("data");
    copy(&payload)?;
    publish(&payload, requested, exact).map_err(|e| describe(e, exact))
}

// A new file arriving during a move must prevent folder removal, not be deleted.
#[derive(Default)]
pub(super) struct Originals(Vec<(PathBuf, Option<(u64, SystemTime)>)>);
impl Originals {
    pub(super) fn record(&mut self, path: &Path, m: &fs::Metadata) -> Result<(), String> {
        let fingerprint = if m.is_dir() {
            None
        } else {
            Some((m.len(), m.modified().map_err(|e| e.to_string())?))
        };
        self.0.push((path.to_owned(), fingerprint));
        Ok(())
    }
    pub(super) fn remove(self) -> Result<(), String> {
        for (path, expected) in self.0.into_iter().rev() {
            let m = fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
            if super::archive_metadata_is_link_like(&m) {
                return Err(io::ErrorKind::InvalidData.to_string());
            }
            match expected {
                Some((len, time))
                    if m.is_file() && m.len() == len && m.modified().ok() == Some(time) =>
                {
                    fs::remove_file(path)
                }
                None if m.is_dir() => fs::remove_dir(path),
                _ => return Err(io::ErrorKind::InvalidData.to_string()),
            }
            .map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

pub(super) fn finish_move(result: Result<(), String>) -> Result<(), String> {
    result.map_err(|reason| {
        format!("The item was copied, but its original could not be removed ({reason}).")
    })
}

// The existing parent of an "Extract here" job must never become an undo target.
pub(super) fn extracted_roots(files: &[PathBuf], directories: &[PathBuf]) -> Vec<String> {
    let created: std::collections::HashSet<&Path> =
        directories.iter().map(PathBuf::as_path).collect();
    directories
        .iter()
        .chain(files)
        .filter(|p| !p.ancestors().skip(1).any(|parent| created.contains(parent)))
        .map(|p| super::display_path(p))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn scratch() -> Stage {
        static ID: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!(
            "cyberfiles-safety-{}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(SystemTime::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&dir).unwrap();
        Stage(dir)
    }
    #[test]
    fn extraction_undo_and_cleanup_preserve_unrelated_files() {
        let root = scratch();
        let existing = root.0.join("existing");
        let new = existing.join("created");
        fs::create_dir_all(&new).unwrap();
        let files = [existing.join("file"), new.join("child")];
        for file in &files {
            fs::write(file, b"data").unwrap();
        }
        fs::write(new.join("unrelated"), b"keep").unwrap();
        let dirs = [new.clone()];
        assert_eq!(
            extracted_roots(&files, &dirs),
            vec![crate::display_path(&new), crate::display_path(&files[0])]
        );
        assert!(extracted_roots(&[], &[]).is_empty());
        crate::cleanup_archive_extraction_artifacts(&files, &dirs).unwrap();
        assert_eq!(fs::read(new.join("unrelated")).unwrap(), b"keep");
        assert!(!files[0].exists());
    }

    #[test]
    fn explicit_rename_rejects_collisions_and_invalid_names() {
        let root = scratch();
        let from = root.0.join("from.txt");
        let to = root.0.join("to.txt");
        fs::write(&from, b"source").unwrap();
        fs::write(&to, b"dest").unwrap();
        assert!(crate::rename_native_item(&crate::display_path(&from), "to.txt").is_err());
        assert!(crate::validate_child_name("trailing ").is_err());
        assert_eq!(fs::read(&from).unwrap(), b"source");
        assert_eq!(fs::read(&to).unwrap(), b"dest");
    }

    #[test]
    fn identical_names_and_late_arrivals_never_replace_data() {
        let root = scratch();
        let dest = root.0.join("report.txt");
        let first = staged_copy(&dest, false, |p| {
            fs::write(p, b"one").map_err(|e| e.to_string())
        })
        .unwrap();
        let second = staged_copy(&dest, false, |p| {
            fs::write(p, b"two").map_err(|e| e.to_string())
        })
        .unwrap();
        assert_eq!(fs::read(first).unwrap(), b"one");
        assert_eq!(fs::read(second).unwrap(), b"two");
        let src = root.0.join("source");
        fs::write(&src, b"three").unwrap();
        assert_eq!(
            publish(&src, &dest, true).unwrap_err().kind(),
            io::ErrorKind::AlreadyExists
        );
        let result = publish(&src, &dest, false).unwrap();
        assert_eq!(fs::read(result).unwrap(), b"three");
        assert_eq!(fs::read(&dest).unwrap(), b"one");
        let late = root.0.join("late");
        let err = staged_copy(&late, true, |p| {
            fs::write(p, b"mine").unwrap();
            fs::write(&late, b"other").unwrap();
            Ok(())
        })
        .unwrap_err();
        assert_eq!(err, "UNDO_DESTINATION_CONFLICT");
        assert_eq!(fs::read(late).unwrap(), b"other");
    }
    #[test]
    fn interrupted_directory_copy_cleans_only_staging() {
        let root = scratch();
        let dest = root.0.join("folder");
        fs::create_dir(&dest).unwrap();
        fs::write(dest.join("original"), b"keep").unwrap();
        let result = staged_copy(&dest, false, |p| {
            fs::create_dir(p).unwrap();
            fs::write(p.join("partial"), b"bytes").unwrap();
            Err("TRANSFER_CANCELLED".into())
        });
        assert!(result.is_err());
        assert_eq!(fs::read(dest.join("original")).unwrap(), b"keep");
        assert_eq!(fs::read_dir(&root.0).unwrap().count(), 1);
    }
    #[test]
    fn failed_source_cleanup_keeps_the_complete_published_tree() {
        let root = scratch();
        let src = root.0.join("source");
        let dest = root.0.join("destination");
        fs::create_dir(&src).unwrap();
        let mut originals = Originals::default();
        let output = staged_copy(&dest, false, |p| {
            fs::create_dir(p).unwrap();
            originals.record(&src, &fs::metadata(&src).unwrap())?;
            for name in ["changed", "removed"] {
                let entry = src.join(name);
                fs::write(&entry, name).unwrap();
                originals.record(&entry, &fs::metadata(&entry).unwrap())?;
                fs::copy(&entry, p.join(name)).unwrap();
            }
            Ok(())
        })
        .unwrap();
        fs::write(src.join("changed"), b"new content").unwrap();
        let err = finish_move(originals.remove()).unwrap_err();
        assert!(err.contains("original could not be removed"));
        assert!(!src.join("removed").exists());
        assert_eq!(fs::read(src.join("changed")).unwrap(), b"new content");
        for name in ["changed", "removed"] {
            assert_eq!(fs::read_to_string(output.join(name)).unwrap(), name);
        }
    }
    #[test]
    fn new_source_children_are_never_deleted() {
        let root = scratch();
        let mut originals = Originals::default();
        originals
            .record(&root.0, &fs::metadata(&root.0).unwrap())
            .unwrap();
        fs::write(root.0.join("new"), b"keep").unwrap();
        assert!(originals.remove().is_err());
        assert_eq!(fs::read(root.0.join("new")).unwrap(), b"keep");
    }
}
