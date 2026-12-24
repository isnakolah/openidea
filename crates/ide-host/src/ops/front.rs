//! The front page of a project that is not open, for Welcome: where the person left off, what is
//! not committed, the last commits and what its factory does; and the plain answers that Welcome
//! can give that factory.
//!
//! Reading changes nothing: no window, no watcher, no index refresh, no lock an open window would
//! meet, no upgrade of a record. Git reads as in Restricted Mode, whether or not the project is
//! trusted, so nothing the repository names is run. Each part has its own time and its own failure.

use crate::Host;
use ide_command::command;
use ide_core::error::ErrorKind;
use ide_core::ipc_path::to_ipc;
use ide_core::{CancellationToken, IdeError, IdeResult, IpcPath, RequestId};
use ide_factory::{Decision, DecisionOption, FactoryAction, FactoryRequest, OwnWorkKind, State, TaskCard, TaskState};
use ide_vcs::{ChangeKind, FileStatus, Repo};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeMap;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

const FILES: usize = 5;
const COMMITS: usize = 3;
const WORK: usize = 5;
/// Of the files the caller names, so many are looked for at most.
const NAMED: usize = 40;

/// How long each part may take. A slow disk or a share that does not answer costs no more.
const FOLDER_TIME: Duration = Duration::from_millis(1500);
const FILES_TIME: Duration = Duration::from_millis(1000);
const CHANGES_TIME: Duration = Duration::from_millis(2000);
const COMMITS_TIME: Duration = Duration::from_millis(1500);
const FACTORY_TIME: Duration = Duration::from_millis(2000);

/// Threads that may be in one project's folder at a time: a disk that never answers keeps its own.
const AT_ONCE: usize = 12;

/// A project that is not open, at a glance.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFront {
    /// Of the files the caller named, the first that are still there, in the caller's order.
    pub files: Vec<FrontFile>,
    /// Git answered that the project is in a repository.
    pub is_repository: bool,
    /// `None` outside a repository, or when it could not be read ([`Self::problems`]).
    pub changes: Option<FrontChanges>,
    /// The newest first; empty before the first commit.
    pub commits: Vec<FrontCommit>,
    /// `None` when the project has no factory, it is off, or it could not be read ([`Self::problems`]).
    pub factory: Option<FrontFactory>,
    /// The parts that could not be read, each with why.
    pub problems: Vec<FrontProblem>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FrontFile {
    pub path: IpcPath,
    /// From the project's folder, with `/`.
    pub rel_path: String,
    /// Of an uncommitted change.
    pub status: Option<ChangeKind>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FrontChanges {
    /// All changed files in the project's folder; `files` has the first of them.
    pub total: u32,
    pub files: Vec<FrontFile>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FrontCommit {
    pub hash: String,
    pub short_hash: String,
    /// The first line of its message.
    pub subject: String,
    pub author: String,
    #[specta(type = u32)]
    pub time_ms: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FrontFactory {
    pub paused: bool,
    /// As in `FactoryProject`.
    pub running: u32,
    pub needs_you: u32,
    /// The question that waits longest.
    pub question: Option<FrontQuestion>,
    /// Tasks between their start and their end, as the board orders them; the first few.
    pub work: Vec<FrontTask>,
    /// Tasks that were finished since the person last looked; `None` when they never did.
    pub done_since: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FrontTask {
    pub id: u32,
    /// `CRT-733`, `PR 12`, `#42`.
    pub name: String,
    pub title: String,
    pub state: TaskState,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FrontQuestion {
    pub id: String,
    /// The answer names it, so that an older question is not answered.
    pub revision: u32,
    pub task: Option<u32>,
    /// Who asks, as people read it.
    pub by: String,
    pub question: String,
    pub options: Vec<DecisionOption>,
    /// Ids of the options that need the project's window: words of the person, a merge to take part
    /// in, a diff to read first. [`project_factory_act`] refuses them.
    pub in_window: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum FrontPart {
    Files,
    Changes,
    Commits,
    Factory,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum FrontReason {
    /// It took longer than a glance may: a very large repository, a slow disk.
    TooSlow,
    /// This account may not read it.
    NotAllowed,
    /// The factory was last run by a newer OpenIDEA.
    Newer,
    /// Damaged, or not understood. The log has the details.
    Unreadable,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FrontProblem {
    pub part: FrontPart,
    pub reason: FrontReason,
}

/// What Welcome can ask of a factory whose project is not open.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum ProjectFactoryAct {
    /// As `FactoryAction::Decide`, without words.
    Decide { decision: String, revision: u32, option: String },
    Resume,
}

/// The front page of the project at `path`. `open`: the files its saved editor session names, which
/// only the caller has, the most wanted first; those in the project that still exist come back.
/// Fails only when the folder itself is not there or does not answer, or when it is cancelled.
#[command(trust = outside_restricted)]
pub async fn project_front(
    host: &Arc<Host>,
    path: PathBuf,
    request: RequestId,
    #[default] open: Vec<PathBuf>,
) -> IdeResult<ProjectFront> {
    let cancel = host.begin_request(request);
    let front = read(host, path, open, &cancel).await;
    host.end_request(request);
    front
}

/// Answers a question of the factory of the project at `path`, or resumes it, without a window:
/// recorded as from the project's own ([`super::factory::factory_act`]). The project has to be
/// trusted. Answers with the factory as it is then.
#[command(trust = outside_restricted)]
pub async fn project_factory_act(
    host: &Arc<Host>,
    path: PathBuf,
    act: ProjectFactoryAct,
) -> IdeResult<FrontFactory> {
    let at = path.clone();
    let cancel = CancellationToken::new();
    let home = move |_: &CancellationToken| folder(&at).map(|root| crate::factory::main_checkout(&root));
    let root = within(&path, FOLDER_TIME, &cancel, home).await?;
    let (paths, factory) = host.factory.without_window(host, root).await?;
    let action = match act {
        ProjectFactoryAct::Resume => FactoryAction::Resume,
        ProjectFactoryAct::Decide { decision, revision, option } => {
            let (id, chosen) = (decision.clone(), option.clone());
            let refused = factory
                .read(move |s| s.decisions.iter().any(|d| d.id == id && needs_window(d, &chosen)))
                .await?;
            if refused {
                return Err(IdeError::invalid("Open the project to give this answer"));
            }
            FactoryAction::Decide { decision, revision, option, note: None }
        }
    };
    let request = FactoryRequest { id: uuid::Uuid::new_v4().simple().to_string(), action };
    super::factory::act(host, &paths, &factory, request).await?;
    factory.read(factory_front).await
}

async fn read(host: &Host, path: PathBuf, open: Vec<PathBuf>, cancel: &CancellationToken) -> IdeResult<ProjectFront> {
    let at = path.clone();
    let root = within(&path, FOLDER_TIME, cancel, move |_| folder(&at)).await?;

    let files = {
        let (path, root) = (path.clone(), root.clone());
        move |cancel: &CancellationToken| still_there(&path, &root, &open, cancel)
    };
    let changes = {
        let (path, root) = (path.clone(), root.clone());
        move |cancel: &CancellationToken| uncommitted(&path, &root, cancel)
    };
    let commits = {
        let root = root.clone();
        move |cancel: &CancellationToken| last_commits(&root, cancel)
    };
    let (files, changes, commits, factory) = tokio::join!(
        within(&path, FILES_TIME, cancel, files),
        within(&path, CHANGES_TIME, cancel, changes),
        within(&path, COMMITS_TIME, cancel, commits),
        glance(host, &path, root, cancel),
    );
    if cancel.is_cancelled() {
        return Err(IdeError::cancelled());
    }

    let mut problems = Vec::new();
    let files = part(files, FrontPart::Files, &mut problems).unwrap_or_default();
    let changes = part(changes, FrontPart::Changes, &mut problems).flatten();
    let commits = part(commits, FrontPart::Commits, &mut problems).flatten();
    let factory = part(factory, FrontPart::Factory, &mut problems).flatten();
    Ok(ProjectFront {
        files,
        is_repository: changes.is_some() || commits.is_some(),
        changes,
        commits: commits.unwrap_or_default(),
        factory,
        problems,
    })
}

/// What was read, or `None` with the reason noted.
fn part<T>(read: IdeResult<T>, part: FrontPart, problems: &mut Vec<FrontProblem>) -> Option<T> {
    let error = match read {
        Ok(read) => return Some(read),
        Err(error) => error,
    };
    tracing::info!("front page: {part:?}: {}", error.message);
    let reason = match error.kind {
        ErrorKind::TimedOut => FrontReason::TooSlow,
        ErrorKind::PermissionDenied => FrontReason::NotAllowed,
        ErrorKind::Unavailable if part == FrontPart::Factory => FrontReason::Newer,
        _ => FrontReason::Unreadable,
    };
    problems.push(FrontProblem { part, reason });
    None
}

// ---------------------------------------------------------------------------------------------
// Time

fn too_slow() -> IdeError {
    IdeError::new(ErrorKind::TimedOut, "The project's folder takes too long to answer")
}

/// The reads that are in each folder now, also those nobody waits for any more.
static READING: Mutex<BTreeMap<PathBuf, usize>> = Mutex::new(BTreeMap::new());

/// One read's place in [`READING`].
struct Seat(PathBuf);

impl Seat {
    fn take(folder: &Path) -> IdeResult<Self> {
        let mut reading = READING.lock();
        let taken = reading.entry(folder.to_path_buf()).or_default();
        if *taken >= AT_ONCE {
            return Err(too_slow());
        }
        *taken += 1;
        Ok(Self(folder.to_path_buf()))
    }
}

impl Drop for Seat {
    fn drop(&mut self) {
        let mut reading = READING.lock();
        if let Some(taken) = reading.get_mut(&self.0) {
            *taken -= 1;
            if *taken == 0 {
                reading.remove(&self.0);
            }
        }
    }
}

/// Runs blocking `work` in `folder` for `time` at most. `work` hears of the end of its time, and of
/// `cancel`, by the token it gets; nobody waits for one that does not listen.
async fn within<T: Send + 'static>(
    folder: &Path,
    time: Duration,
    cancel: &CancellationToken,
    work: impl FnOnce(&CancellationToken) -> IdeResult<T> + Send + 'static,
) -> IdeResult<T> {
    if cancel.is_cancelled() {
        return Err(IdeError::cancelled());
    }
    let seat = Seat::take(folder)?;
    let own = cancel.child_token();
    let token = own.clone();
    let done = tokio::task::spawn_blocking(move || {
        let _seat = seat;
        work(&token)
    });
    tokio::select! {
        biased;
        () = cancel.cancelled() => Err(IdeError::cancelled()),
        done = tokio::time::timeout(time, done) => match done {
            Ok(done) => done.unwrap_or_else(|e| Err(super::join_error(e))),
            Err(_) => {
                own.cancel();
                Err(too_slow())
            }
        },
    }
}

// ---------------------------------------------------------------------------------------------
// The folder, its files and Git

/// The project's folder without symlinks.
fn folder(path: &Path) -> IdeResult<PathBuf> {
    if !path.is_absolute() {
        return Err(IdeError::invalid("Only a project on this computer has a front page"));
    }
    let root = ide_core::canonicalize(path).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => {
            IdeError::not_found(format!("Project folder does not exist: {}", path.display()))
        }
        _ => e.into(),
    })?;
    if !root.is_dir() {
        return Err(IdeError::not_found(format!("Not a folder: {}", path.display())));
    }
    Ok(root)
}

/// `open` without what is gone or not in the project. Looks at the named files only.
fn still_there(
    path: &Path,
    root: &Path,
    open: &[PathBuf],
    cancel: &CancellationToken,
) -> IdeResult<Vec<FrontFile>> {
    let mut files: Vec<FrontFile> = Vec::new();
    for file in open.iter().take(NAMED) {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let Ok(rel) = file.strip_prefix(path).or_else(|_| file.strip_prefix(root)) else { continue };
        let inside = rel.components().all(|c| matches!(c, Component::Normal(_)));
        let rel_path = to_ipc(rel);
        if !inside || files.iter().any(|f| f.rel_path == rel_path) || !file.is_file() {
            continue;
        }
        files.push(FrontFile { path: path.join(rel).into(), rel_path, status: None });
        if files.len() == FILES {
            break;
        }
    }
    Ok(files)
}

/// The one word for a file that is changed in the index, the folder or both.
fn status_of(row: &FileStatus) -> Option<ChangeKind> {
    let kind = match (row.staged, row.unstaged) {
        (_, Some(kind @ (ChangeKind::Conflicted | ChangeKind::Deleted))) => Some(kind),
        (Some(kind), _) => Some(kind),
        (None, kind) => kind,
    };
    kind.filter(|k| *k != ChangeKind::Ignored)
}

/// The changes in the project's folder; `None` outside a repository.
fn uncommitted(path: &Path, root: &Path, cancel: &CancellationToken) -> IdeResult<Option<FrontChanges>> {
    let Some(repo) = Repo::discover(root)? else { return Ok(None) };
    // The project may be a folder of a larger repository.
    let top = ide_core::canonicalize(repo.root())?;
    let below = root.strip_prefix(&top).map(to_ipc).unwrap_or_default();
    let mut changes = FrontChanges { total: 0, files: Vec::new() };
    for row in repo.status_cancellable(cancel)? {
        let rel = if below.is_empty() {
            Some(row.rel_path.as_str())
        } else {
            row.rel_path.strip_prefix(below.as_str()).and_then(|rel| rel.strip_prefix('/'))
        };
        let (Some(rel), Some(status)) = (rel, status_of(&row)) else { continue };
        changes.total += 1;
        if changes.files.len() < FILES {
            changes.files.push(FrontFile {
                path: path.join(rel).into(),
                rel_path: rel.to_owned(),
                status: Some(status),
            });
        }
    }
    Ok(Some(changes))
}

/// `None` outside a repository.
fn last_commits(root: &Path, cancel: &CancellationToken) -> IdeResult<Option<Vec<FrontCommit>>> {
    let Some(repo) = Repo::discover(root)? else { return Ok(None) };
    let commits = repo.last_commits(COMMITS, cancel)?;
    let front = |c: ide_vcs::Commit| FrontCommit {
        hash: c.id,
        short_hash: c.short_id,
        subject: c.summary,
        author: c.author,
        time_ms: c.time_ms,
    };
    Ok(Some(commits.into_iter().map(front).collect()))
}

// ---------------------------------------------------------------------------------------------
// The factory

async fn glance(
    host: &Host,
    path: &Path,
    root: PathBuf,
    cancel: &CancellationToken,
) -> IdeResult<Option<FrontFactory>> {
    let home = within(path, FACTORY_TIME, cancel, move |_| Ok(crate::factory::main_checkout(&root))).await?;
    tokio::select! {
        biased;
        () = cancel.cancelled() => Err(IdeError::cancelled()),
        read = tokio::time::timeout(FACTORY_TIME, host.factory.glance(host, &home, factory_front)) => {
            read.unwrap_or_else(|_| Err(too_slow()))
        }
    }
}

/// Whether `option` can only be given where the project is open. The engine asks for words with
/// `changes`, and hands a merge to the person with `open`.
fn needs_window(d: &Decision, option: &str) -> bool {
    option == "changes" || option == "open" && d.id.starts_with("merge-") || d.diff.is_some()
}

/// What the board calls a task (`shared/names.ts`).
fn name_of(card: &TaskCard) -> String {
    let request = |id: u32| format!("PR {id}");
    if let Some(review) = &card.review {
        return request(review.pull_request);
    }
    let own = || {
        let own = card.own.as_ref()?;
        let (branch, pull_request) = (own.branch.clone(), own.pull_request.map(request));
        if own.kind == OwnWorkKind::PullRequest { pull_request.or(branch) } else { branch.or(pull_request) }
    };
    let jira = || card.external.as_ref().filter(|e| e.provider.eq_ignore_ascii_case("jira")).map(|e| e.label.clone());
    let mirrored = card.mirror.as_ref().map(|m| m.key.clone());
    mirrored
        .or_else(|| card.ticket.clone())
        .or_else(jira)
        .or_else(own)
        .unwrap_or_else(|| format!("#{}", card.id))
}

fn factory_front(s: &State) -> FrontFactory {
    let question = s.waiting().min_by(|a, b| a.asked_ms.total_cmp(&b.asked_ms)).map(|d| FrontQuestion {
        id: d.id.clone(),
        revision: d.revision,
        task: d.task,
        by: s.label(&d.by),
        question: d.question.clone(),
        options: d.options.clone(),
        in_window: d.options.iter().filter(|o| needs_window(d, &o.id)).map(|o| o.id.clone()).collect(),
    });
    let mut work: Vec<_> = s
        .tasks
        .values()
        .filter(|t| !t.is_aside() && !matches!(t.card.state, TaskState::Planned | TaskState::Done))
        .collect();
    // The team's own tasks before what the board only shows.
    work.sort_by(|a, b| {
        let (x, y) = (&a.card, &b.card);
        a.is_mirror()
            .cmp(&b.is_mirror())
            .then(x.state.cmp(&y.state))
            .then(x.since_ms.total_cmp(&y.since_ms))
            .then(x.id.cmp(&y.id))
    });
    let task = |card: &TaskCard| FrontTask {
        id: card.id,
        name: name_of(card),
        title: card.title.clone(),
        state: card.state,
    };
    let ended = |since: f64| {
        s.tasks.values().filter(|t| !t.is_mirror() && t.ended_ms().is_some_and(|at| at > since)).count() as u32
    };
    FrontFactory {
        paused: s.paused,
        running: s.members.iter().filter(|m| m.task.is_some()).count() as u32,
        needs_you: s.waiting().count() as u32,
        question,
        work: work.into_iter().take(WORK).map(|t| task(&t.card)).collect(),
        done_since: (s.seen_ms > 0.0).then(|| ended(s.seen_ms)),
    }
}

ide_command::domain!(front: project_front, project_factory_act);

#[cfg(test)]
mod tests;
