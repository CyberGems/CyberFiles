use std::{
    fs, io,
    path::{Path, PathBuf},
    time::SystemTime,
};

// Index complete paths before filtering, so a parent selected after its
// children still wins without repeatedly scanning the whole selection.
pub(super) fn selection_roots(items: Vec<(String, PathBuf)>) -> Vec<(String, PathBuf)> {
    let mut selected = std::collections::HashMap::with_capacity(items.len());
    let keys: Vec<_> = items
        .iter()
        .enumerate()
        .map(|(i, (_, path))| {
            let key = PathBuf::from(super::display_path(path).to_lowercase());
            selected.entry(key.clone()).or_insert(i);
            key
        })
        .collect();
    items
        .into_iter()
        .enumerate()
        .filter_map(|(i, item)| {
            let key = &keys[i];
            (selected[key] == i
                && !key
                    .ancestors()
                    .skip(1)
                    .any(|parent| selected.contains_key(parent)))
            .then_some(item)
        })
        .collect()
}

// Never return Interrupted for user cancellation: io::copy and write_all
// automatically retry that error, which would spin forever on a cancelled job.
pub(super) fn check_archive_write(control: &super::TransferJobControl) -> io::Result<()> {
    super::wait_for_transfer_job(control).map_err(io::Error::other)
}

pub(super) fn copy_bytes(
    input: &mut impl io::Read,
    output: &mut impl io::Write,
    buffer: &mut [u8],
    expected: u64,
    mut progress: impl FnMut(u64) -> Result<(), String>,
) -> Result<(), String> {
    let mut total = 0u64;
    loop {
        progress(0)?;
        let count = match input.read(buffer) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(e.to_string()),
        };
        total = total.saturating_add(count as u64);
        if total > expected {
            return Err("TRANSFER_SOURCE_CHANGED".into());
        }
        output
            .write_all(&buffer[..count])
            .map_err(|e| e.to_string())?;
        progress(count as u64)?;
    }
    if total != expected {
        return Err("TRANSFER_SOURCE_CHANGED".into());
    }
    output.flush().map_err(|e| e.to_string())
}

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

pub(super) fn staged_copy(
    requested: &Path,
    checkpoint: impl FnMut() -> Result<(), String>,
    exact: bool,
    copy: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<PathBuf, String> {
    stage_with_choice(requested, checkpoint, exact, None, copy)
}

pub(super) fn stage_with_choice(
    requested: &Path,
    mut checkpoint: impl FnMut() -> Result<(), String>,
    exact: bool,
    replacement: Option<&super::transfer_decisions::Entry>,
    copy: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<PathBuf, String> {
    let stage = super::transfer_decisions::Stage::create(requested).map_err(|e| e.to_string())?;
    let payload = stage.dir.join("data");
    let result = (|| {
        copy(&payload)?;
        if let Some(expected) = replacement {
            checkpoint()?;
            return stage.replace(requested, expected);
        }
        // Scanners may briefly hold a just-written child open without delete
        // sharing. Keep the finished stage while retrying only the final rename.
        let mut delays = [30, 60, 120, 240, 480, 960].into_iter();
        loop {
            checkpoint()?;
            match publish(&payload, requested, exact) {
                Err(error) if matches!(error.raw_os_error(), Some(5 | 32 | 33)) => {
                    let Some(delay) = delays.next() else {
                        return Err(error.to_string());
                    };
                    std::thread::sleep(std::time::Duration::from_millis(delay));
                }
                result => return result.map_err(|e| describe(e, exact)),
            }
        }
    })();
    if result.is_err() {
        if let Ok(m) = fs::symlink_metadata(&payload) {
            let cleanup = if m.is_dir() {
                fs::remove_dir_all(&payload)
            } else {
                fs::remove_file(&payload)
            };
            if let Err(e) = cleanup {
                eprintln!("Transfer cleanup failed: {e}");
            }
        }
    }
    result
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
        self.remove_checked(None)
    }

    pub(super) fn remove_after_publish(
        self,
        source: &Path,
        published: &Path,
    ) -> Result<(), String> {
        self.remove_checked(Some((source, published)))
    }

    fn remove_checked(self, local: Option<(&Path, &Path)>) -> Result<(), String> {
        for (path, expected) in self.0.into_iter().rev() {
            // Removable media can vanish after the rename but before cleanup.
            if let Some((source, published)) = local {
                let relative = path.strip_prefix(source).map_err(|e| e.to_string())?;
                let dest = if relative.as_os_str().is_empty() {
                    published.to_owned()
                } else {
                    published.join(relative)
                };
                let copy = fs::symlink_metadata(&dest).map_err(|e| e.to_string())?;
                if super::archive_metadata_is_link_like(&copy)
                    || match expected {
                        Some((len, _)) => !copy.is_file() || copy.len() != len,
                        None => !copy.is_dir(),
                    }
                {
                    return Err("TRANSFER_DESTINATION_CHANGED".into());
                }
            }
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
    use std::sync::atomic::{AtomicU64, Ordering};

    #[test]
    fn large_selection_preserves_order_and_collapses_nested_paths() {
        let mut items: Vec<_> = (0..100_001)
            .map(|i| (i.to_string(), PathBuf::from(format!(r"C:\data\entry-{i}"))))
            .collect();
        items.push(("dup".into(), PathBuf::from(r"C:\DATA\entry-9")));
        items.push(("child".into(), PathBuf::from(r"C:\other\folder\x")));
        items.push(("parent".into(), PathBuf::from(r"C:\other")));
        let roots = selection_roots(items);
        assert_eq!(roots.len(), 100_002);
        assert_eq!(roots[9].0, "9");
        assert_eq!(roots.last().unwrap().0, "parent");
    }

    #[test]
    fn failed_writes_and_interrupted_reads_never_publish_partial_files() {
        struct Fault<'a> {
            file: &'a mut fs::File,
            code: i32,
            written: bool,
        }
        impl io::Write for Fault<'_> {
            fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
                if self.written && self.code != 0 {
                    return Err(io::Error::from_raw_os_error(self.code));
                }
                self.written = true;
                self.file.write(&buf[..buf.len().min(3)])
            }
            fn flush(&mut self) -> io::Result<()> {
                Err(io::Error::from_raw_os_error(112))
            }
        }
        let root = scratch();
        let dest = root.0.join("out");
        fs::write(&dest, b"keep").unwrap();
        // ERROR_DISK_FULL, ERROR_NETNAME_DELETED, ERROR_DEVICE_NOT_CONNECTED, delayed flush.
        for code in [112, 64, 1167, 0] {
            let error = staged_copy(&dest, false, |stage| {
                let mut file = fs::File::create_new(stage).unwrap();
                let mut output = Fault {
                    file: &mut file,
                    code,
                    written: false,
                };
                copy_bytes(
                    &mut &b"payload"[..],
                    &mut output,
                    &mut [0; 4],
                    7,
                    |_| Ok(()),
                )
            })
            .unwrap_err();
            assert_eq!(
                error,
                io::Error::from_raw_os_error(if code == 0 { 112 } else { code }).to_string()
            );
            assert_eq!(fs::read(&dest).unwrap(), b"keep");
            assert_eq!(fs::read_dir(&root.0).unwrap().count(), 1);
        }
        for expected in [2, 9] {
            assert_eq!(
                copy_bytes(
                    &mut &b"data"[..],
                    &mut Vec::new(),
                    &mut [0; 3],
                    expected,
                    |_| Ok(())
                )
                .unwrap_err(),
                "TRANSFER_SOURCE_CHANGED"
            );
        }
    }

    #[test]
    fn archive_cancel_is_not_a_retryable_io_interruption() {
        let control = crate::TransferJobControl {
            state: std::sync::Mutex::new(crate::TransferJobState {
                paused: true,
                cancelled: true,
                ..Default::default()
            }),
            changed: std::sync::Condvar::new(),
        };
        let error = check_archive_write(&control).unwrap_err();
        assert_ne!(error.kind(), io::ErrorKind::Interrupted);
        assert_eq!(error.to_string(), crate::TRANSFER_CANCELLED_ERROR);
    }

    #[test]
    fn missing_or_incomplete_destination_preserves_move_source() {
        let root = scratch();
        let file = root.0.join("original");
        let dest = root.0.join("published");
        fs::write(&file, b"keep").unwrap();
        for state in ["missing", "short", "complete"] {
            let mut entries = Originals::default();
            entries
                .record(&file, &fs::metadata(&file).unwrap())
                .unwrap();
            if state == "short" {
                fs::write(&dest, b"x").unwrap();
            }
            if state == "complete" {
                fs::copy(&file, &dest).unwrap();
            }
            assert_eq!(
                entries.remove_after_publish(&file, &dest).is_ok(),
                state == "complete"
            );
            assert_eq!(file.exists(), state != "complete");
        }
    }

    #[test]
    fn abrupt_exit_keeps_partial_data_isolated_and_allows_fresh_copy() {
        const FIXTURE: &str = "CYBERFILES_TEST_CRASH_STAGE";
        if let Some(dir) = std::env::var_os(FIXTURE) {
            let dest = PathBuf::from(dir).join("result.bin");
            let _ = staged_copy(&dest, false, |stage| {
                fs::write(stage, b"partial").unwrap();
                // Simulate process loss before publication, without unwinding Drop.
                std::process::exit(37);
            });
            panic!("child did not enter the staging area");
        }
        let root = scratch();
        let source = root.0.join("original");
        fs::write(&source, b"complete").unwrap();
        let status=std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact","transfer_safety::tests::abrupt_exit_keeps_partial_data_isolated_and_allows_fresh_copy"])
            .env(FIXTURE,&root.0).status().unwrap();
        assert_eq!(status.code(), Some(37));
        let dest = root.0.join("result.bin");
        assert!(!dest.exists());
        let result = staged_copy(&dest, false, |stage| {
            fs::copy(&source, stage)
                .map(|_| ())
                .map_err(|e| e.to_string())
        })
        .unwrap();
        assert_eq!(result, dest);
        assert_eq!(fs::read(source).unwrap(), b"complete");
        assert_eq!(fs::read(&dest).unwrap(), b"complete");
        let journal = root.0.join("journal");
        let entries = crate::transfer_decisions::list(&journal).unwrap();
        assert_eq!(entries.len(), 1);
        fs::write(root.0.join("result.bin.partial"), b"existing").unwrap();
        let saved =
            crate::transfer_decisions::resolve(&journal, &entries[0].id, false, false).unwrap();
        assert_eq!(fs::read(saved).unwrap(), b"partial");
        assert_eq!(
            fs::read(root.0.join("result.bin.partial")).unwrap(),
            b"existing"
        );
        assert_eq!(fs::read(dest).unwrap(), b"complete");
        assert!(crate::transfer_decisions::list(&journal)
            .unwrap()
            .is_empty());
    }

    #[test]
    fn conflict_choices_are_bound_to_the_job_and_request() {
        use crate::transfer_decisions::{answer, pending, Choice, Decision, Summary};
        use std::sync::{Arc, Condvar, Mutex};
        let root = scratch();
        let source = root.0.join("source");
        let dest = root.0.join("dest");
        fs::write(&source, b"incoming").unwrap();
        fs::write(&dest, b"existing").unwrap();
        for choice in [Choice::Skip, Choice::Both, Choice::Replace, Choice::Cancel] {
            let control = Arc::new(crate::TransferJobControl {
                state: Mutex::default(),
                changed: Condvar::new(),
            });
            let id = "test-conflict-choice";
            crate::transfer_jobs()
                .lock()
                .unwrap()
                .insert(id.into(), control.clone());
            std::thread::scope(|scope| {
                let worker = scope.spawn(|| {
                    let mut summary = Summary::default();
                    for _ in 0..2 {
                        let decision = summary.decide(&control, &source, &dest, false);
                        match choice {
                            Choice::Skip => assert!(matches!(decision, Ok(Decision::Skip))),
                            Choice::Both => assert!(matches!(decision, Ok(Decision::Both))),
                            Choice::Replace => assert!(matches!(decision, Ok(Decision::Replace(_)))),
                            Choice::Cancel => {
                                assert!(matches!(decision, Err(e) if e == crate::TRANSFER_CANCELLED_ERROR));
                                return;
                            }
                        }
                    }
                    assert_eq!(summary.skipped, if choice == Choice::Skip {2} else {0});
                });
                let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
                while !worker.is_finished() {
                    if let Some(request) = pending(id) {
                        assert!(!answer(id, request.id + 1, choice, true));
                        assert!(answer(id, request.id, choice, true));
                        assert!(!answer(id, request.id, choice, true));
                        break;
                    }
                    if std::time::Instant::now() >= deadline {
                        break;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(2));
                }
                while !worker.is_finished() && std::time::Instant::now() < deadline {
                    std::thread::sleep(std::time::Duration::from_millis(2));
                }
                if !worker.is_finished() {
                    crate::cancel_transfer_operation(id.into()).unwrap();
                    panic!("conflict did not resolve");
                }
                worker.join().unwrap();
            });
            crate::transfer_jobs().lock().unwrap().remove(id);
        }
        assert_eq!(fs::read(&dest).unwrap(), b"existing");
    }

    #[test]
    fn replace_retains_previous_and_rejects_changed_target() {
        use crate::transfer_decisions::{list, resolve, Entry};
        let root = scratch();
        let journal = root.0.join("journal");
        let dest = root.0.join("out.txt");
        fs::write(&dest, b"old").unwrap();
        let expected = Entry::read(&dest).unwrap();
        stage_with_choice(
            &dest,
            || Ok(()),
            false,
            Some(&expected),
            |p| {
                fs::write(p, b"new file").unwrap();
                assert!(list(&journal).unwrap().is_empty());
                Ok(())
            },
        )
        .unwrap();
        let entries = list(&journal).unwrap();
        assert_eq!(entries.len(), 1);
        assert!(entries[0].previous);
        assert!(resolve(&journal, "../unknown", true, false).is_err());
        let saved = resolve(&journal, &entries[0].id, true, false).unwrap();
        assert_eq!(fs::read(saved).unwrap(), b"old");
        assert_eq!(fs::read(&dest).unwrap(), b"new file");
        let err = stage_with_choice(
            &dest,
            || Ok(()),
            false,
            Some(&expected),
            |p| {
                fs::write(p, b"late").unwrap();
                Ok(())
            },
        )
        .unwrap_err();
        assert_eq!(err, "TRANSFER_CONFLICT_CHANGED");
        assert_eq!(fs::read(&dest).unwrap(), b"new file");
    }

    #[test]
    fn transient_reads_are_retried_but_disconnection_and_cancellation_stop_copying() {
        struct Reader(u8);
        impl io::Read for Reader {
            fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
                self.0 += 1;
                match self.0 {
                    1 => Err(io::ErrorKind::Interrupted.into()),
                    2 => {
                        buf[0] = 42;
                        Ok(1)
                    }
                    _ => Err(io::Error::from_raw_os_error(1167)),
                }
            }
        }
        let mut out = Vec::new();
        let err = copy_bytes(&mut Reader(0), &mut out, &mut [0; 4], 3, |_| Ok(())).unwrap_err();
        assert_eq!(out, vec![42]);
        assert_eq!(err, io::Error::from_raw_os_error(1167).to_string());
        let mut written = 0;
        let err = copy_bytes(
            &mut &b"data"[..],
            &mut Vec::new(),
            &mut [0; 2],
            4,
            |count| {
                if written > 0 {
                    return Err(crate::TRANSFER_CANCELLED_ERROR.into());
                }
                written += count;
                Ok(())
            },
        )
        .unwrap_err();
        assert_eq!(written, 2);
        assert_eq!(err, crate::TRANSFER_CANCELLED_ERROR);
    }

    #[test]
    fn a_short_windows_lock_does_not_discard_the_completed_stage() {
        use std::os::windows::fs::OpenOptionsExt;
        let root = scratch();
        let dest = root.0.join("output");
        let mut unlock = None;
        let result = staged_copy(&dest, false, |stage| {
            fs::create_dir(stage).unwrap();
            let file = stage.join("file");
            fs::write(&file, b"complete").unwrap();
            let lock = fs::OpenOptions::new()
                .read(true)
                .share_mode(0)
                .open(&file)
                .unwrap();
            let error = rename_exclusive(stage, &dest).unwrap_err();
            assert!(matches!(error.raw_os_error(), Some(5 | 32 | 33)), "{error}");
            eprintln!("Blocked directory rename: {error}");
            unlock = Some(std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(100));
                drop(lock);
            }));
            Ok(())
        })
        .unwrap();
        unlock.unwrap().join().unwrap();
        assert_eq!(fs::read(result.join("file")).unwrap(), b"complete");
    }

    #[test]
    fn cancellation_during_publish_backoff_never_commits_the_stage() {
        use std::os::windows::fs::OpenOptionsExt;
        let root = scratch();
        let dest = root.0.join("cancelled");
        let lock = std::cell::RefCell::new(None);
        let mut attempts = 0;
        let error = super::staged_copy(
            &dest,
            || {
                attempts += 1;
                if attempts == 1 {
                    return Ok(());
                }
                drop(lock.take());
                Err(crate::TRANSFER_CANCELLED_ERROR.to_owned())
            },
            false,
            |stage| {
                fs::write(stage, b"data").unwrap();
                lock.replace(Some(
                    fs::OpenOptions::new()
                        .read(true)
                        .share_mode(0)
                        .open(stage)
                        .unwrap(),
                ));
                Ok(())
            },
        )
        .unwrap_err();
        assert_eq!(error, crate::TRANSFER_CANCELLED_ERROR);
        assert_eq!(attempts, 2);
        assert_eq!(fs::read_dir(&root.0).unwrap().count(), 0);
    }

    fn staged_copy(
        dest: &Path,
        exact: bool,
        copy: impl FnOnce(&Path) -> Result<(), String>,
    ) -> Result<PathBuf, String> {
        super::staged_copy(dest, || Ok(()), exact, copy)
    }

    struct Stage(PathBuf);
    impl Drop for Stage {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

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
