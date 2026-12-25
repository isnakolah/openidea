//! Copies what is in no commit out of a checkout of the factory before the checkout is removed or
//! reset, so that nothing a person may have written there is ever lost.
//!
//! Each copy has a folder of its own under [`FOLDER`], beside the factory's record: the tracked
//! changes as a patch against the commit the checkout is at, and every changed or new file as it
//! was. The folder has its name only once everything in it was read back. [`FROM`] in it says what
//! kind of checkout it came from. Nothing here deletes one.
//!
//! These functions read and write files and block.

use super::git;
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

pub const FOLDER: &str = "recovered";
/// The tracked changes against the commit.
const PATCH: &str = "changes.patch";
/// What was staged, when that is something else.
const STAGED: &str = "staged.patch";
/// Every changed or new file by its path in the repository.
const FILES: &str = "files";
const ABOUT: &str = "about.json";
/// One word, see [`Kind`]. A clean-up reads it, and takes its time for the age of the folder.
pub const FROM: &str = "from";
/// Lanes of one factory save side by side.
static SAVING: parking_lot::Mutex<()> = parking_lot::Mutex::new(());
/// What [`keep`] saw in a checkout the last time, which is all that may go with it.
static SEEN: parking_lot::Mutex<BTreeMap<PathBuf, Seen>> = parking_lot::Mutex::new(BTreeMap::new());

/// What kind of checkout the files were in. The first five are copies the factory made for itself: a
/// clean-up may remove what was saved from them once it is old. Anything else is a person's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Land,
    Check,
    Pr,
    Commit,
    Setup,
    /// The worktree of a task, or a copy the person tries its work in.
    Task,
    /// Any checkout that went when the start was undone.
    Start,
}

impl Kind {
    const ALL: [Self; 7] = [Self::Land, Self::Check, Self::Pr, Self::Commit, Self::Setup, Self::Task, Self::Start];

    fn word(self) -> &'static str {
        match self {
            Self::Land => "land",
            Self::Check => "check",
            Self::Pr => "pr",
            Self::Commit => "commit",
            Self::Setup => "setup",
            Self::Task => "task",
            Self::Start => "start",
        }
    }

    fn is_temporary(self) -> bool {
        !matches!(self, Self::Task | Self::Start)
    }

    /// `None` when the folder does not say it: then it counts as a person's.
    pub fn of(folder: &Path) -> Option<Self> {
        let word = std::fs::read_to_string(folder.join(FROM)).ok()?;
        Self::ALL.into_iter().find(|kind| kind.word() == word.trim())
    }
}

fn mark(folder: &Path, kind: Kind) -> IdeResult<()> {
    ide_vfs::write_atomic_private(&folder.join(FROM), kind.word().as_bytes()).map(drop)
}

/// Marks a checkout that was put under [`FOLDER`] as it was. A file of the project with that name
/// stays, and an unmarked folder is only kept longer.
pub fn mark_whole(folder: &Path, kind: Kind) {
    if !exists(&folder.join(FROM))
        && let Err(e) = mark(folder, kind)
    {
        tracing::warn!("noting where {} came from: {}", folder.display(), e.message);
    }
}

/// Uncommitted files of a checkout and the folder that keeps them.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Saved {
    /// The checkout.
    pub from: PathBuf,
    pub folder: PathBuf,
    pub files: usize,
}

impl Saved {
    /// "3 uncommitted files in orders.worktrees/CRT-733 are saved to …"
    pub fn said(&self) -> String {
        let name = |p: Option<&Path>| p.and_then(Path::file_name).map(|n| n.to_string_lossy().into_owned());
        let parts = [name(self.from.parent()), name(Some(&self.from))];
        let place = parts.into_iter().flatten().collect::<Vec<_>>().join("/");
        let (files, are) = match self.files {
            1 => ("1 uncommitted file".to_owned(), "is"),
            n => (format!("{n} uncommitted files"), "are"),
        };
        format!("{files} in {place} {are} saved to {}", self.folder.display())
    }
}

/// What a saved folder says about itself. With the commit the patch can be applied again.
#[derive(Serialize, Deserialize)]
struct About {
    from: PathBuf,
    branch: String,
    commit: String,
    files: Vec<String>,
    /// Equal for two folders that keep the same.
    digest: String,
}

/// What has to be saved before the checkout at `from` goes, and where it will be; `None` when
/// everything in it is in a commit. `taken` are folders that others will have. An error means that
/// nobody can tell. Changes nothing.
pub fn needed(data: &Path, from: &Path, taken: &[PathBuf]) -> IdeResult<Option<Saved>> {
    Ok(place_for(data, from, look(from)?.len(), taken))
}

fn place_for(data: &Path, from: &Path, files: usize, taken: &[PathBuf]) -> Option<Saved> {
    if files == 0 {
        return None;
    }
    let name = from.file_name().unwrap_or_default().to_string_lossy();
    let all = data.join(FOLDER);
    let mut folder = all.join(&*name);
    let mut n = 1;
    while exists(&folder) || taken.contains(&folder) {
        n += 1;
        folder = all.join(format!("{name}-{n}"));
    }
    Some(Saved { from: from.to_path_buf(), folder, files })
}

/// Saves it and reads it back. A folder of that name is there only when that went well before.
pub fn save(saved: &Saved, kind: Kind) -> IdeResult<()> {
    if exists(&saved.folder) {
        return Ok(());
    }
    let (Some(all), Some(name)) = (saved.folder.parent(), saved.folder.file_name()) else {
        return Err(IdeError::internal("a folder without a name"));
    };
    ide_vfs::create_private_dir(all)?;
    // Only an attempt that was cut off leaves one of these.
    let part = all.join(format!(".{}.part", name.to_string_lossy()));
    if exists(&part) {
        std::fs::remove_dir_all(&part)?;
    }
    let done = write(&saved.from, &part)
        .and_then(|()| mark(&part, kind))
        .and_then(|()| Ok(std::fs::rename(&part, &saved.folder)?));
    if done.is_err() {
        let _ = std::fs::remove_dir_all(&part);
    }
    done
}

/// Saves what is in no commit in the checkout at `from`, which is about to be removed or reset; the
/// folder, when there was something. After an error the checkout has to stay as it is; one of the kind
/// `InvalidInput` stays until somebody looks at it, any other may pass. `known` are
/// commits that are on record; any other one has to be on a branch or a ref.
pub fn keep(data: &Path, from: &Path, known: &BTreeSet<String>, kind: Kind) -> IdeResult<Option<Saved>> {
    let _saving = SAVING.lock();
    if !exists(from) || std::fs::read_dir(from).is_ok_and(|mut entries| entries.next().is_none()) {
        return Ok(None);
    }
    let stays = |e: IdeError| {
        let why = &e.message;
        let message = format!("{} stays as it is, because it could not be saved: {why}", from.display());
        IdeError { message, ..e }
    };
    let seen = see(from).map_err(stays)?;
    if !known.contains(&seen.head) && !is_on_a_ref(from, &seen.head, &[]).map_err(stays)? {
        return Err(stays(IdeError::invalid("it has a commit that is on no branch")));
    }
    let saved = place_for(data, from, seen.files.len(), &[]);
    if let Some(saved) = &saved {
        save(saved, kind).map_err(stays)?;
    }
    SEEN.lock().insert(from.to_path_buf(), seen);
    Ok(saved.map(|saved| same_as_before(data, &saved, kind).unwrap_or(saved)))
}

/// A checkout as it was at one moment: its commit, and every file that is in none.
#[derive(Clone, Debug, PartialEq)]
struct Seen {
    head: String,
    files: Vec<(Line, Option<Stamp>)>,
}

/// A file by its size and time, a folder by all that is in it.
#[derive(Clone, Debug, PartialEq)]
enum Stamp {
    File(u64, Option<std::time::SystemTime>),
    Folder(String),
}

fn see(at: &Path) -> IdeResult<Seen> {
    let stamp = |path: &str| -> IdeResult<Option<Stamp>> {
        let path = at.join(path);
        match std::fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_dir() => Ok(Some(Stamp::Folder(digest(&path)?))),
            Ok(meta) => Ok(Some(Stamp::File(meta.len(), meta.modified().ok()))),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
        }
    };
    let files = look(at)?.into_iter().map(|line| {
        let stamp = stamp(&line.1)?;
        Ok((line, stamp))
    });
    let files = files.collect::<IdeResult<Vec<_>>>()?;
    Ok(Seen { head: git::head(at)?, files })
}

/// Asked right before the checkout at `at` is removed: whether everything in it is in a commit, or was
/// there already when [`keep`] saved it. An error means that it has to stay, also when nobody can tell.
pub fn may_go(at: &Path) -> IdeResult<()> {
    if !exists(at) || std::fs::read_dir(at).is_ok_and(|mut entries| entries.next().is_none()) {
        return Ok(());
    }
    let stays = |why: &str| IdeError::unavailable(format!("{} stays as it is: {why}", at.display()));
    let now = see(at).map_err(|e| stays(&format!("it could not be checked ({})", e.message)))?;
    let before = SEEN.lock().get(at).cloned();
    if before.as_ref() == Some(&now) {
        return Ok(());
    }
    if !now.files.is_empty() {
        return Err(stays("something was written there that is not saved yet"));
    }
    match before {
        Some(before) if before.head != now.head && !is_on_a_ref(at, &now.head, &[])? => {
            Err(stays("it has a new commit that is on no branch"))
        }
        _ => Ok(()),
    }
}

/// The checkout is gone: another one in its place is looked at anew.
pub fn gone(at: &Path) {
    SEEN.lock().remove(at);
}

/// Whether a ref that begins with one of `under` leads to `commit`; any ref when there are none.
pub fn is_on_a_ref(dir: &Path, commit: &str, under: &[&str]) -> IdeResult<bool> {
    let mut args = vec!["for-each-ref", "--count=1", "--format=%(refname)", "--contains", commit];
    args.extend(under);
    Ok(!git::text(dir, &args)?.is_empty())
}

/// The folder that kept the same of this checkout already. The new one goes then: a check leaves
/// the same files each time. What has to stay is never left to a folder that a clean-up may remove.
fn same_as_before(data: &Path, new: &Saved, kind: Kind) -> Option<Saved> {
    let about =
        |folder: &Path| -> Option<About> { serde_json::from_slice(&std::fs::read(folder.join(ABOUT)).ok()?).ok() };
    let may_go = |folder: &Path| Kind::of(folder).is_some_and(Kind::is_temporary);
    let this = about(&new.folder)?;
    let before = std::fs::read_dir(data.join(FOLDER)).ok()?.flatten().map(|e| e.path()).find(|folder| {
        *folder != new.folder
            && !folder.file_name().unwrap_or_default().to_string_lossy().starts_with('.')
            && (kind.is_temporary() || !may_go(folder))
            && about(folder).is_some_and(|a| a.from == this.from && a.digest == this.digest)
            && matches!((digest(&folder.join(FILES)), digest(&new.folder.join(FILES))), (Ok(a), Ok(b)) if a == b)
            && is_same_file(&folder.join(PATCH), &new.folder.join(PATCH))
            && is_same_file(&folder.join(STAGED), &new.folder.join(STAGED))
    })?;
    // Saved again now, so its age starts again.
    if let Some(was) = Kind::of(&before)
        && let Err(e) = mark(&before, was)
    {
        tracing::warn!("noting that the same was saved again: {}", e.message);
        return None;
    }
    if let Err(e) = std::fs::remove_dir_all(&new.folder) {
        tracing::warn!("removing what was saved twice: {e}");
        return None;
    }
    Some(Saved { folder: before, ..new.clone() })
}

fn is_same_file(a: &Path, b: &Path) -> bool {
    match (std::fs::read(a), std::fs::read(b)) {
        (Ok(a), Ok(b)) => a == b,
        (Err(a), Err(b)) => [a, b].iter().all(|e| e.kind() == std::io::ErrorKind::NotFound),
        _ => false,
    }
}

fn exists(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok()
}

/// A line of `git status`: its two letters and the path.
type Line = (String, String);

/// Every changed or new file, with `index` in place of the checkout's own.
fn status(at: &Path, index: Option<&Path>) -> IdeResult<Vec<Line>> {
    let args = ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--ignore-submodules=none"];
    let lines = git::parts(&git::bytes(at, &args, index, None)?);
    let read = |line: String| Some((line.get(..2)?.to_owned(), line.get(3..)?.to_owned()));
    let all: Option<Vec<Line>> = lines.into_iter().map(read).collect();
    let mut all = all.ok_or_else(|| IdeError::unavailable("git status: the answer can't be read"))?;
    all.retain(|(state, path)| state != "??" || !git::says_nothing(path));
    Ok(all)
}

/// [`status`], refused where Git does not show everything that would be lost.
fn look(at: &Path) -> IdeResult<Vec<Line>> {
    let same = |a: &Path, b: &Path| super::versions::same(a, b);
    if std::fs::symlink_metadata(at)?.is_symlink() || !same(&git::top(at)?, at) {
        return Err(IdeError::invalid("it is no checkout of its own"));
    }
    for line in git::parts(&git::bytes(at, &["ls-files", "-v", "-z"], None, None)?) {
        let (Some(tag), Some(path)) = (line.chars().next(), line.get(2..)) else { continue };
        if (tag == 'S' || tag.is_ascii_lowercase()) && exists(&at.join(path)) {
            return Err(IdeError::invalid(format!("Git was told not to look at {path}")));
        }
    }
    let changed = status(at, None)?;
    for line in git::parts(&git::bytes(at, &["ls-files", "-s", "-z"], None, None)?) {
        let Some((what, path)) = line.split_once('\t') else { continue };
        if !what.ends_with(" 0") {
            return Err(IdeError::invalid(format!("{path} is in the middle of a merge")));
        }
        if what.starts_with(git::MODULE) && changed.iter().any(|(_, p)| p == path) && at.join(path).is_dir() {
            return Err(IdeError::invalid(format!("the repository in {path} has changes")));
        }
    }
    Ok(changed)
}

/// The changes of tracked files against the commit, whatever the person's Git is set up to show.
fn patch(at: &Path, staged: bool) -> IdeResult<Vec<u8>> {
    let mut args = vec!["diff", "--binary", "--full-index", "--no-ext-diff", "--no-textconv", "--no-renames"];
    args.extend(["--no-color", "--submodule=short", "--ignore-submodules=none", "-U3"]);
    args.extend(["--src-prefix=a/", "--dst-prefix=b/"]);
    if staged {
        args.push("--cached");
    }
    args.push("HEAD");
    git::bytes(at, &args, None, None)
}

fn write(from: &Path, part: &Path) -> IdeResult<()> {
    let before = look(from)?;
    ide_vfs::create_private_dir(part)?;
    let (changes, staged) = (patch(from, false)?, patch(from, true)?);
    if !changes.is_empty() {
        ide_vfs::write_atomic_private(&part.join(PATCH), &changes)?;
    }
    if !staged.is_empty() && staged != changes {
        ide_vfs::write_atomic_private(&part.join(STAGED), &staged)?;
        applied(from, &part.join(STAGED))?;
    }

    // With the patch as it was stored on top of the commit, Git finds no tracked change any more.
    let index = applied(from, &part.join(PATCH))?;
    let mut files = Vec::new();
    for (state, path) in status(from, Some(&index.path().join(INDEX)))? {
        if state == "??" {
            files.push(path);
        } else if !state.ends_with(' ') {
            return Err(IdeError::unavailable(format!("the patch does not have all of {path}")));
        }
    }
    let tracked = ["diff", "--name-only", "-z", "--no-renames", "--no-ext-diff", "HEAD"];
    let tracked = git::parts(&git::bytes(from, &tracked, None, None)?);
    files.extend(tracked.into_iter().filter(|path| exists(&from.join(path))));
    files.sort();
    files.dedup();

    let to = part.join(FILES);
    std::fs::create_dir_all(&to)?;
    for path in &files {
        copy(&from.join(path), &to.join(path))?;
    }
    let mut mark = blake3::Hasher::new();
    for bytes in [&changes, &staged] {
        mark.update(&(bytes.len() as u64).to_le_bytes());
        mark.update(bytes);
    }
    for path in &files {
        let (there, here) = (digest(&from.join(path))?, digest(&to.join(path))?);
        if there != here {
            return Err(IdeError::unavailable(format!("the copy of {path} is not the same")));
        }
        mark.update(format!("{path}\0{here}\0").as_bytes());
    }
    let about = About {
        from: from.to_path_buf(),
        branch: git::text(from, &["rev-parse", "--abbrev-ref", "HEAD"])?,
        commit: git::head(from)?,
        files,
        digest: mark.finalize().to_hex().to_string(),
    };
    let text = serde_json::to_vec_pretty(&about).map_err(|e| IdeError::internal(e.to_string()))?;
    ide_vfs::write_atomic_private(&part.join(ABOUT), &text)?;
    if look(from)? != before || patch(from, false)? != changes || patch(from, true)? != staged {
        return Err(IdeError::unavailable("it changed while it was saved"));
    }
    Ok(())
}

const INDEX: &str = "index";

/// An index of the commit with the stored patch applied. The checkout and its own index stay as they are.
fn applied(at: &Path, patch: &Path) -> IdeResult<tempfile::TempDir> {
    let dir = tempfile::tempdir()?;
    let index = dir.path().join(INDEX);
    git::bytes(at, &["read-tree", "HEAD"], Some(&index), None)?;
    if exists(patch) {
        let args = ["apply", "--cached", "--binary", "--whitespace=nowarn", "--no-ignore-whitespace", "-"];
        git::bytes(at, &args, Some(&index), Some(&std::fs::read(patch)?))?;
    }
    Ok(dir)
}

/// Copies a file, a link as a link, or a folder with all that is in it.
fn copy(from: &Path, to: &Path) -> IdeResult<()> {
    let kind = std::fs::symlink_metadata(from)?.file_type();
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if kind.is_dir() {
        std::fs::create_dir_all(to)?;
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            copy(&entry.path(), &to.join(entry.file_name()))?;
        }
        Ok(())
    } else if kind.is_file() {
        std::fs::copy(from, to)?;
        ide_vfs::sync_file(to)
    } else if kind.is_symlink() {
        link(&std::fs::read_link(from)?, to)
    } else {
        Err(IdeError::invalid(format!("{} is no file that can be copied", from.display())))
    }
}

#[cfg(unix)]
fn link(target: &Path, to: &Path) -> IdeResult<()> {
    Ok(std::os::unix::fs::symlink(target, to)?)
}

#[cfg(not(unix))]
fn link(_: &Path, to: &Path) -> IdeResult<()> {
    Err(IdeError::unavailable(format!("{} is a link and can't be copied here", to.display())))
}

/// The same for two files, links or folders that hold the same.
fn digest(path: &Path) -> IdeResult<String> {
    let mut mark = blake3::Hasher::new();
    let kind = std::fs::symlink_metadata(path)?.file_type();
    if kind.is_dir() {
        mark.update(b"folder\0");
        let mut names = std::fs::read_dir(path)?.map(|e| Ok(e?.file_name())).collect::<std::io::Result<Vec<_>>>()?;
        names.sort();
        for name in names {
            mark.update(name.as_encoded_bytes());
            mark.update(format!("\0{}\0", digest(&path.join(&name))?).as_bytes());
        }
    } else if kind.is_symlink() {
        mark.update(b"link\0");
        mark.update(std::fs::read_link(path)?.as_os_str().as_encoded_bytes());
    } else {
        mark.update(b"file\0");
        mark.update_reader(std::fs::File::open(path)?)?;
    }
    Ok(mark.finalize().to_hex().to_string())
}

#[cfg(test)]
mod tests;
