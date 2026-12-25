//! Saves the folder of a task on a hidden ref before anything else happens, and says what changed
//! in it. A file that holds a secret is read, but never written into the repository's store.

use super::super::git::{self, Difference, Entry};
use super::super::names;
use super::super::resources::Places;
use ide_core::{IdeError, IdeResult};
use ide_factory::commits::{Changed, LARGEST_COPY};
use ide_factory::secrets;
use ide_factory::{CommitFileState, LeftDecision, SecretFound, SecretKind, SheetFile};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

/// Files read at once.
const TOGETHER: usize = 64;
/// As many findings [`secrets::scan`] lists for a file; the last one then stands for more.
const FINDINGS: usize = 50;
/// From this version on Git merges two commits without a checkout (`merge-tree --write-tree`).
const MERGES_ALONE: (u32, u32) = (2, 38);
/// The line of a hidden commit that names the move it was made before.
const BEFORE: &str = "Before-Move: ";

/// Where a task's folder stands in the history.
#[derive(Clone, Debug)]
pub(super) struct Place {
    /// The top of the checkout.
    pub top: PathBuf,
    /// The project's folder in it, "" at its top.
    pub project: String,
    pub head: String,
    /// The ref of its branch.
    pub branch: String,
    /// What its work is measured from, as a name and as the commit it left from.
    pub base_ref: String,
    pub base: String,
    /// The newest commit that is never written anew: pushed, the person's own, or the base.
    pub fixed: String,
    /// The sheet begins after this one: what is before it is not the task's.
    pub begins: String,
    pub pushed: Option<String>,
    /// Where the copies of its folder are kept, and the commits that were replaced.
    pub work: String,
    pub steps: String,
    /// And what was staged in a version of its own.
    pub staged: String,
}

/// What the record knows about the history of a task.
#[derive(Clone, Debug, Default)]
pub(super) struct Past {
    pub pushed: Option<String>,
    /// The commit of the person its branch goes on from.
    pub start: Option<String>,
    /// Its branch, when the record has one.
    pub branch: Option<String>,
    /// The branches the factory made for it. On any other one the commits are the person's.
    pub made: BTreeSet<String>,
    /// The commits the Committer made.
    pub sorted: BTreeSet<String>,
    /// What the task is called in a question.
    pub called: String,
}

/// What the person is asked when a task's folder has another branch than the task.
pub(super) fn which_branch(called: &str, on: &str, own: &str) -> String {
    format!("The folder of {called} is on `{on}`, its branch is `{own}`. Which one is right?")
}

impl Place {
    pub fn find(places: &Places, folder: &Path, base_ref: &str, own_branch: &str, past: &Past) -> IdeResult<Self> {
        let top = git::top(folder)?;
        let at = |rev: &str| git::commit_of(&top, rev);
        let git_dir = PathBuf::from(git::text(&top, &["rev-parse", "--absolute-git-dir"])?);
        let unfinished = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"];
        if unfinished.iter().any(|name| git_dir.join(name).exists())
            || !git::bytes(&top, &["ls-files", "-z", "--unmerged"], None, None)?.is_empty()
        {
            return Err(IdeError::invalid(
                "A merge, rebase or cherry-pick is not finished in this folder. Finish it or abort it, then hand over again.",
            ));
        }
        let branch = git::run(&top, &["symbolic-ref", "--quiet", "HEAD"])?.stdout.trim().to_owned();
        if branch.is_empty() {
            return Err(IdeError::invalid(
                "This folder is on no branch. Switch to the branch of the task, then hand over again.",
            ));
        }
        if branch == git::branch_ref(own_branch) {
            return Err(IdeError::invalid(
                "This folder is on the project's own branch. Switch to the branch of the task, then hand over again.",
            ));
        }
        let name = branch.strip_prefix("refs/heads/").unwrap_or(&branch);
        if let Some(own) = past.branch.as_deref().filter(|own| *own != name) {
            return Err(IdeError::invalid(which_branch(&past.called, name, own)));
        }
        let head = git::head(&top)?;
        let base = git::text(&top, &["merge-base", base_ref, "HEAD"])?;
        let start = past.start.as_deref().map(at).transpose()?.flatten();
        let begins = start.clone().unwrap_or_else(|| base.clone());

        let known = past.pushed.as_deref().map(at).transpose()?.flatten();
        let seen = on_a_remote(&top, &head, &base)?;
        let mut fixed = base.clone();
        // Nobody but the person made the commits of a branch that is not the factory's.
        let theirs = if past.made.is_empty() || past.made.contains(name) {
            None
        } else {
            let way = git::text(&top, &["rev-list", "--first-parent", "HEAD", "--not", &base])?;
            way.lines().find(|c| !past.sorted.contains(*c)).map(str::to_owned)
        };
        for commit in [start.as_ref(), known.as_ref(), seen.as_ref(), theirs.as_ref()].into_iter().flatten() {
            // One that is not in the branch any more stays all the same: it is out there.
            if !git::contains(&top, &fixed, commit)? {
                fixed.clone_from(commit);
            }
        }
        // The branch may only have taken in what others pushed.
        let ours = match (&seen, branch.strip_prefix("refs/heads/")) {
            (Some(commit), Some(name)) => {
                let end = format!("/{name}");
                let refs =
                    git::text(&top, &["for-each-ref", "--format=%(refname)", "--contains", commit, "refs/remotes/"])?;
                refs.lines().any(|r| r.ends_with(&end))
            }
            _ => false,
        };
        let pushed = known.or(seen.filter(|_| ours));
        let project = git::project_folder(folder)?;
        let base_ref = base_ref.to_owned();
        let (work, steps, staged) = (names::work_refs(places), names::step_refs(places), names::staged_refs(places));
        Ok(Self { top, project, head, branch, base_ref, base, fixed, begins, pushed, work, steps, staged })
    }

    pub fn inside(&self, path: &str) -> String {
        git::in_project(path, &self.project)
    }
}

/// The newest commit after `base` on the way to `head` that a remote has.
fn on_a_remote(top: &Path, head: &str, base: &str) -> IdeResult<Option<String>> {
    let only_here = git::text(top, &["rev-list", head, "--not", base, "--remotes"])?;
    let only_here: BTreeSet<&str> = only_here.lines().collect();
    let way = git::text(top, &["rev-list", "--first-parent", head, "--not", base])?;
    Ok(way.lines().find(|c| !only_here.contains(c)).map(str::to_owned))
}

/// What decides whether a file may be saved.
pub(super) struct Asked<'a> {
    pub task: u32,
    pub not_secret: &'a BTreeSet<String>,
    pub decided: &'a BTreeMap<String, LeftDecision>,
    /// The person's own edits, from the top of the repository.
    pub by_hand: &'a BTreeSet<String>,
    /// The move it is saved for, by which its copy is found again.
    pub before: Option<&'a str>,
}

#[derive(Debug)]
pub(super) struct Taken {
    /// What the new commits stand on. It has every commit that is fixed and the project's branch as
    /// far as the task's branch took it in.
    pub floor: String,
    /// The hidden commit.
    pub commit: String,
    /// The hidden commit of the time before: the same one when nothing changed since.
    pub earlier: Option<String>,
    pub changed: Vec<Changed>,
    /// By path, what the hidden commit has other than the floor. A rename is a file less and one more.
    pub entries: BTreeMap<String, Entry>,
    /// The Git blob of every changed file as the folder has it, "" for one that is gone.
    pub contents: BTreeMap<String, String>,
    /// Files with a secret: only in the folder.
    pub held: BTreeSet<String>,
    /// Too large to be read: only in the folder.
    pub unread: BTreeSet<String>,
    /// New files the IDE keeps for itself. They are saved and nobody hears of them.
    pub aside: BTreeSet<String>,
    /// Repositories inside this one. They are left alone.
    pub modules: BTreeSet<String>,
    /// What the person should know about it.
    pub note: Option<String>,
}

/// A file as it is in the folder now.
#[derive(Debug, PartialEq)]
pub(super) enum OnDisk {
    Gone,
    Link(Vec<u8>),
    File(u64),
}

pub(super) fn on_disk(top: &Path, path: &str) -> OnDisk {
    let mut at = top.to_path_buf();
    let mut parts = path.split('/').peekable();
    while let Some(part) = parts.next() {
        at.push(part);
        let Ok(meta) = std::fs::symlink_metadata(&at) else { return OnDisk::Gone };
        if parts.peek().is_some() {
            // What is behind a link is not in this folder.
            if !meta.is_dir() {
                return OnDisk::Gone;
            }
        } else if meta.is_symlink() {
            let to = std::fs::read_link(&at).map(|to| to.to_string_lossy().replace('\\', "/").into_bytes());
            return to.map_or(OnDisk::Gone, OnDisk::Link);
        } else if meta.is_file() {
            return OnDisk::File(meta.len());
        }
    }
    OnDisk::Gone
}

/// Whether a copy of the file at `path` can be kept, as far as its size goes.
pub(super) fn has_copy(top: &Path, path: &str) -> bool {
    !matches!(on_disk(top, path), OnDisk::File(size) if size > LARGEST_COPY)
}

fn read(top: &Path, path: &str) -> IdeResult<Vec<u8>> {
    Ok(match on_disk(top, path) {
        OnDisk::Gone => Vec::new(),
        OnDisk::Link(to) => to,
        OnDisk::File(_) => std::fs::read(top.join(path))?,
    })
}

/// Without the zeros UTF-16 puts between letters, so that a secret is found there too.
fn words(bytes: &[u8]) -> String {
    let plain: Vec<u8> = bytes.iter().copied().filter(|b| *b != 0).collect();
    String::from_utf8_lossy(&plain).into_owned()
}

fn is_binary(bytes: &[u8]) -> bool {
    bytes[..bytes.len().min(8000)].contains(&0)
}

/// The secrets `new` has and `old` had not. `known`: prints that are in the history already.
pub(super) fn new_secrets(path: &str, old: Option<&[u8]>, new: &[u8], known: &BTreeSet<String>) -> Vec<SecretFound> {
    let text = words(new);
    let old = old.map(words);
    let before: BTreeSet<String> = old.iter().flat_map(|o| secrets::scan(path, o)).map(|f| f.print).collect();
    let mut found = secrets::scan(path, &text);
    if let (true, Some(old)) = (found.len() >= FINDINGS, &old) {
        // The list is cut: look again at the new lines alone.
        let there: BTreeSet<&str> = old.lines().collect();
        let fresh: Vec<&str> =
            text.split('\n').map(|l| if there.contains(l.trim_end_matches('\r')) { "" } else { l }).collect();
        found = secrets::scan(path, &fresh.join("\n"));
    }
    found.retain(|f| !before.contains(&f.print) && !known.contains(&f.print));
    found
}

/// A changed file as the folder has it, without Git: for one that is not saved.
fn measured(file: &str, old: Option<&[u8]>, new: &[u8], found: Vec<SecretFound>, by_hand: bool) -> Changed {
    let binary = is_binary(new) || old.is_some_and(is_binary);
    let (mut added, mut removed) = (0, 0);
    if !binary {
        let hunks =
            ide_vcs::diff_hunks(&String::from_utf8_lossy(old.unwrap_or_default()), &String::from_utf8_lossy(new));
        added = hunks.iter().map(|h| h.lines).sum();
        removed = hunks.iter().map(|h| h.old_lines).sum();
    }
    let bare = |b: &[u8]| b.iter().copied().filter(|b| !b.is_ascii_whitespace()).collect::<Vec<u8>>();
    let only_spaces = !binary && old.is_some_and(|old| old != new && bare(old) == bare(new));
    let state = if old.is_some() { CommitFileState::Modified } else { CommitFileState::Added };
    Changed {
        file: SheetFile { path: file.to_owned(), from: None, state, added, removed },
        bytes: new.len() as u64,
        binary,
        only_spaces,
        ignored: false,
        by_hand,
        secrets: found,
    }
}

/// The files of a folder that differ from a commit, read and searched for secrets. Nothing was
/// written.
#[derive(Default)]
struct Read {
    /// Every path that differs, with what the commit has there.
    paths: BTreeMap<String, Option<Entry>>,
    /// Those that may be saved, with the digest of what was read; `None` for one that is gone.
    clean: BTreeMap<String, Option<blake3::Hash>>,
    held: BTreeMap<String, Changed>,
    unread: BTreeMap<String, Changed>,
    /// All that was found, also what the person allowed.
    found: BTreeMap<String, Vec<SecretFound>>,
    modules: BTreeSet<String>,
    /// Prints of what was in files that are gone: a file that was only renamed brings nothing new.
    known: BTreeSet<String>,
}

/// `only`: look at these alone.
fn look(top: &Path, from: &str, asked: &Asked<'_>, only: Option<&BTreeSet<String>>) -> IdeResult<Read> {
    let mut out = Read::default();
    let wanted = |path: &str| only.is_none_or(|only| only.contains(path));
    for d in git::differences(top, &["--no-renames", from, "--"], None)?.into_iter().filter(|d| wanted(&d.path)) {
        if d.old.mode == git::MODULE || d.new.mode == git::MODULE {
            out.modules.insert(d.path);
        } else {
            out.paths.insert(d.path, d.old.is_there().then_some(d.old));
        }
    }
    let new = git::bytes(top, &["ls-files", "-z", "--others", "--exclude-standard"], None, None)?;
    for path in git::parts(&new) {
        if let Some(module) = path.strip_suffix('/') {
            if wanted(module) || wanted(&path) {
                out.modules.insert(module.to_owned());
            }
        } else if wanted(&path) && !out.modules.contains(&path) {
            out.paths.entry(path).or_insert(None);
        }
    }
    if let Some(path) = out.paths.keys().find(|p| p.contains('\u{fffd}')) {
        return Err(IdeError::invalid(format!(
            "The name of a file is no readable text. Rename it, then try again.\n{path}"
        )));
    }

    let all: Vec<(String, Option<Entry>)> = out.paths.iter().map(|(p, e)| (p.clone(), e.clone())).collect();
    let (gone, here): (Vec<_>, Vec<_>) = all.into_iter().partition(|(p, _)| on_disk(top, p) == OnDisk::Gone);
    for some in gone.chunks(TOGETHER) {
        for ((path, _), old) in some.iter().zip(before(top, some)?) {
            out.known.extend(old.iter().flat_map(|old| secrets::scan(path, &words(old))).map(|f| f.print));
            out.clean.insert(path.clone(), None);
        }
    }
    for some in here.chunks(TOGETHER) {
        for ((path, _), old) in some.iter().zip(before(top, some)?) {
            let by_hand = asked.by_hand.contains(path);
            if let OnDisk::File(size) = on_disk(top, path)
                && size > LARGEST_COPY
                && asked.decided.get(path) != Some(&LeftDecision::Included)
            {
                let mut file = measured(path, old.as_deref(), &[], Vec::new(), by_hand);
                (file.file.added, file.file.removed) = (0, 0);
                out.unread.insert(path.clone(), Changed { bytes: size, binary: true, only_spaces: false, ..file });
                continue;
            }
            let new = read(top, path)?;
            let found = new_secrets(path, old.as_deref(), &new, &out.known);
            if found.iter().all(|f| secrets::allowed(f, asked.not_secret)) {
                out.clean.insert(path.clone(), Some(blake3::hash(&new)));
            } else if old.as_deref() != Some(new.as_slice()) {
                out.held.insert(path.clone(), measured(path, old.as_deref(), &new, found.clone(), by_hand));
            }
            if !found.is_empty() {
                out.found.insert(path.clone(), found);
            }
        }
    }
    Ok(out)
}

fn before(top: &Path, some: &[(String, Option<Entry>)]) -> IdeResult<Vec<Option<Vec<u8>>>> {
    let objects: Vec<&str> = some.iter().filter_map(|(_, e)| e.as_ref()).map(|e| e.object.as_str()).collect();
    let mut read = git::contents(top, &objects)?.into_iter();
    Ok(some.iter().map(|(_, e)| e.as_ref().and_then(|_| read.next().flatten())).collect())
}

/// Puts entries into an index as they are; one that is not there is taken out.
pub(super) fn set_entries<'a>(
    top: &Path,
    index: Option<&Path>,
    entries: impl IntoIterator<Item = (&'a String, &'a Entry)>,
) -> IdeResult<()> {
    let mut entries: Vec<_> = entries.into_iter().collect();
    // A folder can only stand where a file was once that is gone.
    entries.sort_by_key(|(_, e)| e.is_there());
    let input: Vec<u8> =
        entries.iter().flat_map(|(path, e)| format!("{} {}\t{path}\0", e.mode, e.object).into_bytes()).collect();
    git::bytes(top, &["update-index", "-z", "--index-info"], index, Some(&input)).map(drop)
}

pub(super) fn nothing(like: &str) -> Entry {
    Entry { mode: git::NOTHING.to_owned(), object: "0".repeat(like.len()) }
}

/// What `commit` has at `path`.
pub(super) fn entry_at(top: &Path, commit: &str, path: &str) -> IdeResult<Entry> {
    let out =
        git::bytes(top, &["--literal-pathspecs", "ls-tree", "-z", "--full-tree", commit, "--", path], None, None)?;
    let line = String::from_utf8_lossy(&out).into_owned();
    let mut fields = line.split(['\t', ' ']);
    Ok(match (fields.next(), fields.next(), fields.next()) {
        (Some(mode), Some("blob" | "commit"), Some(object)) => {
            Entry { mode: mode.to_owned(), object: object.to_owned() }
        }
        _ => nothing(commit),
    })
}

/// The digest of a file for the record: its Git blob, so that a file of the folder and one of a commit
/// compare. "" when there is none.
fn blob(entry: &Entry) -> String {
    if entry.is_there() { entry.object.clone() } else { String::new() }
}

/// The digests of files of a commit, paths from the top of the repository.
pub(super) fn in_commit<'a>(
    dir: &Path,
    commit: &str,
    paths: impl IntoIterator<Item = &'a String>,
) -> IdeResult<BTreeMap<String, String>> {
    paths.into_iter().map(|path| Ok((path.clone(), blob(&entry_at(dir, commit, path)?)))).collect()
}

/// The digests of all files that differ between two commits, as the later one has them.
pub(super) fn between(top: &Path, from: &str, to: &str) -> IdeResult<BTreeMap<String, String>> {
    let all = git::differences(top, &["--no-renames", from, to, "--"], None)?;
    Ok(all.into_iter().map(|d| (d.path, blob(&d.new))).collect())
}

/// The digests of files as they are in the folder now: what Git would make of them.
pub(super) fn in_folder<'a>(
    top: &Path,
    paths: impl IntoIterator<Item = &'a String>,
) -> IdeResult<BTreeMap<String, String>> {
    let mut out = BTreeMap::new();
    for path in paths {
        let made = match on_disk(top, path) {
            OnDisk::Gone => Vec::new(),
            OnDisk::Link(to) => git::bytes(top, &["hash-object", "--stdin"], None, Some(&to))?,
            OnDisk::File(_) => git::bytes(top, &["-c", "core.safecrlf=false", "hash-object", "--", path], None, None)?,
        };
        out.insert(path.clone(), String::from_utf8_lossy(&made).trim().to_owned());
    }
    Ok(out)
}

/// Writes the hidden commit. When this fails nothing has happened.
pub(super) fn take(place: &Place, asked: &Asked<'_>) -> IdeResult<Taken> {
    let top = &place.top;
    let floor = floor(place)?;
    let mut read = look(top, &floor, asked, None)?;

    let temp = tempfile::tempdir()?;
    let index = temp.path().join("index");
    git::bytes(top, &["read-tree", &floor], Some(&index), None)?;
    // Git refuses to look for a file behind a link, also for one that is gone.
    let gone = nothing(&floor);
    set_entries(top, Some(&index), read.clean.iter().filter(|(_, there)| there.is_none()).map(|(p, _)| (p, &gone)))?;
    let paths = git::listed(read.clean.iter().filter(|(_, there)| there.is_some()).map(|(p, _)| p.as_str()));
    // The rules of `.gitignore` are for commits. Here nothing may be missing.
    let add = ["-c", "core.safecrlf=false", "update-index", "--add", "--remove", "--replace", "-z", "--stdin"];
    git::bytes(top, &add, Some(&index), Some(&paths))?;
    withdraw_changed(top, &floor, &index, asked, &mut read)?;
    let tree = String::from_utf8_lossy(&git::bytes(top, &["write-tree"], Some(&index), None)?).trim().to_owned();

    let earlier = copies(top, &place.work, asked.task)?.into_iter().next();
    let commit = keep(place, asked, &floor, &tree)?;
    let note = keep_steps(place, &floor, asked)?;
    let entries: BTreeMap<String, Entry> = git::differences(top, &["--no-renames", &floor, &commit, "--"], None)?
        .into_iter()
        .map(|d| (d.path, d.new))
        .collect();

    let mut changed = saved(top, &floor, &commit, asked, &read)?;
    changed.extend(read.held.values().chain(read.unread.values()).cloned());
    changed.sort_by(|a, b| a.file.path.cmp(&b.file.path));
    let (aside, changed): (Vec<_>, Vec<_>) =
        changed.into_iter().partition(|c| c.file.state == CommitFileState::Added && git::made_by_ide(&c.file.path));
    let modules: Vec<String> = read
        .modules
        .iter()
        .map(|m| format!("{} is a repository of its own and was left alone.", secrets::mask(m)))
        .collect();
    let note: Vec<String> = note.into_iter().chain(modules).collect();
    // Those that are in no hidden commit are only in the folder.
    let mut contents = in_folder(top, read.held.keys().chain(read.unread.keys()))?;
    contents.extend(entries.iter().map(|(path, entry)| (path.clone(), blob(entry))));
    Ok(Taken {
        floor,
        commit,
        earlier,
        changed,
        entries,
        contents,
        held: read.held.into_keys().collect(),
        unread: read.unread.into_keys().collect(),
        aside: aside.into_iter().map(|c| c.file.path).collect(),
        modules: read.modules,
        note: (!note.is_empty()).then(|| note.join(" ")),
    })
}

/// A file can change between the look and the copy. What is in the index now is looked at again,
/// and taken out when it holds a secret: it is in no tree yet.
fn withdraw_changed(top: &Path, floor: &str, index: &Path, asked: &Asked<'_>, read: &mut Read) -> IdeResult<()> {
    let now = git::differences(top, &["--cached", "--no-renames", floor, "--"], Some(index))?;
    let now: Vec<_> = now.into_iter().filter(|d| d.new.is_there() && d.new.mode != git::MODULE).collect();
    let mut out = Vec::new();
    for some in now.chunks(TOGETHER) {
        let new = git::contents(top, &some.iter().map(|d| d.new.object.as_str()).collect::<Vec<_>>())?;
        for (d, new) in some.iter().zip(new) {
            let new = new.ok_or_else(|| IdeError::unavailable("A file that was just saved can't be read"))?;
            if read.clean.get(&d.path) == Some(&Some(blake3::hash(&new))) {
                continue;
            }
            let old = if d.old.is_there() { git::contents(top, &[&d.old.object])?.pop().flatten() } else { None };
            let found = new_secrets(&d.path, old.as_deref(), &new, &read.known);
            if !found.iter().all(|f| secrets::allowed(f, asked.not_secret)) {
                let by_hand = asked.by_hand.contains(&d.path);
                read.held.insert(d.path.clone(), measured(&d.path, old.as_deref(), &new, found, by_hand));
                out.push((d.path.clone(), d.old.clone()));
            }
        }
    }
    if out.is_empty() { Ok(()) } else { set_entries(top, Some(index), out.iter().map(|(p, e)| (p, e))) }
}

/// What two commits differ in: each file as the sheet shows it, and whether it is binary.
fn compared(top: &Path, from: &str, to: &str) -> IdeResult<Vec<(Difference, SheetFile, bool)>> {
    let numbers = counts(top, from, to, &[])?;
    let all = git::differences(top, &["-M", from, to, "--"], None)?.into_iter().map(|d| {
        let (added, removed, binary) = numbers.get(&d.path).copied().unwrap_or_default();
        let state = match (&d.from, d.old.is_there(), d.new.is_there()) {
            (Some(_), ..) => CommitFileState::Renamed,
            (None, false, _) => CommitFileState::Added,
            (None, true, false) => CommitFileState::Deleted,
            (None, true, true) => CommitFileState::Modified,
        };
        let file = SheetFile { path: d.path.clone(), from: d.from.clone(), state, added, removed };
        (d, file, binary)
    });
    Ok(all.collect())
}

fn counts(top: &Path, from: &str, to: &str, options: &[&str]) -> IdeResult<BTreeMap<String, (u32, u32, bool)>> {
    let mut args = vec!["diff", "--numstat", "-z", "-M", "--no-ext-diff", "--no-textconv"];
    args.extend(options);
    args.extend([from, to, "--"]);
    let out = git::bytes(top, &args, None, None)?;
    let files = git::counted(&String::from_utf8_lossy(&out));
    Ok(files.into_iter().map(|(f, binary)| (f.path, (f.added, f.removed, binary))).collect())
}

/// The files that differ between two commits.
pub(super) fn files_between(top: &Path, from: &str, to: &str) -> IdeResult<Vec<SheetFile>> {
    Ok(compared(top, from, to)?.into_iter().map(|(_, file, _)| file).collect())
}

fn ignored<'a>(top: &Path, paths: impl IntoIterator<Item = &'a str>) -> IdeResult<BTreeSet<String>> {
    // It fails when it knows none of them.
    let out = git::raw(top, &["check-ignore", "-z", "--stdin", "--no-index"], None, Some(&git::listed(paths)))?;
    Ok(git::parts(&out.stdout).into_iter().collect())
}

/// The saved files as the rules need them.
fn saved(top: &Path, floor: &str, commit: &str, asked: &Asked<'_>, read: &Read) -> IdeResult<Vec<Changed>> {
    let all = compared(top, floor, commit)?;
    let without_spaces = counts(top, floor, commit, &["-w"])?;
    let ignored = ignored(top, all.iter().filter(|(d, ..)| !d.old.is_there()).map(|(d, ..)| d.path.as_str()))?;
    let sizes = sizes(top, all.iter().map(|(d, ..)| if d.new.is_there() { &d.new } else { &d.old }))?;
    let changed = all.into_iter().zip(sizes).map(|((d, file, binary), bytes)| {
        let same = without_spaces.get(&d.path).is_none_or(|(added, removed, _)| added + removed == 0);
        Changed {
            only_spaces: file.state == CommitFileState::Modified && !binary && d.old.mode == d.new.mode && same,
            ignored: ignored.contains(&d.path),
            by_hand: asked.by_hand.contains(&d.path) || d.from.as_ref().is_some_and(|f| asked.by_hand.contains(f)),
            secrets: read.found.get(&d.path).cloned().unwrap_or_default(),
            file,
            bytes,
            binary,
        }
    });
    Ok(changed.collect())
}

fn sizes<'a>(top: &Path, entries: impl Iterator<Item = &'a Entry>) -> IdeResult<Vec<u64>> {
    let input: String = entries.map(|e| format!("{}\n", e.object)).collect();
    if input.is_empty() {
        return Ok(Vec::new());
    }
    let out = git::bytes(top, &["cat-file", "--batch-check=%(objectsize)"], None, Some(input.as_bytes()))?;
    Ok(String::from_utf8_lossy(&out).lines().map(|l| l.parse().unwrap_or(0)).collect())
}

/// The commit the new ones stand on. When the task's branch took the project's branch in after its
/// commits were pushed, that merge is made anew on top of them.
fn floor(place: &Place) -> IdeResult<String> {
    let (top, fixed, base) = (&place.top, &place.fixed, &place.base);
    if git::contains(top, fixed, base)? {
        return Ok(fixed.clone());
    }
    let tree = merged_tree(top, fixed, base, git::version(top)? >= MERGES_ALONE)?;
    let name = place.base_ref.trim_start_matches("refs/heads/");
    commit_tree(top, &tree, &[fixed, base], &format!("Merge {name}"))
}

/// The files of a merge of `base` into `fixed`. Where both changed the same lines, the project's
/// version goes in. How the task solved it is then a change like any other.
///
/// An older Git can't merge inside of files without a checkout. There the project's version goes in
/// wherever both changed a file at all: a new commit then shows more, and holds the same.
fn merged_tree(top: &Path, fixed: &str, base: &str, inside: bool) -> IdeResult<String> {
    let temp = tempfile::tempdir()?;
    let index = temp.path().join("index");
    let conflicts: BTreeSet<String> = if inside {
        let args = ["merge-tree", "--write-tree", "-z", "--name-only", "--no-messages", fixed, base];
        let merged = git::raw(top, &args, None, None)?;
        let mut parts = git::parts(&merged.stdout).into_iter();
        let tree = parts.next().filter(|t| t.len() == fixed.len()).ok_or_else(|| {
            IdeError::unavailable(format!("The merge with the project's branch can't be made anew.\n{}", merged.stderr))
        })?;
        git::bytes(top, &["read-tree", &tree], Some(&index), None)?;
        parts.collect()
    } else {
        let left = git::text(top, &["merge-base", fixed, base])?;
        git::bytes(top, &["read-tree", fixed], Some(&index), None)?;
        git::bytes(top, &["read-tree", "-i", "-m", "--aggressive", &left, fixed, base], Some(&index), None)?;
        let open = git::bytes(top, &["ls-files", "-z", "--unmerged"], Some(&index), None)?;
        git::parts(&open).iter().filter_map(|line| line.split_once('\t')).map(|(_, path)| path.to_owned()).collect()
    };
    let theirs = conflicts.iter().map(|p| entry_at(top, base, p)).collect::<IdeResult<Vec<_>>>()?;
    set_entries(top, Some(&index), conflicts.iter().zip(&theirs))?;
    Ok(String::from_utf8_lossy(&git::bytes(top, &["write-tree"], Some(&index), None)?).trim().to_owned())
}

fn commit_tree(top: &Path, tree: &str, parents: &[&str], message: &str) -> IdeResult<String> {
    let identity = git::identity(top)?;
    let mut args: Vec<&str> = identity.iter().map(String::as_str).collect();
    args.extend(["commit-tree", tree, "-m", message]);
    args.extend(parents.iter().flat_map(|p| ["-p", *p]));
    git::text(top, &args)
}

/// The hidden commits of a task, oldest first, each with its number.
fn kept(top: &Path, kind: &str, task: u32) -> IdeResult<Vec<(u32, String)>> {
    let under = format!("{kind}/{task}/");
    let out = git::text(top, &["for-each-ref", "--format=%(refname) %(objectname)", &under])?;
    let mut all: Vec<(u32, String)> = out
        .lines()
        .filter_map(|l| l.split_once(' '))
        .filter_map(|(name, commit)| Some((name.strip_prefix(&under)?.parse().ok()?, commit.to_owned())))
        .collect();
    all.sort_unstable();
    Ok(all)
}

/// Puts `commit` under the next number. Never over one that is there.
fn put(top: &Path, kind: &str, task: u32, commit: &str) -> IdeResult<()> {
    let next = kept(top, kind, task)?.last().map_or(1, |(n, _)| n + 1);
    let none = "0".repeat(commit.len());
    git::text(top, &["update-ref", &format!("{kind}/{task}/{next}"), commit, &none]).map(drop)
}

fn keep(place: &Place, asked: &Asked<'_>, floor: &str, tree: &str) -> IdeResult<String> {
    let top = &place.top;
    if asked.before.is_none()
        && let Some((_, last)) = kept(top, &place.work, asked.task)?.pop()
        && git::tree(top, &last)? == tree
        && git::tree(top, &format!("{last}^"))? == git::tree(top, floor)?
    {
        return Ok(last);
    }
    // Its parent is the floor and not the commit in the folder, which may hold a secret.
    let mut message = format!("The folder of #{} as it was", asked.task);
    if let Some(id) = asked.before {
        message.push_str(&format!("\n\n{BEFORE}{id}"));
    }
    let commit = commit_tree(top, tree, &[floor], &message)?;
    put(top, &place.work, asked.task, &commit)?;
    Ok(commit)
}

/// The copy that was saved before this move.
pub(super) fn saved_before(top: &Path, work: &str, task: u32, move_id: &str) -> IdeResult<Option<String>> {
    let line = format!("{BEFORE}{move_id}");
    for (_, commit) in kept(top, work, task)?.into_iter().rev() {
        if git::text(top, &["log", "-1", "--format=%B", &commit])?.lines().any(|l| l == line) {
            return Ok(Some(commit));
        }
    }
    Ok(None)
}

/// The copies of the folder, newest first.
pub(super) fn copies(top: &Path, work: &str, task: u32) -> IdeResult<Vec<String>> {
    Ok(kept(top, work, task)?.into_iter().rev().map(|(_, commit)| commit).collect())
}

/// Keeps versions that were staged and are nowhere else, on top of the commit `on`. Answers which are
/// kept now, and which are not because they hold a secret.
pub(super) fn keep_staged(
    place: &Place,
    task: u32,
    on: &str,
    entries: BTreeMap<String, Entry>,
) -> IdeResult<(BTreeSet<String>, Vec<String>)> {
    let top = &place.top;
    let (mut safe, mut others) = (BTreeMap::new(), Vec::new());
    for (path, entry) in entries {
        let holds = entry.mode != git::MODULE && {
            let bytes = git::contents(top, &[&entry.object])?.pop().flatten().unwrap_or_default();
            !new_secrets(&path, None, &bytes, &BTreeSet::new()).is_empty()
        };
        if holds {
            others.push(path);
        } else {
            safe.insert(path, entry);
        }
    }
    if safe.is_empty() {
        return Ok((BTreeSet::new(), others));
    }
    let dir = tempfile::tempdir()?;
    let index = dir.path().join("index");
    git::bytes(top, &["read-tree", on], Some(&index), None)?;
    set_entries(top, Some(&index), &safe)?;
    let tree = String::from_utf8_lossy(&git::bytes(top, &["write-tree"], Some(&index), None)?).trim().to_owned();
    let commit = commit_tree(top, &tree, &[on], &format!("What was staged for #{task}"))?;
    put(top, &place.staged, task, &commit)?;
    Ok((safe.into_keys().collect(), others))
}

/// Keeps the commits that are there now, unless one holds a secret. Then only their subjects are
/// kept, as what is returned, and Git drops the commits when their time is over.
pub(super) fn keep_steps(place: &Place, floor: &str, asked: &Asked<'_>) -> IdeResult<Option<String>> {
    let (top, head) = (&place.top, &place.head);
    if git::contains(top, floor, head)? || kept(top, &place.steps, asked.task)?.iter().any(|(_, c)| c == head) {
        return Ok(None);
    }
    if secret_in(top, &[floor], head, asked.not_secret)?.is_none() {
        put(top, &place.steps, asked.task, head)?;
        return Ok(None);
    }
    let subjects = git::text(top, &["log", "--no-merges", "--format=%s", head, "--not", floor])?;
    let subjects: Vec<String> = subjects.lines().take(20).map(secrets::mask).collect();
    Ok(Some(format!("Earlier commits hold a secret and are not kept: {}.", subjects.join(" · "))))
}

/// Where the commits up to `head` hold a secret that `but` has not: "src/order.ts, line 2". `but`
/// begins with a commit; more that is not looked at may follow, such as `--remotes`.
pub(super) fn secret_in(
    top: &Path,
    but: &[&str],
    head: &str,
    not_secret: &BTreeSet<String>,
) -> IdeResult<Option<String>> {
    let Some(floor) = but.first() else { return Ok(None) };
    let none = BTreeSet::new();
    let open = |found: Vec<SecretFound>| found.into_iter().find(|f| !secrets::allowed(f, not_secret));
    let listed = |args: &[&str]| git::text(top, &[args, &[head, "--not"], but].concat());
    if open(secrets::scan("message", &listed(&["log", "--format=%an%n%B"])?)).is_some() {
        return Ok(Some(super::IN_MESSAGE.to_owned()));
    }
    let list = listed(&["rev-list", "--objects"])?;
    let named: Vec<(&str, &str)> =
        list.lines().filter_map(|l| l.split_once(' ')).filter(|(_, p)| !p.is_empty()).collect();
    let input: String = named.iter().map(|(object, _)| format!("{object}\n")).collect();
    let kinds = git::bytes(top, &["cat-file", "--batch-check=%(objecttype)"], None, Some(input.as_bytes()))?;
    let kinds = String::from_utf8_lossy(&kinds).into_owned();
    let blobs: Vec<(&str, &str)> =
        named.into_iter().zip(kinds.lines()).filter(|(_, kind)| *kind == "blob").map(|(named, _)| named).collect();
    let there = git::bytes(top, &["ls-tree", "-r", "-z", "--full-tree", floor], None, None)?;
    let there = git::parts(&there);
    let there: BTreeMap<&str, &str> = there
        .iter()
        .filter_map(|line| line.split_once('\t'))
        .filter_map(|(what, path)| Some((path, what.rsplit(' ').next()?)))
        .collect();
    for some in blobs.chunks(TOGETHER) {
        let new = git::contents(top, &some.iter().map(|(o, _)| *o).collect::<Vec<_>>())?;
        for ((_, path), new) in some.iter().zip(new) {
            let old = match there.get(path) {
                Some(object) => git::contents(top, &[object])?.pop().flatten(),
                None => None,
            };
            if let Some(found) = open(new_secrets(path, old.as_deref(), &new.unwrap_or_default(), &none)) {
                return Ok(Some(match found.kind {
                    SecretKind::FileName => (*path).to_owned(),
                    _ => format!("{path}, line {}", found.line + 1),
                }));
            }
        }
    }
    Ok(None)
}

/// Removes every hidden ref of a task, when its folder is cleaned up.
pub(super) fn forget(places: &Places, task: u32) -> IdeResult<()> {
    let root = &places.root;
    for kind in [names::work_refs(places), names::step_refs(places), names::staged_refs(places)] {
        for (n, commit) in kept(root, &kind, task)? {
            git::text(root, &["update-ref", "-d", &format!("{kind}/{task}/{n}"), &commit])?;
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// The person's own checkout

/// What changed at `paths` since `from`, with nothing written. The digest changes with every byte.
pub(super) fn own(
    top: &Path,
    from: &str,
    paths: &BTreeSet<String>,
) -> IdeResult<(Vec<Changed>, BTreeSet<String>, String)> {
    let none = BTreeSet::new();
    let asked = Asked { task: 0, not_secret: &none, decided: &BTreeMap::new(), by_hand: &none, before: None };
    let read = look(top, from, &asked, Some(paths))?;
    let ignored = ignored(top, read.paths.iter().filter(|(_, old)| old.is_none()).map(|(p, _)| p.as_str()))?;
    let mut digest = blake3::Hasher::new();
    let mut out: Vec<Changed> = Vec::new();
    let all: Vec<(String, Option<Entry>)> = read.paths.iter().map(|(p, e)| (p.clone(), e.clone())).collect();
    for some in all.chunks(TOGETHER) {
        for ((path, _), old) in some.iter().zip(before(top, some)?) {
            digest.update(path.as_bytes()).update(&[0]);
            if let Some(file) = read.unread.get(path) {
                digest.update(&file.bytes.to_le_bytes());
                out.push(file.clone());
                continue;
            }
            let gone = on_disk(top, path) == OnDisk::Gone;
            let new = self::read(top, path)?;
            digest.update(&[u8::from(gone)]).update(blake3::hash(&new).as_bytes());
            if gone && old.is_none() {
                continue;
            }
            let mut file =
                measured(path, old.as_deref(), &new, read.found.get(path).cloned().unwrap_or_default(), false);
            if gone {
                file.file.state = CommitFileState::Deleted;
                file.only_spaces = false;
            }
            file.ignored = ignored.contains(path);
            out.push(file);
        }
    }
    Ok((out, read.modules, digest.finalize().to_hex().to_string()))
}

#[cfg(test)]
mod tests {
    use super::super::tests::{git_in, write};
    use super::*;

    /// With and without a Git that merges inside of files.
    #[test]
    fn a_merge_is_made_anew_with_any_git() {
        let dir = tempfile::tempdir().unwrap();
        let top = dir.path();
        git_in(top, &["init", "-q", "-b", "main"]);
        git_in(top, &["config", "user.name", "Ida Holm"]);
        git_in(top, &["config", "user.email", "ida@orders.example"]);
        git_in(top, &["config", "commit.gpgSign", "false"]);
        let commit = |message: &str| {
            git_in(top, &["add", "-A"]);
            git_in(top, &["commit", "-q", "-m", message]);
            git_in(top, &["rev-parse", "HEAD"])
        };
        for path in ["both.ts", "ours.ts", "theirs.ts", "gone.ts"] {
            write(top, path, "one\ntwo\nthree\nfour\nfive\nsix\nseven\n");
        }
        commit("Start the orders");
        git_in(top, &["checkout", "-q", "-b", "factory/1"]);
        write(top, "both.ts", "ONE\ntwo\nthree\nfour\nfive\nsix\nseven\n");
        write(top, "ours.ts", "ours\n");
        let fixed = commit("Refuse late orders");
        git_in(top, &["checkout", "-q", "main"]);
        write(top, "both.ts", "one\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n");
        write(top, "theirs.ts", "theirs\n");
        write(top, "new.ts", "new\n");
        std::fs::remove_file(top.join("gone.ts")).unwrap();
        let base = commit("Offer a salad");

        let modern = git::version(top).unwrap() >= MERGES_ALONE;
        for inside in [false, true].into_iter().filter(|inside| modern || !inside) {
            let tree = merged_tree(top, &fixed, &base, inside).unwrap();
            let of = |path: &str| git_in(top, &["show", &format!("{tree}:{path}")]);
            assert_eq!((of("ours.ts"), of("theirs.ts"), of("new.ts")), ("ours".into(), "theirs".into(), "new".into()));
            assert!(!git_in(top, &["ls-tree", "-r", "--name-only", &tree]).contains("gone.ts"));
            let first = if inside { "ONE" } else { "one" };
            assert_eq!(of("both.ts"), format!("{first}\ntwo\nthree\nfour\nfive\nsix\nSEVEN"));
        }
        assert_eq!(git_in(top, &["status", "--porcelain"]), "", "the checkout is not touched");
    }
}
