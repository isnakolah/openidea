//! Undoes the start of a factory: takes away what the start and the team made, and nothing else.
//!
//! What goes is decided once, while the record is still there, and written down with how each thing
//! looked. From then on every step can run again: whoever opens the project after a crash finishes
//! it first. Each thing is looked at once more right before it goes. One that has changed since, or
//! of which nobody can tell whose it is, stays and is named. What is in no commit in a copy of the
//! project is saved ([`saved`]) before the copy goes, whoever wrote it.

use super::made::{self, Made, MadeSite, SiteNow};
use super::resources::{BUILDS, CACHES, OUTPUT, Places, TRANSCRIPTS};
use super::runner::Running;
use super::saved::{self, Kind, Saved};
use super::{
    FactoryService, LISTED, Owner, WANTED, blocking, by_hand, design, erase, git, landing, looks, names, steps,
    versions,
};
use crate::Host;
use crate::project::project_key;
use ide_core::event::{IdeEvent, NotifyLevel};
use ide_core::{IdeError, IdeResult};
use ide_factory::repositories::elsewhere;
use ide_factory::store::{DATABASE, WriterLock};
use ide_factory::{
    DesignBook, Drawings, Effect, EffectKind, Factory, FactoryPaths, OwnFiles, StartUndo, StartUndoKind, StartUndoLine,
    State, files,
};
use ide_vcs::{Repo, Worktree};
use ide_workspace::workflow;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

const JOURNAL: &str = "undo.json";
const AGREEMENT: &str = ".openidea/factory";
/// Work that was told to stop has this long to let go of the record.
const TO_LET_GO: Duration = Duration::from_secs(10);
/// Larger files are not compared: they count as the person's.
const LARGEST: u64 = 16 << 20;
/// Made by an install like the folders of [`OUTPUT`]. A clean-up leaves it where it is.
const PYTHON: &str = ".venv";

/// Whose the uncommitted files in the workspace of a task are.
#[derive(Clone, Debug, PartialEq)]
pub enum Wrote {
    /// An agent is at work in it.
    Everything,
    /// Agents left these when their last turn ended.
    Only(BTreeSet<String>),
    /// No turn has ended in it since this host started.
    Unknown,
}

/// What only the running host knows.
#[derive(Default)]
struct Look {
    wrote: BTreeMap<u32, Wrote>,
    /// Folders that are open in a window.
    open: Vec<PathBuf>,
}

/// What is taken away, decided before anything is.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Journal {
    worktrees: PathBuf,
    copies: Vec<Going>,
    branches: Vec<Named>,
    refs: Vec<Named>,
    /// Every digest the factory wrote of each file of its agreement.
    written: HashMap<String, Vec<String>>,
    /// The design book, when it is the factory's alone.
    design: Option<Going>,
    /// Git was told not to show the factory's own files.
    kept_out: bool,
    /// The folder of the copies was made for them.
    folder: bool,
    /// The site the start named in the workflow file, when that is as the start left it.
    site: Option<MadeSite>,
    /// What stays: files by their path in the project, folders and branches by their names.
    kept: BTreeSet<String>,
    /// The other repositories the team worked in. A journal that is older has none.
    #[serde(default)]
    others: Vec<There>,
}

/// What goes in a repository beside the project.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct There {
    /// What the person calls it.
    name: String,
    root: PathBuf,
    copies: Vec<Going>,
    branches: Vec<Named>,
    refs: Vec<Named>,
}

impl Journal {
    /// The copies in the project (`None`) or in one of the others.
    fn copies_in(&mut self, there: Option<usize>) -> &mut Vec<Going> {
        match there {
            None => &mut self.copies,
            Some(i) => &mut self.others[i].copies,
        }
    }

    fn all_copies(&self) -> impl Iterator<Item = &Going> {
        self.copies.iter().chain(self.others.iter().flat_map(|t| &t.copies))
    }

    /// The project, then the others: which one, where it is and what follows the name of a branch there.
    fn repositories(&self, home: &Path) -> Vec<(Option<usize>, PathBuf, String)> {
        let others = self.others.iter().enumerate();
        let others = others.map(|(i, t)| (Some(i), t.root.clone(), format!(" in {}", t.name)));
        std::iter::once((None, home.to_path_buf(), String::new())).chain(others).collect()
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Going {
    path: PathBuf,
    /// Where it is put in one step before it is deleted.
    aside: PathBuf,
    /// How it looked; `None` when its folder was gone and only Git still listed it.
    mark: Option<String>,
    /// What is in no commit there, and the folder it is saved to first.
    #[serde(default)]
    saved: Option<Saved>,
    /// It was looked at once more where it was put, and is being deleted.
    #[serde(default)]
    checked: bool,
}

impl Going {
    fn new(path: &Path, mark: Option<String>, saved: Option<Saved>) -> Self {
        let aside = path.with_file_name(format!(".openidea-undo-{}", uuid::Uuid::new_v4().simple()));
        Self { path: path.to_path_buf(), aside, mark, saved, checked: false }
    }
}

/// A name in Git with what it pointed to.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Named {
    name: String,
    object: String,
}

fn read_journal(data: &Path) -> IdeResult<Option<Journal>> {
    match std::fs::read(data.join(JOURNAL)) {
        Ok(text) => serde_json::from_slice(&text)
            .map(Some)
            .map_err(|e| IdeError::internal(format!("The list of what is removed can't be read: {e}"))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

fn write_journal(data: &Path, journal: &Journal) -> IdeResult<()> {
    let text = serde_json::to_vec_pretty(journal).map_err(|e| IdeError::internal(e.to_string()))?;
    ide_vfs::write_atomic_private(&data.join(JOURNAL), &text).map(drop)
}

/// Whether somebody undid the start, or is at it: the record with this folder is not to be used.
pub(super) fn is_undone(data: &Path) -> bool {
    data.join(JOURNAL).exists() || !data.join(DATABASE).exists()
}

// ---------------------------------------------------------------------------------------------
// Whether it is possible

/// Why the start can't be undone; `None` when it can.
fn why_not(state: &State, open: &[Effect]) -> Option<String> {
    if state.started_ms.is_none() {
        return Some(
            "This factory was started by an OpenIDEA that did not note what the start made. Turn the factory off instead."
                .into(),
        );
    }
    if let Some(what) = &state.outward {
        return Some(format!("The start can't be undone any more: {what}."));
    }
    let ended = state.tasks.values().find(|t| !t.is_mirror() && (t.landing.is_some() || t.ended_ms().is_some()));
    if let Some(t) = ended {
        return Some(format!("The start can't be undone any more: #{} {} is finished.", t.card.id, t.card.title));
    }
    if let Some(v) = state.versions.first() {
        return Some(format!("The start can't be undone any more: Version {} was made.", v.number));
    }
    // Begun and not known to have ended: it may be out, or in the branch.
    let begun = open.iter().filter(|e| e.attempts > 0 || e.started_ms.is_some() || e.interrupted);
    for effect in begun {
        let what = match &effect.kind {
            EffectKind::OpenPullRequest { .. } | EffectKind::PushUpdate { .. } => "being pushed",
            EffectKind::SendReview => "being sent",
            EffectKind::Integrate { .. } | EffectKind::RestoreVersion { .. } => "being merged",
            // Its clone would be left half made, and nobody would know of it.
            EffectKind::PrepareRepository { repository } => {
                let name = state.repository(Some(repository)).map_or(repository.as_str(), |r| r.name.as_str());
                return Some(format!(
                    "The start can't be undone while {name} is being prepared. Try again after that."
                ));
            }
            _ => continue,
        };
        let who = effect.task.map_or_else(|| "a version".to_owned(), |t| format!("#{t}"));
        return Some(format!("The start can't be undone now: {who} is {what}, and that may be done already."));
    }
    None
}

// ---------------------------------------------------------------------------------------------
// What goes

fn repository(root: &Path) -> IdeResult<Repo> {
    let repo = Repo::discover(root)?.ok_or_else(|| IdeError::unavailable("The project is not in a Git repository"))?;
    repo.set_execution_allowed(true);
    Ok(repo)
}

fn exists(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok()
}

/// Decides it. Changes nothing.
fn plan(
    places: &Places,
    state: &State,
    made: &Made,
    written: HashMap<String, Vec<String>>,
    look: &Look,
) -> IdeResult<Journal> {
    let root = &places.root;
    let mut out = Journal {
        worktrees: places.worktrees.clone(),
        written,
        kept_out: state.delegation.own_files == OwnFiles::KeptOut,
        folder: made.folder,
        ..Journal::default()
    };
    let gone = plan_in(places, None, state, made, look, &mut out)?;
    (out.copies, out.branches, out.refs) = (gone.copies, gone.branches, gone.refs);
    plan_others(places, state, made, look, &mut out)?;

    let sorted = files::sort(root, &places.data, &out.written, &committed(root)?)?;
    let named = |rel: String| if rel.is_empty() { AGREEMENT.to_owned() } else { format!("{AGREEMENT}/{rel}") };
    out.kept.extend(sorted.theirs.into_iter().map(named));
    if exists(&root.join(design::FOLDER)) && made.design {
        let mark = own_design(root, &places.data, &state.design).unwrap_or_default();
        out.design = mark.map(|mark| Going::new(&root.join(design::FOLDER), Some(mark), None));
        if out.design.is_none() {
            out.kept.insert(design::FOLDER.into());
        }
    }
    if let Some(site) = &made.site {
        match site.now(root)? {
            SiteNow::Gone => {}
            SiteNow::Ours => out.site = Some(site.clone()),
            SiteNow::Persons => {
                out.kept.insert(workflow::FILE.into());
            }
        }
    }
    Ok(out)
}

/// The repositories beside the project. One that can't be reached or read keeps everything.
fn plan_others(places: &Places, state: &State, made: &Made, look: &Look, out: &mut Journal) -> IdeResult<()> {
    for repository in &state.repositories {
        let id = repository.id.as_str();
        // Also one the factory cloned: the person may work in it by now.
        if repository.cloned
            && let Some(clone) = repository.root.as_ref().filter(|r| exists(&r.0))
        {
            out.kept.insert(clone.0.display().to_string());
        }
        let there = places.of(state, Some(id)).and_then(|at| Ok((plan_in(&at, Some(id), state, made, look, out)?, at)));
        match there {
            Ok((gone, at)) => out.others.push(There {
                name: repository.name.clone(),
                root: at.root,
                copies: gone.copies,
                branches: gone.branches,
                refs: gone.refs,
            }),
            Err(e) => {
                tracing::warn!("undoing the start in {}: {}", repository.name, e.message);
                let copies = made.copies.iter().filter(|c| elsewhere(c.repository.as_deref()) == Some(id));
                out.kept.extend(copies.map(|c| c.path.display().to_string()));
                for b in made.branches.iter().filter(|b| elsewhere(b.repository.as_deref()) == Some(id)) {
                    out.kept.insert(b.path.display().to_string());
                    out.kept.insert(format!("{} in {}", b.name, repository.name));
                }
            }
        }
    }
    // A branch or a copy in one the record has no more.
    let is_known = |id: Option<&str>| elsewhere(id).is_none_or(|id| state.repository(Some(id)).is_some());
    let copies = made.copies.iter().filter(|c| !is_known(c.repository.as_deref())).map(|c| &c.path);
    let branches = made.branches.iter().filter(|b| !is_known(b.repository.as_deref())).map(|b| &b.path);
    out.kept.extend(copies.chain(branches).map(|p| p.display().to_string()));
    Ok(())
}

#[derive(Default)]
struct Gone {
    copies: Vec<Going>,
    branches: Vec<Named>,
    refs: Vec<Named>,
}

/// What goes in one repository; `at` are its places. What stays is added to `out`.
fn plan_in(
    at: &Places,
    repository: Option<&str>,
    state: &State,
    made: &Made,
    look: &Look,
    out: &mut Journal,
) -> IdeResult<Gone> {
    let root = &at.root;
    let listed = self::repository(root)?.worktrees()?;
    let folder = git::project_folder(root)?;
    let end = repository.and_then(|_| state.repository(repository)).map(|r| format!(" in {}", r.name));
    let end = end.unwrap_or_default();
    let mut gone = Gone::default();
    let before: Vec<PathBuf> = out.all_copies().filter_map(|c| Some(c.saved.as_ref()?.folder.clone())).collect();
    let going =
        |path: &Path, branch: Option<&str>, whose: &Whose<'_>, out: &mut Gone, kept: &mut BTreeSet<String>| -> bool {
            let entry = listed.iter().find(|w| versions::same(&w.path.0, path));
            if !exists(path) && entry.is_none() {
                return true;
            }
            let ours = entry.is_some_and(|w| !w.main && !w.submodule && !w.locked && w.branch.as_deref() == branch)
                && !look.open.iter().any(|o| versions::same(o, path) || o.starts_with(path));
            let own = out.copies.iter().filter_map(|c| Some(c.saved.as_ref()?.folder.clone()));
            let taken: Vec<PathBuf> = before.iter().cloned().chain(own).collect();
            // What can't be read is not known to be ours.
            let copy = match (ours, exists(path)) {
                (false, _) => None,
                (true, false) => Some(Going::new(path, None, None)),
                (true, true) if is_ours(root, path, &folder, whose).unwrap_or(false) => {
                    let read = mark_of(path).and_then(|mark| Ok((mark, saved::needed(&at.data, path, &taken)?)));
                    read.ok().map(|(mark, saved)| Going::new(path, Some(mark), saved))
                }
                (true, true) => None,
            };
            let Some(copy) = copy else {
                kept.insert(path.display().to_string());
                return false;
            };
            out.copies.push(copy);
            true
        };

    let branches: Vec<_> = made.branches.iter().filter(|b| elsewhere(b.repository.as_deref()) == repository).collect();
    let copies: Vec<_> = made.copies.iter().filter(|c| elsewhere(c.repository.as_deref()) == repository).collect();
    let made_names: Vec<&str> = branches.iter().map(|b| b.name.as_str()).collect();
    for b in &branches {
        let edits: BTreeSet<String> = state
            .edits
            .iter()
            .filter(|e| versions::same(&versions::checkout_root(&e.worktree.0, &folder), &b.path))
            .flat_map(|e| e.files.iter().cloned())
            // Also what they saved while an agent was at work, which no look has seen yet.
            .chain(by_hand::of_task(&at.data, b.task))
            // And what they changed in another editor after an agent had left it.
            .chain(looks::changed_since(&at.data, &git::in_checkout(&b.path, &folder)))
            .collect();
        let whose = Whose::Task { wrote: look.wrote.get(&b.task).unwrap_or(&Wrote::Unknown), edits: &edits };
        let is_gone = going(&b.path, Some(&b.name), &whose, &mut gone, &mut out.kept);
        let Some(tip) = git::commit_of(root, &git::branch_ref(&b.name))? else { continue };
        let is_elsewhere =
            listed.iter().any(|w| w.branch.as_deref() == Some(b.name.as_str()) && !versions::same(&w.path.0, &b.path));
        if is_gone && !is_elsewhere && only_known(root, &tip, &b.start, &made_names, state)? {
            gone.branches.push(Named { name: b.name.clone(), object: tip });
        } else {
            out.kept.insert(format!("{}{end}", b.name));
        }
    }
    let heads = known(state);
    for c in &copies {
        let whose = if c.persons { Whose::Person(&heads) } else { Whose::Check(&heads) };
        going(&c.path, None, &whose, &mut gone, &mut out.kept);
    }

    // One with a name like a copy of the factory that nobody noted: whose it is can't be told.
    for w in listed.iter().filter(|w| !w.main && w.branch.is_none()) {
        let name = w.path.0.file_name().unwrap_or_default().to_string_lossy();
        let beside = w.path.0.parent().is_some_and(|dir| versions::same(dir, &at.worktrees));
        let noted = copies.iter().any(|c| versions::same(&c.path, &w.path.0));
        if beside && !noted && (names::is_ours(at, &name) || name == names::version_folder(at)) {
            out.kept.insert(w.path.0.display().to_string());
        }
    }

    // Another project of the repository may have a factory with refs of the same names. Beside the
    // project nobody can tell, so only what the record knows goes there.
    let alone = repository.is_none() && is_alone(root)?;
    let under = format!("{}/", names::refs(at));
    let all = git::text(root, &["for-each-ref", "--format=%(refname) %(objectname) %(*objectname)", &under])?;
    for line in all.lines() {
        let mut parts = line.split(' ');
        let (Some(name), Some(object)) = (parts.next(), parts.next()) else { continue };
        let commit = parts.next().filter(|c| !c.is_empty()).unwrap_or(object);
        if alone || heads.contains(commit) {
            gone.refs.push(Named { name: name.to_owned(), object: object.to_owned() });
        }
    }
    Ok(gone)
}

/// Whether no other factory has its files in this repository.
fn is_alone(root: &Path) -> IdeResult<bool> {
    let Some(own) = Owner::file(root) else { return Ok(true) };
    let Some(git) = own.parent() else { return Ok(true) };
    for entry in std::fs::read_dir(git)? {
        let path = entry?.path();
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        if name.starts_with("openidea-factory-") && name.ends_with(".json") && path.file_name() != own.file_name() {
            return Ok(false);
        }
    }
    Ok(true)
}

/// The commits the record knows as work of the team.
pub(super) fn known(state: &State) -> BTreeSet<String> {
    let mut all = BTreeSet::new();
    for t in state.tasks.values() {
        all.extend(t.candidates.iter().map(|c| c.commit.clone()));
        all.extend(t.sheet.iter().flat_map(|s| &s.commits).map(|c| c.commit.clone()));
        all.extend(t.review.as_ref().and_then(|r| r.commit.clone()));
    }
    all
}

/// Whether every commit that only the factory's own branches hold is one of the team.
fn only_known(root: &Path, tip: &str, start: &str, made: &[&str], state: &State) -> IdeResult<bool> {
    let ours: Vec<String> = made.iter().map(|name| format!("--exclude={name}")).collect();
    let mut args = vec!["rev-list", tip, "--not"];
    // A start that is gone says nothing: then every commit has to be known.
    if git::commit_of(root, start)?.is_some() {
        args.push(start);
    }
    args.extend(ours.iter().map(String::as_str));
    args.extend(["--branches", "--remotes", "--tags"]);
    let known = known(state);
    Ok(git::text(root, &args)?.lines().all(|commit| known.contains(commit)))
}

enum Whose<'a> {
    Task {
        wrote: &'a Wrote,
        edits: &'a BTreeSet<String>,
    },
    /// The person tries or reads something in it, at one of these commits.
    Person(&'a BTreeSet<String>),
    /// A check made whatever is in it, at one of these commits.
    Check(&'a BTreeSet<String>),
}

/// Whether nothing of the person would go with the copy at `path`.
fn is_ours(root: &Path, path: &Path, folder: &str, whose: &Whose<'_>) -> IdeResult<bool> {
    if std::fs::symlink_metadata(path)?.is_symlink() {
        return Ok(false);
    }
    if let Whose::Check(heads) = whose {
        // A commit that is nowhere else would go with it, and nobody knows whose it is.
        let head = git::head(path)?;
        return Ok(
            heads.contains(&head) || saved::is_on_a_ref(path, &head, &["refs/heads", "refs/remotes", "refs/tags"])?
        );
    }
    let changed = git::changed(path, folder, git::says_nothing)?;
    let ours = match whose {
        Whose::Check(_) => true,
        Whose::Person(heads) => changed.is_empty() && heads.contains(&git::head(path)?),
        Whose::Task { wrote, edits } => {
            let by_agents = |f: &String| match wrote {
                Wrote::Everything => true,
                Wrote::Only(files) => files.contains(f),
                Wrote::Unknown => false,
            };
            changed.iter().all(|f| by_agents(f) && !edits.contains(f))
        }
    };
    Ok(ours && !has_own_ignored(root, path)?)
}

/// Whether it has a file that Git ignores, no build made and the main checkout has not the same of.
fn has_own_ignored(root: &Path, path: &Path) -> IdeResult<bool> {
    let top = git::top(root)?;
    let args = ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"];
    Ok(versions::listing(path, &args)?.into_iter().any(|rel| {
        let made = rel.split('/').any(|part| OUTPUT.contains(&part) || part == PYTHON)
            || rel.ends_with(".log")
            || git::says_nothing(&rel);
        !made && !is_same(&top.join(&rel), &path.join(&rel))
    }))
}

/// Whether all of `there` is in `here` too. A link counts as what it is, not as what it leads to.
fn is_same(here: &Path, there: &Path) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(there) else { return true };
    if meta.is_symlink() {
        return true;
    }
    if meta.is_dir() {
        return std::fs::read_dir(there).is_ok_and(|entries| {
            entries.into_iter().all(|e| e.is_ok_and(|e| is_same(&here.join(e.file_name()), &e.path())))
        });
    }
    meta.len() <= LARGEST && matches!((std::fs::read(here), std::fs::read(there)), (Ok(a), Ok(b)) if a == b)
}

/// How a copy looks: its commit, its branch and every file that is in no commit.
fn mark_of(path: &Path) -> IdeResult<String> {
    let mut mark = blake3::Hasher::new();
    mark.update(git::text(path, &["rev-parse", "HEAD", "--abbrev-ref", "HEAD"])?.as_bytes());
    mark.update(&git::bytes(path, &["status", "--porcelain", "-z", "--untracked-files=all"], None, None)?);
    for file in git::changed(path, "", |_| false)? {
        if let Ok(meta) = std::fs::symlink_metadata(path.join(&file)) {
            let at = meta.modified()?.duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
            mark.update(format!("\0{file}\0{}\0{}", meta.len(), at.as_nanos()).as_bytes());
        }
    }
    Ok(mark.finalize().to_hex().to_string())
}

/// Files of the agreement the history has as they are now, by their paths in it.
fn committed(root: &Path) -> IdeResult<BTreeSet<String>> {
    let at = root.join(AGREEMENT);
    if !at.is_dir() {
        return Ok(BTreeSet::new());
    }
    let mut files: BTreeSet<String> = versions::listing(root, &["ls-files", "-z", "--", AGREEMENT])?
        .into_iter()
        .filter_map(|f| Some(f.strip_prefix(AGREEMENT)?.strip_prefix('/')?.to_owned()))
        .collect();
    if files.is_empty() || git::commit_of(root, "HEAD")?.is_none() {
        return Ok(files);
    }
    let args = ["diff", "--name-only", "-z", "--no-renames", "--relative", "HEAD", "--", AGREEMENT];
    for changed in versions::listing(root, &args)? {
        if let Some(rel) = changed.strip_prefix(AGREEMENT).and_then(|r| r.strip_prefix('/')) {
            files.remove(rel);
        }
    }
    Ok(files)
}

/// Every file under `dir` with its content; `None` when there is a link or something else in it.
fn contents(dir: &Path) -> IdeResult<Option<BTreeMap<PathBuf, Vec<u8>>>> {
    let (mut found, mut open) = (BTreeMap::new(), vec![dir.to_path_buf()]);
    while let Some(at) = open.pop() {
        for entry in std::fs::read_dir(&at)? {
            let entry = entry?;
            let (path, kind) = (entry.path(), entry.file_type()?);
            if kind.is_dir() {
                open.push(path);
            } else if kind.is_file() && entry.metadata()?.len() <= LARGEST {
                let rel = path.strip_prefix(dir).unwrap_or(&path).to_path_buf();
                found.insert(rel, std::fs::read(&path)?);
            } else {
                return Ok(None);
            }
        }
    }
    Ok(Some(found))
}

fn mark_of_files(files: &BTreeMap<PathBuf, Vec<u8>>) -> String {
    let mut mark = blake3::Hasher::new();
    for (path, text) in files {
        mark.update(format!("{}\0{}\0", path.display(), text.len()).as_bytes());
        mark.update(text);
    }
    mark.finalize().to_hex().to_string()
}

/// The mark of the design book in the project, when it is exactly what the factory wrote from what
/// it read there: nobody drew, commented or committed anything.
fn own_design(root: &Path, data: &Path, book: &DesignBook) -> IdeResult<Option<String>> {
    let real = [".openidea", design::FOLDER];
    if real.iter().any(|p| !std::fs::symlink_metadata(root.join(p)).is_ok_and(|m| m.is_dir()))
        || book.pages.iter().any(|p| p.id != ide_factory::design::FIRST_PAGE)
        || !book.comments.is_empty()
        || !versions::listing(root, &["ls-files", "-z", "--", design::FOLDER])?.is_empty()
    {
        return Ok(None);
    }
    let again = tempfile::tempdir()?;
    design::write_book(again.path(), book, &Drawings::new(data))?;
    let Some(there) = contents(&root.join(design::FOLDER))? else { return Ok(None) };
    let is_ours = || Ok::<_, IdeError>(contents(&again.path().join(design::FOLDER))?.is_some_and(|ours| ours == there));
    // A factory of the version before wrote nothing beside the book itself.
    if !is_ours()? {
        let start = ide_design::Beginning {
            built_by: book.built_by,
            capture: book.capture.clone(),
            samples: Vec::new(),
            run: book.opening.run.clone(),
        };
        ide_design::screens::begin(again.path(), &start)?;
        if !is_ours()? {
            return Ok(None);
        }
    }
    Ok(Some(mark_of_files(&there)))
}

// ---------------------------------------------------------------------------------------------
// Taking it away

#[derive(Clone, Copy, Debug, PartialEq)]
enum Step {
    Copies,
    Branches,
    Refs,
    Files,
}

/// Copies before the branches they are on, and the record, which is not among these, at the end.
const STEPS: [Step; 4] = [Step::Copies, Step::Branches, Step::Refs, Step::Files];

/// Runs one step, also one that was cut off. What turns out to have changed is added to what stays.
fn take(places: &Places, journal: &mut Journal, step: Step) -> IdeResult<()> {
    let root = &places.root;
    match step {
        Step::Copies => {
            for (there, root, _) in journal.repositories(root) {
                // Its disk may not be there now. Nothing was looked at then, so all of it stays.
                if there.is_some() && !root.is_dir() {
                    let paths: Vec<_> = journal.copies_in(there).iter().map(|c| c.path.display().to_string()).collect();
                    journal.kept.extend(paths);
                    continue;
                }
                let repo = repository(&root)?;
                for at in 0..journal.copies_in(there).len() {
                    if !remove_copy(&repo, &places.data, journal, there, at)? {
                        let path = journal.copies_in(there)[at].path.display().to_string();
                        journal.kept.insert(path);
                    }
                }
            }
            if journal.folder {
                // Only an empty folder can be removed like this.
                let _ = std::fs::remove_dir(&journal.worktrees);
            }
        }
        Step::Branches => {
            for (there, root, end) in journal.repositories(root) {
                let branches = there.map_or(&journal.branches, |i| &journal.others[i].branches).clone();
                if there.is_some() && !root.is_dir() {
                    journal.kept.extend(branches.iter().map(|b| format!("{}{end}", b.name)));
                    continue;
                }
                let listed = repository(&root)?.worktrees()?;
                for branch in &branches {
                    let used = listed.iter().any(|w| w.branch.as_deref() == Some(branch.name.as_str()));
                    if !remove_branch(&root, branch, used)? {
                        journal.kept.insert(format!("{}{end}", branch.name));
                    }
                }
            }
        }
        Step::Refs => {
            for (there, root, _) in journal.repositories(root) {
                if there.is_some() && !root.is_dir() {
                    continue;
                }
                for r in there.map_or(&journal.refs, |i| &journal.others[i].refs) {
                    // Another value by now is not what was decided on.
                    if git::run(&root, &["rev-parse", "--verify", "--quiet", &r.name])?.stdout.trim() == r.object {
                        git::text(&root, &["update-ref", "-d", &r.name, &r.object])?;
                    }
                }
            }
        }
        Step::Files => {
            let stay = files::take_out(root, &places.data, &journal.written, &committed(root)?)?;
            journal.kept.extend(stay);
            if let Some(book) = &journal.design {
                if exists(&book.path) {
                    let now = contents(&book.path)?.map(|files| mark_of_files(&files));
                    if now.is_some() && now == book.mark {
                        std::fs::rename(&book.path, &book.aside)?;
                    } else {
                        journal.kept.insert(design::FOLDER.into());
                    }
                }
                remove_all(&book.aside)?;
            }
            if let Some(site) = &journal.site
                && !site.take_back(root)?
            {
                journal.kept.insert(workflow::FILE.into());
            }
            if journal.kept_out {
                landing::keep_own_files(root, OwnFiles::InHistory)?;
            }
            // The line about the repositories is there also when the others are in the history.
            landing::keep_knowledge(root, OwnFiles::KeptOut, OwnFiles::KeptOut)?;
        }
    }
    write_journal(&places.data, journal)
}

/// `false`: it has changed since, or what is in no commit could not be saved, and it stays.
fn remove_copy(repo: &Repo, data: &Path, journal: &mut Journal, there: Option<usize>, at: usize) -> IdeResult<bool> {
    let copy = journal.copies_in(there)[at].clone();
    let as_planned = |path: &Path| copy.mark.is_some() && mark_of(path).ok() == copy.mark;
    if exists(&copy.path) {
        if !as_planned(&copy.path) {
            return Ok(false);
        }
        if let Some(wanted) = &copy.saved {
            if let Err(e) = saved::save(wanted, Kind::Start) {
                tracing::warn!("undoing the start: saving what is in {}: {}", copy.path.display(), e.message);
                return Ok(false);
            }
            // What was saved is what is there.
            if !as_planned(&copy.path) {
                return Ok(false);
            }
        }
        std::fs::rename(&copy.path, &copy.aside).map_err(|e| {
            IdeError::unavailable(format!(
                "{} can't be removed: {e}. Close what uses it, then open the project again.",
                copy.path.display()
            ))
        })?;
    }
    if exists(&copy.aside) && !copy.checked {
        // Something was written between the last look and the move: it goes back.
        if !as_planned(&copy.aside) || copy.saved.as_ref().is_some_and(|s| !exists(&s.folder)) {
            std::fs::rename(&copy.aside, &copy.path)?;
            git::run(&copy.path, &["worktree", "repair"])?;
            return Ok(false);
        }
        // From here on it may be there in part only.
        journal.copies_in(there)[at].checked = true;
        write_journal(data, journal)?;
    }
    remove_all(&copy.aside)?;
    // Git's entry for a folder that is gone, and no other one. Git may have noticed the move.
    let is = |w: &Worktree| [&copy.path, &copy.aside].iter().any(|p| versions::same(&w.path.0, p));
    if let Some(entry) = repo.worktrees()?.iter().find(|w| is(w)) {
        if entry.locked {
            return Ok(false);
        }
        repo.remove_worktree(&entry.path.0, true)?;
    }
    Ok(true)
}

/// `false`: it was moved or checked out since and stays.
fn remove_branch(root: &Path, branch: &Named, used: bool) -> IdeResult<bool> {
    let name = git::branch_ref(&branch.name);
    match git::commit_of(root, &name)? {
        Some(tip) if tip != branch.object || used => return Ok(false),
        Some(_) => drop(git::text(root, &["update-ref", "-d", &name, &branch.object])?),
        None => {}
    }
    // Its settings, when it had any.
    git::run(root, &["config", "--local", "--remove-section", &format!("branch.{}", branch.name)])?;
    Ok(true)
}

/// Deletes a folder that was put aside, also one with read-only folders in it.
fn remove_all(path: &Path) -> IdeResult<()> {
    if !exists(path) || std::fs::remove_dir_all(path).is_ok() {
        return Ok(());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut folders = vec![path.to_path_buf()];
        while let Some(folder) = folders.pop() {
            let _ = std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o700));
            for entry in std::fs::read_dir(&folder).into_iter().flatten().flatten() {
                if entry.file_type().is_ok_and(|t| t.is_dir()) {
                    folders.push(entry.path());
                }
            }
        }
    }
    match std::fs::remove_dir_all(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// The rest of the factory's private folder. What the review found, what an earlier factory left,
/// the files that were saved and the journal stay.
fn clear_data(data: &Path) -> IdeResult<()> {
    let ok = |done: std::io::Result<()>| match done {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(IdeError::from(e)),
        _ => Ok(()),
    };
    let earlier = std::fs::read_dir(data.join("replaced")).into_iter().flatten().flatten();
    let shared = earlier.map(|e| e.path().join(DATABASE)).any(|p| p.exists());
    for folder in [BUILDS, CACHES, "skills", "moves", "flow-exchanges", steps::FOLDER] {
        remove_all(&data.join(folder))?;
    }
    if !shared {
        remove_all(&data.join(TRANSCRIPTS))?;
    }
    for entry in std::fs::read_dir(data)? {
        let name = entry?.file_name().to_string_lossy().into_owned();
        let landing = name.starts_with("landing-") && name.ends_with(".json");
        let ours =
            ["sources.json", "runs.jsonl", "flow-runs.jsonl", "suites.json", "cleanup.json", "site-waits", made::FILE];
        let ours = ours.contains(&name.as_str()) || [by_hand::FILE, looks::FILE].contains(&name.as_str());
        let ours = ours || by_hand::is_set_aside(&name);
        if landing || ours || [WANTED, super::STANDBY, super::KEEP].contains(&name.as_str()) {
            ok(std::fs::remove_file(data.join(name)))?;
        }
    }
    // Hosts look for this one.
    ok(std::fs::remove_file(data.join(LISTED)))
}

/// What an undo left.
#[derive(Debug, Default)]
struct Left {
    /// What stays, as in [`Journal::kept`].
    kept: BTreeSet<String>,
    /// Uncommitted files of copies that are gone, and the folders that have them now.
    saved: Vec<Saved>,
}

impl Left {
    fn of(journal: Journal) -> Self {
        let saved = journal.all_copies().filter_map(|c| c.saved.clone()).filter(|s| exists(&s.folder)).collect();
        Self { kept: journal.kept, saved }
    }

    /// What the person has to hear, beyond what they were told before; `None` when that is nothing.
    fn said(&self, known: &BTreeSet<String>) -> Option<String> {
        let mut all: Vec<String> = self.saved.iter().map(|s| format!("{}.", s.said())).collect();
        let new: Vec<&str> = self.kept.difference(known).map(String::as_str).collect();
        if !new.is_empty() {
            all.push(format!("These stay, because they may be yours: {}", new.join(", ")));
        }
        (!all.is_empty()).then(|| all.join(" "))
    }
}

/// Finishes an undo whose journal is written. Returns what stays and what was saved.
async fn finish(host: &Arc<Host>, paths: &FactoryPaths) -> IdeResult<Left> {
    let data = paths.data.clone();
    let (lock, journal) = blocking(move || Ok((WriterLock::take(&data)?, read_journal(&data)?))).await?;
    let lock = lock.ok_or_else(|| IdeError::unavailable("Another OpenIDEA has the record of this factory open"))?;
    let Some(mut journal) = journal else { return Ok(Left::default()) };
    close_sessions(host, &paths.root)?;
    let places = Places {
        root: paths.root.clone(),
        data: paths.data.clone(),
        worktrees: journal.worktrees.clone(),
        tag: String::new(),
    };
    let left = blocking(move || {
        STEPS.iter().try_for_each(|step| take(&places, &mut journal, *step))?;
        Ok(Left::of(journal))
    })
    .await?;
    Factory::erase(paths, &lock).await?;
    let own = paths.clone();
    blocking(move || {
        clear_data(&own.data)?;
        Owner::give_up(&own);
        Ok(())
    })
    .await?;
    FactoryService::sync_boot(host).await?;
    host.factory.discovery().taken_back(paths)?;
    // Until here the next start would do it again.
    std::fs::remove_file(paths.data.join(JOURNAL))?;
    drop(lock);
    Ok(left)
}

/// The team's conversations end and are no member's any more; they stay among the archived ones.
fn close_sessions(host: &Arc<Host>, root: &Path) -> IdeResult<()> {
    let key = project_key(root);
    let agents = host.automations.factory_agents(host, root)?;
    for task in agents.factory_members() {
        let Some(seat) = task.factory.as_deref().filter(|f| f.project == key) else { continue };
        let _ = agents.cancel(&task.id, None);
        agents.reseat(&task.id, ide_agent::AgentTaskFactory { project: format!("{key}-undone"), ..seat.clone() })?;
        agents.archive(&task.id)?;
    }
    Ok(())
}

/// Finishes an undo that was cut off before anything else happens with the factory; whether there
/// was one. The caller holds [`FactoryService::opening`].
pub(super) async fn finish_cut_off(host: &Arc<Host>, paths: &FactoryPaths) -> IdeResult<bool> {
    if !paths.data.join(JOURNAL).exists() {
        return Ok(false);
    }
    if !host.factory.started.load(Ordering::Acquire) {
        return Err(IdeError::unavailable(
            "Undoing the start of this factory was cut off. Open the project in OpenIDEA to finish it.",
        ));
    }
    let left = erase(finish(host, paths)).await.map_err(|e| {
        IdeError::unavailable(format!("Undoing the start of this factory is not finished: {}", e.message))
    })?;
    tell(host, &paths.root, &left, &BTreeSet::new());
    super::reading::copies::clean(host, &paths.root, &[]).await;
    Ok(true)
}

/// Every window of the project reads again, and hears where files were saved and what stays beyond
/// what it was told.
fn tell(host: &Host, root: &Path, left: &Left, known: &BTreeSet<String>) {
    let said = left.said(known);
    for project in host.projects().iter().filter(|p| !p.light && host.factory.home(p) == root) {
        project.sink.emit(IdeEvent::FactoryChanged { revision: 0, tasks: Vec::new(), network: false });
        if let Some(body) = &said {
            project.sink.emit(IdeEvent::Notify {
                level: NotifyLevel::Info,
                title: "The start is undone".into(),
                body: Some(body.clone()),
            });
        }
    }
    host.factory.left(host, root);
}

// ---------------------------------------------------------------------------------------------
// What the window asks for

fn look_at(host: &Host, running: &Running, state: &State) -> Look {
    let root = &running.places.root;
    let open = host.projects().iter().map(|p| p.root.clone()).filter(|r| !versions::same(r, root)).collect();
    Look { wrote: running.wrote(state), open }
}

/// What undoing the start would remove and what stays. Changes nothing.
pub(crate) async fn preview(host: &Arc<Host>, window: &str) -> IdeResult<StartUndo> {
    let refused = |why: String| StartUndo {
        possible: false,
        why_not: Some(why),
        removes: Vec::new(),
        stays: Vec::new(),
        kept_files: Vec::new(),
    };
    if host.factory.of(host, window).await?.is_none() {
        return Ok(refused("This project has no factory.".into()));
    }
    let paths = host.factory.paths(host, window)?;
    let running = host.factory.running(&paths.root).ok_or_else(|| IdeError::unavailable("The factory is closing"))?;
    let (state, open) = (running.factory.read(State::clone).await?, running.factory.unfinished().await?);
    if let Some(why) = why_not(&state, &open) {
        return Ok(refused(why));
    }
    let (written, look) = (running.factory.written().await?, look_at(host, &running, &state));
    let places = running.places.clone();
    drop(running);
    blocking(move || {
        let journal = plan(&places, &state, &made::read(&places.data)?, written, &look)?;
        Ok(shown(&state, &journal, exists(&places.root.join(AGREEMENT))))
    })
    .await
}

fn shown(state: &State, journal: &Journal, folder: bool) -> StartUndo {
    let line = |kind, text: String, meta| StartUndoLine { kind, text, meta };
    let mut removes = Vec::new();
    if folder {
        removes.push(line(StartUndoKind::Folder, format!("The folder {AGREEMENT}"), None));
    }
    let copies = journal.all_copies().count();
    if copies > 0 {
        let text = match copies {
            1 => "The team's copy of the project".to_owned(),
            n => format!("The team's {n} copies of the project"),
        };
        let wrote: Vec<String> = state
            .tasks
            .values()
            .filter(|t| t.workspace.path.is_some())
            .map(|t| t.card.ticket.clone().unwrap_or_else(|| format!("#{}", t.card.id)))
            .collect();
        let meta = (!wrote.is_empty()).then(|| format!("With what it wrote there for {}", wrote.join(", ")));
        removes.push(line(StartUndoKind::Copies, text, meta));
    }
    removes.push(line(StartUndoKind::Messages, "The team's messages since the start".into(), None));
    removes.push(line(StartUndoKind::Record, "The board and its record".into(), None));
    if let Some(site) = &journal.site {
        let text = match site.before {
            Some(_) => format!("The Jira site the start added to {}", workflow::FILE),
            None => format!("The file {}", workflow::FILE),
        };
        removes.push(line(StartUndoKind::Folder, text, None));
    }
    let mut stays = vec![
        line(StartUndoKind::Folder, "Your files, branches and tickets".into(), None),
        line(StartUndoKind::Record, "What was found".into(), None),
    ];
    let mut kept_files = journal.kept.clone();
    for repository in state.repositories.iter().filter(|r| r.cloned) {
        // One that is there was kept when it was planned.
        if let Some(at) = repository.root.as_ref().and_then(|r| kept_files.take(&r.0.display().to_string())) {
            stays.push(line(StartUndoKind::Folder, format!("The clone of {}", repository.name), Some(at)));
        }
    }
    let saved = journal.all_copies().filter_map(|c| c.saved.as_ref());
    stays.extend(saved.map(|s| line(StartUndoKind::Copies, s.said(), Some(s.folder.display().to_string()))));
    StartUndo { possible: true, why_not: None, removes, stays, kept_files: kept_files.into_iter().collect() }
}

/// Undoes the start of the project's factory.
pub(crate) async fn undo(host: &Arc<Host>, window: &str) -> IdeResult<()> {
    let service = &host.factory;
    if !service.started.load(Ordering::Acquire) {
        return Err(IdeError::unavailable("Open the project in OpenIDEA to undo the start of its factory"));
    }
    let paths = service.paths(host, window)?;
    // Opening finishes one that was cut off.
    let cut_off = paths.data.join(JOURNAL).exists();
    if service.of(host, window).await?.is_none() {
        return if cut_off { Ok(()) } else { Err(IdeError::unavailable("This project has no factory")) };
    }
    let done = {
        let _one = service.opening.lock().await;
        erase(undo_open(host, &paths)).await
    };
    if done.is_err()
        && !paths.data.join(JOURNAL).exists()
        && let Err(e) = service.of(host, window).await
    {
        tracing::warn!("factory: going on after an undo that was refused: {}", e.message);
    }
    done
}

async fn refused(running: &Running) -> IdeResult<Option<String>> {
    let state = running.factory.read(State::clone).await?;
    Ok(why_not(&state, &running.factory.unfinished().await?))
}

async fn undo_open(host: &Arc<Host>, paths: &FactoryPaths) -> IdeResult<()> {
    let running =
        host.factory.running(&paths.root).ok_or_else(|| IdeError::unavailable("This project has no factory"))?;
    if !running.factory.is_writer().await {
        return Err(IdeError::unavailable(
            "Another OpenIDEA works on this factory now. Try again in a moment. Nothing was changed.",
        ));
    }
    if let Some(why) = refused(&running).await? {
        return Err(IdeError::invalid(why));
    }
    let places = running.places.clone();
    // Who is at work is only known until it has stopped.
    let look = look_at(host, &running, &running.factory.read(State::clone).await?);
    running.shut().await;
    host.factory.forget(&paths.root);
    // Something may have gone out until then.
    if let Some(why) = refused(&running).await? {
        return Err(IdeError::invalid(why));
    }
    let (state, written) = (running.factory.read(State::clone).await?, running.factory.written().await?);
    let gone = Arc::downgrade(&running);
    drop(running);
    let until = Instant::now() + TO_LET_GO;
    while gone.strong_count() > 0 && Instant::now() < until {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let known = blocking(move || {
        // Whoever still works on it has the lock.
        let Some(_lock) = WriterLock::take(&places.data)? else {
            return Err(IdeError::unavailable(
                "The team is still stopping. Try again in a moment. Nothing was removed.",
            ));
        };
        let journal = plan(&places, &state, &made::read(&places.data)?, written, &look)?;
        write_journal(&places.data, &journal)?;
        Ok(journal.kept)
    })
    .await?;
    let left = finish(host, paths).await.map_err(|e| {
        IdeError::unavailable(format!(
            "Undoing the start is not finished: {} It goes on when you open the project again.",
            sentence(&e.message)
        ))
    })?;
    tell(host, &paths.root, &left, &known);
    super::reading::copies::clean(host, &paths.root, &[]).await;
    Ok(())
}

fn sentence(text: &str) -> String {
    let text = text.trim();
    if text.ends_with(['.', '!', '?']) { text.to_owned() } else { format!("{text}.") }
}

#[cfg(test)]
mod tests;
