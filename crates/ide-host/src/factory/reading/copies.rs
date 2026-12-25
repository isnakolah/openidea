//! Read-only copies of the repositories the factory reads, in the app's data beside its private folder:
//! `factory-reading/<project>/<repository>/`, with a marker of ours and the files in [`CHECKOUT`].
//!
//! A copy is fetched from the remote, or for the project itself made from its store of Git objects. The
//! person's own folders are never looked at. Nothing a repository brings is run: Git gets no hooks, no
//! filters and no submodules, links are written as plain files, and no password is asked for.
//!
//! Only what carries the marker of this factory is ever removed, and only after a look right before said
//! that nothing in it was put there by anybody else. A look that fails means that it stays.
//!
//! All but the `async` functions read files or run Git, and block.

use super::super::{blocking, git, paths_of, review};
use super::digest;
use crate::Host;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::repositories::{remote_key, without_credentials};
use ide_factory::secrets::{self, Hidden, mask_output};
use ide_factory::setup::is_secret_file;
use ide_factory::{
    CodePlace, ConnectionEvidence, Factory, HOME, NetworkRepository, ReadState, RepositoryId, RepositoryLink, Shown,
    State,
};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::cell::Cell;
use std::collections::BTreeSet;
use std::io::Read as _;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

const READING: &str = "factory-reading";
/// Says who made a copy. Written before Git begins, and gone last.
const MARKER: &str = "openidea-factory-reading.json";
/// The files, in the folder of a copy.
const CHECKOUT: &str = "files";
/// The only ref of a copy: what is checked out.
const REF: &str = "refs/openidea/reading";
/// Git that says nothing for this long has stopped.
const SILENT: Duration = Duration::from_secs(180);
/// How long the end of an answer may take after Git ended.
const REST: Duration = Duration::from_secs(10);
/// What Git says of a server that can't leave out the contents of files.
const NO_FILTER: &str = "filtering not recognized by server";
/// Files the system puts into every folder it shows.
const JUNK: [&str; 3] = [".DS_Store", "Thumbs.db", "desktop.ini"];
/// Lines shown of one end of a connection, and how many of them come before the line itself.
const LINES: usize = 12;
const BEFORE: usize = 5;
const LONGEST_LINE: usize = 300;
const LARGEST_FILE: u64 = 2 << 20;

/// Settings of a copy, for every Git that runs in it later too.
const SETTINGS: [(&str, &str); 9] = [
    ("core.hooksPath", "/dev/null"),
    ("core.fsmonitor", "false"),
    // A link could lead out of the copy.
    ("core.symlinks", "false"),
    ("core.autocrlf", "false"),
    ("core.longpaths", "true"),
    ("submodule.recurse", "false"),
    ("fetch.recurseSubmodules", "false"),
    ("gc.auto", "0"),
    ("maintenance.auto", "false"),
];
/// In a copy's own attributes, which win over those in its files: no filter runs, and every file has the
/// bytes it has in the commit.
const ATTRIBUTES: &str = "* -filter -text -ident !working-tree-encoding\n";

/// A repository as it was at a commit, to be read.
#[derive(Clone, Debug, PartialEq)]
pub struct NeighbourCopy {
    pub repository: RepositoryId,
    pub dir: PathBuf,
    pub commit: String,
}

/// The folder with the copies of the factory whose private folder is `data`.
pub fn folder_of(data: &Path) -> PathBuf {
    let base = data.parent().and_then(Path::parent).unwrap_or(data);
    base.join(READING).join(data.file_name().unwrap_or_default())
}

/// What [`known`] takes for the factory of the project at `home`.
pub fn home_key(host: &Host, home: &Path) -> String {
    folder_of(&paths_of(host, home).data).to_string_lossy().into_owned()
}

/// What an error of [`fresh`] says about the repository.
pub fn state_after(error: &IdeError) -> ReadState {
    if error.kind == ErrorKind::PermissionDenied { ReadState::NoAccess } else { ReadState::Failed }
}

/// The copy of `of` at the newest commit of its default branch; the project itself at the commit of the
/// branch its work lands on. An error of the kind `PermissionDenied` means that the account of the person
/// has no access.
pub async fn fresh(
    host: &Arc<Host>,
    home: &Path,
    of: &NetworkRepository,
    cancel: &CancellationToken,
) -> IdeResult<NeighbourCopy> {
    let data = paths_of(host, home).data;
    let (id, name, stop) = (of.id.clone(), of.name.clone(), cancel.clone());
    let from = if of.home || of.id == HOME {
        let branch = match host.factory.running(home) {
            Some(running) => Some(running.factory.read(|s| s.terms(None).branch).await?),
            None => None,
        };
        Origin::Home { root: home.to_path_buf(), branch: branch.filter(|b| !b.is_empty()) }
    } else {
        let remote = of
            .remote
            .as_deref()
            .ok_or_else(|| IdeError::invalid(format!("{name} has no address, so it can't be read.")))?;
        Origin::remote(remote)?
    };
    blocking(move || bring(&data, &id, &name, &from, &stop)).await
}

/// The copy that is there, whatever its remote has by now. `home_key` is what [`home_key`] answers.
pub async fn known(home_key: &str, id: &str) -> Option<NeighbourCopy> {
    debug_assert!(Path::new(home_key).is_absolute(), "not from `copies::home_key`: {home_key}");
    let folder = Path::new(home_key).join(is_id(id).then_some(id)?);
    let id = id.to_owned();
    let found = blocking(move || {
        let marker = Marker::read(&folder)?.filter(|m| m.repository == id && !m.leaving);
        let commit = marker.and_then(|m| m.commit);
        let dir = folder.join(CHECKOUT);
        Ok(commit.filter(|_| dir.is_dir()).map(|commit| NeighbourCopy { repository: id, dir, commit }))
    });
    found.await.unwrap_or_else(|e| {
        tracing::warn!("factory: a copy to read: {}", e.message);
        None
    })
}

/// Removes the copies of all repositories but `keep`, where nothing speaks against it.
pub async fn clean(host: &Host, home: &Path, keep: &[RepositoryId]) {
    let (data, keep) = (paths_of(host, home).data, keep.to_vec());
    let cleaned = host.blocking(move || {
        for folder in all(&data)? {
            let is_kept = folder.file_name().is_some_and(|n| keep.iter().any(|k| *n == **k));
            if !is_kept && let Err(e) = remove(&folder, &data) {
                tracing::warn!("factory: a copy to read stays: {}", e.message);
            }
        }
        Ok(())
    });
    if let Err(e) = cleaned.await {
        tracing::warn!("factory: cleaning the copies to read: {}", e.message);
    }
}

/// The copies nobody reads any more: of repositories that were left out or are not known.
pub fn unneeded(data: &Path, state: &State) -> IdeResult<Vec<PathBuf>> {
    let is_left_out = |id: &str| state.network.iter().any(|r| r.id == id && r.state == ReadState::LeftOut);
    let all_known = state.network.iter().map(|r| r.id.as_str()).chain(state.repositories.iter().map(|r| r.id.as_str()));
    let needed: BTreeSet<&str> = all_known.filter(|id| !is_left_out(id)).collect();
    let mut found = all(data)?;
    found.retain(|folder| folder.file_name().is_none_or(|n| !needed.contains(&*n.to_string_lossy())));
    Ok(found)
}

/// The folders of all copies, in the order of their names.
fn all(data: &Path) -> IdeResult<Vec<PathBuf>> {
    let entries = match std::fs::read_dir(folder_of(data)) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.into()),
    };
    let mut found = Vec::new();
    for entry in entries {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            found.push(entry.path());
        }
    }
    found.sort();
    Ok(found)
}

// ---------------------------------------------------------------------------------------------
// The marker, and who has a copy now

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Marker {
    /// The private folder of the factory.
    factory: PathBuf,
    repository: RepositoryId,
    /// What it is a copy of ([`Origin::key`]).
    source: String,
    process: u32,
    /// The commit that is checked out; `None` while the files are being written.
    commit: Option<String>,
    /// The commits the files may be of meanwhile.
    #[serde(default)]
    between: Vec<String>,
    /// Only the newest commit is fetched, with everything in it.
    #[serde(default)]
    shallow: bool,
    /// What Git called changed right after the files were written, such as two names that are one here.
    #[serde(default)]
    odd: Vec<String>,
    /// It was checked and is being deleted: it may be there in part only.
    #[serde(default)]
    leaving: bool,
}

impl Marker {
    /// `None` when there is none. One that can't be read is an error.
    fn read(folder: &Path) -> IdeResult<Option<Self>> {
        match std::fs::read(folder.join(MARKER)) {
            Ok(text) => serde_json::from_slice(&text)
                .map(Some)
                .map_err(|e| IdeError::unavailable(format!("{MARKER} can't be read: {e}"))),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    fn write(&self, folder: &Path) -> IdeResult<()> {
        let text = serde_json::to_vec_pretty(self).map_err(|e| IdeError::internal(e.to_string()))?;
        ide_vfs::write_atomic(&folder.join(MARKER), &text).map(drop)
    }

    /// Another OpenIDEA is writing it now.
    fn is_being_written(&self) -> bool {
        self.commit.is_none() && self.process != std::process::id() && ide_core::process::process_alive(self.process)
    }
}

/// Copies this process works on.
static BUSY: Mutex<BTreeSet<PathBuf>> = Mutex::new(BTreeSet::new());

struct Alone(PathBuf);

impl Alone {
    fn now(folder: &Path) -> Option<Self> {
        BUSY.lock().insert(folder.to_path_buf()).then(|| Self(folder.to_path_buf()))
    }

    fn wait(folder: &Path, cancel: &CancellationToken) -> IdeResult<Self> {
        loop {
            go_on(cancel)?;
            if let Some(alone) = Self::now(folder) {
                return Ok(alone);
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }
}

impl Drop for Alone {
    fn drop(&mut self) {
        BUSY.lock().remove(&self.0);
    }
}

fn go_on(cancel: &CancellationToken) -> IdeResult<()> {
    if cancel.is_cancelled() { Err(IdeError::cancelled()) } else { Ok(()) }
}

/// Whether `id` can be the name of a folder, and only that.
fn is_id(id: &str) -> bool {
    !id.is_empty() && id.chars().all(|c| c.is_alphanumeric() || c == '-')
}

/// Whether something is at `path`. Not being able to tell is an error.
fn is_there(path: &Path) -> IdeResult<bool> {
    match std::fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e.into()),
    }
}

fn is_junk(name: &str) -> bool {
    JUNK.contains(&name)
}

// ---------------------------------------------------------------------------------------------
// Making one, and bringing it up to date

enum Origin {
    Home { root: PathBuf, branch: Option<String> },
    Remote { url: String, key: String },
}

impl Origin {
    fn remote(url: &str) -> IdeResult<Self> {
        let url = without_credentials(url);
        // Git would take these for an option or for a program to run.
        let key = remote_key(&url).filter(|_| !url.starts_with('-') && !url.contains("::"));
        let key = key.ok_or_else(|| IdeError::invalid(format!("“{url}” is not the address of a repository.")))?;
        Ok(Self::Remote { url, key })
    }

    fn key(&self) -> String {
        match self {
            Self::Home { root, .. } => format!("home:{}", root.display()),
            Self::Remote { key, .. } => key.clone(),
        }
    }
}

fn bring(data: &Path, id: &str, name: &str, from: &Origin, cancel: &CancellationToken) -> IdeResult<NeighbourCopy> {
    let denied = Cell::new(false);
    bring_or(data, id, name, from, &denied, cancel).map_err(|e| {
        // A folder of this computer that is closed says nothing about the account.
        if e.kind == ErrorKind::PermissionDenied && !denied.get() { IdeError { kind: ErrorKind::Io, ..e } } else { e }
    })
}

fn bring_or(
    data: &Path,
    id: &str,
    name: &str,
    from: &Origin,
    denied: &Cell<bool>,
    cancel: &CancellationToken,
) -> IdeResult<NeighbourCopy> {
    if !is_id(id) {
        return Err(IdeError::invalid(format!("“{id}” is not the name of a repository here.")));
    }
    let folder = folder_of(data).join(id);
    let _alone = Alone::wait(&folder, cancel)?;
    let mut known = None;
    if is_there(&folder)? {
        // Left by a start that had not come further.
        let is_empty = std::fs::symlink_metadata(&folder)?.is_dir() && std::fs::read_dir(&folder)?.next().is_none();
        if !is_empty {
            let marker = checked(&folder, data, cancel).map_err(|why| stays(&folder, &why))?;
            if marker.commit.is_some() && marker.source == from.key() && !marker.leaving {
                known = Some(marker);
            } else {
                remove_files(&folder, marker)?;
            }
        }
    }
    let mut is_new = known.is_none();
    let mut done = match known {
        Some(mut marker) => update(&folder, name, from, &mut marker, denied, cancel),
        None => make(&folder, data, id, name, from, false, denied, cancel),
    };
    // Everything of all time would come. The newest commit is enough.
    if done.as_ref().is_err_and(|e| e.message == NO_FILTER) {
        let marker = checked(&folder, data, cancel).map_err(|why| stays(&folder, &why))?;
        remove_files(&folder, marker)?;
        is_new = true;
        done = make(&folder, data, id, name, from, true, denied, cancel);
    }
    if done.is_err() && is_new {
        // Only this has been in there. A look first all the same: it took a while.
        let gone = checked(&folder, data, &CancellationToken::new())
            .map_err(|why| stays(&folder, &why))
            .and_then(|marker| remove_checked(&folder, marker));
        if let Err(e) = gone {
            tracing::warn!("factory: {}", e.message);
        }
    }
    let commit = done?;
    Ok(NeighbourCopy { repository: id.to_owned(), dir: folder.join(CHECKOUT), commit })
}

#[allow(clippy::too_many_arguments)]
fn make(
    folder: &Path,
    data: &Path,
    id: &str,
    name: &str,
    from: &Origin,
    shallow: bool,
    denied: &Cell<bool>,
    cancel: &CancellationToken,
) -> IdeResult<String> {
    std::fs::create_dir_all(folder)?;
    let mut marker = Marker {
        factory: data.to_path_buf(),
        repository: id.to_owned(),
        source: from.key(),
        process: std::process::id(),
        commit: None,
        between: Vec::new(),
        shallow,
        odd: Vec::new(),
        leaving: false,
    };
    marker.write(folder)?;
    begin(folder, from, cancel)?;
    update(folder, name, from, &mut marker, denied, cancel)
}

/// An empty repository in the folder of a copy, set up so that nothing runs in it.
fn begin(folder: &Path, from: &Origin, cancel: &CancellationToken) -> IdeResult<()> {
    let dir = folder.join(CHECKOUT);
    std::fs::create_dir(&dir)?;
    let started = run(&dir, false, &["init", "--quiet", "--template="], cancel, None)?;
    started.text("init")?;
    for (key, value) in SETTINGS {
        text(&dir, &["config", key, value], cancel)?;
    }
    let own = dir.join(".git");
    std::fs::create_dir_all(own.join("info"))?;
    std::fs::write(own.join("info/attributes"), ATTRIBUTES)?;
    match from {
        Origin::Remote { url, .. } => text(&dir, &["config", "remote.origin.url", url], cancel).map(drop),
        Origin::Home { root, .. } => {
            // Read from there and never written to: Git adds only to a store of its own.
            let store = git::text(root, &["rev-parse", "--git-path", "objects"])?;
            let store = ide_core::canonicalize(&root.join(store))?;
            std::fs::create_dir_all(own.join("objects/info"))?;
            Ok(std::fs::write(own.join("objects/info/alternates"), format!("{}\n", store.display()))?)
        }
    }
}

/// Brings the files to the newest commit and answers which that is.
fn update(
    folder: &Path,
    name: &str,
    from: &Origin,
    marker: &mut Marker,
    denied: &Cell<bool>,
    cancel: &CancellationToken,
) -> IdeResult<String> {
    let dir = folder.join(CHECKOUT);
    match from {
        Origin::Remote { .. } => fetch(&dir, name, marker.shallow, denied, cancel)?,
        Origin::Home { root, branch } => {
            let commit = commit_of_home(root, branch.as_deref())?;
            text(&dir, &["update-ref", REF, &commit], cancel)?;
        }
    }
    let commit = text(&dir, &["rev-parse", "--verify", &format!("{REF}^{{commit}}")], cancel)?;
    if marker.commit.as_deref() == Some(&*commit) {
        return Ok(commit);
    }
    marker.between = marker.commit.take().into_iter().chain([commit.clone()]).collect();
    (marker.process, marker.odd) = (std::process::id(), Vec::new());
    marker.write(folder)?;
    let args = ["checkout", "--quiet", "--progress", "--force", "--detach", &commit];
    let written = run(&dir, true, &args, cancel, None)?;
    if !written.ok {
        return Err(IdeError::unavailable(format!("The files of {name} can't be read: {}", written.why())));
    }
    marker.odd = changed(&dir, cancel)?;
    (marker.commit, marker.between) = (Some(commit.clone()), Vec::new());
    marker.write(folder)?;
    Ok(commit)
}

/// The commit of the branch work lands on, as this computer has it.
fn commit_of_home(root: &Path, branch: Option<&str>) -> IdeResult<String> {
    let Some(branch) = branch else { return git::head(root) };
    for name in [git::branch_ref(branch), format!("refs/remotes/{}/{branch}", review::remote(root))] {
        if let Some(commit) = git::commit_of(root, &name)? {
            return Ok(commit);
        }
    }
    Err(IdeError::not_found(format!("The project has no branch {branch}")))
}

/// Gets the newest commit of the remote's default branch, without the contents of the files where the
/// server can leave them out.
fn fetch(dir: &Path, name: &str, shallow: bool, denied: &Cell<bool>, cancel: &CancellationToken) -> IdeResult<()> {
    // Left by a Git that was stopped. Nobody else works in here.
    for lock in [format!("{REF}.lock"), "shallow.lock".to_owned()] {
        let _ = std::fs::remove_file(dir.join(".git").join(lock));
    }
    let to = format!("+HEAD:{REF}");
    let less = if shallow { "--depth=1" } else { "--filter=blob:none" };
    let args = ["fetch", "--progress", "--no-tags", "--no-recurse-submodules", less, "origin", &to];
    let said = run(dir, true, &args, cancel, (!shallow).then_some(NO_FILTER))?;
    if said.met {
        return Err(IdeError::unavailable(NO_FILTER));
    }
    if said.ok {
        return Ok(());
    }
    let why = said.why();
    if is_no_access(&said.errors) {
        denied.set(true);
        let message = format!("{name} was not found, or your account has no access to it: {why}");
        return Err(IdeError::new(ErrorKind::PermissionDenied, message));
    }
    if said.errors.contains("couldn't find remote ref HEAD") {
        return Err(IdeError::not_found(format!("{name} has no commit yet.")));
    }
    Err(IdeError::unavailable(format!("{name} can't be read from this computer: {why}")))
}

/// Git hosts say "not found" for what an account may not see.
fn is_no_access(errors: &str) -> bool {
    const SIGNS: [&str; 13] = [
        "authentication failed",
        "could not read username",
        "could not read password",
        "terminal prompts disabled",
        "unable to get password",
        "permission denied (",
        "access denied",
        "not authorized",
        "returned error: 401",
        "returned error: 403",
        "returned error: 404",
        "repository not found",
        "tf401019",
    ];
    let errors = errors.to_lowercase();
    SIGNS.iter().any(|sign| errors.contains(sign))
        || errors.lines().any(|l| l.contains("repository '") && l.trim_end().ends_with("' not found"))
}

// ---------------------------------------------------------------------------------------------
// Removing one

/// Why the copy in `folder` can't go now; `None` when it can.
pub fn why_it_stays(folder: &Path, data: &Path) -> Option<String> {
    let Some(_alone) = Alone::now(folder) else { return Some("It is being read".into()) };
    checked(folder, data, &CancellationToken::new()).err()
}

/// Removes one copy of the factory with the private folder `data`. It is looked at right before; whatever
/// speaks against it is the error, and then it stays.
pub fn remove(folder: &Path, data: &Path) -> IdeResult<()> {
    let _alone = Alone::now(folder).ok_or_else(|| stays(folder, "It is being read"))?;
    let marker = checked(folder, data, &CancellationToken::new()).map_err(|why| stays(folder, &why))?;
    remove_checked(folder, marker)
}

fn stays(folder: &Path, why: &str) -> IdeError {
    IdeError::unavailable(format!("{why}. The copy stays in {}", folder.display()))
}

/// The marker of a copy that is this factory's and holds nothing else. Otherwise why not, and a look that
/// failed is a reason too.
fn checked(folder: &Path, data: &Path, cancel: &CancellationToken) -> Result<Marker, String> {
    look(folder, data, cancel).unwrap_or_else(|e| Err(format!("It could not be checked: {}", e.message)))
}

fn look(folder: &Path, data: &Path, cancel: &CancellationToken) -> IdeResult<Result<Marker, String>> {
    let not_ours = || Ok(Err("It is not a copy this factory made".to_owned()));
    if folder.parent() != Some(&*folder_of(data)) || !std::fs::symlink_metadata(folder)?.is_dir() {
        return not_ours();
    }
    let Some(marker) = Marker::read(folder)? else { return not_ours() };
    if marker.factory != data || folder.file_name().is_none_or(|n| *n != *marker.repository) {
        return not_ours();
    }
    if marker.is_being_written() {
        return Ok(Err("Another OpenIDEA is reading it".into()));
    }
    Ok(match foreign(folder, &marker, cancel)? {
        Some(what) => Err(format!("It holds something the factory did not put there: {what}")),
        None => Ok(marker),
    })
}

/// The first thing in the folder of a copy that the factory did not put there.
fn foreign(folder: &Path, marker: &Marker, cancel: &CancellationToken) -> IdeResult<Option<String>> {
    for entry in std::fs::read_dir(folder)? {
        let name = entry?.file_name().to_string_lossy().into_owned();
        if name != MARKER && name != CHECKOUT && !is_junk(&name) {
            return Ok(Some(name));
        }
    }
    let dir = folder.join(CHECKOUT);
    if !is_there(&dir)? {
        return Ok(None);
    }
    if !std::fs::symlink_metadata(&dir)?.is_dir() {
        return Ok(Some(CHECKOUT.to_owned()));
    }
    // It was looked at before the deletion began.
    if marker.leaving {
        return Ok(None);
    }
    let own = dir.join(".git");
    let is_repository = is_there(&own)? && std::fs::symlink_metadata(&own)?.is_dir() && is_there(&own.join("HEAD"))?;
    if !is_repository {
        return Ok(files(&dir)?.into_iter().next());
    }
    let refs = text(&dir, &["for-each-ref", "--format=%(refname)"], cancel)?;
    if let Some(name) = refs.lines().find(|name| *name != REF) {
        return Ok(Some(name.to_owned()));
    }
    let Some(commit) = &marker.commit else {
        let mut names = BTreeSet::new();
        for commit in &marker.between {
            let list = run(&dir, false, &["ls-tree", "-r", "-z", "--name-only", commit], cancel, None)?;
            names.extend(git::parts(&list.bytes("ls-tree")?));
        }
        return Ok(files(&dir)?.into_iter().find(|file| !names.contains(file)));
    };
    let head = text(&dir, &["rev-parse", "--verify", "HEAD"], cancel)?;
    if head != *commit {
        return Ok(Some(format!("the commit {}", head.get(..8).unwrap_or(&head))));
    }
    Ok(changed(&dir, cancel)?.into_iter().find(|line| !marker.odd.contains(line)).map(|line| {
        // `?? name`
        line.get(3..).unwrap_or(&line).to_owned()
    }))
}

/// Changed, new and ignored files, as Git lists them.
fn changed(dir: &Path, cancel: &CancellationToken) -> IdeResult<Vec<String>> {
    let args = ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--ignored"];
    let mut lines = git::parts(&run(dir, false, &args, cancel, None)?.bytes("status")?);
    lines.retain(|line| !is_junk(line.rsplit(['/', ' ']).next().unwrap_or_default()));
    Ok(lines)
}

/// Every file in a checkout but Git's own, with `/` in its path.
fn files(dir: &Path) -> IdeResult<Vec<String>> {
    let (mut found, mut folders) = (Vec::new(), vec![(dir.to_path_buf(), String::new())]);
    while let Some((folder, above)) = folders.pop() {
        for entry in std::fs::read_dir(&folder)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if above.is_empty() && name == ".git" || is_junk(&name) {
                continue;
            }
            let path = format!("{above}{name}");
            if entry.file_type()?.is_dir() {
                folders.push((entry.path(), format!("{path}/")));
            } else {
                found.push(path);
            }
        }
    }
    found.sort();
    Ok(found)
}

/// Deletes the files of a copy that [`checked`] has just let go. The marker stays.
fn remove_files(folder: &Path, mut marker: Marker) -> IdeResult<()> {
    let dir = folder.join(CHECKOUT);
    if !is_there(&dir)? {
        return Ok(());
    }
    marker.leaving = true;
    marker.write(folder)?;
    Ok(std::fs::remove_dir_all(&dir)?)
}

fn remove_checked(folder: &Path, marker: Marker) -> IdeResult<()> {
    remove_files(folder, marker)?;
    for name in JUNK.into_iter().filter(|name| folder.join(name).is_file()) {
        std::fs::remove_file(folder.join(name))?;
    }
    std::fs::remove_file(folder.join(MARKER))?;
    // Fails when anything else is in there by now.
    Ok(std::fs::remove_dir(folder)?)
}

// ---------------------------------------------------------------------------------------------
// Git, without anything a repository or the person's settings could make it run or ask

struct Said {
    ok: bool,
    /// `None` when the end of it did not come.
    out: Option<Vec<u8>>,
    /// Without the lines about progress.
    errors: String,
    /// It said what was waited for, and was stopped.
    met: bool,
}

impl Said {
    /// One line, without secrets.
    fn why(&self) -> String {
        let errors = secrets::mask(self.errors.trim());
        let line = errors.lines().find(|l| l.contains("fatal:") || l.contains("remote: TF"));
        let line = line.or(errors.lines().last()).unwrap_or("Git did not say why");
        line.trim_start_matches("fatal:").trim().to_owned()
    }

    fn bytes(self, what: &str) -> IdeResult<Vec<u8>> {
        if !self.ok {
            return Err(IdeError::unavailable(format!("git {what}: {}", self.why())));
        }
        self.out.ok_or_else(|| IdeError::unavailable(format!("git {what}: the answer is not complete")))
    }

    fn text(self, what: &str) -> IdeResult<String> {
        Ok(String::from_utf8_lossy(&self.bytes(what)?).trim_end().to_owned())
    }
}

fn text(dir: &Path, args: &[&str], cancel: &CancellationToken) -> IdeResult<String> {
    run(dir, false, args, cancel, None)?.text(args.first().copied().unwrap_or_default())
}

/// Runs Git in the checkout at `dir`, and stops it when it says `until`. Only with `network` may it reach
/// another computer, with the credentials that are stored.
fn run(
    dir: &Path,
    network: bool,
    args: &[&str],
    cancel: &CancellationToken,
    until: Option<&'static str>,
) -> IdeResult<Said> {
    go_on(cancel)?;
    let program = ide_vcs::detected_git_executable().unwrap_or_else(|| PathBuf::from("git"));
    let mut cmd = Command::new(program);
    cmd.current_dir(dir);
    // Before there is one, `init` must not be told of it. Afterwards Git never looks further up.
    if args.first() != Some(&"init") {
        cmd.arg("--git-dir").arg(dir.join(".git")).arg("--work-tree").arg(dir);
    }
    for (key, value) in SETTINGS {
        cmd.arg("-c").arg(format!("{key}={value}"));
    }
    cmd.args(["-c", "core.quotePath=false", "-c", "core.attributesFile=", "-c", "protocol.ext.allow=never"]);
    for name in [
        "GIT_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_OBJECT_DIRECTORY",
        "GIT_ALTERNATE_OBJECT_DIRECTORIES",
        "GIT_NAMESPACE",
        "GIT_EXTERNAL_DIFF",
        "GIT_NO_LAZY_FETCH",
    ] {
        cmd.env_remove(name);
    }
    cmd.env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .env("GIT_LFS_SKIP_SMUDGE", "1")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C");
    if network {
        let asks = ide_vcs::askpass_env();
        if asks.iter().any(|(name, _)| name == ide_core::process::ASKPASS_PORT_ENV) {
            // Answers from what the IDE has stored, and never opens a dialog.
            cmd.envs(asks).env(ide_core::process::ASKPASS_SILENT_ENV, "1");
        } else {
            cmd.args(["-c", "credential.interactive=false"])
                .env("GIT_ASKPASS", "")
                .env("SSH_ASKPASS", "")
                .env("SSH_ASKPASS_REQUIRE", "never");
        }
    } else {
        cmd.env("GIT_NO_LAZY_FETCH", "1").env("GIT_ALLOW_PROTOCOL", "");
    }
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    ide_core::process::prepare(&mut cmd);
    // Without a terminal `ssh` can't ask on it either.
    ide_core::process::own_session(&mut cmd);
    let mut child = cmd.spawn()?;

    let heard = Arc::new(Mutex::new(Instant::now()));
    let met = Arc::new(AtomicBool::new(false));
    let (out_said, out) = std::sync::mpsc::channel();
    let (errors_said, errors) = std::sync::mpsc::channel();
    // On threads of their own: a helper of Git may keep a pipe open longer than Git lives.
    if let Some(mut pipe) = child.stdout.take() {
        std::thread::spawn(move || {
            let mut all = Vec::new();
            if pipe.read_to_end(&mut all).is_ok() {
                let _ = out_said.send(all);
            }
        });
    }
    if let Some(mut pipe) = child.stderr.take() {
        let (heard, met) = (heard.clone(), met.clone());
        std::thread::spawn(move || {
            let (mut part, mut line) = ([0; 4096], Vec::new());
            // Progress is written over itself; before a line end it is only part of that.
            let mut back = false;
            while let Ok(n @ 1..) = pipe.read(&mut part) {
                *heard.lock() = Instant::now();
                for byte in &part[..n] {
                    if std::mem::replace(&mut back, *byte == b'\r') && !matches!(byte, b'\r' | b'\n') {
                        line.clear();
                    }
                    match byte {
                        b'\r' => {}
                        b'\n' => {
                            let said = String::from_utf8_lossy(&line).into_owned();
                            line.clear();
                            if until.is_some_and(|until| said.contains(until)) {
                                met.store(true, Ordering::Release);
                            }
                            let _ = errors_said.send(said);
                        }
                        byte => line.push(*byte),
                    }
                }
            }
            if !line.is_empty() {
                let _ = errors_said.send(String::from_utf8_lossy(&line).into_owned());
            }
        });
    }
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break Some(status);
        }
        let stopped = cancel.is_cancelled() || met.load(Ordering::Acquire);
        let silent = heard.lock().elapsed() > SILENT;
        if stopped || silent {
            ide_core::process::kill_tree(&mut child);
            go_on(cancel)?;
            if !stopped {
                return Err(IdeError::new(ErrorKind::TimedOut, "Git does not answer."));
            }
            break None;
        }
        std::thread::sleep(Duration::from_millis(10));
    };
    let until_rest = Instant::now() + REST;
    let left = || until_rest.saturating_duration_since(Instant::now());
    let mut lines = Vec::new();
    while let Ok(line) = errors.recv_timeout(left()) {
        lines.push(line);
    }
    Ok(Said {
        ok: status.is_some_and(|s| s.success()),
        out: out.recv_timeout(left()).ok(),
        errors: lines.join("\n"),
        // It may have ended by itself meanwhile, with everything it was not to get.
        met: met.load(Ordering::Acquire),
    })
}

// ---------------------------------------------------------------------------------------------
// The lines behind a connection

/// The evidence of a connection the factory knows, from the copies that are there.
pub async fn evidence_of(
    host: &Host,
    home: &Path,
    factory: &Factory,
    connection: &str,
) -> IdeResult<ConnectionEvidence> {
    let link = factory.read(|s| s.connections.iter().find(|c| c.id == connection).cloned()).await?;
    let link = link.ok_or_else(|| IdeError::not_found("This connection is not known any more."))?;
    let key = home_key(host, home);
    let uses = known(&key, &link.from).await;
    let gives = match &link.to {
        Some(to) => known(&key, to).await,
        None => None,
    };
    blocking(move || Ok(evidence(uses.as_ref(), gives.as_ref(), &link))).await
}

/// What stands at both ends. An end is missing when there is no copy of it, or no place.
pub fn evidence(
    copy_uses: Option<&NeighbourCopy>,
    copy_gives: Option<&NeighbourCopy>,
    c: &RepositoryLink,
) -> ConnectionEvidence {
    ConnectionEvidence {
        uses: copy_uses.zip(c.uses.as_ref()).and_then(|(copy, place)| shown(copy, place)),
        gives: copy_gives.zip(c.gives.as_ref()).and_then(|(copy, place)| shown(copy, place)),
        steps: c.steps.clone(),
    }
}

/// Whether the line is at its place in the copy, as it was read. One that moved is not.
pub fn holds(copy: &NeighbourCopy, place: &CodePlace) -> bool {
    let Some(text) = content(copy, &place.path) else { return false };
    text.lines().nth(place.line as usize).is_some_and(|line| digest(line) == place.digest)
}

fn shown(copy: &NeighbourCopy, place: &CodePlace) -> Option<Shown> {
    if is_secret_file(&place.path) {
        return None;
    }
    let gone = || Shown { place: place.clone(), first_line: place.line, lines: Vec::new(), moved: true };
    let Some(text) = content(copy, &place.path) else { return Some(gone()) };
    let was = place.line as usize;
    let same = text.lines().enumerate().filter(|(_, line)| digest(line) == place.digest).map(|(n, _)| n);
    let Some(line) = same.min_by_key(|n| n.abs_diff(was)) else { return Some(gone()) };
    // The whole text: a part may lack what tells a secret.
    let clean = mask_output(&text, &Hidden::of_folder(&copy.dir)).text;
    let first = line.saturating_sub(BEFORE);
    let cut = |line: &str| match line.char_indices().nth(LONGEST_LINE) {
        Some((end, _)) => format!("{}…", &line[..end]),
        None => line.to_owned(),
    };
    Some(Shown {
        place: CodePlace { line: line as u32, commit: copy.commit.clone(), ..place.clone() },
        first_line: first as u32,
        lines: clean.lines().skip(first).take(LINES).map(cut).collect(),
        moved: line != was,
    })
}

/// The text of a file in the copy; `None` for one that is not there, leads out, or is no text to show.
fn content(copy: &NeighbourCopy, path: &str) -> Option<String> {
    let path = Path::new(path);
    let is_inside = path.components().all(|c| matches!(c, Component::Normal(_)));
    let is_gits = path.components().next().is_some_and(|c| c.as_os_str().eq_ignore_ascii_case(".git"));
    if !is_inside || is_gits {
        return None;
    }
    let real = ide_core::canonicalize(&copy.dir.join(path)).ok()?;
    let meta = std::fs::metadata(&real).ok()?;
    if !real.starts_with(ide_core::canonicalize(&copy.dir).ok()?) || !meta.is_file() || meta.len() > LARGEST_FILE {
        return None;
    }
    let bytes = std::fs::read(real).ok()?;
    (!bytes.contains(&0)).then(|| String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
pub(in crate::factory) mod tests;
