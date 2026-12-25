//! Reads and writes single files of a task's folder. A file is only ever written over a version that
//! is kept somewhere else.

use super::super::git::{self, Entry};
use super::snapshot::{self, OnDisk, Place, on_disk};
use ide_core::{IdeError, IdeResult};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

const RUNS: &str = "100755";

/// Whether the folder has exactly this at `path`.
pub(super) fn is(top: &Path, path: &str, entry: &Entry) -> IdeResult<bool> {
    Ok(match on_disk(top, path) {
        OnDisk::Gone => !entry.is_there(),
        _ if !entry.is_there() || entry.mode == git::MODULE => false,
        OnDisk::Link(to) => {
            entry.mode == git::LINK && git::contents(top, &[&entry.object])?.pop().flatten().is_some_and(|b| b == to)
        }
        OnDisk::File(_) => {
            entry.mode != git::LINK
                && same_mode(&top.join(path), entry)?
                && git::text(top, &["hash-object", &format!("--path={path}"), "--", path])? == entry.object
        }
    })
}

#[cfg(unix)]
fn same_mode(at: &Path, entry: &Entry) -> IdeResult<bool> {
    use std::os::unix::fs::PermissionsExt as _;
    Ok((std::fs::metadata(at)?.permissions().mode() & 0o100 != 0) == (entry.mode == RUNS))
}

#[cfg(not(unix))]
#[allow(clippy::unnecessary_wraps)]
fn same_mode(_: &Path, _: &Entry) -> IdeResult<bool> {
    Ok(true)
}

/// Brings the file at `path` to `entry`.
pub(super) fn write(top: &Path, path: &str, entry: &Entry) -> IdeResult<()> {
    let at = top.join(path);
    if !entry.is_there() {
        return remove(top, path);
    }
    let link = entry.mode == git::LINK;
    let bytes = if link {
        git::contents(top, &[&entry.object])?.pop().flatten()
    } else {
        Some(git::bytes(top, &["cat-file", "--filters", &format!("--path={path}"), &entry.object], None, None)?)
    };
    let bytes = bytes.ok_or_else(|| IdeError::unavailable(format!("The kept version of {path} can't be read")))?;
    if let Some(parent) = at.parent() {
        std::fs::create_dir_all(parent)?;
    }
    // Writing goes through a link, to a file that is another one.
    if at.is_symlink() {
        std::fs::remove_file(&at)?;
    }
    if link {
        return write_link(&at, &bytes);
    }
    ide_vfs::write_atomic(&at, &bytes)?;
    set_mode(&at, entry)
}

#[cfg(unix)]
fn write_link(at: &Path, to: &[u8]) -> IdeResult<()> {
    use std::os::unix::ffi::OsStrExt as _;
    if at.exists() {
        std::fs::remove_file(at)?;
    }
    Ok(std::os::unix::fs::symlink(std::ffi::OsStr::from_bytes(to), at)?)
}

/// As Git does where it can make no links.
#[cfg(not(unix))]
fn write_link(at: &Path, to: &[u8]) -> IdeResult<()> {
    ide_vfs::write_atomic(at, to).map(drop)
}

#[cfg(unix)]
fn set_mode(at: &Path, entry: &Entry) -> IdeResult<()> {
    use std::os::unix::fs::PermissionsExt as _;
    let now = std::fs::metadata(at)?.permissions().mode();
    let wanted = if entry.mode == RUNS { now | ((now & 0o444) >> 2) } else { now & !0o111 };
    if wanted != now {
        std::fs::set_permissions(at, std::fs::Permissions::from_mode(wanted))?;
    }
    Ok(())
}

#[cfg(not(unix))]
#[allow(clippy::unnecessary_wraps)]
fn set_mode(_: &Path, _: &Entry) -> IdeResult<()> {
    Ok(())
}

/// Takes a file away, and the folders that are empty then.
pub(super) fn remove(top: &Path, path: &str) -> IdeResult<()> {
    let at = top.join(path);
    match std::fs::remove_file(&at) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
        _ => {}
    }
    let mut parent = at.parent();
    while let Some(dir) = parent.filter(|d| *d != top && d.starts_with(top)) {
        if std::fs::remove_dir(dir).is_err() {
            break;
        }
        parent = dir.parent();
    }
    Ok(())
}

fn index_of(top: &Path) -> IdeResult<PathBuf> {
    Ok(top.join(git::text(top, &["rev-parse", "--git-path", "index"])?))
}

/// Moves of the branch that are looked back at to know a version that was committed once.
const LOOK_BACK: &str = "20";

/// What became of the versions the index had for itself.
#[derive(Debug, Default)]
pub(super) struct Followed {
    /// Of files the task did not commit: still staged.
    pub stays: BTreeSet<String>,
    /// Of files that were committed as they are on the disk: kept on a hidden ref.
    pub saved: BTreeSet<String>,
}

/// Whether one of `commits` has exactly this at `path`.
fn is_in_one<'a>(top: &Path, commits: impl Iterator<Item = &'a str>, path: &str, entry: &Entry) -> IdeResult<bool> {
    for commit in commits {
        let there = snapshot::entry_at(top, commit, path)?;
        if there == *entry || !there.is_there() && !entry.is_there() {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Brings the index to `new`, where the branch is now. Only what the commits are about follows, and
/// what was behind already; anything else that is staged stays so.
pub(super) fn follow(place: &Place, task: u32, new: &str) -> IdeResult<Followed> {
    let top = &place.top;
    if !index_of(top)?.exists() {
        return git::text(top, &["reset", "-q"]).map(|_| Followed::default());
    }
    let mut followed = Followed::default();
    let (mut back, mut own) = (BTreeMap::new(), BTreeMap::new());
    let staged = git::differences(top, &["--cached", "--no-renames", new, "--"], None)?;
    if !staged.is_empty() {
        let committed = git::differences(top, &["--no-renames", &place.base, new, "--"], None)?;
        let committed: BTreeSet<String> = committed.into_iter().map(|d| d.path).collect();
        let log = git::run(top, &["log", "-g", "-n", LOOK_BACK, "--format=%H", "HEAD"])?.stdout;
        let earlier: BTreeSet<&str> = log.lines().chain([place.head.as_str(), &place.base]).collect();
        let copies = snapshot::copies(top, &place.work, task)?;
        for d in staged {
            if !is_in_one(top, earlier.iter().copied(), &d.path, &d.new)? {
                if !committed.contains(&d.path) {
                    followed.stays.insert(d.path);
                    continue;
                }
                if d.new.is_there() && !is_in_one(top, copies.iter().map(String::as_str), &d.path, &d.new)? {
                    own.insert(d.path.clone(), d.new);
                }
            }
            back.insert(d.path, d.old);
        }
    }
    let (kept, not_kept) = snapshot::keep_staged(place, task, new, own)?;
    for path in not_kept {
        // It can't be kept anywhere else, so it stays where it is.
        back.remove(&path);
        followed.stays.insert(path);
    }
    followed.saved = kept;
    if !back.is_empty() {
        snapshot::set_entries(top, None, &back)?;
    }
    // Says that files differ when they do, which is no error.
    let _ = git::run(top, &["update-index", "-q", "--refresh"])?;
    Ok(followed)
}

/// The checkout's index as it is, for [`put_index`].
pub(super) fn index(top: &Path) -> IdeResult<Option<Vec<u8>>> {
    match std::fs::read(index_of(top)?) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// Puts an index back, in the way Git writes it: nobody else writes it meanwhile.
pub(super) fn put_index(top: &Path, bytes: &[u8]) -> IdeResult<()> {
    let at = index_of(top)?;
    let lock = at.with_extension("lock");
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&lock)?;
    let written = std::io::Write::write_all(&mut file, bytes).and_then(|()| file.sync_all());
    drop(file);
    let done = written.and_then(|()| std::fs::rename(&lock, &at));
    if done.is_err() {
        let _ = std::fs::remove_file(&lock);
    }
    Ok(done?)
}
