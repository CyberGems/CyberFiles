use super::{
    archive_metadata_is_link_like, display_path, transfer_jobs,
    transfer_safety::{publish, rename_exclusive},
    TransferJobControl, TRANSFER_CANCELLED_ERROR,
};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{self, Write},
    os::windows::fs::{MetadataExt, OpenOptionsExt},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

static NEXT: AtomicU64 = AtomicU64::new(1);
const CHANGED: &str = "TRANSFER_CONFLICT_CHANGED";
fn error(e: io::Error) -> String {
    e.to_string()
}

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(super) enum Choice {
    Both,
    Skip,
    Replace,
    Cancel,
}

#[derive(Default, Clone, Serialize)]
pub(super) struct Summary {
    pub skipped: usize,
    pub replaced: usize,
    #[serde(skip)]
    remaining: Option<Choice>,
}

#[derive(Clone, Serialize, PartialEq)]
pub(super) struct Entry {
    path: String,
    size: Option<u64>,
    modified: Option<u128>,
    #[serde(skip)]
    stamp: (u64, u64, u32),
}
impl Entry {
    pub(super) fn read(path: &Path) -> Result<Self, String> {
        let m = fs::symlink_metadata(path).map_err(error)?;
        if archive_metadata_is_link_like(&m) {
            return Err(CHANGED.into());
        }
        Ok(Self {
            path: display_path(path),
            size: m.is_file().then_some(m.len()),
            modified: m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis()),
            stamp: (m.creation_time(), m.last_write_time(), m.file_attributes()),
        })
    }
    fn matches(&self, path: &Path) -> bool {
        Self::read(path).is_ok_and(|e| e.stamp == self.stamp && e.size == self.size)
    }
}

#[derive(Clone, Serialize)]
pub(super) struct Conflict {
    pub id: u64,
    source: Entry,
    destination: Entry,
    replaceable: bool,
}

pub(super) fn pending(job_id: &str) -> Option<Conflict> {
    let jobs = transfer_jobs().lock().ok()?;
    let control = jobs.get(job_id)?;
    let state = control.state.lock().ok()?;
    state.conflict.clone()
}

pub(super) fn answer(job_id: &str, id: u64, choice: Choice, all: bool) -> bool {
    let Ok(jobs) = transfer_jobs().lock() else {
        return false;
    };
    let Some(control) = jobs.get(job_id) else {
        return false;
    };
    let Ok(mut state) = control.state.lock() else {
        return false;
    };
    if !state
        .conflict
        .as_ref()
        .is_some_and(|c| c.id == id && (choice != Choice::Replace || c.replaceable))
    {
        return false;
    }
    state.conflict = None;
    state.answer = Some((choice, all));
    control.changed.notify_all();
    true
}

pub(super) enum Decision {
    Both,
    Skip,
    Replace(Entry),
}

impl Summary {
    pub fn decide(
        &mut self,
        control: &TransferJobControl,
        source: &Path,
        dest: &Path,
        exact: bool,
    ) -> Result<Decision, String> {
        if exact || source == dest || fs::symlink_metadata(dest).is_err() {
            return Ok(Decision::Both);
        }
        let original = source;
        let source = Entry::read(source)?;
        let destination = Entry::read(dest)?;
        let replaceable = source.size.is_some()
            && destination.size.is_some()
            && !source.path.eq_ignore_ascii_case(&destination.path);
        let choice = if let Some(choice) = self
            .remaining
            .filter(|c| *c != Choice::Replace || replaceable)
        {
            choice
        } else {
            let mut state = control.state.lock().map_err(|_| TRANSFER_CANCELLED_ERROR)?;
            state.conflict = Some(Conflict {
                id: NEXT.fetch_add(1, Ordering::Relaxed),
                source: source.clone(),
                destination: destination.clone(),
                replaceable,
            });
            while !state.cancelled && (state.answer.is_none() || state.paused) {
                state = control
                    .changed
                    .wait(state)
                    .map_err(|_| TRANSFER_CANCELLED_ERROR)?;
            }
            state.conflict = None;
            if state.cancelled {
                return Err(TRANSFER_CANCELLED_ERROR.into());
            }
            let (choice, all) = state.answer.take().ok_or(TRANSFER_CANCELLED_ERROR)?;
            if all {
                self.remaining = Some(choice)
            }
            choice
        };
        match choice {
            Choice::Cancel => Err(TRANSFER_CANCELLED_ERROR.into()),
            Choice::Both => Ok(Decision::Both),
            Choice::Skip => {
                self.skipped += 1;
                Ok(Decision::Skip)
            }
            Choice::Replace if replaceable && source.matches(original) => {
                Ok(Decision::Replace(destination))
            }
            Choice::Replace => Err(CHANGED.into()),
        }
    }
}

// The journal stays exclusively open while copying or resolving. A process
// exit releases the handle even if the stage destructor never ran.
#[derive(Serialize, Deserialize)]
struct Record {
    requested: PathBuf,
    created: u64,
}

pub(super) struct Stage {
    pub dir: PathBuf,
    index: PathBuf,
    lock: Option<fs::File>,
}

fn registry() -> io::Result<PathBuf> {
    super::resolve_app_config_directory()
        .map(|d| d.join("transfer-recovery"))
        .map_err(io::Error::other)
}

fn exclusive(path: &Path, new: bool) -> io::Result<fs::File> {
    fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create_new(new)
        .share_mode(0)
        .open(path)
}

impl Stage {
    pub fn create(requested: &Path) -> io::Result<Self> {
        let parent = requested.parent().ok_or(io::ErrorKind::InvalidInput)?;
        #[cfg(not(test))]
        let root = registry()?;
        #[cfg(test)]
        let root = parent.join("journal");
        fs::create_dir_all(&root)?;
        let id = format!(
            "{}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        );
        let dir = parent.canonicalize()?.join(format!(".cyberfiles-{id}"));
        let index = root.join(&id);
        let mut file = exclusive(&index, true)?;
        let result = (|| -> io::Result<()> {
            fs::create_dir(&dir)?;
            // Avoid exposing the scratch payload as a normal folder in the destination.
            use std::os::windows::ffi::OsStrExt;
            use windows_sys::Win32::Storage::FileSystem::{
                SetFileAttributesW, FILE_ATTRIBUTE_HIDDEN,
            };
            let wide: Vec<u16> = dir.as_os_str().encode_wide().chain(Some(0)).collect();
            // SAFETY: the new directory path is NUL terminated and lives through the call.
            unsafe {
                SetFileAttributesW(wide.as_ptr(), FILE_ATTRIBUTE_HIDDEN);
            }
            let record = Record {
                requested: dir
                    .with_file_name(requested.file_name().ok_or(io::ErrorKind::InvalidInput)?),
                created: fs::symlink_metadata(&dir)?.creation_time(),
            };
            serde_json::to_writer(&mut file, &record)?;
            file.flush()?;
            file.sync_all()
        })();
        if let Err(e) = result {
            if e.kind() != io::ErrorKind::AlreadyExists {
                let _ = fs::remove_dir(&dir);
            }
            drop(file);
            let _ = fs::remove_file(index);
            return Err(e);
        }
        Ok(Self {
            dir,
            index,
            lock: Some(file),
        })
    }

    pub fn replace(&self, requested: &Path, expected: &Entry) -> Result<PathBuf, String> {
        let previous = self.dir.join("previous");
        if !expected.matches(requested) {
            return Err(CHANGED.into());
        }
        rename_exclusive(requested, &previous).map_err(error)?;
        // Only publish into a vacant name. If a third party wins the race,
        // keep the old file registered instead of overwriting either version.
        let result = if expected.matches(&previous) {
            rename_exclusive(&self.dir.join("data"), requested).map_err(error)
        } else {
            Err(CHANGED.into())
        };
        if let Err(e) = result {
            let _ = rename_exclusive(&previous, requested);
            return Err(e);
        }
        Ok(requested.into())
    }
}
impl Drop for Stage {
    fn drop(&mut self) {
        // A previous version, failed cleanup or unknown extra entry keeps the journal alive.
        if fs::remove_dir(&self.dir).is_ok() {
            drop(self.lock.take());
            let _ = fs::remove_file(&self.index);
            #[cfg(test)]
            let _ = fs::remove_dir(self.index.parent().unwrap());
        }
    }
}

#[derive(Serialize)]
pub(super) struct Recovery {
    pub id: String,
    pub previous: bool,
    item: Entry,
}

fn open_record(root: &Path, id: &str) -> io::Result<(Stage, PathBuf)> {
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit() || b == b'-') {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let index = root.join(id);
    let lock = exclusive(&index, false)?;
    let record: Record = serde_json::from_reader(&lock)?;
    let requested = record.requested;
    if !requested.is_absolute() || requested.file_name().is_none() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let dir = requested.with_file_name(format!(".cyberfiles-{id}"));
    let meta = fs::symlink_metadata(&dir)?;
    if !meta.is_dir()
        || archive_metadata_is_link_like(&meta)
        || meta.creation_time() != record.created
        || dir.canonicalize()? != dir
    {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok((
        Stage {
            dir,
            index,
            lock: Some(lock),
        },
        requested,
    ))
}

fn payload(previous: bool) -> &'static str {
    if previous {
        "previous"
    } else {
        "data"
    }
}

pub(super) fn list(root: &Path) -> io::Result<Vec<Recovery>> {
    let mut items = Vec::new();
    if !root.try_exists()? {
        return Ok(items);
    }
    for file in fs::read_dir(root)? {
        let id = file?.file_name().to_string_lossy().into_owned();
        let Ok((stage, requested)) = open_record(root, &id) else {
            continue;
        };
        for previous in [true, false] {
            if let Ok(mut item) = Entry::read(&stage.dir.join(payload(previous))) {
                item.path = display_path(&requested);
                items.push(Recovery {
                    id: id.clone(),
                    previous,
                    item,
                });
            }
        }
    }
    items.sort_by(|a, b| a.item.path.cmp(&b.item.path));
    Ok(items)
}

pub(super) fn items() -> Result<Vec<Recovery>, String> {
    list(&registry().map_err(error)?).map_err(error)
}

pub(super) fn resolve(
    root: &Path,
    id: &str,
    previous: bool,
    discard: bool,
) -> Result<String, String> {
    let (stage, requested) = open_record(root, id).map_err(error)?;
    let from = stage.dir.join(payload(previous));
    Entry::read(&from)?;
    if discard {
        super::recycle_path(&display_path(&from))?;
        Ok(String::new())
    } else {
        let to = if previous {
            requested
        } else {
            let mut name = requested.file_name().unwrap().to_owned();
            name.push(".partial");
            requested.with_file_name(name)
        };
        publish(&from, &to, false)
            .map(|p| display_path(&p))
            .map_err(error)
    }
}
pub(super) fn recover(id: &str, previous: bool, discard: bool) -> Result<String, String> {
    resolve(&registry().map_err(error)?, id, previous, discard)
}
