//! Versions in Git: keeping one, looking at what going back would undo, going back, putting a
//! finished task's workspace back, and finding what the person edited by hand.
//!
//! A version is an annotated tag object under `refs/openidea/` ([`names::refs`]), which `git push` and
//! `git gc` leave alone. Nothing here rewrites history, forces a checkout or deletes a branch:
//! going back is a new commit on top of everything, and Git refuses it where it would touch what
//! the person has not committed.
//!
//! These functions run Git and block: call them through `Host::blocking`. The host only runs a
//! factory in a trusted project.

use super::git::{self, branch_ref};
use super::names::{self, version_ref};
use super::resources::Places;
use crate::ops::factory::{FactoryRestorePreview, FactoryWorkDiff};
use ide_core::{IdeError, IdeResult, IpcPath};
use ide_factory::change::Change;
use ide_factory::repositories::elsewhere;
use ide_factory::state::TaskRecord;
use ide_factory::{
    Delivery, DeliveryState, ManualEdit, MemberState, Message, MessageKind, Role, State, TaskState, Version, Workspace,
    WorkspaceState,
};
use ide_vcs::Repo;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

/// The factory's own files stay as they are when the product goes back.
const AGREEMENT: &str = ".openidea/factory";
const RESTORE_TRAILER: &str = "Factory-Restore";
/// A larger diff is not something to read in a panel.
const MOST_DIFF: usize = 8 << 20;
/// Edits are grouped once the person has stopped for this long.
pub const QUIET: Duration = Duration::from_secs(120);

// ---------------------------------------------------------------------------------------------
// Git

/// `git` with input or an index of its own; everything else goes through [`git`].
fn command(dir: &Path) -> IdeResult<Command> {
    let mut cmd = Command::new(ide_vcs::detected_git_executable().unwrap_or_else(|| PathBuf::from("git")));
    cmd.current_dir(dir)
        .args(["--literal-pathspecs", "-c", "core.hooksPath=/dev/null", "-c", "core.quotePath=false"])
        .args(git::identity(dir)?)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C");
    ide_core::process::prepare(&mut cmd);
    Ok(cmd)
}

fn output(mut cmd: Command, stdin: Option<&str>) -> IdeResult<String> {
    cmd.stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| IdeError::unavailable(format!("Git can't be started: {e}")))?;
    if let (Some(text), Some(mut pipe)) = (stdin, child.stdin.take()) {
        pipe.write_all(text.as_bytes())?;
    }
    let out = child.wait_with_output()?;
    if out.status.success() {
        return Ok(String::from_utf8_lossy(&out.stdout).trim().to_owned());
    }
    let said = String::from_utf8_lossy(&out.stderr).trim().to_owned();
    Err(IdeError::unavailable(if said.is_empty() { format!("git ended with {}", out.status) } else { said }))
}

/// Paths of a `-z` listing.
pub(super) fn listing(dir: &Path, args: &[&str]) -> IdeResult<Vec<String>> {
    Ok(git::text(dir, args)?.split('\0').filter(|p| !p.is_empty()).map(str::to_owned).collect())
}

/// The commit `rev` names, or `None`, also when Git can't say.
pub(super) fn commit_of(root: &Path, rev: &str) -> Option<String> {
    git::commit_of(root, rev).ok().flatten()
}

fn needed(root: &Path, rev: &str, what: &str) -> IdeResult<String> {
    git::commit_of(root, rev)?.ok_or_else(|| IdeError::not_found(format!("{what} is no longer in the repository")))
}

/// `path` without the project's `folder` at its end: the checkout a workspace is in.
pub(super) fn checkout_root(path: &Path, folder: &str) -> PathBuf {
    if folder.is_empty() || !path.ends_with(folder) {
        return path.to_path_buf();
    }
    path.ancestors().nth(Path::new(folder).components().count()).unwrap_or(path).to_path_buf()
}

/// `path` of the project as a path of its repository.
fn in_repository(folder: &str, path: &str) -> String {
    if folder.is_empty() { path.to_owned() } else { format!("{folder}/{path}") }
}

// ---------------------------------------------------------------------------------------------
// Keeping a version

/// What a version is kept with, inside Git, so that it can be read without the factory's record.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub version: u32,
    pub task: Option<u32>,
    pub title: String,
    pub at_ms: f64,
    pub restores: Option<u32>,
    /// Digests of the proof that let it through.
    pub proof: Vec<String>,
}

/// Keeps `commit` as a version. A repeat changes nothing; a number is never given twice.
pub fn make(places: &Places, commit: &str, manifest: &Manifest) -> IdeResult<String> {
    let root = &places.root;
    let commit = needed(root, commit, "The landed commit")?;
    let name = version_ref(places, manifest.version);
    let same = |kept: String| {
        if kept == commit {
            Ok(commit.clone())
        } else {
            Err(IdeError::invalid(format!("Version {} already is another commit ({})", manifest.version, short(&kept))))
        }
    };
    if let Some(kept) = commit_of(root, &name) {
        return same(kept);
    }
    let json = serde_json::to_string_pretty(manifest).map_err(|e| IdeError::internal(e.to_string()))?;
    let tag = format!(
        "object {commit}\ntype commit\ntag factory-v{}\ntagger OpenIDEA Factory <factory@openidea.invalid> {} +0000\n\n{json}\n",
        manifest.version,
        (manifest.at_ms / 1000.0).max(0.0) as u64,
    );
    let mut cmd = command(root)?;
    cmd.arg("mktag");
    let object = output(cmd, Some(&tag))?;
    // The empty old value: only where there is none yet, also when two of us try.
    if let Err(e) = git::text(root, &["update-ref", "--create-reflog", &name, &object, ""]) {
        return commit_of(root, &name).map_or(Err(e), same);
    }
    Ok(commit)
}

pub fn read(places: &Places, number: u32) -> IdeResult<Manifest> {
    let text = git::text(&places.root, &["cat-file", "tag", &version_ref(places, number)])
        .map_err(|_| IdeError::not_found(format!("Version {number} is not kept in this repository")))?;
    let json = text.split_once("\n\n").map_or("", |(_, message)| message);
    serde_json::from_str(json).map_err(|e| IdeError::internal(format!("Version {number} can't be read: {e}")))
}

/// Puts what an earlier factory left in the repository under another name: its versions, its
/// branches with their checkouts, and the copies it checked in. Nothing is lost. `root` is the
/// factory's own project; what the factory of another one made there stays as it is.
pub fn set_aside(root: &Path, stamp: u64) -> IdeResult<()> {
    let home = Places { root: root.into(), data: PathBuf::new(), worktrees: PathBuf::new(), tag: String::new() };
    let refs = names::refs(&home);
    let list = |under: &str| git::text(root, &["for-each-ref", "--format=%(refname)", under]);
    let move_aside = |dir: &Path, folder: &str| {
        let (at, to) = (dir.join(folder), dir.join(format!("before-{stamp}-{folder}")));
        git::text(root, &["worktree", "move", &at.to_string_lossy(), &to.to_string_lossy()]).map(drop)
    };
    for branch in list("refs/heads/factory/")?.lines() {
        let Some(name) = branch.strip_prefix("refs/heads/") else { continue };
        if names::is_anothers(&home, &name.replacen('/', "-", 1)) {
            continue;
        }
        if let Some(at) = git::checkout_of(root, name)?
            && let (Some(dir), Some(folder)) = (at.parent(), at.file_name())
            && folder.to_string_lossy().starts_with("factory-")
        {
            move_aside(dir, &folder.to_string_lossy())?;
        }
        let rest = name.trim_start_matches("factory/");
        git::text(root, &["branch", "-m", name, &format!("factory-before-{stamp}/{rest}")])?;
    }
    // Where the branch went with the merge ([`super::workspace::let_go`]) the folder is on none. The main
    // checkout comes first and is nobody's to move.
    for entry in git::text(root, &["worktree", "list", "--porcelain"])?.split("\n\n").skip(1) {
        let mut lines = entry.lines();
        let Some(at) = lines.next().and_then(|l| l.strip_prefix("worktree ")).map(PathBuf::from) else { continue };
        if lines.any(|l| l == "detached")
            && at.is_dir()
            && let (Some(dir), Some(folder)) = (at.parent(), at.file_name().and_then(|f| f.to_str()))
            && dir.to_string_lossy().ends_with(".worktrees")
            && folder.starts_with("factory-")
            && names::is_ours(&home, folder)
        {
            move_aside(dir, folder)?;
        }
    }
    for name in list(&format!("{refs}/"))?.lines() {
        let rest = name.strip_prefix(refs.as_str()).unwrap_or(name);
        let object = git::text(root, &["rev-parse", name])?;
        git::text(root, &["update-ref", &format!("{refs}-before/{stamp}{rest}"), &object])?;
        git::text(root, &["update-ref", "-d", name, &object])?;
    }
    Ok(())
}

/// Keeps a candidate's commit reachable, whatever happens to its branch.
pub fn keep_candidate(places: &Places, task: u32, letter: &str, commit: &str) -> IdeResult<()> {
    let root = &places.root;
    let commit = needed(root, commit, "The candidate")?;
    if letter.is_empty() || !letter.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err(IdeError::invalid("a candidate is named by letters"));
    }
    git::text(root, &["update-ref", &names::candidate_ref(places, task, letter), &commit]).map(drop)
}

fn commit_of_version(places: &Places, version: &Version) -> IdeResult<String> {
    commit_of(&places.root, &version_ref(places, version.number))
        .or_else(|| commit_of(&places.root, &version.commit))
        .ok_or_else(|| IdeError::not_found(format!("Version {} is no longer in the repository", version.number)))
}

fn version(state: &State, number: u32) -> IdeResult<&Version> {
    state
        .versions
        .iter()
        .find(|v| v.number == number)
        .ok_or_else(|| IdeError::not_found(format!("There is no version {number}")))
}

/// The versions of the repository of `target` that came after it.
fn later<'a>(state: &'a State, target: &Version) -> Vec<&'a Version> {
    let of = |v: &Version| elsewhere(v.repository.as_deref()).map(str::to_owned);
    let there = of(target);
    state.versions.iter().filter(|v| v.number > target.number && of(v) == there).collect()
}

fn branch_of(state: &State, target: &Version) -> String {
    state.terms(target.repository.as_deref()).branch
}

// ---------------------------------------------------------------------------------------------
// Going back

/// What going back to `number` would leave out. `places` are those of its repository. Changes nothing.
pub fn preview(places: &Places, state: &State, number: u32) -> IdeResult<FactoryRestorePreview> {
    let root = &places.root;
    let target = version(state, number)?;
    let commit = commit_of_version(places, target)?;
    let head = needed(root, &branch_ref(&branch_of(state, target)), "The branch")?;
    let files = changed_files(root, &head, &commit)?;
    let later = later(state, target);

    let mut cannot_undo = Vec::new();
    for d in &state.decisions {
        let after = d.answered_ms.is_some_and(|at| at >= target.at_ms);
        if after && d.kind == ide_factory::DecisionKind::Publish && d.answer.is_some() {
            cannot_undo.push(format!("“{}” was answered. What was published stays published", d.question));
        }
    }
    let data: Vec<&String> = files.iter().filter(|f| changes_data(f)).collect();
    if !data.is_empty() {
        let names: Vec<&str> = data.iter().take(3).map(|f| f.as_str()).collect();
        let more = data.len().saturating_sub(3);
        let rest = if more > 0 { format!(" and {more} more") } else { String::new() };
        cannot_undo.push(format!("Data already changed by {}{rest} stays as it is", names.join(", ")));
    }
    for v in &later {
        let card = v.task.and_then(|t| state.tasks.get(&t)).map(|t| &t.card);
        if let Some((card, external)) = card.and_then(|c| c.external.as_ref().map(|e| (c, e))) {
            cannot_undo.push(format!("{} of #{} keeps its state in {}", external.label, card.id, external.provider));
        }
    }
    Ok(FactoryRestorePreview {
        version: number,
        leaves_out: later.iter().map(|v| v.number).collect(),
        files,
        cannot_undo,
    })
}

fn changes_data(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    lower.split('/').any(|part| part == "migrations" || part == "migrate") || lower.ends_with(".sql")
}

/// Files of the project that differ between two commits, as paths in the project; the factory's
/// own files are not among them.
fn changed_files(root: &Path, from: &str, to: &str) -> IdeResult<Vec<String>> {
    let mut files = listing(root, &["diff-tree", "-r", "-z", "--name-only", "--no-renames", "--relative", from, to])?;
    files.retain(|f| !is_agreement(f));
    Ok(files)
}

pub(super) fn is_agreement(path: &str) -> bool {
    let under = |folder| path.strip_prefix(folder).is_some_and(|rest: &str| rest.is_empty() || rest.starts_with('/'));
    under(AGREEMENT) || under(super::design::FOLDER)
}

/// Puts the product back to version `number` as a new commit on top of the branch and returns it.
/// `request` names this restore: asked again after a crash it finds or finishes the first one.
/// `places` are those of the version's repository.
///
/// Everything after the version stays in the history. Files the person has changed and not
/// committed are never touched: when one of them would have to change, nothing is.
pub fn restore(places: &Places, state: &State, number: u32, request: &str) -> IdeResult<String> {
    let root = &places.root;
    let target = version(state, number)?;
    let commit = commit_of_version(places, target)?;
    let branch = &branch_of(state, target);
    let head = needed(root, &branch_ref(branch), "The branch")?;
    let trailer = format!("{RESTORE_TRAILER}: {request}");
    let named = format!("--format=%H %(trailers:key={RESTORE_TRAILER},valueonly,separator=%x2C)");
    let earlier = git::text(root, &["log", "-n", "500", &named, &head, "--"])?;
    let done = earlier.lines().filter_map(|l| l.split_once(' ')).find(|(_, of)| of.trim() == request);
    if let Some((done, _)) = done {
        return Ok(done.to_owned());
    }

    let files = changed_files(root, &head, &commit)?;
    if files.is_empty() {
        return Err(IdeError::invalid(format!("The product already is as it was in version {number}")));
    }
    let folder = git::project_folder(root)?;
    let tree = restored_tree(root, &folder, &head, &commit)?;
    let left_out: Vec<String> = later(state, target).iter().map(|v| v.number.to_string()).collect();
    let mut message = format!("Go back to version {number}: {}\n\n", target.title);
    if !left_out.is_empty() {
        message.push_str(&format!(
            "Leaves out what versions {} added. They stay in the history.\n\n",
            left_out.join(", ")
        ));
    }
    message.push_str(&trailer);
    message.push('\n');
    let mut cmd = command(root)?;
    cmd.args(["commit-tree", &tree, "-p", &head]);
    let restored = output(cmd, Some(&message))?;
    let files: Vec<String> = files.iter().map(|f| in_repository(&folder, f)).collect();
    advance(root, branch, &head, &restored, &files)?;
    Ok(restored)
}

/// The tree of `head` with the project as it is in `commit`, except the factory's own files.
/// Whatever else the repository holds stays.
fn restored_tree(root: &Path, folder: &str, head: &str, commit: &str) -> IdeResult<String> {
    let top = checkout_root(&ide_core::canonicalize(root)?, folder);
    let dir = tempfile::tempdir()?;
    let index = dir.path().join("index");
    let with_index = |args: &[&str]| -> IdeResult<String> {
        let mut cmd = command(&top)?;
        cmd.args(args).env("GIT_INDEX_FILE", &index);
        output(cmd, None)
    };
    let replace = |path: &str, from: &str| -> IdeResult<()> {
        with_index(&["rm", "-r", "-q", "-f", "--cached", "--ignore-unmatch", "--", path])?;
        let tree = format!("{from}:{path}");
        if git::run(&top, &["rev-parse", "--verify", "--quiet", &tree])?.ok {
            with_index(&["read-tree", &format!("--prefix={path}/"), &tree])?;
        }
        Ok(())
    };
    if folder.is_empty() {
        with_index(&["read-tree", commit])?;
    } else {
        with_index(&["read-tree", head])?;
        replace(folder, commit)?;
    }
    // The record leads these, and it does not go back.
    replace(&in_repository(folder, AGREEMENT), head)?;
    replace(&in_repository(folder, super::design::FOLDER), head)?;
    with_index(&["write-tree"])
}

/// Moves `branch` from `from` forward to `to`, together with the checkout that has it. Git
/// refuses where that would touch changed files.
fn advance(root: &Path, branch: &str, from: &str, to: &str, files: &[String]) -> IdeResult<()> {
    let Some(checkout) = git::checkout_of(root, branch)? else {
        return git::text(root, &["update-ref", "-m", "factory: go back", &branch_ref(branch), to, from]).map(drop);
    };
    let repo = open(&checkout)?;
    if let Some(operation) = repo.operation()? {
        return Err(IdeError::unavailable(format!(
            "{branch} is in the middle of a {operation}. Finish it, then go back."
        )));
    }
    let touched: BTreeSet<&str> = files.iter().map(String::as_str).collect();
    let mut in_the_way = Vec::new();
    let mut half_done = Vec::new();
    for s in repo.status()? {
        if !touched.contains(s.rel_path.as_str()) {
            continue;
        }
        // Left by a restore that was cut off: the file already is what it is about to become.
        if !s.dir && s.staged.is_none() && as_in(&checkout, &s.rel_path, to) {
            half_done.push(s.rel_path);
        } else {
            in_the_way.push(s.rel_path);
        }
    }
    // Git would replace a file it ignores without a word (`.env`, tracked in an older version).
    for added in
        listing(&checkout, &["diff-tree", "-r", "-z", "--name-only", "--no-renames", "--diff-filter=A", from, to])?
    {
        let there = std::fs::symlink_metadata(checkout.join(&added)).is_ok();
        if !there || half_done.contains(&added) || in_the_way.contains(&added) {
            continue;
        }
        if as_in(&checkout, &added, to) { half_done.push(added) } else { in_the_way.push(added) }
    }
    if !in_the_way.is_empty() {
        let more = in_the_way.len().saturating_sub(3);
        let rest = if more > 0 { format!(" and {more} more") } else { String::new() };
        in_the_way.truncate(3);
        return Err(IdeError::unavailable(format!(
            "You have changes in {}{rest} that are in no commit, and going back would replace them. Commit them or put them aside, then go back again. Nothing was changed.",
            in_the_way.join(", ")
        )));
    }
    if !half_done.is_empty() {
        let mut args = vec!["--literal-pathspecs", "add", "-A", "-f", "--"];
        args.extend(half_done.iter().map(String::as_str));
        git::text(&checkout, &args)?;
    }
    git::text(&checkout, &["-c", "merge.autostash=false", "merge", "--ff-only", "--no-overwrite-ignore", "--quiet", to])
        .map(drop)
}

/// Whether the file on disk is what `commit` holds (or is missing in both).
fn as_in(checkout: &Path, rel: &str, commit: &str) -> bool {
    let wanted = git::text(checkout, &["rev-parse", "--verify", "--quiet", &format!("{commit}:{rel}")]).ok();
    let file = checkout.join(rel);
    match std::fs::symlink_metadata(&file) {
        Ok(meta) if meta.is_file() => {
            let have = git::text(checkout, &["hash-object", "--", rel]).ok();
            have.is_some() && have == wanted
        }
        Ok(_) => false,
        Err(e) => e.kind() == std::io::ErrorKind::NotFound && wanted.is_none(),
    }
}

fn open(path: &Path) -> IdeResult<Repo> {
    let repo = Repo::discover(path)?
        .ok_or_else(|| IdeError::unavailable(format!("{} is not in a Git repository", path.display())))?;
    repo.set_execution_allowed(true);
    Ok(repo)
}

// ---------------------------------------------------------------------------------------------
// A finished task's workspace

/// Puts the workspace of `task` back: its worktree on its branch, at the version it became.
pub fn recreate(places: &Places, task: &TaskRecord) -> IdeResult<Workspace> {
    let (root, worktrees) = (&places.root, &places.worktrees);
    let main = open(root)?;
    let folder = git::project_folder(root)?;
    let id = task.card.id;
    let landed = task.landing.as_ref().map(|l| (l.version, l.commit.clone()));
    let candidate = task.candidates.last().map(|c| c.commit.clone());
    let commit = landed
        .as_ref()
        .and_then(|(_, c)| commit_of(root, c))
        .or_else(|| landed.as_ref().and_then(|(v, _)| commit_of(root, &version_ref(places, *v))))
        .or_else(|| candidate.and_then(|c| commit_of(root, &c)))
        .ok_or_else(|| IdeError::not_found(format!("No commit of #{id} is left in the repository")))?;

    // Not there may also mean that its disk is not connected.
    let in_reach = worktrees.is_dir();
    std::fs::create_dir_all(worktrees)?;
    let branch = task.workspace.branch.clone().unwrap_or_else(|| names::task_branch(places, id));
    let known = main.worktrees()?;
    let old = task.workspace.path.as_ref().map(|p| checkout_root(&p.0, &folder));
    // Locked: Git was cut off while making it, or somebody keeps it as it is.
    if let Some(there) =
        old.as_ref().and_then(|p| known.iter().find(|w| same(&w.path.0, p) && w.path.0.is_dir() && !w.locked))
    {
        let mut workspace = ready(&main, &there.path.0, &folder, there.branch.clone(), None);
        // What is checked out there does not change what the task works on.
        if let (Some(own), Some(on)) = (&task.workspace.branch, &there.branch)
            && own != on
        {
            (workspace.branch, workspace.on) = (Some(own.clone()), Some(on.clone()));
        }
        return Ok(workspace);
    }
    let mut wanted =
        old.filter(|p| p.starts_with(worktrees)).unwrap_or_else(|| worktrees.join(names::task_folder(places, id)));
    // Git still lists the folder that is gone: end that entry, and only that one.
    if is_gone(&wanted)
        && let Some(listed) = known.iter().find(|w| same(&w.path.0, &wanted))
    {
        if listed.locked || !in_reach {
            wanted = worktrees.join(format!("{}-again", names::task_folder(places, id)));
        } else {
            main.remove_worktree(&wanted, true)?;
        }
    }
    let path = free(&wanted);

    let held = known.iter().any(|w| w.branch.as_deref() == Some(branch.as_str()) && w.path.0.is_dir());
    let mut note = None;
    let made_branch = if held {
        // Somebody has the branch open: the same commit, on no branch.
        main.add_worktree(&path, &commit, None)?;
        note = Some(format!("{branch} is open in another folder, so this copy is on no branch."));
        None
    } else if commit_of(root, &branch_ref(&branch)).is_some() {
        main.add_worktree(&path, &branch, None)?;
        // Its last commit went into the version, so the branch can move there without losing any.
        if !git::run(&path, &["merge", "--ff-only", "--quiet", &commit])?.ok
            && let Some((version, commit)) = &landed
        {
            note = Some(format!("The branch is as it was left. Version {version} is commit {}.", short(commit)));
        }
        Some(branch)
    } else {
        main.add_worktree(&path, &commit, Some(&branch))?;
        Some(branch)
    };
    Ok(ready(&main, &path, &folder, made_branch, note))
}

fn ready(main: &Repo, checkout: &Path, folder: &str, branch: Option<String>, note: Option<String>) -> Workspace {
    if let Err(e) = main.copy_worktree_config(checkout, ide_vcs::copy_worktree_dependencies_enabled()) {
        tracing::warn!("preparing {}: {}", checkout.display(), e.message);
    }
    let path = git::in_checkout(checkout, folder);
    let mut notes: Vec<String> = note.into_iter().collect();
    if path.join("package.json").is_file() && !path.join("node_modules").exists() {
        notes.push(
            "Dependencies are not installed. The code can be read and edited; running it needs the install.".into(),
        );
    }
    Workspace {
        state: WorkspaceState::Ready,
        path: Some(IpcPath(path)),
        branch,
        note: (!notes.is_empty()).then(|| notes.join(" ")),
        running: None,
        on: None,
    }
}

fn is_gone(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
}

fn free(wanted: &Path) -> PathBuf {
    let name = wanted.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    (1..)
        .map(|i| if i == 1 { wanted.to_path_buf() } else { wanted.with_file_name(format!("{name}-{i}")) })
        .find(|p| std::fs::symlink_metadata(p).is_err())
        .unwrap_or_else(|| wanted.to_path_buf())
}

pub(super) fn same(a: &Path, b: &Path) -> bool {
    let canon = |p: &Path| ide_core::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    a == b || canon(a) == canon(b)
}

// ---------------------------------------------------------------------------------------------
// What a candidate changes

/// The unified diff of candidate `letter` of `task`: against another candidate, or against what
/// it was built on. `places` are those of the task's repository.
pub fn candidate_diff(
    places: &Places,
    state: &State,
    task: u32,
    letter: &str,
    against: Option<&str>,
) -> IdeResult<String> {
    let root = &places.root;
    let record = state.tasks.get(&task).ok_or_else(|| IdeError::not_found(format!("#{task} does not exist")))?;
    let find = |letter: &str| {
        let c = record
            .candidates
            .iter()
            .find(|c| c.letter == letter)
            .ok_or_else(|| IdeError::not_found(format!("#{task} has no candidate {letter}")))?;
        commit_of(root, &c.commit)
            .or_else(|| commit_of(root, &names::candidate_ref(places, task, letter)))
            .ok_or_else(|| IdeError::not_found(format!("Candidate {letter} is no longer in the repository")))
    };
    let to = find(letter)?;
    let from = match against {
        Some(other) => find(other)?,
        None => {
            // Once it has landed, the branch holds it: look from just before.
            let landed = record.landing.as_ref().and_then(|l| commit_of(root, &format!("{}^1", l.commit)));
            let base = match landed {
                Some(before) => before,
                None => {
                    let branch = state.terms(record.card.repository.as_deref()).branch;
                    needed(root, &branch_ref(&branch), "The branch")?
                }
            };
            git::text(root, &["merge-base", &base, &to])?
        }
    };
    let diff = git::text(root, &["diff", "--no-ext-diff", "--no-textconv", "--find-renames", &from, &to, "--"])?;
    if diff.len() > MOST_DIFF {
        return Err(IdeError::unavailable(format!(
            "The diff has {} MB. Compare the commits {} and {} instead.",
            diff.len() >> 20,
            short(&from),
            short(&to)
        )));
    }
    Ok(diff)
}

/// What the task's worktree holds now against the commit its work started from: what is committed
/// there, what is not, and new files. `root` is the main checkout of the task's repository. Changes
/// nothing, also not the worktree's own index.
pub fn work_diff(root: &Path, state: &State, task: u32) -> IdeResult<FactoryWorkDiff> {
    let record = state.tasks.get(&task).ok_or_else(|| IdeError::not_found(format!("#{task} does not exist")))?;
    let path = match (record.workspace.state, &record.workspace.path) {
        (WorkspaceState::Ready, Some(path)) if path.0.is_dir() => &path.0,
        _ => return Err(IdeError::not_found(format!("#{task} has no worktree"))),
    };
    in_same_repository(root, path)?;
    let top = checkout_root(path, &git::project_folder(path)?);
    let branch = state.terms(record.card.repository.as_deref()).branch;
    let base = git::text(&top, &["merge-base", &branch_ref(&branch), "HEAD"])?;

    // A copy of its index: it knows which files are unchanged, and new files are added to the copy.
    let dir = tempfile::tempdir()?;
    let index = dir.path().join("index");
    let own = git::text(&top, &["rev-parse", "--path-format=absolute", "--git-path", "index"])?;
    std::fs::copy(own, &index)?;
    let with_index = |args: &[&str], stdin: Option<&str>| -> IdeResult<String> {
        let mut cmd = command(&top)?;
        cmd.args(args).env("GIT_INDEX_FILE", &index);
        output(cmd, stdin)
    };
    let others = with_index(&["ls-files", "--others", "--exclude-standard", "-z"], None)?;
    // One that ends with `/` is a repository of its own.
    let new: Vec<&str> =
        others.split('\0').filter(|f| !f.is_empty() && !f.ends_with('/') && !git::made_by_ide(f)).collect();
    if !new.is_empty() {
        let add = ["add", "--intent-to-add", "--pathspec-from-file=-", "--pathspec-file-nul"];
        with_index(&add, Some(&new.join("\0")))?;
    }
    let diff = with_index(&["diff", "--no-ext-diff", "--no-textconv", "--find-renames", &base, "--"], None)?;
    if diff.len() > MOST_DIFF {
        return Err(IdeError::unavailable(format!("The diff has {} MB. Open the files instead.", diff.len() >> 20)));
    }
    Ok(FactoryWorkDiff { base, diff })
}

/// Refuses a checkout of another repository.
pub(super) fn in_same_repository(root: &Path, checkout: &Path) -> IdeResult<()> {
    let common = |dir: &Path| git::text(dir, &["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    if common(checkout)? == common(root)? {
        return Ok(());
    }
    Err(IdeError::invalid("This folder is not in the project's repository"))
}

fn short(commit: &str) -> &str {
    commit.get(..7).unwrap_or(commit)
}

// ---------------------------------------------------------------------------------------------
// Edits by hand

/// A checkout to look at for the person's edits.
#[derive(Clone, Debug)]
pub struct Checkout {
    pub path: PathBuf,
    /// The task it belongs to; `None` for the project's own checkout.
    pub task: Option<u32>,
    /// Files agents wrote here (relative, `/`), which are not the person's.
    pub by_agents: BTreeSet<String>,
}

/// What the person changed in `checkouts` and has not committed: one group each, once nothing has
/// been written for [`QUIET`].
pub fn find_edits(state: &State, checkouts: &[Checkout]) -> IdeResult<Vec<ManualEdit>> {
    let mut found = Vec::new();
    for checkout in checkouts {
        let repo = open(&checkout.path)?;
        let folder = git::project_folder(&checkout.path)?;
        let mut files: Vec<String> = repo
            .status()?
            .into_iter()
            .filter(|s| !s.dir)
            .filter(|s| s.unstaged != Some(ide_vcs::ChangeKind::Untracked) || !git::made_by_ide(&s.rel_path))
            .filter_map(|s| in_project(&folder, &s.rel_path))
            .filter(|f| !checkout.by_agents.contains(f) && !is_agreement(f))
            .collect();
        files.sort();
        if files.is_empty() {
            continue;
        }
        let changed = files.iter().filter_map(|f| std::fs::metadata(checkout.path.join(f)).ok()?.modified().ok()).max();
        if changed.is_some_and(|at| at.elapsed().is_ok_and(|e| e < QUIET)) {
            continue;
        }
        let at_ms = changed
            .and_then(|at| at.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(state.alive_ms, |d| d.as_secs_f64() * 1000.0);
        let head = repo.head()?.1.unwrap_or_default();
        let counts: BTreeMap<String, (u32, u32)> = if head.is_empty() {
            BTreeMap::new()
        } else {
            repo.numstat_with_worktree(&head)?
                .into_iter()
                .filter_map(|(f, a, r)| Some((in_project(&folder, &f)?, (a, r))))
                .collect()
        };
        let (mut added, mut removed) = (0, 0);
        for file in &files {
            match counts.get(file) {
                Some((a, r)) => (added, removed) = (added + a, removed + r),
                // Not in Git yet: all of it is new.
                None => added += lines_of(&checkout.path.join(file)),
            }
        }
        // One group per checkout and base commit, so that going on editing adds to it.
        let id = blake3::hash(format!("{}\0{head}", checkout.path.display()).as_bytes()).to_hex()[..16].to_owned();
        let suggestion = checkout.task.is_none().then(|| suggest(state, &files)).flatten();
        found.push(ManualEdit {
            id,
            files,
            added,
            removed,
            at_ms,
            worktree: IpcPath(checkout.path.clone()),
            task: checkout.task,
            suggestion,
        });
    }
    Ok(found)
}

/// The files of the task's workspace the person edited by hand, as paths in the project: what the
/// last look found ([`find_edits`]), what they saved through the IDE since, and what was changed while
/// the host was down. An edit of the last minutes in another editor may be missing.
pub(crate) fn by_hand(running: &super::runner::Running, task: u32) -> BTreeSet<String> {
    let mut all = running.edited_in(task);
    all.extend(super::by_hand::of_task(&running.places.data, task));
    all
}

/// The unified diff of one group of hand edits, as the files are now. `root` is the main checkout of
/// their repository.
pub fn edit_diff(root: &Path, state: &State, edit: &str) -> IdeResult<String> {
    let edit = state.edits.iter().find(|e| e.id == edit).ok_or_else(|| IdeError::not_found("There is no such edit"))?;
    let checkout = &edit.worktree.0;
    if !checkout.is_dir() {
        return Err(IdeError::not_found("The folder of this edit is gone"));
    }
    in_same_repository(root, checkout)?;
    // An index of its own, so that new files show and the person's stays as it is.
    let dir = tempfile::tempdir()?;
    let with_index = |args: &[&str], files: &[&str]| -> IdeResult<String> {
        let mut cmd = command(checkout)?;
        cmd.args(args).arg("--").args(files).env("GIT_INDEX_FILE", dir.path().join("index"));
        output(cmd, None)
    };
    let files: Vec<&str> = edit.files.iter().map(String::as_str).collect();
    let there: Vec<&str> =
        files.iter().copied().filter(|f| std::fs::symlink_metadata(checkout.join(f)).is_ok()).collect();
    let mut read = command(checkout)?;
    read.args(["read-tree", "HEAD"]).env("GIT_INDEX_FILE", dir.path().join("index"));
    output(read, None)?;
    if !there.is_empty() {
        with_index(&["add", "--intent-to-add", "--force"], &there)?;
    }
    let diff = with_index(&["diff", "--no-ext-diff", "--no-textconv", "--relative", "HEAD"], &files)?;
    if diff.is_empty() {
        return Err(IdeError::not_found("These changes were committed or undone since"));
    }
    if diff.len() > MOST_DIFF {
        return Err(IdeError::unavailable(format!("The diff has {} MB. Open the files instead.", diff.len() >> 20)));
    }
    Ok(diff)
}

fn in_project(folder: &str, path: &str) -> Option<String> {
    if folder.is_empty() {
        return Some(path.to_owned());
    }
    path.strip_prefix(folder)?.strip_prefix('/').map(str::to_owned)
}

fn lines_of(path: &Path) -> u32 {
    match std::fs::metadata(path) {
        Ok(meta) if meta.is_file() && meta.len() < 4 << 20 => {}
        _ => return 0,
    }
    std::fs::read(path)
        .map_or(0, |bytes| if bytes.contains(&0) { 0 } else { String::from_utf8_lossy(&bytes).lines().count() as u32 })
}

/// The open task that may change most of these files; none when two would do as well.
fn suggest(state: &State, files: &[String]) -> Option<u32> {
    let mut scores: Vec<(usize, u32)> = state
        .tasks
        .iter()
        .filter(|(_, t)| t.card.state != TaskState::Done && !t.may_touch.is_empty())
        .filter_map(|(id, t)| {
            let mut set = globset::GlobSetBuilder::new();
            for pattern in &t.may_touch {
                let pattern = pattern.trim_end_matches('/');
                set.add(globset::Glob::new(pattern).ok()?);
                set.add(globset::Glob::new(&format!("{pattern}/**")).ok()?);
            }
            let set = set.build().ok()?;
            let hits = files.iter().filter(|f| set.is_match(f)).count();
            (hits > 0).then_some((hits, *id))
        })
        .collect();
    scores.sort_by(|a, b| b.cmp(a));
    match scores.as_slice() {
        [(first, _), (second, _), ..] if first == second => None,
        [(_, task), ..] => Some(*task),
        [] => None,
    }
}

/// Writes what [`find_edits`] found to the record. Edits in a task's worktree are said in its
/// conversation, for information; drafts that are gone (committed or undone) disappear.
pub fn record_edits(change: &mut Change<'_>, found: Vec<ManualEdit>) {
    let ids: BTreeSet<String> = found.iter().map(|e| e.id.clone()).collect();
    change.state.edits.retain(|e| e.task.is_some() || ids.contains(&e.id));
    for edit in found {
        match change.state.edits.iter_mut().find(|e| e.id == edit.id) {
            Some(known) => {
                // The person may have filed it under a task: that stays.
                let task = known.task.or(edit.task);
                *known = ManualEdit { task, ..edit };
            }
            None => {
                if let Some(task) = edit.task {
                    let message = told(change, task, &edit);
                    change.state.messages.push(message);
                    change.touch(task);
                }
                change.state.edits.push(edit);
            }
        }
    }
}

fn told(change: &Change<'_>, task: u32, edit: &ManualEdit) -> Message {
    let id = format!("edit-{}", edit.id);
    let builder = change
        .state
        .members
        .iter()
        .find(|m| m.task == Some(task) && m.role == Role::Builder && m.state != MemberState::Gone);
    let files = if edit.files.len() == 1 { "1 file".to_owned() } else { format!("{} files", edit.files.len()) };
    Message {
        deliveries: builder
            .map(|m| Delivery {
                id: format!("{id}-{}", m.name),
                to: m.name.clone(),
                member: Some(m.name.clone()),
                state: DeliveryState::ForInformation,
                at_ms: change.now_ms,
                reason: None,
                answer: None,
                attempts: 0,
            })
            .into_iter()
            .collect(),
        id,
        task: Some(task),
        kind: MessageKind::ManualEdit,
        author: "You".into(),
        text: format!("You edited {files}: {}", edit.files.join(", ")),
        at_ms: edit.at_ms,
        edited_ms: None,
        earlier: Vec::new(),
        reply_to: None,
        round: change.state.tasks.get(&task).and_then(|t| t.rounds.last()).map(|r| r.number),
        candidate: None,
        proof: Vec::new(),
        grant: None,
        decision: None,
        change: None,
        links: Vec::new(),
        pin: None,
        trail: None,
        about: None,
        passed: Vec::new(),
        through: None,
        design: None,
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use ide_factory::Landing;

    // The project's places, where a test names only its folder.
    fn home(root: &Path) -> Places {
        let base = root.parent().unwrap();
        Places {
            root: root.into(),
            data: base.join("data"),
            worktrees: base.join("shop.worktrees"),
            tag: String::new(),
        }
    }
    fn version_ref(number: u32) -> String {
        names::version_ref(&home(Path::new("/work/shop")), number)
    }
    fn make(root: &Path, commit: &str, manifest: &Manifest) -> IdeResult<String> {
        super::make(&home(root), commit, manifest)
    }
    fn read(root: &Path, number: u32) -> IdeResult<Manifest> {
        super::read(&home(root), number)
    }
    fn preview(root: &Path, state: &State, number: u32) -> IdeResult<FactoryRestorePreview> {
        super::preview(&home(root), state, number)
    }
    fn restore(root: &Path, state: &State, number: u32, request: &str) -> IdeResult<String> {
        super::restore(&home(root), state, number, request)
    }
    fn recreate(root: &Path, worktrees: &Path, task: &TaskRecord) -> IdeResult<Workspace> {
        super::recreate(&Places { worktrees: worktrees.into(), ..home(root) }, task)
    }
    fn keep_candidate(root: &Path, task: u32, letter: &str, commit: &str) -> IdeResult<()> {
        super::keep_candidate(&home(root), task, letter, commit)
    }
    fn candidate_diff(root: &Path, state: &State, task: u32, letter: &str, against: Option<&str>) -> IdeResult<String> {
        super::candidate_diff(&home(root), state, task, letter, against)
    }

    pub struct Project {
        pub dir: tempfile::TempDir,
        pub root: PathBuf,
        pub worktrees: PathBuf,
        pub state: State,
    }

    impl Project {
        /// The worktree of task `id` on `factory/<id>`, as the record knows it.
        pub fn worktree(&mut self, id: u32) -> PathBuf {
            let path = self.worktrees.join(format!("t-{id}"));
            let branch = format!("factory/{id}");
            git_in(&self.root, &["worktree", "add", "-q", "-b", &branch, path.to_str().unwrap()]);
            let mut task = TaskRecord::new(id, &format!("Task {id}"), 0.0);
            task.workspace.path = Some(IpcPath(path.clone()));
            task.workspace.branch = Some(branch);
            task.workspace.state = WorkspaceState::Ready;
            self.state.tasks.insert(id, task);
            path
        }
    }

    pub fn git_in(dir: &Path, args: &[&str]) -> String {
        let out = git::run(dir, args).unwrap();
        assert!(out.ok, "git {args:?}: {}", out.stderr);
        out.stdout.trim().to_owned()
    }

    pub fn commit(dir: &Path, message: &str) -> String {
        git_in(dir, &["add", "-A"]);
        git_in(dir, &["commit", "-q", "-m", message]);
        git_in(dir, &["rev-parse", "HEAD"])
    }

    /// Merges the task's worktree into main and keeps it as the version of the same number.
    pub fn landed(p: &mut Project, id: u32, path: &Path) -> String {
        let tip = git_in(path, &["rev-parse", "HEAD"]);
        git_in(&p.root, &["merge", "-q", "--no-ff", "-m", &format!("Land {id}"), &tip]);
        let commit = git_in(&p.root, &["rev-parse", "HEAD"]);
        keep(p, id, &commit);
        let task = p.state.tasks.get_mut(&id).unwrap();
        task.card.state = TaskState::Done;
        task.done_ms = Some(f64::from(id) * 1000.0);
        task.landing = Some(Landing {
            version: id,
            commit: commit.clone(),
            branch: "main".into(),
            at_ms: f64::from(id) * 1000.0,
            candidate: "A".into(),
            rechecked: 1,
            suite_passed: None,
            suite_total: None,
            unsteady: vec![],
            unchecked: vec![],
            recovery_kept: true,
            built: false,
        });
        commit
    }

    fn keep(p: &mut Project, number: u32, commit: &str) {
        make(&p.root, commit, &manifest(number)).unwrap();
        p.state.versions.push(Version {
            number,
            task: Some(number),
            title: format!("Version {number}"),
            commit: commit.into(),
            at_ms: f64::from(number) * 1000.0,
            current: false,
            playable: false,
            restores: None,
            needed_by: Vec::new(),
            repository: None,
        });
    }

    fn manifest(version: u32) -> Manifest {
        Manifest {
            version,
            task: Some(version),
            title: "Booking “form”".into(),
            at_ms: 1_797_940_800_000.0,
            restores: None,
            proof: vec!["abc".into()],
        }
    }

    pub fn project() -> Project {
        let dir = tempfile::tempdir().unwrap();
        let base = ide_core::canonicalize(dir.path()).unwrap();
        let root = base.join("shop");
        std::fs::create_dir_all(root.join(AGREEMENT)).unwrap();
        git_in(&root, &["init", "-q", "-b", "main"]);
        for (key, value) in [("core.autocrlf", "false"), ("user.name", "Test"), ("user.email", "test@example.invalid")]
        {
            git_in(&root, &["config", key, value]);
        }
        std::fs::write(root.join("a.txt"), "one\n").unwrap();
        std::fs::write(root.join("own.txt"), "own\n").unwrap();
        std::fs::write(root.join(".gitignore"), ".env.local\nnode_modules/\n").unwrap();
        std::fs::write(root.join(AGREEMENT).join("plan.md"), "plan 1\n").unwrap();
        commit(&root, "first");
        Project { worktrees: base.join("shop.worktrees"), root, state: State::new("p", "Shop", "web"), dir }
    }

    /// Versions 1, 2 and 3 of `a.txt`; the plan moves on with each.
    fn three_versions() -> Project {
        let mut p = project();
        for n in 1..=3 {
            std::fs::write(p.root.join("a.txt"), format!("v{n}\n")).unwrap();
            if n == 3 {
                std::fs::create_dir_all(p.root.join("migrations")).unwrap();
                std::fs::write(p.root.join("migrations/3.sql"), "alter\n").unwrap();
            }
            std::fs::write(p.root.join(AGREEMENT).join("plan.md"), format!("plan {n}\n")).unwrap();
            let c = commit(&p.root, &format!("v{n}"));
            keep(&mut p, n, &c);
        }
        p
    }

    fn text(p: &Project, file: &str) -> String {
        std::fs::read_to_string(p.root.join(file)).unwrap()
    }

    #[test]
    fn a_version_is_kept_once_and_never_moves() {
        let mut p = project();
        let first = git_in(&p.root, &["rev-parse", "HEAD"]);
        keep(&mut p, 1, &first);
        assert_eq!(make(&p.root, &first, &manifest(1)).unwrap(), first);
        assert_eq!(read(&p.root, 1).unwrap(), manifest(1));
        std::fs::write(p.root.join("a.txt"), "x\n").unwrap();
        let second = commit(&p.root, "second");
        assert!(make(&p.root, &second, &manifest(1)).is_err());
        assert_eq!(commit_of(&p.root, &version_ref(1)), Some(first));
        // Not something a push or `git tag` shows.
        assert_eq!(git_in(&p.root, &["tag"]), "");
    }

    #[test]
    fn going_back_keeps_later_work_and_the_persons_edits() {
        let p = three_versions();
        let head = git_in(&p.root, &["rev-parse", "HEAD"]);
        std::fs::write(p.root.join("own.txt"), "my edit\n").unwrap();
        std::fs::write(p.root.join("notes.txt"), "my note\n").unwrap();

        let shown = preview(&p.root, &p.state, 1).unwrap();
        assert_eq!(
            (shown.leaves_out.as_slice(), shown.files.as_slice()),
            ([2, 3].as_slice(), ["a.txt".to_owned(), "migrations/3.sql".into()].as_slice())
        );
        assert!(shown.cannot_undo[0].contains("migrations/3.sql"));
        assert_eq!(git_in(&p.root, &["rev-parse", "HEAD"]), head);

        let back = restore(&p.root, &p.state, 1, "r1").unwrap();
        assert_eq!(git_in(&p.root, &["rev-parse", "HEAD"]), back);
        assert_eq!(git_in(&p.root, &["rev-parse", "HEAD^"]), head, "a new commit on top of everything");
        assert_eq!(text(&p, "a.txt"), "v1\n");
        assert!(!p.root.join("migrations/3.sql").exists());
        // The agreement is not part of the product; the edits are the person's.
        assert_eq!(text(&p, ".openidea/factory/plan.md"), "plan 3\n");
        assert_eq!((text(&p, "own.txt").as_str(), text(&p, "notes.txt").as_str()), ("my edit\n", "my note\n"));
        // Asked again after a crash: the same commit, no second one.
        assert_eq!(restore(&p.root, &p.state, 1, "r1").unwrap(), back);
        // And forward again: exactly what it was.
        restore(&p.root, &p.state, 3, "r2").unwrap();
        assert_eq!(
            git_in(&p.root, &["rev-parse", "HEAD^{tree}"]),
            git_in(&p.root, &["rev-parse", &format!("{head}^{{tree}}")])
        );
    }

    #[test]
    fn a_version_elsewhere_has_a_name_with_home_in_it() {
        let p = project();
        let head = git_in(&p.root, &["rev-parse", "HEAD"]);
        let there = Places { tag: "orders-".into(), ..home(&p.root) };
        super::make(&there, &head, &manifest(4)).unwrap();
        assert_eq!(commit_of(&p.root, "refs/openidea/factory-orders/v4"), Some(head));
        assert_eq!(super::read(&there, 4).unwrap(), manifest(4));
        assert!(read(&p.root, 4).is_err(), "the factory of this project has no version 4");
    }

    #[test]
    fn versions_of_another_repository_are_not_left_out() {
        let mut p = three_versions();
        p.state.versions[1].repository = Some("payments".into());
        p.state.versions[2].repository = Some(ide_factory::HOME.into());
        assert_eq!(preview(&p.root, &p.state, 1).unwrap().leaves_out, [3]);
    }

    #[test]
    fn starting_over_leaves_the_branches_of_another_projects_factory() {
        let p = project();
        for branch in ["factory/1", "factory/orders-61"] {
            git_in(&p.root, &["branch", branch]);
        }
        git_in(&p.root, &["update-ref", "refs/openidea/factory-orders/v1", "HEAD"]);
        set_aside(&p.root, 7).unwrap();
        let there = |name: &str| commit_of(&p.root, name).is_some();
        assert!(there("refs/heads/factory-before-7/1") && !there("refs/heads/factory/1"));
        assert!(there("refs/heads/factory/orders-61") && there("refs/openidea/factory-orders/v1"));
    }

    #[test]
    fn starting_over_moves_the_folder_of_a_merged_task_that_is_on_no_branch() {
        let p = project();
        let worktrees = p.root.with_file_name("shop.worktrees");
        for folder in ["factory-1", "factory-orders-61", "mine"] {
            let at = worktrees.join(folder);
            git_in(&p.root, &["worktree", "add", "-q", "--detach", at.to_str().unwrap()]);
        }
        std::fs::write(worktrees.join("factory-1/notes.txt"), "mine\n").unwrap();
        set_aside(&p.root, 7).unwrap();
        assert!(!worktrees.join("factory-1").exists(), "the next task 1 has its own folder there");
        assert_eq!(std::fs::read_to_string(worktrees.join("before-7-factory-1/notes.txt")).unwrap(), "mine\n");
        assert!(worktrees.join("factory-orders-61").is_dir() && worktrees.join("mine").is_dir());
    }

    #[test]
    fn a_folder_on_another_branch_does_not_change_what_the_task_works_on() {
        let mut p = project();
        let path = p.worktree(1);
        let tip = git_in(&path, &["rev-parse", "HEAD"]);
        landed(&mut p, 1, &path);
        git_in(&path, &["checkout", "-q", "-b", "mine", &tip]);
        let task = p.state.tasks[&1].clone();
        let back = recreate(&p.root, &p.worktrees, &task).unwrap();
        assert_eq!((back.branch.as_deref(), back.on.as_deref()), (Some("factory/1"), Some("mine")));
    }

    #[test]
    fn going_back_does_nothing_where_it_would_replace_an_edit() {
        for staged in [false, true] {
            let p = three_versions();
            let head = git_in(&p.root, &["rev-parse", "HEAD"]);
            std::fs::write(p.root.join("a.txt"), "my edit\n").unwrap();
            if staged {
                git_in(&p.root, &["add", "a.txt"]);
            }
            let error = restore(&p.root, &p.state, 1, "r").unwrap_err();
            assert!(error.message.contains("a.txt"), "{}", error.message);
            assert_eq!(git_in(&p.root, &["rev-parse", "HEAD"]), head);
            assert_eq!(text(&p, "a.txt"), "my edit\n");
            assert!(p.root.join("migrations/3.sql").exists());
        }
        // Nor over a file Git does not have yet.
        let p = three_versions();
        restore(&p.root, &p.state, 1, "r1").unwrap();
        std::fs::create_dir_all(p.root.join("migrations")).unwrap();
        std::fs::write(p.root.join("migrations/3.sql"), "mine\n").unwrap();
        assert!(restore(&p.root, &p.state, 3, "r2").is_err());
        assert_eq!(text(&p, "migrations/3.sql"), "mine\n");
    }

    #[test]
    fn going_back_does_not_replace_a_file_git_ignores() {
        let mut p = project();
        std::fs::write(p.root.join("secret.txt"), "sample\n").unwrap();
        let c = commit(&p.root, "v1");
        keep(&mut p, 1, &c);
        git_in(&p.root, &["rm", "-q", "secret.txt"]);
        std::fs::write(p.root.join(".gitignore"), "secret.txt\n").unwrap();
        let c = commit(&p.root, "v2");
        keep(&mut p, 2, &c);
        std::fs::write(p.root.join("secret.txt"), "mine\n").unwrap();
        assert!(restore(&p.root, &p.state, 1, "r").unwrap_err().message.contains("secret.txt"));
        assert_eq!(text(&p, "secret.txt"), "mine\n");
        assert_eq!(git_in(&p.root, &["rev-parse", "HEAD"]), c);
    }

    #[test]
    fn a_restore_that_was_cut_off_is_finished() {
        let p = three_versions();
        // Some files were written already, the branch had not moved.
        std::fs::write(p.root.join("a.txt"), "v1\n").unwrap();
        std::fs::remove_file(p.root.join("migrations/3.sql")).unwrap();
        restore(&p.root, &p.state, 1, "r").unwrap();
        assert_eq!(git_in(&p.root, &["status", "--porcelain"]), "");
        assert_eq!(text(&p, "a.txt"), "v1\n");
    }

    #[test]
    fn a_branch_nobody_has_open_moves_without_a_checkout() {
        let p = three_versions();
        git_in(&p.root, &["checkout", "-q", "-b", "elsewhere"]);
        let back = restore(&p.root, &p.state, 1, "r").unwrap();
        assert_eq!(git_in(&p.root, &["rev-parse", "main"]), back);
        assert_eq!(text(&p, "a.txt"), "v3\n");
    }

    #[test]
    fn only_the_projects_own_folder_goes_back() {
        let mut p = project();
        let top = p.root.clone();
        p.root = top.join("apps/web");
        std::fs::create_dir_all(p.root.join(AGREEMENT)).unwrap();
        for n in 1..=2 {
            std::fs::write(p.root.join("page.txt"), format!("v{n}\n")).unwrap();
            std::fs::write(p.root.join(AGREEMENT).join("plan.md"), format!("plan {n}\n")).unwrap();
            std::fs::write(top.join("a.txt"), format!("other {n}\n")).unwrap();
            let c = commit(&top, &format!("v{n}"));
            keep(&mut p, n, &c);
        }
        assert_eq!(preview(&p.root, &p.state, 1).unwrap().files, ["page.txt"]);
        restore(&p.root, &p.state, 1, "r").unwrap();
        assert_eq!(
            (text(&p, "page.txt").as_str(), text(&p, ".openidea/factory/plan.md").as_str()),
            ("v1\n", "plan 2\n")
        );
        assert_eq!(std::fs::read_to_string(top.join("a.txt")).unwrap(), "other 2\n");
        assert_eq!(git_in(&top, &["status", "--porcelain"]), "");
    }

    #[test]
    fn a_workspace_comes_back_at_its_version() {
        let mut p = project();
        let path = p.worktree(1);
        std::fs::write(path.join("a.txt"), "two\n").unwrap();
        commit(&path, "work");
        let version = landed(&mut p, 1, &path);
        // Taken away behind Git's back.
        std::fs::remove_dir_all(&path).unwrap();
        let task = p.state.tasks[&1].clone();
        let back = recreate(&p.root, &p.worktrees, &task).unwrap();
        assert_eq!((back.state, back.path.as_ref().map(|p| &p.0)), (WorkspaceState::Ready, Some(&path)));
        assert_eq!(git_in(&path, &["rev-parse", "HEAD"]), version);
        assert_eq!(git_in(&path, &["branch", "--show-current"]), "factory/1");
        // Asked twice: the one that is there.
        assert_eq!(recreate(&p.root, &p.worktrees, &task).unwrap().path, back.path);

        // The branch is gone too: made again from the version.
        git_in(&p.root, &["worktree", "remove", path.to_str().unwrap()]);
        git_in(&p.root, &["branch", "-q", "-D", "factory/1"]);
        recreate(&p.root, &p.worktrees, &task).unwrap();
        assert_eq!(git_in(&path, &["rev-parse", "factory/1"]), version);
    }

    #[test]
    fn a_landed_candidate_still_shows_its_diff() {
        let mut p = project();
        let path = p.worktree(1);
        let mut letters = Vec::new();
        for (letter, text) in [("A", "two\n"), ("B", "three\n")] {
            std::fs::write(path.join("a.txt"), text).unwrap();
            letters.push((letter, commit(&path, letter)));
        }
        for (letter, commit) in &letters {
            keep_candidate(&p.root, 1, letter, commit).unwrap();
            p.state.tasks.get_mut(&1).unwrap().candidates.push(ide_factory::Candidate {
                letter: (*letter).into(),
                round: 1,
                commit: commit.clone(),
                base: String::new(),
                branch: "factory/1".into(),
                by: "Builder-1".into(),
                at_ms: 0.0,
                files: 1,
                added: 1,
                removed: 1,
                state: ide_factory::CandidateState::Testing,
                note: None,
            });
        }
        let whole = candidate_diff(&p.root, &p.state, 1, "B", None).unwrap();
        assert!(whole.contains("-one") && whole.contains("+three"), "{whole}");
        landed(&mut p, 1, &path);
        assert_eq!(candidate_diff(&p.root, &p.state, 1, "B", None).unwrap(), whole);
        let step = candidate_diff(&p.root, &p.state, 1, "B", Some("A")).unwrap();
        assert!(step.contains("-two") && step.contains("+three"), "{step}");
        assert!(candidate_diff(&p.root, &p.state, 1, "C", None).is_err());
    }

    #[test]
    fn work_that_is_not_handed_over_shows_its_diff_and_stays_as_it_is() {
        let mut p = project();
        let path = p.worktree(1);
        assert_eq!(work_diff(&p.root, &p.state, 1).unwrap().diff, "");
        std::fs::write(path.join("a.txt"), "one\ntwo\n").unwrap();
        let base = git_in(&p.root, &["rev-parse", "HEAD"]);
        commit(&path, "a step");
        std::fs::write(path.join("own.txt"), "changed\n").unwrap();
        std::fs::write(path.join("staged.txt"), "staged\n").unwrap();
        git_in(&path, &["add", "staged.txt"]);
        std::fs::write(path.join("new file.txt"), "new\n").unwrap();
        std::fs::write(path.join(".env.local"), "SECRET=1\n").unwrap();
        std::fs::create_dir_all(path.join(".openidea")).unwrap();
        std::fs::write(path.join(".openidea/changelists.json"), "{}\n").unwrap();
        // What lands on the branch meanwhile is not this task's work.
        std::fs::write(p.root.join("later.txt"), "later\n").unwrap();
        commit(&p.root, "later");

        let before = git_in(&path, &["status", "--porcelain"]);
        let work = work_diff(&p.root, &p.state, 1).unwrap();
        assert_eq!(work.base, base);
        for part in ["+two", "-own", "+changed", "+staged", "+new"] {
            assert!(work.diff.contains(part), "{part}: {}", work.diff);
        }
        for part in ["SECRET", "changelists", "later"] {
            assert!(!work.diff.contains(part), "{part}: {}", work.diff);
        }
        assert_eq!(git_in(&path, &["status", "--porcelain"]), before);

        p.state.tasks.get_mut(&1).unwrap().workspace.state = WorkspaceState::Reclaimed;
        assert!(work_diff(&p.root, &p.state, 1).is_err());
    }

    fn old(path: &Path) {
        let then = std::time::SystemTime::now() - QUIET - Duration::from_secs(5);
        std::fs::File::options().write(true).open(path).unwrap().set_modified(then).unwrap();
    }

    #[test]
    fn hand_edits_are_found_once_the_person_stopped() {
        let mut p = project();
        p.worktree(4);
        p.state.tasks.get_mut(&4).unwrap().may_touch = vec!["src/menu/**".into()];
        let main = Checkout { path: p.root.clone(), task: None, by_agents: BTreeSet::from(["a.txt".to_owned()]) };
        std::fs::create_dir_all(p.root.join("src/menu")).unwrap();
        let file = p.root.join("src/menu/MenuList.css");
        std::fs::write(&file, "one\ntwo\n").unwrap();
        // The agent's file, and typing that goes on, are nobody's hand edit yet.
        std::fs::write(p.root.join("a.txt"), "by an agent\n").unwrap();
        assert!(find_edits(&p.state, std::slice::from_ref(&main)).unwrap().is_empty());
        old(&file);
        let found = find_edits(&p.state, std::slice::from_ref(&main)).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(
            (found[0].files.as_slice(), found[0].added, found[0].suggestion),
            (["src/menu/MenuList.css".to_owned()].as_slice(), 2, Some(4))
        );

        let actor = ide_factory::Actor::Host;
        record_edits(&mut Change::new(&mut p.state, &actor, 1.0), found.clone());
        let before = git_in(&p.root, &["status", "--porcelain"]);
        let diff = edit_diff(&p.root, &p.state, &p.state.edits[0].id).unwrap();
        assert!(diff.contains("new file") && diff.contains("+two") && !diff.contains("by an agent"), "{diff}");
        assert_eq!(git_in(&p.root, &["status", "--porcelain"]), before);
        assert!(edit_diff(&p.root, &p.state, "none").is_err());
        p.state.edits[0].task = Some(4);
        // Found again: still where the person filed it. Gone: only drafts disappear.
        record_edits(&mut Change::new(&mut p.state, &actor, 2.0), found);
        assert_eq!((p.state.edits.len(), p.state.edits[0].task), (1, Some(4)));
        record_edits(&mut Change::new(&mut p.state, &actor, 3.0), Vec::new());
        assert_eq!(p.state.edits.len(), 1);
        p.state.edits[0].task = None;
        record_edits(&mut Change::new(&mut p.state, &actor, 4.0), Vec::new());
        assert!(p.state.edits.is_empty());
    }

    #[test]
    fn an_edit_in_a_tasks_worktree_is_said_in_its_conversation_once() {
        let mut p = project();
        let path = p.worktree(1);
        std::fs::write(path.join("a.txt"), "mine\n").unwrap();
        old(&path.join("a.txt"));
        let at = [Checkout { path, task: Some(1), by_agents: BTreeSet::new() }];
        let actor = ide_factory::Actor::Host;
        for _ in 0..2 {
            let found = find_edits(&p.state, &at).unwrap();
            record_edits(&mut Change::new(&mut p.state, &actor, 1.0), found);
        }
        assert_eq!(p.state.messages.len(), 1);
        assert_eq!((p.state.messages[0].author.as_str(), p.state.messages[0].task), ("You", Some(1)));
    }
}
