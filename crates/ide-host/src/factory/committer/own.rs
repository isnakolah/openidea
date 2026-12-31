//! The person's own changes in their checkout, sorted like those of a task and committed as the Commit
//! window does it: with their hooks, their signature and their name. Planning writes nothing.

use super::super::{blocking, erase, git};
use super::ask::{Agents, Ask};
use super::snapshot::{self, OnDisk, on_disk};
use super::{Style, diff, folder, group, told};
use crate::Host;
use crate::project::Project;
use futures::future::BoxFuture;
use ide_core::error::ErrorKind;
use ide_core::error::{CommitRefusal, ErrorData};
use ide_core::{CancellationToken, IdeError, IdeResult, IpcPath};
use ide_factory::commits::{self, Changed, Grouped, Scope};
use ide_factory::engine;
use ide_factory::{
    CommitFileState, CommitRules, LeftDecision, OwnCommitDone, OwnCommitPlan, PlannedCommit, Role, RoleSetup,
    SheetFile, secrets,
};
use ide_vcs::{CommitOptions, Repo};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Files compared one by one to see that one was renamed.
const COMPARED: usize = 200;
/// The end of a refusal that comes after a commit was made. [`ended`] knows whether it is true.
const NOTHING: &str = " Nothing was committed.";

/// The sentence is for people; the page goes by `why`.
fn refused(why: CommitRefusal, file: Option<&str>, message: impl Into<String>) -> IdeError {
    let kind = if why == CommitRefusal::ChangedSincePlan { ErrorKind::OutOfSync } else { ErrorKind::InvalidInput };
    let data = ErrorData::CommitRefused { why, file: file.map(str::to_owned) };
    IdeError { data: Some(data), ..IdeError::new(kind, message) }
}

fn stale() -> IdeError {
    refused(CommitRefusal::ChangedSincePlan, None, "The files changed since they were read. Read them again.")
}

/// Sorts the changes at `paths` into commits. They are all in one repository.
pub async fn plan(
    host: &Arc<Host>,
    window: &str,
    paths: Vec<String>,
    cancel: &CancellationToken,
) -> IdeResult<OwnCommitPlan> {
    let work = async {
        let project = host.project(window)?;
        project.require_trust()?;
        let (mut rules, mut setup, mut known) = (CommitRules::default(), None::<RoleSetup>, None);
        // Without a factory the usual rules hold.
        if let Ok(factory) = host.factory.required(host, window).await {
            let read = factory.read(|s| (s.delegation.commit.clone(), engine::allowed_setup(s, Role::Committer)));
            (rules, setup) = read.await?;
            known = Some(factory);
        }
        let root = project.repository_root().to_path_buf();
        let agents = Some(project.agents.clone());
        let ask = Agents { host: host.clone(), agents, root, setup, task: None, factory: known };
        let p = project.clone();
        let (top, paths) = blocking(move || chosen(&p, &paths)).await?;
        plan_at(&ask, top, paths, rules, cancel).await
    };
    erase(work).await.map_err(told)
}

/// The repository of the files, and their paths from its top. Also of a worktree the window shows.
fn chosen(project: &Project, paths: &[String]) -> IdeResult<(PathBuf, BTreeSet<String>)> {
    let repos = project.known_repos();
    let (mut top, mut out) = (None::<PathBuf>, BTreeSet::new());
    for path in paths {
        let at = project.root.join(path);
        let missing = || IdeError::invalid(format!("{path} is in no Git repository of this project."));
        let root = repos.for_path(&at).ok_or_else(missing)?.root().to_path_buf();
        out.insert(below(&root, &at).ok_or_else(missing)?);
        if top.get_or_insert_with(|| root.clone()) != &root {
            return Err(IdeError::invalid("These files are in more than one repository. Choose those of one."));
        }
    }
    Ok((top.ok_or_else(|| IdeError::invalid("Choose at least one file."))?, out))
}

fn below(root: &Path, at: &Path) -> Option<String> {
    let rest = at.strip_prefix(root).map(Path::to_path_buf).ok().or_else(|| {
        // The same folder by another name. The file itself may be a link, or gone.
        let parent = ide_core::canonicalize(at.parent()?).ok()?;
        let root = ide_core::canonicalize(root).ok()?;
        Some(parent.strip_prefix(root).ok()?.join(at.file_name()?))
    })?;
    Some(rest.to_string_lossy().replace('\\', "/")).filter(|p| !p.is_empty())
}

struct Found {
    branch: String,
    head: String,
    changed: Vec<Changed>,
    modules: BTreeSet<String>,
    digest: String,
    style: Style,
}

fn find(top: &Path, paths: &BTreeSet<String>) -> IdeResult<Found> {
    let repo = Repo::discover(top)?.ok_or_else(|| IdeError::not_found("There is no Git repository here."))?;
    if repo.operation()?.is_some() {
        return Err(IdeError::invalid(
            "A merge, rebase or cherry-pick is not finished here. Finish or abort it first.",
        ));
    }
    let (branch, head) = repo.head()?;
    let branch = branch.ok_or_else(|| IdeError::invalid("This checkout is on no branch. Switch to one first."))?;
    let head = head.ok_or_else(|| IdeError::invalid("The project has no commit yet. Make the first one by hand."))?;
    let (changed, modules, digest) = snapshot::own(top, &head, paths)?;
    let changed = renamed(top, &head, changed)?;
    let style = Style::read(top, &head)?;
    Ok(Found { branch, head, changed, modules, digest, style })
}

/// A new file with exactly what a deleted one had is that one with another name.
fn renamed(top: &Path, head: &str, mut changed: Vec<Changed>) -> IdeResult<Vec<Changed>> {
    let of = |state| changed.iter().filter(move |c: &&Changed| c.file.state == state).map(|c| c.file.path.clone());
    let gone: Vec<String> = of(CommitFileState::Deleted).take(COMPARED).collect();
    let new: Vec<String> = of(CommitFileState::Added).take(COMPARED).collect();
    if gone.is_empty() || new.is_empty() {
        return Ok(changed);
    }
    let mut old: BTreeMap<String, String> = BTreeMap::new();
    for path in gone {
        old.insert(snapshot::entry_at(top, head, &path)?.object, path);
    }
    for path in new {
        if !matches!(on_disk(top, &path), OnDisk::File(size) if size > 0) {
            continue;
        }
        let object = git::text(top, &["hash-object", &format!("--path={path}"), "--", &path])?;
        let Some(from) = old.remove(&object) else { continue };
        changed.retain(|c| c.file.path != from);
        if let Some(c) = changed.iter_mut().find(|c| c.file.path == path) {
            c.file.state = CommitFileState::Renamed;
            (c.file.added, c.file.removed) = (0, 0);
            c.file.from = Some(from);
        }
    }
    Ok(changed)
}

async fn plan_at(
    ask: &dyn Ask,
    top: PathBuf,
    paths: BTreeSet<String>,
    rules: CommitRules,
    cancel: &CancellationToken,
) -> IdeResult<OwnCommitPlan> {
    let at = top.clone();
    let found = blocking(move || find(&at, &paths)).await?;
    if found.changed.is_empty() {
        return Err(IdeError::invalid("These files have no changes."));
    }
    let sorted = commits::sort(found.changed, &rules, &BTreeMap::new(), &BTreeSet::new());
    let (mut grouped, mut fallback) = (Grouped::default(), None);
    if !sorted.open.is_empty() {
        let limit = u64::from(rules.larger_than_kb) * 1024;
        let files: Vec<SheetFile> = sorted.open.iter().map(|c| c.file.clone()).collect();
        let (at, head) = (top.clone(), found.head.clone());
        let diff = blocking(move || diff::from_disk(&at, &head, &files, limit)).await?;
        // What this uses belongs to no task.
        let note = |_: Vec<super::ask::Used>| -> BoxFuture<'static, ()> { Box::pin(async {}) };
        (grouped, fallback) =
            group(ask, &note, &scope(&sorted.open), &sorted.open, &diff, &found.style, &rules, cancel).await?;
    }
    let mut left = sorted.left;
    left.append(&mut grouped.left);
    for commit in &mut grouped.commits {
        // Nobody waits for an answer here: a file with a secret just stays out.
        commit.files.retain(|file| {
            let holds = sorted.open.iter().find(|c| c.file.path == file.path && !c.secrets.is_empty());
            left.extend(holds.map(super::sheet::holds));
            holds.is_none()
        });
    }
    grouped.commits.retain(|c| !c.files.is_empty());
    if grouped.commits.is_empty() {
        fallback = None;
    }
    for file in &mut left {
        (file.by, file.can_discard) = (None, false);
    }
    let commits = grouped.commits.iter().enumerate().map(|(n, c)| {
        let message = commits::message(c, &rules, &found.style.person, "");
        let (subject, body) = message.split_once('\n').unwrap_or((&message, ""));
        PlannedCommit {
            id: (n + 1).to_string(),
            subject: subject.trim().to_owned(),
            body: Some(body.trim().to_owned()).filter(|b| !b.is_empty()),
            files: c.files.clone(),
        }
    });
    let note =
        found.modules.iter().map(|m| format!("{} is a repository of its own and was left alone.", secrets::mask(m)));
    let note = note.collect::<Vec<_>>().join(" ");
    Ok(OwnCommitPlan {
        id: found.digest,
        branch: found.branch,
        head: found.head,
        commits: commits.collect(),
        left,
        note: (!note.is_empty()).then_some(note),
        fallback,
        author: None,
        author_date: None,
        run_hooks: None,
    })
}

/// There is no task to tell the agent about.
fn scope(open: &[Changed]) -> Scope {
    let title = match open {
        [one] => format!("Change {}", secrets::mask(one.file.path.rsplit('/').next().unwrap_or_default())),
        _ => format!("Change {} files", open.len()),
    };
    Scope { title, ..Scope::default() }
}

/// Makes the commits of `plan`, all or none.
pub async fn create(
    host: &Arc<Host>,
    window: &str,
    plan: OwnCommitPlan,
    cancel: &CancellationToken,
) -> IdeResult<OwnCommitDone> {
    let work = async {
        let project = host.project(window)?;
        project.require_trust()?;
        let cancel = cancel.clone();
        blocking(move || {
            let root = repo_where(&project, |r| is_at(r, &plan))?.ok_or_else(stale)?;
            let _held = project.lsp.hold_watched_files();
            let encoding = |path: &Path| project.vcs_encoding(path, None);
            project.with_repo_recorded(Some(&root), None, |repo| create_in(repo, &plan, &encoding, &cancel))
        })
        .await
    };
    erase(work).await.map_err(told)
}

fn repo_where(project: &Project, is: impl Fn(&Repo) -> bool) -> IdeResult<Option<PathBuf>> {
    let repos = project.known_repos();
    Ok(only(repos.all().iter().map(|r| &**r), is)?.map(|r| r.root().to_path_buf()))
}

fn is_at(repo: &Repo, plan: &OwnCommitPlan) -> bool {
    repo.head().is_ok_and(|(b, h)| b.as_ref() == Some(&plan.branch) && h.as_ref() == Some(&plan.head))
}

/// The one repository that `is` it. A plan does not say in which it was made.
fn only<'a>(repos: impl Iterator<Item = &'a Repo>, is: impl Fn(&Repo) -> bool) -> IdeResult<Option<&'a Repo>> {
    let mut found = repos.filter(|r| is(r));
    let first = found.next();
    if found.next().is_some() {
        let message = "Two repositories of this project are at the same commit. Commit by hand here.";
        return Err(refused(CommitRefusal::TwoRepositories, None, message));
    }
    Ok(first)
}

fn paths_of<'a>(files: impl IntoIterator<Item = &'a SheetFile>) -> BTreeSet<String> {
    files.into_iter().flat_map(|f| [Some(f.path.clone()), f.from.clone()]).flatten().collect()
}

type Encoding<'a> = &'a dyn Fn(&Path) -> IdeResult<ide_vcs::TextEncoding>;

fn create_in(
    repo: &Repo,
    plan: &OwnCommitPlan,
    encoding: Encoding<'_>,
    cancel: &CancellationToken,
) -> IdeResult<OwnCommitDone> {
    let top = repo.root().to_path_buf();
    if repo.head()? != (Some(plan.branch.clone()), Some(plan.head.clone())) || repo.operation()?.is_some() {
        return Err(stale());
    }
    if plan.commits.is_empty() {
        return Err(refused(CommitRefusal::NothingToCommit, None, "There is nothing to commit."));
    }
    let planned = plan.commits.iter().flat_map(|c| &c.files);
    let all = paths_of(planned.clone().chain(plan.left.iter().map(|l| &l.file)));
    let (changed, _, digest) = snapshot::own(&top, &plan.head, &all)?;
    if digest != plan.id {
        return Err(stale());
    }
    let who = [&plan.author, &plan.author_date];
    if who.into_iter().flatten().any(|text| !secrets::scan("message", text).is_empty()) {
        let message = "The author or the date of the commits holds a secret. Write it without.";
        return Err(refused(CommitRefusal::SecretInAuthor, None, message));
    }
    let goes_in = paths_of(planned);
    let no_secret = no_secret(plan);
    let open = |c: &Changed| c.secrets.iter().any(|s| !secrets::allowed(s, said_of(&no_secret, &c.file.path)));
    if let Some(file) = changed.iter().find(|c| goes_in.contains(&c.file.path) && open(c)) {
        let path = &file.file.path;
        let message = format!("{path} holds a secret. Leave it out.");
        return Err(refused(CommitRefusal::SecretUnanswered, Some(path), message));
    }
    let index = folder::index(&top)?;
    let mut made: Vec<String> = Vec::new();
    let done =
        plan.commits.iter().try_for_each(|c| commit_one(repo, &top, plan, c, &no_secret, encoding, cancel, &mut made));
    if let Err(e) = done {
        return Err(ended(e, take_back(repo, &top, plan, &made, index.as_deref())));
    }
    Ok(OwnCommitDone { branch: plan.branch.clone(), commits: made, note: None })
}

/// By file, the prints of the findings that the person said are no secret.
type NoSecret = BTreeMap<String, BTreeSet<String>>;

/// The page leaves such a file in `left`, with the findings the person saw and their answer.
fn no_secret(plan: &OwnCommitPlan) -> NoSecret {
    let said = plan.left.iter().filter(|l| l.decision == Some(LeftDecision::Included));
    said.map(|l| (l.file.path.clone(), l.secrets.iter().map(|s| s.print.clone()).collect())).collect()
}

/// An answer about one file says nothing about the same value in another one.
fn said_of<'a>(said: &'a NoSecret, path: &str) -> &'a BTreeSet<String> {
    static NONE: BTreeSet<String> = BTreeSet::new();
    said.get(path).unwrap_or(&NONE)
}

#[allow(clippy::too_many_arguments)]
fn commit_one(
    repo: &Repo,
    top: &Path,
    plan: &OwnCommitPlan,
    commit: &PlannedCommit,
    no_secret: &NoSecret,
    encoding: Encoding<'_>,
    cancel: &CancellationToken,
    made: &mut Vec<String>,
) -> IdeResult<()> {
    if cancel.is_cancelled() {
        return Err(IdeError::cancelled());
    }
    let before = made.last().unwrap_or(&plan.head).clone();
    let message = match &commit.body {
        Some(body) => format!("{}\n\n{body}", commit.subject),
        None => commit.subject.clone(),
    };
    if !secrets::scan("message", &message).is_empty() {
        let message = "The message of a commit holds a secret. Write it without.";
        return Err(refused(CommitRefusal::SecretInMessage, None, message));
    }
    let files = paths_of(&commit.files);
    let staged = repo.status()?.into_iter().filter(|s| s.staged.is_some());
    // What the person staged and did not choose stays staged.
    let others = staged.flat_map(|s| [Some(s.rel_path), s.renamed_from]).flatten().filter(|p| !files.contains(p));
    let options = CommitOptions {
        author: plan.author.clone(),
        author_date: plan.author_date.clone(),
        run_hooks: plan.run_hooks.unwrap_or(true),
        exclude: others.map(|p| IpcPath(top.join(p))).collect(),
        stage: files.iter().map(|p| IpcPath(top.join(p))).collect(),
        ..CommitOptions::default()
    };
    let done = repo.commit_with_cancel(&message, &options, encoding, cancel, &|_| {});
    // It may have been made although something after it went wrong.
    let head = git::head(top)?;
    if head != before {
        // A hook can have made one more.
        let new = git::text(top, &["rev-list", "--first-parent", "--reverse", &head, "--not", &before])?;
        made.extend(new.lines().map(str::to_owned));
    }
    done?;
    if !secrets::scan("message", &git::text(top, &["log", "--format=%B", &head, "--not", &before])?).is_empty() {
        // Not by its reason: the page would ask for another message, and this one was good.
        return Err(IdeError::invalid(format!(
            "The message of a commit got a secret while it was committed.{NOTHING}"
        )));
    }
    // A hook may have changed what goes in.
    for d in git::differences(top, &["--no-renames", &before, &head, "--"], None)? {
        let read = |entry: &git::Entry| -> IdeResult<Option<Vec<u8>>> {
            let is_file = entry.is_there() && entry.mode != git::MODULE;
            Ok(if is_file { git::contents(top, &[&entry.object])?.pop().flatten() } else { None })
        };
        let Some(new) = read(&d.new)? else { continue };
        if !snapshot::new_secrets(&d.path, read(&d.old)?.as_deref(), &new, said_of(no_secret, &d.path)).is_empty() {
            let message = format!("{} got a secret while it was committed.{NOTHING}", d.path);
            return Err(refused(CommitRefusal::SecretAdded, Some(&d.path), message));
        }
    }
    Ok(())
}

/// What is left of a try that failed.
struct Rest {
    /// Commits that could not be taken back.
    commits: usize,
    /// What was staged is staged as before.
    staged: bool,
}

/// Takes back the commits so far and stages what was staged before. One that fails does not keep the
/// other from being tried.
fn take_back(repo: &Repo, top: &Path, plan: &OwnCommitPlan, made: &[String], index: Option<&[u8]>) -> Rest {
    let mut commits = made.len();
    for commit in made.iter().rev() {
        if let Err(e) = repo.undo_commit(commit) {
            tracing::warn!("taking back a commit: {}", secrets::mask(&e.message));
            break;
        }
        commits -= 1;
    }
    let stage = || -> IdeResult<()> {
        let Some(index) = index else { return Ok(()) };
        folder::put_index(top, index)?;
        if commits == 0 {
            return Ok(());
        }
        // Of a file in a commit that stays, the old entry would stage taking the change back again.
        let stay = git::differences(top, &["--no-renames", &plan.head, "HEAD", "--"], None)?;
        for some in stay.chunks(COMPARED) {
            let mut args = vec!["--literal-pathspecs", "reset", "-q", "--"];
            args.extend(some.iter().map(|d| d.path.as_str()));
            git::text(top, &args)?;
        }
        Ok(())
    };
    let staged = stage().map_err(|e| tracing::warn!("staging again: {}", secrets::mask(&e.message))).is_ok();
    Rest { commits, staged }
}

/// Why it failed, and what is left of it.
fn ended(e: IdeError, rest: Rest) -> IdeError {
    if rest.commits == 0 && rest.staged {
        return e;
    }
    let commits = match rest.commits {
        0 => None,
        1 => Some("1 commit stays on the branch.".to_owned()),
        n => Some(format!("{n} commits stay on the branch.")),
    };
    let staged = (!rest.staged).then(|| "What was staged before could not be staged again.".to_owned());
    let said: Vec<String> = commits.into_iter().chain(staged).collect();
    // Nobody may take it for a try that left nothing behind: not by its reason, nor as one they stopped.
    let kind = if e.kind == ErrorKind::Cancelled { ErrorKind::Unavailable } else { e.kind };
    let why = e.message.trim_end();
    let why = if rest.commits > 0 { why.strip_suffix(NOTHING).unwrap_or(why) } else { why };
    IdeError::new(kind, format!("{why}\n{}", said.join(" ")))
}

/// Takes back commits [`create`] made, given oldest first. The files stay as they are.
pub async fn undo(host: &Arc<Host>, window: &str, commits: Vec<String>) -> IdeResult<()> {
    let work = async {
        let project = host.project(window)?;
        project.require_trust()?;
        blocking(move || {
            let last = commits.last().ok_or_else(|| IdeError::invalid("Name the commits to take back."))?;
            let root = repo_where(&project, |r| r.head().is_ok_and(|(_, h)| h.as_ref() == Some(last)))?;
            let root = root.ok_or_else(not_last)?;
            let _held = project.lsp.hold_watched_files();
            project.with_repo_recorded(Some(&root), None, |repo| undo_in(repo, &commits))
        })
        .await
    };
    erase(work).await.map_err(told)
}

fn not_last() -> IdeError {
    IdeError::new(ErrorKind::OutOfSync, "These commits are not the last ones any more, so they stay.")
}

fn undo_in(repo: &Repo, commits: &[String]) -> IdeResult<()> {
    let top = repo.root().to_path_buf();
    let mut at = git::head(&top)?;
    for commit in commits.iter().rev() {
        if *commit != at {
            return Err(not_last());
        }
        let parents = git::text(&top, &["rev-parse", &format!("{commit}^@")])?;
        if parents.is_empty() || parents.contains('\n') {
            return Err(not_last());
        }
        at = parents;
    }
    let Some(first) = commits.first() else { return Ok(()) };
    let remote =
        git::text(&top, &["for-each-ref", "--count=1", "--format=%(refname)", "--contains", first, "refs/remotes/"])?;
    if !remote.is_empty() {
        return Err(IdeError::invalid("These commits are pushed and stay as they are."));
    }
    let changed = git::differences(&top, &["--no-renames", &at, "HEAD", "--"], None)?;
    for commit in commits.iter().rev() {
        repo.undo_commit(commit)?;
    }
    // Taking a commit back leaves its files staged.
    for some in changed.chunks(COMPARED) {
        let mut args = vec!["--literal-pathspecs", "reset", "-q", "--"];
        args.extend(some.iter().map(|d| d.path.as_str()));
        git::text(&top, &args)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::tests::{Scripted, fake_key, git_in, write};
    use super::*;
    use ide_factory::{CommitFallback, LeftReason};

    const BASE: &[(&str, &str)] = &[("src/order.ts", "one\ntwo\nthree\n"), ("src/menu.ts", "soup\n")];

    fn checkout() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let top = ide_core::canonicalize(dir.path()).unwrap();
        git_in(&top, &["init", "-q", "-b", "main"]);
        git_in(&top, &["config", "user.name", "Ida Holm"]);
        git_in(&top, &["config", "user.email", "ida@orders.example"]);
        git_in(&top, &["config", "commit.gpgSign", "false"]);
        git_in(&top, &["config", "core.hooksPath", ".git/hooks"]);
        for (path, text) in BASE {
            write(&top, path, text);
        }
        git_in(&top, &["add", "-A"]);
        git_in(&top, &["commit", "-q", "-m", "Start the orders"]);
        (dir, top)
    }

    fn all(paths: &[&str]) -> BTreeSet<String> {
        paths.iter().map(|p| (*p).to_owned()).collect()
    }

    async fn planned(top: &Path, paths: &[&str], answers: &[&str]) -> IdeResult<OwnCommitPlan> {
        let ask = Scripted::new(answers);
        plan_at(&ask, top.to_path_buf(), all(paths), CommitRules::default(), &CancellationToken::new()).await
    }

    fn make(top: &Path, plan: &OwnCommitPlan) -> IdeResult<OwnCommitDone> {
        let repo = Repo::discover(top)?.unwrap();
        // As a trusted project has it. Without this Git runs no hook at all.
        repo.set_execution_allowed(true);
        let encoding = |_: &Path| -> IdeResult<ide_vcs::TextEncoding> { Ok(encoding_rs::UTF_8.into()) };
        create_in(&repo, plan, &encoding, &CancellationToken::new())
    }

    /// What the page reads of a refusal.
    fn why(error: &IdeError) -> (CommitRefusal, Option<&str>) {
        match &error.data {
            Some(ErrorData::CommitRefused { why, file }) => (*why, file.as_deref()),
            other => panic!("{error}: {other:?}"),
        }
    }

    const TWO: &str = r#"{ "commits": [
        { "subject": "Count the orders", "files": ["src/order.ts"] },
        { "subject": "Offer a salad", "files": ["src/menu.ts"] } ] }"#;

    #[tokio::test]
    async fn own_changes_become_commits_and_go_back() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\ntwo\nthree\n");
        // Partly staged: the commit takes the file as it is.
        git_in(&top, &["add", "src/order.ts"]);
        write(&top, "src/order.ts", "ONE\ntwo\nTHREE\n");
        write(&top, "src/menu.ts", "soup\nsalad\n");
        write(&top, "notes.txt", "mine\n");
        git_in(&top, &["add", "notes.txt"]);
        let before = git_in(&top, &["ls-files", "-s"]);
        let plan = planned(&top, &["src/order.ts", "src/menu.ts"], &[TWO]).await.unwrap();
        assert_eq!(git_in(&top, &["ls-files", "-s"]), before, "planning writes nothing");
        assert!(plan.commits.len() == 2 && plan.left.is_empty());

        let done = make(&top, &plan).unwrap();
        assert_eq!(git_in(&top, &["log", "--format=%s", "-2"]), "Offer a salad\nCount the orders");
        assert_eq!(git_in(&top, &["show", "HEAD:src/order.ts"]), "ONE\ntwo\nTHREE");
        assert_eq!(git_in(&top, &["status", "--porcelain"]), "A  notes.txt", "what was not chosen stays staged");

        let repo = Repo::discover(&top).unwrap().unwrap();
        undo_in(&repo, &done.commits).unwrap();
        assert_eq!(git_in(&top, &["rev-parse", "HEAD"]), plan.head);
        assert_eq!(std::fs::read_to_string(top.join("src/order.ts")).unwrap(), "ONE\ntwo\nTHREE\n");
        assert_eq!(git_in(&top, &["diff", "--cached", "--name-only"]), "notes.txt");
    }

    #[tokio::test]
    async fn a_plan_holds_only_for_what_was_read() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\n");
        write(&top, "src/menu.ts", "salad\n");
        let plan = planned(&top, &["src/order.ts", "src/menu.ts"], &[TWO]).await.unwrap();
        write(&top, "src/menu.ts", "bread\n");
        let error = make(&top, &plan).unwrap_err();
        assert_eq!((error.kind, why(&error)), (ErrorKind::OutOfSync, (CommitRefusal::ChangedSincePlan, None)));
        write(&top, "src/menu.ts", "salad\n");
        git_in(&top, &["commit", "-q", "--allow-empty", "-m", "Meanwhile"]);
        let head = git_in(&top, &["rev-parse", "HEAD"]);
        assert_eq!(make(&top, &plan).unwrap_err().kind, ErrorKind::OutOfSync);
        assert_eq!(git_in(&top, &["rev-parse", "HEAD"]), head);
    }

    #[tokio::test]
    async fn pushed_commits_are_not_taken_back() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\n");
        let plan = planned(&top, &["src/order.ts"], &["no answer", "none either"]).await.unwrap();
        let done = make(&top, &plan).unwrap();
        git_in(&top, &["update-ref", "refs/remotes/origin/main", "HEAD"]);
        let repo = Repo::discover(&top).unwrap().unwrap();
        assert!(undo_in(&repo, &done.commits).unwrap_err().message.contains("pushed"));
        assert_eq!(git_in(&top, &["rev-parse", "HEAD"]), done.commits[0]);
        git_in(&top, &["update-ref", "-d", "refs/remotes/origin/main"]);
        git_in(&top, &["commit", "-q", "--allow-empty", "-m", "After it"]);
        assert_eq!(undo_in(&repo, &done.commits).unwrap_err().kind, ErrorKind::OutOfSync);
    }

    #[tokio::test]
    async fn a_secret_stays_out_and_nobody_is_named() {
        let (_dir, top) = checkout();
        let key = fake_key();
        write(&top, "src/order.ts", &format!("one\nconst token: string = \"{key}\";\n"));
        write(&top, "src/menu.ts", "salad\n");
        let plan = planned(&top, &["src/order.ts", "src/menu.ts"], &[TWO]).await.unwrap();
        assert_eq!(plan.commits.len(), 1);
        assert_eq!((plan.left[0].reason, plan.left[0].can_discard), (LeftReason::Secret, false));
        assert!(!serde_json::to_string(&plan).unwrap().contains(&key));
    }

    /// What the page sends after "Not a Secret": the file is in a commit, and stays in `left` with
    /// the answer.
    fn marked(mut plan: OwnCommitPlan, path: &str) -> OwnCommitPlan {
        let file = plan.left.iter_mut().find(|l| l.file.path == path).unwrap();
        assert_eq!((file.reason, file.decision), (LeftReason::Secret, None));
        file.decision = Some(LeftDecision::Included);
        let file = file.file.clone();
        plan.commits[0].files.push(file);
        plan
    }

    fn line_with(value: &str) -> String {
        format!("const token: string = \"{value}\";\n")
    }

    #[tokio::test]
    async fn a_file_the_person_says_holds_no_secret_goes_in() {
        let (_dir, top) = checkout();
        let key = fake_key();
        write(&top, "src/order.ts", &line_with(&key));
        write(&top, "src/menu.ts", "salad\n");
        let plan = planned(&top, &["src/order.ts", "src/menu.ts"], &[TWO]).await.unwrap();
        let sent = marked(plan.clone(), "src/order.ts");

        // Without their answer it is refused.
        let mut silent = sent.clone();
        silent.left[0].decision = None;
        let mut gone = sent.clone();
        gone.left.clear();
        for plan in [silent, gone] {
            let error = make(&top, &plan).unwrap_err();
            assert_eq!(why(&error), (CommitRefusal::SecretUnanswered, Some("src/order.ts")));
            assert_eq!(git_in(&top, &["rev-parse", "HEAD"]), plan.head);
        }

        let done = make(&top, &sent).unwrap();
        assert_eq!(git_in(&top, &["status", "--porcelain"]), "");
        for said in [serde_json::to_string(&sent).unwrap(), serde_json::to_string(&done).unwrap()] {
            assert!(!said.contains(&key));
        }
    }

    #[tokio::test]
    async fn a_refusal_about_no_file_says_why_too() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\n");
        let good = planned(&top, &["src/order.ts"], &[]).await.unwrap();
        let key = ["AKIA", "Q7WZK2MX", "9TRB4LND"].concat();
        let empty = OwnCommitPlan { commits: vec![], ..good.clone() };
        let author = OwnCommitPlan { author: Some(format!("{key} <ida@orders.example>")), ..good.clone() };
        let mut message = good.clone();
        message.commits[0].body = Some(format!("It opens with {key}"));
        for (plan, reason) in [
            (empty, CommitRefusal::NothingToCommit),
            (author, CommitRefusal::SecretInAuthor),
            (message, CommitRefusal::SecretInMessage),
        ] {
            let error = make(&top, &plan).unwrap_err();
            assert_eq!(why(&error), (reason, None));
            assert!(!serde_json::to_string(&error).unwrap().contains(&key));
            assert_eq!(git_in(&top, &["rev-parse", "HEAD"]), good.head);
        }
    }

    #[tokio::test]
    async fn no_secret_is_said_of_one_finding_in_one_file() {
        let (_dir, top) = checkout();
        let (key, other) = (fake_key(), fake_key().chars().rev().collect::<String>());
        write(&top, "src/order.ts", &format!("{}{}", line_with(&key), line_with(&other)));
        write(&top, "src/menu.ts", &line_with(&key));
        write(&top, "src/card.ts", "salad\n");
        let answer = r#"{ "commits": [{ "subject": "Offer a salad",
            "files": ["src/order.ts", "src/menu.ts", "src/card.ts"] }] }"#;
        let plan = planned(&top, &["src/order.ts", "src/menu.ts", "src/card.ts"], &[answer]).await.unwrap();
        assert_eq!((plan.commits[0].files.len(), plan.left.len()), (1, 2));

        // They saw one of the two.
        let mut one = marked(plan.clone(), "src/order.ts");
        let file = one.left.iter_mut().find(|l| l.file.path == "src/order.ts").unwrap();
        assert_eq!(file.secrets.len(), 2);
        file.secrets.truncate(1);
        // They said it of one file, and the other one has the same value.
        let mut both = marked(plan.clone(), "src/order.ts");
        let menu = both.left.iter().find(|l| l.file.path == "src/menu.ts").unwrap().file.clone();
        both.commits[0].files.push(menu);
        for (plan, file) in [(one, "src/order.ts"), (both, "src/menu.ts")] {
            let error = make(&top, &plan).unwrap_err();
            assert_eq!(why(&error), (CommitRefusal::SecretUnanswered, Some(file)));
            assert_eq!(error.message, format!("{file} holds a secret. Leave it out."));
            assert_eq!(git_in(&top, &["rev-parse", "HEAD"]), plan.head);
        }

        // A value that came after they looked.
        let sent = marked(plan, "src/order.ts");
        write(&top, "src/order.ts", &line_with(&other.to_uppercase()));
        assert_eq!(make(&top, &sent).unwrap_err().kind, ErrorKind::OutOfSync);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_hook_cannot_add_a_secret_to_a_marked_file_or_tell_the_value() {
        let (_dir, top) = checkout();
        let (key, other) = (fake_key(), fake_key().chars().rev().collect::<String>());
        write(&top, "src/order.ts", &line_with(&key));
        write(&top, "src/menu.ts", "salad\n");
        let plan = planned(&top, &["src/order.ts", "src/menu.ts"], &[TWO]).await.unwrap();
        let sent = marked(plan, "src/order.ts");
        let hooks = top.join(".git/hooks");

        super::super::tests::hook(&hooks, "pre-commit", "cat src/order.ts; exit 1");
        let by_hook = told(make(&top, &sent).unwrap_err());
        assert!(by_hook.data.is_none() && !by_hook.message.contains(&key), "{by_hook}");

        let add = format!("echo '{}' >> src/order.ts; git add src/order.ts", line_with(&other).trim());
        super::super::tests::hook(&hooks, "pre-commit", &add);
        let error = told(make(&top, &sent).unwrap_err());
        assert_eq!(why(&error), (CommitRefusal::SecretAdded, Some("src/order.ts")), "the reason survives the masking");
        assert!(!serde_json::to_string(&error).unwrap().contains(&other), "{error}");
        assert_eq!(git_in(&top, &["rev-parse", "HEAD"]), sent.head);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_commit_that_fails_takes_the_earlier_ones_with_it() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\n");
        write(&top, "src/menu.ts", "salad\n");
        write(&top, "notes.txt", "mine\n");
        git_in(&top, &["add", "notes.txt", "src/menu.ts"]);
        let plan = planned(&top, &["src/order.ts", "src/menu.ts"], &[TWO]).await.unwrap();
        super::super::tests::hook(&top.join(".git/hooks"), "commit-msg", "if grep -q salad \"$1\"; then exit 1; fi");
        let staged = git_in(&top, &["ls-files", "-s"]);
        make(&top, &plan).unwrap_err();
        assert_eq!(git_in(&top, &["rev-parse", "HEAD"]), plan.head);
        assert_eq!(git_in(&top, &["ls-files", "-s"]), staged);
        assert_eq!(std::fs::read_to_string(top.join("src/menu.ts")).unwrap(), "salad\n");
    }

    #[tokio::test]
    async fn the_persons_author_and_date_are_on_every_commit() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\n");
        write(&top, "src/menu.ts", "salad\n");
        let mut plan = planned(&top, &["src/order.ts", "src/menu.ts"], &[TWO]).await.unwrap();
        plan.author = Some("Noor Bakr <noor@orders.example>".into());
        plan.author_date = Some("2026-03-02T09:30:00+02:00".into());
        make(&top, &plan).unwrap();
        let one = "Noor Bakr <noor@orders.example> 2026-03-02T09:30:00+02:00 Ida Holm";
        assert_eq!(git_in(&top, &["log", "--format=%an <%ae> %aI %cn", "-2"]), format!("{one}\n{one}"));
    }

    #[tokio::test]
    async fn an_author_or_date_that_cannot_be_used_makes_no_commit() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\n");
        write(&top, "src/menu.ts", "salad\n");
        git_in(&top, &["add", "src/menu.ts"]);
        let staged = git_in(&top, &["ls-files", "-s"]);
        let good = planned(&top, &["src/order.ts", "src/menu.ts"], &[TWO]).await.unwrap();
        let key = ["AKIA", "Q7WZK2MX", "9TRB4LND"].concat();
        let nobody = OwnCommitPlan { author: Some("Sam Okoro".into()), ..good.clone() };
        let never = OwnCommitPlan { author_date: Some("no such day".into()), ..good.clone() };
        let secret = OwnCommitPlan { author: Some(format!("{key} <ida@orders.example>")), ..good.clone() };
        for plan in [nobody, never, secret] {
            let error = make(&top, &plan).unwrap_err();
            assert!(!error.message.contains(&key));
            assert_eq!(git_in(&top, &["rev-parse", "HEAD"]), good.head);
            assert_eq!(git_in(&top, &["ls-files", "-s"]), staged);
        }
        // Blank is the same as none.
        make(&top, &OwnCommitPlan { author: Some(" ".into()), author_date: Some(String::new()), ..good }).unwrap();
        assert_eq!(git_in(&top, &["log", "--format=%an", "-2"]), "Ida Holm\nIda Holm");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn hooks_run_unless_the_person_leaves_them_out() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\n");
        write(&top, "src/menu.ts", "salad\n");
        let mut plan = planned(&top, &["src/order.ts", "src/menu.ts"], &[TWO]).await.unwrap();
        for name in ["pre-commit", "commit-msg"] {
            super::super::tests::hook(&top.join(".git/hooks"), name, "exit 1");
        }
        for run_hooks in [None, Some(true)] {
            plan.run_hooks = run_hooks;
            make(&top, &plan).unwrap_err();
            assert_eq!(git_in(&top, &["rev-parse", "HEAD"]), plan.head);
        }
        // As in the Commit window, only the hooks that can refuse are left out.
        super::super::tests::hook(&top.join(".git/hooks"), "post-commit", "echo ran >> .git/after");
        plan.run_hooks = Some(false);
        assert_eq!(make(&top, &plan).unwrap().commits.len(), 2);
        assert_eq!(git_in(&top, &["status", "--porcelain"]), "");
        assert_eq!(std::fs::read_to_string(top.join(".git/after")).unwrap(), "ran\nran\n");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn every_hook_runs_once_for_each_commit() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\n");
        write(&top, "src/menu.ts", "salad\n");
        let plan = planned(&top, &["src/order.ts", "src/menu.ts"], &[TWO]).await.unwrap();
        let names = ["pre-commit", "commit-msg", "post-commit"];
        for name in names {
            super::super::tests::hook(&top.join(".git/hooks"), name, &format!("echo {name} >> .git/after"));
        }
        make(&top, &plan).unwrap();
        let ran = std::fs::read_to_string(top.join(".git/after")).unwrap();
        assert_eq!(ran.lines().collect::<Vec<_>>(), [names, names].concat());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_hook_cannot_add_a_secret_to_a_message() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\n");
        write(&top, "src/menu.ts", "salad\n");
        let plan = planned(&top, &["src/order.ts", "src/menu.ts"], &[TWO]).await.unwrap();
        let add = format!("echo '{}' >> \"$1\"", line_with(&fake_key()).trim());
        super::super::tests::hook(&top.join(".git/hooks"), "commit-msg", &add);
        let error = told(make(&top, &plan).unwrap_err());
        assert_eq!(
            error.message,
            "The message of a commit got a secret while it was committed. Nothing was committed."
        );
        assert!(error.data.is_none());
        assert!(!serde_json::to_string(&error).unwrap().contains(&fake_key()));
        assert_eq!(git_in(&top, &["rev-parse", "HEAD"]), plan.head);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_commit_that_cannot_be_taken_back_is_told_with_the_reason_of_the_failure() {
        let (_dir, top) = checkout();
        for (path, text) in [("src/order.ts", "ONE\n"), ("src/menu.ts", "salad\n"), ("src/card.ts", "cash\n")] {
            write(&top, path, text);
        }
        write(&top, "notes.txt", "mine\n");
        git_in(&top, &["add", "notes.txt"]);
        let three = r#"{ "commits": [
            { "subject": "Count the orders", "files": ["src/order.ts"] },
            { "subject": "Offer a salad", "files": ["src/menu.ts"] },
            { "subject": "Take cash", "files": ["src/card.ts"] } ] }"#;
        let plan = planned(&top, &["src/order.ts", "src/menu.ts", "src/card.ts"], &[three]).await.unwrap();
        assert_eq!(plan.commits.len(), 3);
        let hooks = top.join(".git/hooks");
        let refuse = "if grep -q cash \"$1\"; then echo 'No cash today'; exit 1; fi";
        super::super::tests::hook(&hooks, "commit-msg", refuse);
        // The last commit goes back, and the one before it can't.
        let stay = format!(
            "[ \"$1\" = prepared ] || exit 0\nwhile read old new ref; do [ \"$new\" != {} ] || exit 1; done\nexit 0",
            plan.head
        );
        super::super::tests::hook(&hooks, "reference-transaction", &stay);

        let error = told(make(&top, &plan).unwrap_err());
        assert!(error.message.contains("No cash today"), "{error}");
        assert!(error.message.ends_with("\n1 commit stays on the branch."), "{error}");
        assert!(error.data.is_none());
        assert_eq!(git_in(&top, &["log", "--format=%s"]), "Count the orders\nStart the orders");
        assert_eq!(git_in(&top, &["diff", "--cached", "--name-only"]), "notes.txt", "it is staged as before");
        assert_eq!(std::fs::read_to_string(top.join("src/menu.ts")).unwrap(), "salad\n");
    }

    #[test]
    fn what_is_left_of_a_try_is_said() {
        let message = format!("src/order.ts got a secret.{NOTHING}");
        let secret = || refused(CommitRefusal::SecretAdded, Some("src/order.ts"), message.clone());
        let none = ended(secret(), Rest { commits: 0, staged: true });
        assert_eq!(none.message, "src/order.ts got a secret. Nothing was committed.");
        assert_eq!(why(&none).0, CommitRefusal::SecretAdded);
        let some = ended(secret(), Rest { commits: 2, staged: true });
        assert_eq!(some.message, "src/order.ts got a secret.\n2 commits stay on the branch.");
        assert!(some.data.is_none(), "the page has no sentence of its own for this");
        let stopped = ended(IdeError::cancelled(), Rest { commits: 0, staged: false });
        assert_ne!(stopped.kind, ErrorKind::Cancelled);
        assert!(stopped.message.ends_with("\nWhat was staged before could not be staged again."));
        assert_eq!(ended(IdeError::cancelled(), Rest { commits: 0, staged: true }).kind, ErrorKind::Cancelled);
    }

    #[tokio::test]
    async fn two_repositories_at_the_same_commit_are_refused() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\n");
        let plan = planned(&top, &["src/order.ts"], &[]).await.unwrap();
        let place = tempfile::tempdir().unwrap();
        let other = ide_core::canonicalize(place.path()).unwrap().join("orders");
        git_in(&top, &["clone", "-q", ".", other.to_str().unwrap()]);
        let repos = [&top, &other].map(|at| Repo::discover(at).unwrap().unwrap());
        let find = || only(repos.iter(), |r| is_at(r, &plan));

        let error = find().map(|r| r.map(|r| r.root().to_path_buf())).unwrap_err();
        assert_eq!((error.kind, why(&error)), (ErrorKind::InvalidInput, (CommitRefusal::TwoRepositories, None)));

        // On another branch it is another place, also at the same commit.
        git_in(&other, &["switch", "-q", "-c", "late-orders"]);
        assert_eq!(find().unwrap().map(Repo::root), Some(repos[0].root()));
        git_in(&top, &["switch", "-q", "-c", "early-orders"]);
        assert!(find().unwrap().is_none());
    }

    #[tokio::test]
    async fn one_commit_because_nobody_sorted_says_why() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\n");
        write(&top, "src/menu.ts", "salad\n");
        let paths = ["src/order.ts", "src/menu.ts"];
        for (why, wire) in [
            (CommitFallback::NotInstalled, "notInstalled"),
            (CommitFallback::NotSignedIn, "notSignedIn"),
            (CommitFallback::NoAnswer, "noAnswer"),
        ] {
            let ask = Scripted::silent(why);
            let none = CancellationToken::new();
            let plan = plan_at(&ask, top.clone(), all(&paths), CommitRules::default(), &none).await.unwrap();
            assert_eq!((plan.commits.len(), plan.fallback), (1, Some(why)));
            assert_eq!(serde_json::to_value(&plan).unwrap()["fallback"], wire);
        }
        let useless = planned(&top, &paths, &["no answer", "none either"]).await.unwrap();
        assert_eq!((useless.commits.len(), useless.fallback), (1, Some(CommitFallback::NoAnswer)));
        let second = planned(&top, &paths, &["no answer", TWO]).await.unwrap();
        assert_eq!((second.commits.len(), second.fallback), (2, None));
        let together = r#"{ "commits": [{ "subject": "Change the menu", "files": ["src/order.ts", "src/menu.ts"] }] }"#;
        let chosen = planned(&top, &paths, &[together]).await.unwrap();
        assert_eq!((chosen.commits.len(), chosen.fallback), (1, None), "one commit can be the answer");
    }

    #[tokio::test]
    async fn a_plan_without_the_newer_fields_is_still_read() {
        let (_dir, top) = checkout();
        write(&top, "src/order.ts", "ONE\n");
        let mut sent = serde_json::to_value(planned(&top, &["src/order.ts"], &[]).await.unwrap()).unwrap();
        for name in ["fallback", "author", "authorDate", "runHooks"] {
            assert!(sent.as_object_mut().unwrap().remove(name).is_some(), "{name}");
        }
        let plan: OwnCommitPlan = serde_json::from_value(sent).unwrap();
        assert_eq!((plan.fallback, plan.run_hooks), (None, None));
        assert_eq!(make(&top, &plan).unwrap().commits.len(), 1);
    }

    #[tokio::test]
    async fn a_renamed_file_is_one_change() {
        let (_dir, top) = checkout();
        std::fs::rename(top.join("src/menu.ts"), top.join("src/card.ts")).unwrap();
        let plan = planned(&top, &["src/menu.ts", "src/card.ts"], &["", ""]).await.unwrap();
        let file = &plan.commits[0].files[0];
        assert_eq!((file.path.as_str(), file.from.as_deref()), ("src/card.ts", Some("src/menu.ts")));
        make(&top, &plan).unwrap();
        assert_eq!(git_in(&top, &["status", "--porcelain"]), "");
    }
}
