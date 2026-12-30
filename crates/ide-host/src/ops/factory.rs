//! The software factory of the window's project (`crate::factory`, `ide-factory`).

use crate::Host;
use crate::factory::design::{
    self, DesignCaptureJob, DesignCaptureWanted, DesignCaptured, DesignDifferences, DesignDrawRequest, DesignDrawing,
    DesignDrawingOf, DesignRawFile, DesignRead,
};
use crate::factory::flow_runs::{self, FactoryFlowRun};
use crate::factory::models::{self, FactoryModels};
use crate::factory::push_check::{self, FactoryPushHold, FactoryPushTags};
use crate::factory::reading::copies;
use crate::factory::reading::githost::{self, NamedRepository};
use crate::factory::repositories::{self, RepositoryFound};
use crate::factory::resources::Places;
use crate::factory::work_history::{self, TicketWorkHistory};
use crate::factory::{
    blocking, committer, coverage, discovery, gate, has_branch, landing, reviewing, undo_start, versions, work_branches,
};
use base64::Engine as _;
use ide_command::command;
use ide_core::{CancellationToken, IdeError, IdeResult, IpcPath, RequestId};
use ide_coverage::CoverageSuite;
use ide_design::DesignFoundations;
use ide_factory::{
    Actor, CleanupReceipt, ConnectionEvidence, DesignApproveRequest, DesignApproved, DesignScheme, DesignScreen,
    DesignTakenBack, DesignVersion, Factory, FactoryAction, FactoryHost, FactoryKind, FactoryPaths, FactoryReceipt,
    FactoryRequest, FactorySnapshot, FirstCommitFile, Health, HostKind, MemoryHit, MemoryQuery, Network, OwnCommitDone,
    OwnCommitPlan, Proof, RepositoryId, RepositorySource, Retro, Setup, SetupCommand, SetupEdit, SetupLook, SetupStart,
    Skill, Standup, StandupRange, StartUndo, State, TaskCommentsRead, TaskDetail, TriedCommand, secrets,
};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// A recorded file, for showing it.
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FactoryProofData {
    pub mime: String,
    /// The content of a text file.
    pub text: Option<String>,
    /// Base64 of a picture or recording.
    pub base64: Option<String>,
    pub path: IpcPath,
}

/// A factory of this host, for Welcome.
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FactoryProject {
    pub root: IpcPath,
    pub title: String,
    pub paused: bool,
    pub running: u32,
    pub needs_you: u32,
}

/// What going back to a version would undo.
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FactoryRestorePreview {
    pub version: u32,
    /// Versions whose work would no longer be in the product.
    pub leaves_out: Vec<u32>,
    pub files: Vec<String>,
    /// Effects outside the project that a restore can't undo.
    pub cannot_undo: Vec<String>,
}

/// The branches the factory's own repository can be worked on from, and what a change of it is about.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FactoryBranches {
    pub main: Option<String>,
    /// The one that is checked out in the project's folder.
    pub here: Option<String>,
    /// Every other local one but those of the tasks, the newest first.
    pub others: Vec<String>,
    /// Open tasks that have begun and hold nothing of their own yet: they start over.
    pub untouched: Vec<u32>,
    /// Open tasks with work of their own: they finish on the present branch.
    pub under_way: Vec<u32>,
}

/// The work in a task's worktree before it is handed over.
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FactoryWorkDiff {
    /// The commit it started from.
    pub base: String,
    /// The unified diff from there to the files as they are now.
    pub diff: String,
}

/// The lines of a file a candidate adds or changes.
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FactoryChangedLines {
    /// From the top of the repository, as in its diff.
    pub path: String,
    /// 0-based.
    pub lines: Vec<u32>,
}

/// What the checks of a candidate covered.
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FactoryCoverage {
    /// Its paths are relative to the top of the repository.
    pub suite: CoverageSuite,
    pub changed: Vec<FactoryChangedLines>,
    /// The folder of the repository the project is in; empty at its top.
    pub folder: String,
    /// Who ran it last.
    pub by: String,
    #[specta(type = u32)]
    pub at_ms: f64,
}

/// What the product's own files need the whole record and Git for, with the places of the repository
/// that `of` finds in the record.
async fn from_git<T: Send + 'static>(
    host: &Arc<Host>,
    window: &str,
    of: impl FnOnce(&State) -> Option<RepositoryId> + Send + 'static,
    f: impl FnOnce(&Places, &State) -> IdeResult<T> + Send + 'static,
) -> IdeResult<T> {
    let home = host.factory.places(host, window)?;
    let state = host.factory.required(host, window).await?.read(State::clone).await?;
    host.blocking(move || f(&home.of(&state, of(&state).as_deref())?, &state)).await
}

/// The repository of a task, for [`from_git`].
fn of_task(task: u32) -> impl FnOnce(&State) -> Option<RepositoryId> + Send + 'static {
    move |s| s.tasks.get(&task)?.card.repository.clone()
}

/// It stopped between two looks at it.
fn not_running() -> IdeError {
    IdeError::unavailable("The factory of this project is not running here. Try again in a moment.")
}

/// Files are shown only up to this size; larger ones are opened by their path.
const SHOWN: u64 = 64 << 20;
/// The largest file the person can add to a message.
const ATTACHED: usize = 25 << 20;

/// The factory as the window shows it; `None` when the project has none.
#[command(trust = always)]
pub async fn factory_snapshot(host: &Arc<Host>, window: &str) -> IdeResult<Option<FactorySnapshot>> {
    match host.factory.of(host, window).await? {
        Some(factory) => {
            let root = host.factory.paths(host, window)?.root;
            let mut snapshot = factory.snapshot(discovery::of_project(host, &root)).await?;
            snapshot.outside = host.factory.outside(&root);
            host.factory.place_repositories(host, window, &factory, &mut snapshot).await?;
            Ok(Some(snapshot))
        }
        // Another tool may run this project's board: it is shown, not changed.
        None if host.project(window)?.light => Ok(None),
        None => host.factory.discovery().inspect(host, &host.factory.paths(host, window)?, false).await,
    }
}

#[command(trust = always)]
pub async fn factory_task(host: &Arc<Host>, window: &str, task: u32) -> IdeResult<TaskDetail> {
    let factory = host.factory.required(host, window).await?;
    let mut detail = factory.task(task).await?;
    let home = host.factory.places(host, window)?;
    let places = factory.read(move |s| home.of(s, of_task(task)(s).as_deref())).await?;
    host.blocking(move || {
        // A task shows without its flows rather than not at all.
        let flows = places.and_then(|at| flow_runs::of_task(&at.root, &at.data, &detail));
        detail.flows = flows.unwrap_or_else(|e| {
            tracing::warn!("reading the flows of #{task}: {}", e.message);
            Vec::new()
        });
        Ok(detail)
    })
    .await
}

/// The standup of today, or of an earlier day (`2026-12-22`) as it last was.
#[command(trust = always)]
pub async fn factory_standup(
    host: &Arc<Host>,
    window: &str,
    range: StandupRange,
    day: Option<String>,
) -> IdeResult<Standup> {
    let factory = host.factory.required(host, window).await?;
    factory.read(|s| ide_factory::standup::standup(s, range, day.as_deref(), crate::factory::now_ms())).await?
}

/// Reads the comments of a task in Jira and on its pull request again, for the person who opened
/// it. What can't be read is told; the comments known so far stay.
#[command(trust = trusted)]
pub async fn factory_read_comments(
    host: &Arc<Host>,
    window: &str,
    request: RequestId,
    task: u32,
) -> IdeResult<TaskCommentsRead> {
    let factory = host.factory.required(host, window).await?;
    let root = host.factory.paths(host, window)?.root;
    let cancel = host.begin_request(request);
    let read = crate::factory::comments::read(host, &root, &factory, task, &cancel).await;
    host.end_request(request);
    read
}

/// One change asked by the person at this window. What they do with a comment or a move of a ticket outside is done there before the record says so.
#[command(trust = trusted)]
pub async fn factory_act(host: &Arc<Host>, window: &str, request: FactoryRequest) -> IdeResult<FactoryReceipt> {
    let factory = host.factory.required(host, window).await?;
    act(host, &host.factory.paths(host, window)?, &factory, request).await
}

/// [`factory_act`] on the factory at `paths`, whether or not a window shows its project.
pub(crate) async fn act(
    host: &Arc<Host>,
    paths: &FactoryPaths,
    factory: &Factory,
    mut request: FactoryRequest,
) -> IdeResult<FactoryReceipt> {
    let root = &paths.root;
    if crate::factory::comments::goes_outside(&request.action) {
        let receipt = crate::factory::comments::carry_out(host, root, factory, request).await?;
        // The card of a review follows the threads of its pull request.
        if let Some(task) = receipt.task
            && factory.read(move |s| s.tasks.get(&task).is_some_and(|t| t.is_review())).await?
        {
            reviewing::refresh(host, factory, root, task).await;
        }
        return Ok(receipt);
    }
    if let Some(step) = crate::factory::on_word::undoes(factory, &request.action).await? {
        crate::factory::on_word::undo(host, root, factory, &request.action, &step).await?;
    }
    let drawn = crate::factory::is_design(&request.action);
    if let FactoryAction::DesignSampleAdd { spot, line } = &request.action {
        // Only this process knows what stands there.
        design::accept(factory, paths, spot, *line).await?;
        crate::factory::design_changed(factory, paths).await;
        let revision = factory.read(|s| s.revision).await?;
        return Ok(FactoryReceipt { revision, task: None, message: None, made: None, next: None, repeated: false });
    }
    let fills = matches!(request.action, FactoryAction::DesignBuiltBySet { .. });
    if let FactoryAction::StartReview { pull_request } = &request.action {
        reviewing::reviewable(host, root, *pull_request).await?;
    }
    let home = crate::factory::places_of(host, paths);
    let found = repositories::before_adding(host, &home, factory, &mut request.action).await?;
    if let FactoryAction::HandToTeam { task, .. } = &request.action
        && let Some(running) = host.factory.running(root)
        && let Err(e) = running.look_before_hand_over(*task).await
    {
        // It goes on from the commit the card has.
        tracing::info!("factory: reading the branch of #{task}: {}", e.message);
    }
    let own_files = match &request.action {
        FactoryAction::SetDelegation { delegation } => Some(delegation.own_files),
        _ => None,
    };
    // With the first repository beside home there are files about them.
    let knowledge = own_files.is_some()
        || matches!(
            request.action,
            FactoryAction::AddRepository { .. } | FactoryAction::ReadRepositories { .. } | FactoryAction::TakeIn { .. }
        );
    if let FactoryAction::SetBranch { branch } = &mut request.action {
        *branch = branch.trim().to_owned();
        may_work_from(host, root, factory, branch).await?;
    }
    committer::check(factory, &request.action).await?;
    if let FactoryAction::SetKind { kind } = &request.action
        && let Some(running) = host.factory.running(root)
        && let Some(refusal) = gate::proof_runs(&running)
    {
        let kind = kind.clone();
        if factory.read(move |s| s.kind != kind).await? {
            return Err(refusal);
        }
    }
    let puts_back = matches!(request.action, FactoryAction::DesignPutBack { .. });
    let receipt = if puts_back {
        design::put_back(factory, paths, request).await?
    } else {
        factory.act(Actor::Person, request).await?
    };
    // It is added by now, and says itself what is missing.
    if let (Some(found), Some(id)) = (found, &receipt.made)
        && let Err(e) = repositories::added(host, &home, factory, id, found).await
    {
        tracing::warn!("factory: what was found in {id}: {}", e.message);
    }
    // The choice is stored by now, whatever becomes of this.
    if let Some(own) = own_files {
        crate::factory::own_files_changed(paths, own).await;
    }
    if knowledge {
        let chosen = factory.read(|s| (s.delegation.own_files, s.delegation.knowledge_files)).await?;
        let root = paths.root.clone();
        if let Err(e) = blocking(move || landing::keep_knowledge(&root, chosen.0, chosen.1)).await {
            // It only shows them as changes.
            tracing::warn!("factory: the files about repositories: {}", e.message);
        }
    }
    if drawn {
        crate::factory::design_changed(factory, paths).await;
    }
    if fills && let Err(e) = design::filled(factory, paths).await {
        tracing::warn!("factory: the files of the design book: {}", e.message);
    }
    Ok(receipt)
}

/// Refuses a branch that is not there, and any other while a proof runs that began on the present one.
async fn may_work_from(host: &Arc<Host>, root: &Path, factory: &Factory, branch: &str) -> IdeResult<()> {
    let to = branch.to_owned();
    if factory.read(move |s| s.delegation.branch == to).await? {
        return Ok(());
    }
    let (at, name) = (root.to_path_buf(), branch.to_owned());
    if !blocking(move || has_branch(&at, &name)).await? {
        return Err(IdeError::not_found(format!("The branch {branch} does not exist")));
    }
    host.factory.running(root).and_then(|running| gate::proof_runs(&running)).map_or(Ok(()), Err)
}

/// What is in a repository the person thinks of adding, or was asked about. Nothing there is run or
/// changed. Whether work can land in one the factory knows is recorded.
#[command(trust = trusted)]
pub async fn factory_repository_look(
    host: &Arc<Host>,
    window: &str,
    request: RequestId,
    source: RepositorySource,
) -> IdeResult<RepositoryFound> {
    let factory = host.factory.required(host, window).await?;
    let home = host.factory.places(host, window)?;
    let cancel = host.begin_request(request);
    let found = repositories::look(host, &home, &factory, source, &cancel).await;
    host.end_request(request);
    let found = found?;
    if let Err(e) = repositories::note_look(&factory, &found).await {
        tracing::warn!("factory: what a look at {} found: {}", found.name, e.message);
    }
    Ok(found)
}

/// Tries the build and the tests of a repository in a copy of it, before the person agrees to the work
/// there. Refused where they don't trust its folder or nothing would hold the commands.
#[command(trust = trusted)]
pub async fn factory_repository_try(
    host: &Arc<Host>,
    window: &str,
    request: RequestId,
    repository: RepositoryId,
    build: Option<String>,
    tests: Option<String>,
) -> IdeResult<Vec<TriedCommand>> {
    let factory = host.factory.required(host, window).await?;
    let home = host.factory.places(host, window)?;
    let cancel = host.begin_request(request);
    let (build, tests) = (build.as_deref(), tests.as_deref());
    let tried = repositories::try_known(host, &home, &factory, &repository, build, tests, &cancel).await;
    host.end_request(request);
    tried
}

/// What the factory knows about its repositories and how they are connected.
#[command(trust = always)]
pub async fn factory_network(host: &Arc<Host>, window: &str) -> IdeResult<Network> {
    let factory = host.factory.required(host, window).await?;
    let root = host.factory.paths(host, window)?.root;
    let written = factory.written().await?;
    let (state, mut network) = factory.read(|s| (s.clone(), ide_factory::engine::network::network(s))).await?;
    if state.has_others() {
        let unreadable = move || Ok(ide_factory::network::files::unreadable(&root, &state, &written));
        network.unreadable = blocking(unreadable).await?;
    }
    Ok(network)
}

/// The lines behind a connection, as they are in the copies on this computer.
#[command(trust = always)]
pub async fn factory_connection_evidence(
    host: &Arc<Host>,
    window: &str,
    connection: String,
) -> IdeResult<ConnectionEvidence> {
    let factory = host.factory.required(host, window).await?;
    let root = host.factory.paths(host, window)?.root;
    copies::evidence_of(host, &root, &factory, &connection).await
}

/// The repositories of the Git host with `text` in their name, or the one at that address.
#[command(trust = trusted)]
pub async fn factory_repositories_named(
    host: &Arc<Host>,
    window: &str,
    request: RequestId,
    text: String,
) -> IdeResult<Vec<NamedRepository>> {
    let factory = host.factory.required(host, window).await?;
    let home = host.factory.places(host, window)?;
    let cancel = host.begin_request(request);
    let found = githost::named(host, &home, &factory, &text, &cancel).await;
    host.end_request(request);
    found
}

/// Starts reading the project's history (or thinking through an idea) for the one review.
#[command(trust = trusted)]
pub async fn factory_setup_start(host: &Arc<Host>, window: &str, start: SetupStart) -> IdeResult<Setup> {
    if host.factory.of(host, window).await?.is_some() {
        return Err(IdeError::invalid("This project already has a factory"));
    }
    let paths = host.factory.paths(host, window)?;
    host.factory.discovery().start(host, window, &paths, start).await
}

/// The review, continued after a restart; `None` when there is none. After the start it is still
/// answered, to look at, with when it was accepted.
#[command(trust = always)]
pub async fn factory_setup(host: &Arc<Host>, window: &str) -> IdeResult<Option<Setup>> {
    let (at, paths) = (host.clone(), host.factory.paths(host, window)?);
    host.blocking(move || at.factory.discovery().current(&paths)).await
}

/// One change of the person. An edit that names its card, file or command counts at any
/// `revision` while that is still there.
#[command(trust = trusted)]
pub async fn factory_setup_edit(host: &Arc<Host>, window: &str, revision: u32, edit: SetupEdit) -> IdeResult<Setup> {
    let (at, paths) = (host.clone(), host.factory.paths(host, window)?);
    host.blocking(move || at.factory.discovery().edit(&paths, revision, edit)).await
}

/// Stops reading. What was read stays for the next time.
#[command(trust = always)]
pub async fn factory_setup_cancel(host: &Arc<Host>, window: &str) -> IdeResult<()> {
    let (at, paths) = (host.clone(), host.factory.paths(host, window)?);
    host.blocking(move || at.factory.discovery().cancel(&paths)).await
}

/// What is in the project, before anything is read for a setup.
#[command(trust = always)]
pub async fn factory_setup_look(host: &Arc<Host>, window: &str) -> IdeResult<SetupLook> {
    discovery::look::look(host, window).await
}

/// Forgets what was read for a setup that has not started a factory.
#[command(trust = trusted)]
pub async fn factory_setup_forget(host: &Arc<Host>, window: &str) -> IdeResult<()> {
    discovery::look::forget(host, window).await
}

/// Runs the project's build or tests again in the setup's own copy. Answers at once; the results
/// arrive with the review.
#[command(trust = trusted)]
pub async fn factory_setup_try(host: &Arc<Host>, window: &str, which: Vec<SetupCommand>) -> IdeResult<()> {
    discovery::trying::again(host, window, which).await
}

/// Says something to the Lead about the plan. Answers at once; what the Lead says arrives with the
/// review.
#[command(trust = trusted)]
pub async fn factory_setup_ask(host: &Arc<Host>, window: &str, text: String) -> IdeResult<()> {
    discovery::talk::ask(host, window, text).await
}

/// The files a first commit would have, in a folder without a repository.
#[command(trust = always)]
pub async fn factory_setup_first_commit(host: &Arc<Host>, window: &str) -> IdeResult<Vec<FirstCommitFile>> {
    discovery::repository::first_commit(host, window).await
}

/// Makes the folder a repository, with `files` as its first commit.
#[command(trust = trusted)]
pub async fn factory_setup_repository(
    host: &Arc<Host>,
    window: &str,
    files: Vec<String>,
    message: String,
) -> IdeResult<()> {
    discovery::repository::create(host, window, files, message).await
}

/// Makes the folder of a new project a repository with an empty first commit, before a window opens it. Asked again it
/// changes nothing.
#[command(trust = outside_project)]
pub async fn factory_new_repository(host: &Arc<Host>, root: PathBuf) -> IdeResult<()> {
    discovery::begin_new(host, root).await
}

/// Accepts the review as read at `revision`: writes the agreement and starts the factory. With
/// `without_tasks` no task is started and the Lead is asked for nothing; the person chooses or creates tasks later.
#[command(trust = trusted)]
pub async fn factory_activate(host: &Arc<Host>, window: &str, revision: u32, without_tasks: bool) -> IdeResult<()> {
    host.factory.activate(host, window, revision, without_tasks).await
}

/// What undoing the start would remove and what stays. Changes nothing.
#[command(trust = always)]
pub async fn factory_undo_start_preview(host: &Arc<Host>, window: &str) -> IdeResult<StartUndo> {
    undo_start::preview(host, window).await
}

/// Takes the start back, as long as nothing is finished and nothing has left the project.
#[command(trust = trusted)]
pub async fn factory_undo_start(host: &Arc<Host>, window: &str) -> IdeResult<()> {
    undo_start::undo(host, window).await
}

/// Lets a start that waits at a limit go past it, this once.
#[command(trust = trusted)]
pub async fn factory_start_now(host: &Arc<Host>, window: &str, id: String) -> IdeResult<()> {
    host.factory.required(host, window).await?;
    let running = host.factory.running(&host.factory.paths(host, window)?.root).ok_or_else(not_running)?;
    gate::start_now(&running, &id).await
}

/// The kinds a factory here can have: the built-in ones and those the open project describes itself.
#[command(trust = always)]
pub async fn factory_kinds(host: &Arc<Host>, window: &str) -> IdeResult<Vec<FactoryKind>> {
    let Ok(paths) = host.factory.paths(host, window) else { return Ok(ide_factory::kinds::built_in()) };
    blocking(move || Ok(ide_factory::kinds::all(&paths.root))).await
}

/// Machines a factory can live on: this computer and the SSH hosts.
#[command(trust = always)]
pub async fn factory_hosts(host: &Arc<Host>) -> IdeResult<Vec<FactoryHost>> {
    let mut hosts = vec![discovery::this_host(host)];
    let saved = host.global_settings.effective().ssh.configs.clone();
    hosts.extend(saved.into_iter().map(|machine| FactoryHost {
        kind: HostKind::Server,
        name: machine.name.clone(),
        connected: false,
        as_of_ms: 0.0,
        enforces_limits: false,
        note: Some(format!("Open the project on {} to run its factory there", machine.name)),
        uncontained: None,
        machine: None,
    }));
    Ok(hosts)
}

#[command(trust = always)]
pub async fn factory_projects(host: &Arc<Host>) -> IdeResult<Vec<FactoryProject>> {
    let at = host.clone();
    let listed = host.blocking(move || Ok(at.factory.listed(&at))).await?;
    let project = |l: crate::factory::Listed| FactoryProject {
        root: IpcPath(l.root),
        title: l.title,
        paused: l.paused,
        running: l.running,
        needs_you: l.needs_you,
    };
    Ok(listed.into_iter().map(project).collect())
}

/// The design book as it is shown. Without the book when it is still the one called `known`.
#[command(trust = always)]
pub async fn factory_design(host: &Arc<Host>, window: &str, known: Option<String>) -> IdeResult<DesignRead> {
    match shown_designs(host, window).await? {
        (Some(source), paths) => design::read(source, &paths, known.as_deref()).await,
        (None, _) => Ok(design::no_book()),
    }
}

/// The book to look at. It is the project's files, so it is there before a factory was started and after it was
/// turned off; changing it goes through [`designs`].
async fn shown_designs(host: &Arc<Host>, window: &str) -> IdeResult<(Option<design::Source>, FactoryPaths)> {
    let paths = host.factory.paths(host, window)?;
    let source = match host.factory.of(host, window).await? {
        Some(factory) => Some(design::Source::Factory(factory)),
        None => design::Source::files(&paths).await?,
    };
    Ok((source, paths))
}

/// The window's factory, when it has one, for what also works before it is started.
async fn may_have(host: &Arc<Host>, window: &str) -> IdeResult<(Option<Factory>, FactoryPaths)> {
    Ok((host.factory.of(host, window).await?, host.factory.paths(host, window)?))
}

fn no_designs() -> IdeError {
    IdeError::not_found("The project has no design book")
}

async fn designs(host: &Arc<Host>, window: &str) -> IdeResult<(Factory, FactoryPaths)> {
    Ok((host.factory.required(host, window).await?, host.factory.paths(host, window)?))
}

/// One drawing of the design book as a whole still document.
#[command(trust = always)]
pub async fn factory_design_drawing(host: &Arc<Host>, window: &str, of: DesignDrawingOf) -> IdeResult<DesignDrawing> {
    let (source, paths) = shown_designs(host, window).await?;
    design::drawing(source.ok_or_else(no_designs)?, &paths, of).await
}

/// Earlier drawings of a state that this computer kept, the newest first.
#[command(trust = always)]
pub async fn factory_design_versions(host: &Arc<Host>, window: &str, spot: String) -> IdeResult<Vec<DesignVersion>> {
    let (source, _) = shown_designs(host, window).await?;
    design::versions(source.ok_or_else(no_designs)?, &spot).await
}

/// What a state changes of the built screen it was copied from.
#[command(trust = always)]
pub async fn factory_design_difference(host: &Arc<Host>, window: &str, spot: String) -> IdeResult<DesignDifferences> {
    let (source, paths) = shown_designs(host, window).await?;
    design::difference(source.ok_or_else(no_designs)?, &paths, &spot).await
}

/// Copies a frame, adds a state or brings an earlier drawing back.
#[command(trust = trusted)]
pub async fn factory_design_draw(host: &Arc<Host>, window: &str, draw: DesignDrawRequest) -> IdeResult<FactoryReceipt> {
    let (factory, paths) = designs(host, window).await?;
    design::drawn(&factory, &paths, draw).await
}

/// Who wants the designs of a group and why, in one sentence. Empty takes it away.
#[command(trust = trusted)]
pub async fn factory_design_story(host: &Arc<Host>, window: &str, group: String, story: String) -> IdeResult<()> {
    let (factory, paths) = may_have(host, window).await?;
    design::set_story(factory.as_ref(), &paths, group, story).await?;
    if factory.is_none() {
        host.factory.tell_without(host, &paths.root);
    }
    Ok(())
}

/// Which of a page's options is built, with what to change in it. Choosing again changes it. Needs no factory.
#[command(trust = trusted)]
pub async fn factory_design_choose(
    host: &Arc<Host>,
    window: &str,
    page: String,
    option: String,
    note: Option<String>,
) -> IdeResult<()> {
    let (factory, paths) = may_have(host, window).await?;
    design::choose(factory.as_ref(), &paths, page, option, note).await?;
    if factory.is_none() {
        host.factory.tell_without(host, &paths.root);
    }
    Ok(())
}

/// Makes designs user stories, all of them or none. Before the factory starts they are kept for it.
#[command(trust = trusted)]
pub async fn factory_design_approve(
    host: &Arc<Host>,
    window: &str,
    request: DesignApproveRequest,
) -> IdeResult<DesignApproved> {
    let (factory, paths) = may_have(host, window).await?;
    let approved = design::approve(factory.as_ref(), &paths, request).await?;
    if factory.is_none() {
        host.factory.tell_without(host, &paths.root);
    }
    Ok(approved)
}

/// Takes the story of an approval off the board, while nobody has begun it.
#[command(trust = trusted)]
pub async fn factory_design_take_back(host: &Arc<Host>, window: &str, approval: String) -> IdeResult<DesignTakenBack> {
    let (factory, paths) = may_have(host, window).await?;
    let taken = design::take_back(factory.as_ref(), &paths, approval).await?;
    if factory.is_none() {
        host.factory.tell_without(host, &paths.root);
    }
    Ok(taken)
}

/// Reads the colours, type and spacing of the project's code into the design book. Needs no factory.
#[command(trust = trusted)]
pub async fn factory_design_foundations(host: &Arc<Host>, window: &str) -> IdeResult<DesignFoundations> {
    let (factory, paths) = may_have(host, window).await?;
    let read = design::foundations(factory.as_ref(), &paths, &CancellationToken::new()).await?;
    if factory.is_none() {
        host.factory.tell_without(host, &paths.root);
    }
    Ok(read)
}

/// Asks the windows of this project to draw screens of the product as it is now, or to look for new ones.
/// Answers the job once a window has it.
#[command(trust = trusted)]
pub async fn factory_design_capture(host: &Arc<Host>, window: &str, wanted: DesignCaptureWanted) -> IdeResult<u32> {
    let (factory, paths) = designs(host, window).await?;
    design::asked(host, &factory, &paths, wanted).await
}

/// The job, for the first window that asks for it.
#[command(trust = trusted)]
pub async fn factory_design_capture_claim(
    host: &Arc<Host>,
    window: &str,
    job: u32,
) -> IdeResult<Option<DesignCaptureJob>> {
    Ok(design::claimed(&designs(host, window).await?.1, job))
}

/// Files of what was drawn, by their names in the drop.
#[command(trust = trusted)]
pub async fn factory_design_capture_put(
    host: &Arc<Host>,
    window: &str,
    job: u32,
    files: Vec<DesignRawFile>,
) -> IdeResult<()> {
    design::sent(&designs(host, window).await?.1, job, files).await
}

/// Takes what was sent into the design book. `scheme`: the one it was drawn in, where the book named none.
#[command(trust = trusted)]
pub async fn factory_design_capture_end(
    host: &Arc<Host>,
    window: &str,
    job: u32,
    found: Vec<DesignScreen>,
    problem: Option<String>,
    scheme: Option<DesignScheme>,
) -> IdeResult<DesignCaptured> {
    let (factory, paths) = designs(host, window).await?;
    design::ended(&factory, &paths, job, found, problem, scheme).await
}

#[command(trust = always)]
pub async fn factory_skills(host: &Arc<Host>, window: &str) -> IdeResult<Vec<Skill>> {
    host.factory.required(host, window).await?.read(|s| s.skills.clone()).await
}

#[command(trust = always)]
pub async fn factory_search(host: &Arc<Host>, window: &str, query: MemoryQuery) -> IdeResult<Vec<MemoryHit>> {
    host.factory.required(host, window).await?.read(|s| ide_factory::memory::search(s, &query)).await
}

#[command(trust = always)]
pub async fn factory_retros(host: &Arc<Host>, window: &str) -> IdeResult<Vec<Retro>> {
    host.factory.required(host, window).await?.read(|s| s.retros.clone()).await
}

/// Makes a retrospective of the work since `from_ms` (since the last one when `None`).
#[command(trust = trusted)]
pub async fn factory_retro_make(host: &Arc<Host>, window: &str, from_ms: Option<f64>) -> IdeResult<Retro> {
    let factory: Factory = host.factory.required(host, window).await?;
    factory.record(|c| ide_factory::engine::goal::look_back_now(c, from_ms)).await
}

/// What keeps going wrong in the project and what is done about it. `edges`: the borders of the
/// parts the numbers are wanted for, oldest first, as the person's calendar has them.
#[command(trust = always)]
pub async fn factory_health(host: &Arc<Host>, window: &str, edges: Vec<f64>) -> IdeResult<Health> {
    let now = crate::factory::now_ms();
    host.factory.required(host, window).await?.read(move |s| ide_factory::health::look(s, &edges, now)).await?
}

/// The models the agents of the team offer with this account, by what the agents say themselves: one that was not asked
/// lately is started once without a prompt. `again` asks anew.
#[command(trust = trusted)]
pub async fn factory_models(host: &Arc<Host>, window: &str, again: bool) -> IdeResult<Vec<FactoryModels>> {
    host.require_trust(window)?;
    models::of_team(host, window, again).await
}

#[command(trust = always)]
pub async fn factory_proof(host: &Arc<Host>, window: &str, digest: String) -> IdeResult<FactoryProofData> {
    let factory = host.factory.required(host, window).await?;
    let gone = || IdeError::not_found("This proof is no longer on this computer");
    let mime = factory.proof_info(&digest).await?.ok_or_else(gone)?.mime;
    let path = factory.proof_path(&digest).ok_or_else(gone)?;
    host.blocking(move || {
        if std::fs::metadata(&path)?.len() > SHOWN {
            return Ok(FactoryProofData { mime, text: None, base64: None, path: IpcPath(path) });
        }
        let is_text = mime.starts_with("text/") || mime.ends_with("json");
        let (text, base64) = match String::from_utf8(std::fs::read(&path)?) {
            Ok(text) if is_text => (Some(text), None),
            Ok(text) => (None, Some(base64::engine::general_purpose::STANDARD.encode(text))),
            Err(e) => (None, Some(base64::engine::general_purpose::STANDARD.encode(e.as_bytes()))),
        };
        Ok(FactoryProofData { mime, text, base64, path: IpcPath(path) })
    })
    .await
}

/// Everything a recorded run of a flow kept: `digest` is its proof.
#[command(trust = always)]
pub async fn factory_flow_run(host: &Arc<Host>, window: &str, digest: String) -> IdeResult<FactoryFlowRun> {
    let factory = host.factory.required(host, window).await?;
    let gone = || IdeError::not_found("This run is no longer on this computer");
    factory.proof_info(&digest).await?.ok_or_else(gone)?;
    let path = factory.proof_path(&digest).ok_or_else(gone)?;
    host.blocking(move || flow_runs::read(&path)).await
}

/// The unified diff of candidate `letter`, against its base or against another candidate.
#[command(trust = always)]
pub async fn factory_candidate_diff(
    host: &Arc<Host>,
    window: &str,
    task: u32,
    letter: String,
    against: Option<String>,
) -> IdeResult<String> {
    from_git(host, window, of_task(task), move |places, state| {
        let diff = versions::candidate_diff(places, state, task, &letter, against.as_deref())?;
        committer::masked_diff(&places.root, &diff)
    })
    .await
}

/// The unified diff of one commit of a task's sheet, or of everything that is not in one.
#[command(trust = always)]
pub async fn factory_sheet_diff(
    host: &Arc<Host>,
    window: &str,
    task: u32,
    commit: Option<String>,
) -> IdeResult<String> {
    host.factory.required(host, window).await?;
    let running = host.factory.running(&host.factory.paths(host, window)?.root).ok_or_else(not_running)?;
    let diff = committer::sheet_diff(&running, task, commit).await?;
    host.blocking(move || Ok(secrets::mask_diff(&diff))).await
}

/// Sorts the person's own changes at `paths` into commits. Nothing is committed yet.
#[command(trust = trusted)]
pub async fn factory_commit_plan(
    host: &Arc<Host>,
    window: &str,
    paths: Vec<String>,
    request: RequestId,
) -> IdeResult<OwnCommitPlan> {
    let cancel = host.begin_request(request);
    let plan = committer::own::plan(host, window, paths, &cancel).await;
    host.end_request(request);
    plan
}

/// Makes the commits of `plan`, as the person left it.
#[command(trust = trusted)]
pub async fn factory_commit_create(
    host: &Arc<Host>,
    window: &str,
    plan: OwnCommitPlan,
    request: RequestId,
) -> IdeResult<OwnCommitDone> {
    let cancel = host.begin_request(request);
    let done = committer::own::create(host, window, plan, &cancel).await;
    host.end_request(request);
    done
}

/// Takes back commits [`factory_commit_create`] made. The files stay as they are.
#[command(trust = trusted)]
pub async fn factory_commit_undo(host: &Arc<Host>, window: &str, commits: Vec<String>) -> IdeResult<()> {
    committer::own::undo(host, window, commits).await
}

/// Whether a push of the person would take along a secret from the branch of a task: `branch` is the
/// one that is checked out in `repo` when `None`, `commit` its newest. `tags` go along, or are all that
/// goes. Nothing is pushed.
#[command(trust = trusted)]
pub async fn factory_push_check(
    host: &Arc<Host>,
    window: &str,
    repo: Option<PathBuf>,
    branch: Option<String>,
    commit: Option<String>,
    tags: Option<FactoryPushTags>,
) -> IdeResult<Option<FactoryPushHold>> {
    push_check::check(host, window, push_check::Push { repo, branch, commit, tags }).await
}

/// What the worktree of a task changes so far, committed or not.
#[command(trust = always)]
pub async fn factory_work_diff(host: &Arc<Host>, window: &str, task: u32) -> IdeResult<FactoryWorkDiff> {
    from_git(host, window, of_task(task), move |places, state| {
        let root = &places.root;
        let work = versions::work_diff(root, state, task)?;
        let at = state.tasks.get(&task).and_then(|t| t.workspace.path.as_ref()).map_or(root, |p| &p.0);
        Ok(FactoryWorkDiff { diff: committer::masked_diff(at, &work.diff)?, ..work })
    })
    .await
}

/// What the factory's own repository can be worked on from ([`FactoryAction::SetBranch`]). Changes nothing.
#[command(trust = always)]
pub async fn factory_branches(host: &Arc<Host>, window: &str) -> IdeResult<FactoryBranches> {
    from_git(host, window, |_| None, work_branches).await
}

/// What the runs of candidate `letter` covered; `None` when none of them left a report.
#[command(trust = always)]
pub async fn factory_coverage(
    host: &Arc<Host>,
    window: &str,
    task: u32,
    letter: String,
) -> IdeResult<Option<FactoryCoverage>> {
    let factory = host.factory.required(host, window).await?;
    from_git(host, window, of_task(task), move |places, state| {
        coverage::of_candidate(places, state, task, &letter, |digest| factory.proof_path(digest))
    })
    .await
}

#[command(trust = always)]
pub async fn factory_restore_preview(host: &Arc<Host>, window: &str, version: u32) -> IdeResult<FactoryRestorePreview> {
    let of = move |s: &State| s.versions.iter().find(|v| v.number == version)?.repository.clone();
    from_git(host, window, of, move |places, state| versions::preview(places, state, version)).await
}

/// Reads the connected sources again, or only `source`; nothing is written to them.
#[command(trust = trusted)]
pub async fn factory_refresh_sources(host: &Arc<Host>, window: &str, source: Option<String>) -> IdeResult<()> {
    let paths = host.factory.paths(host, window)?;
    // The board of a project another tool runs is read again as a whole.
    if host.factory.of(host, window).await?.is_none()
        && host.factory.discovery().inspect(host, &paths, true).await?.is_some()
    {
        return Ok(());
    }
    let factory = host.factory.required(host, window).await?;
    if source.is_none() {
        host.factory.read_outside(&paths.root);
    }
    host.factory.discovery().refresh_source(host, window, &paths, &factory, source.as_deref()).await
}

/// Leaves a tracker out of the factory, so that nothing is asked of it and its cards leave the board,
/// or takes it back. Work that was begun stays either way.
#[command(trust = trusted)]
pub async fn factory_leave_out_source(host: &Arc<Host>, window: &str, source: String, out: bool) -> IdeResult<()> {
    let paths = host.factory.paths(host, window)?;
    let factory = host.factory.required(host, window).await?;
    host.factory.discovery().leave_out_source(&factory, source, out).await?;
    if !out {
        host.factory.read_outside(&paths.root);
    }
    Ok(())
}

/// Lets the factory go on in the background after this app has quit, and says where. An error
/// means that it can't, and that it stops with the app.
#[command(trust = trusted)]
pub async fn factory_keep_running(host: &Arc<Host>, window: &str) -> IdeResult<FactoryHost> {
    host.factory.keep_running(host, window).await
}

/// Stops the members at a saved step and turns the factory off. Its files and record stay.
#[command(trust = trusted)]
pub async fn factory_turn_off(host: &Arc<Host>, window: &str) -> IdeResult<()> {
    host.factory.turn_off(host, window).await
}

/// Whether a factory that was turned off can go on here.
#[command(trust = always)]
pub async fn factory_kept(host: &Arc<Host>, window: &str) -> IdeResult<bool> {
    let paths = host.factory.paths(host, window)?;
    Ok(Factory::kept(&paths).await?.is_some())
}

/// Where the record of a factory from an earlier OpenIDEA is kept as it was, after this one brought
/// it up to date. Answered once.
#[command(trust = always)]
pub async fn factory_upgraded(host: &Arc<Host>, window: &str) -> IdeResult<Option<IpcPath>> {
    let Some(factory) = host.factory.of(host, window).await? else { return Ok(None) };
    Ok(factory.take_upgrade().await?.map(IpcPath))
}

/// Turns the factory on again with its record; `fresh` sets that aside for a new setup.
#[command(trust = trusted)]
pub async fn factory_turn_on(host: &Arc<Host>, window: &str, fresh: bool) -> IdeResult<()> {
    host.factory.turn_on(host, window, fresh).await
}

/// Keeps a file or picture the person adds to a message.
#[command(trust = trusted)]
pub async fn factory_attach(host: &Arc<Host>, window: &str, name: String, base64: String) -> IdeResult<Proof> {
    let too_big =
        || IdeError::invalid("The file is larger than 25 MB. Add a smaller one, or name its path in the message.");
    if base64.len() / 4 * 3 > ATTACHED + 3 {
        return Err(too_big());
    }
    let factory = host.factory.required(host, window).await?;
    let bytes = host
        .blocking(move || {
            base64::engine::general_purpose::STANDARD
                .decode(base64.trim())
                .map_err(|_| IdeError::invalid("The file did not arrive whole. Add it again."))
        })
        .await?;
    if bytes.is_empty() {
        return Err(IdeError::invalid("The file is empty"));
    }
    if bytes.len() > ATTACHED {
        return Err(too_big());
    }
    let title = name.rsplit(['/', '\\']).next().unwrap_or_default().trim();
    let title = if title.is_empty() { "Attached file".to_owned() } else { title.to_owned() };
    crate::factory::attach(&factory, title, bytes).await
}

/// The sessions of a task as an OpenTelemetry trace (the JSON of OTLP).
#[command(trust = always)]
pub async fn factory_task_trace(host: &Arc<Host>, window: &str, task: u32) -> IdeResult<String> {
    let factory = host.factory.required(host, window).await?;
    let now = crate::factory::now_ms();
    factory
        .read(|s| match s.tasks.get(&task) {
            Some(task) => ide_factory::usage::trace(task, now),
            None => Err(IdeError::not_found(format!("There is no task #{task}"))),
        })
        .await?
}

/// The commits and pull requests for Jira ticket `ticket` with when each thing happened, however old.
/// `again` reads also what is settled anew. It asks the repository's host with the person's sign-in, as `ado_pr_threads`.
#[command(trust = trusted)]
pub async fn factory_ticket_work_history(
    host: &Arc<Host>,
    window: &str,
    ticket: String,
    again: bool,
) -> IdeResult<TicketWorkHistory> {
    let root = host.factory.paths(host, window)?.root;
    let state = host.factory.required(host, window).await?.read(State::clone).await?;
    work_history::read(host, &root, state, ticket, again).await
}

/// What cleaning up would remove and leave. Changes nothing.
#[command(trust = always)]
pub async fn factory_cleanup_preview(host: &Arc<Host>, window: &str) -> IdeResult<CleanupReceipt> {
    host.factory.cleanup_preview(host, window).await
}

/// The unified diff of an edit made by hand.
#[command(trust = always)]
pub async fn factory_edit_diff(host: &Arc<Host>, window: &str, edit: String) -> IdeResult<String> {
    // One that belongs to no task was made in the project itself.
    let wanted = edit.clone();
    let of = move |s: &State| of_task(s.edits.iter().find(|e| e.id == wanted)?.task?)(s);
    from_git(host, window, of, move |places, state| {
        let root = &places.root;
        let diff = versions::edit_diff(root, state, &edit)?;
        let at = state.edits.iter().find(|e| e.id == edit).map_or(root, |e| &e.worktree.0);
        committer::masked_diff(at, &diff)
    })
    .await
}

ide_command::domain!(
    factory: factory_snapshot,
    factory_task,
    factory_task_trace,
    factory_standup,
    factory_read_comments,
    factory_act,
    factory_repository_look,
    factory_repository_try,
    factory_network,
    factory_connection_evidence,
    factory_repositories_named,
    factory_setup_start,
    factory_setup,
    factory_setup_edit,
    factory_setup_cancel,
    factory_setup_look,
    factory_setup_forget,
    factory_setup_try,
    factory_setup_ask,
    factory_setup_first_commit,
    factory_setup_repository,
    factory_new_repository,
    factory_activate,
    factory_undo_start_preview,
    factory_undo_start,
    factory_start_now,
    factory_kinds,
    factory_hosts,
    factory_projects,
    factory_design,
    factory_design_drawing,
    factory_design_versions,
    factory_design_difference,
    factory_design_draw,
    factory_design_story,
    factory_design_choose,
    factory_design_approve,
    factory_design_take_back,
    factory_design_foundations,
    factory_design_capture,
    factory_design_capture_claim,
    factory_design_capture_put,
    factory_design_capture_end,
    factory_skills,
    factory_search,
    factory_retros,
    factory_retro_make,
    factory_health,
    factory_models,
    factory_proof,
    factory_flow_run,
    factory_candidate_diff,
    factory_sheet_diff,
    factory_commit_plan,
    factory_commit_create,
    factory_commit_undo,
    factory_push_check,
    factory_work_diff,
    factory_branches,
    factory_coverage,
    factory_restore_preview,
    factory_refresh_sources,
    factory_leave_out_source,
    factory_keep_running,
    factory_turn_off,
    factory_kept,
    factory_upgraded,
    factory_turn_on,
    factory_attach,
    factory_ticket_work_history,
    factory_cleanup_preview,
    factory_edit_diff,
);
