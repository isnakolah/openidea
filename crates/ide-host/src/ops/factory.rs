//! The software factory of the window's project (`crate::factory`, `ide-factory`).

use crate::Host;
use crate::factory::flow_runs::{self, FactoryFlowRun};
use crate::factory::{coverage, discovery, reviewing, versions};
use base64::Engine as _;
use ide_command::command;
use ide_core::{IdeError, IdeResult, IpcPath, RequestId};
use ide_coverage::CoverageSuite;
use ide_factory::{
    Actor, CleanupReceipt, DesignBook, Factory, FactoryAction, FactoryHost, FactoryKind, FactoryReceipt,
    FactoryRequest, FactorySnapshot, Health, HostKind, MemoryHit, MemoryQuery, Proof, Retro, Setup, SetupEdit,
    SetupStart, Skill, Standup, StandupRange, State, TaskCommentsRead, TaskDetail,
};
use serde::{Deserialize, Serialize};
use specta::Type;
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

/// What the product's own files need the whole record and Git for.
async fn from_git<T: Send + 'static>(
    host: &Arc<Host>,
    window: &str,
    f: impl FnOnce(&std::path::Path, &State) -> IdeResult<T> + Send + 'static,
) -> IdeResult<T> {
    let root = host.factory.paths(host, window)?.root;
    let state = host.factory.required(host, window).await?.read(State::clone).await?;
    host.blocking(move || f(&root, &state)).await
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
            Ok(Some(snapshot))
        }
        // Another tool may run this project's board: it is shown, not changed.
        None if host.project(window)?.light => Ok(None),
        None => host.factory.discovery().inspect(host, &host.factory.paths(host, window)?, false).await,
    }
}

#[command(trust = always)]
pub async fn factory_task(host: &Arc<Host>, window: &str, task: u32) -> IdeResult<TaskDetail> {
    let mut detail = host.factory.required(host, window).await?.task(task).await?;
    let paths = host.factory.paths(host, window)?;
    host.blocking(move || {
        // A task shows without its flows rather than not at all.
        detail.flows = flow_runs::of_task(&paths.root, &paths.data, &detail).unwrap_or_else(|e| {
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

/// The key an answer links its task to, when it is one.
fn linked_ticket(action: &FactoryAction) -> Option<String> {
    match action {
        FactoryAction::Decide { decision, option, note, .. } if decision.starts_with("ticket-") && option == "link" => {
            note.as_deref().map(str::trim).filter(|n| !n.is_empty()).map(str::to_owned)
        }
        _ => None,
    }
}

/// One change asked by the person at this window. A ticket it links is looked up in Jira first, and
/// what they do with a comment in Jira or on a pull request is done there before the record says so.
#[command(trust = trusted)]
pub async fn factory_act(host: &Arc<Host>, window: &str, request: FactoryRequest) -> IdeResult<FactoryReceipt> {
    let factory = host.factory.required(host, window).await?;
    if crate::factory::comments::goes_outside(&request.action) {
        let root = host.factory.paths(host, window)?.root;
        let receipt = crate::factory::comments::carry_out(host, &root, &factory, request).await?;
        // The card of a review follows the threads of its pull request.
        if let Some(task) = receipt.task
            && factory.read(move |s| s.tasks.get(&task).is_some_and(|t| t.is_review())).await?
        {
            reviewing::refresh(host, &factory, &root, task).await;
        }
        return Ok(receipt);
    }
    let drawn = crate::factory::is_design(&request.action);
    if let FactoryAction::StartReview { pull_request } = &request.action {
        let root = host.factory.paths(host, window)?.root;
        reviewing::reviewable(host, &root, *pull_request).await?;
    }
    let receipt = match linked_ticket(&request.action) {
        Some(key) => {
            let root = host.factory.paths(host, window)?.root;
            let ticket = crate::factory::review::find_ticket(host, &root, &key).await?;
            factory.link_ticket(Actor::Person, request, ticket).await?
        }
        None => factory.act(Actor::Person, request).await?,
    };
    if drawn {
        crate::factory::design_changed(&factory, &host.factory.paths(host, window)?).await;
    }
    Ok(receipt)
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

/// The open review, continued after a restart; `None` when none is open.
#[command(trust = always)]
pub async fn factory_setup(host: &Arc<Host>, window: &str) -> IdeResult<Option<Setup>> {
    let (at, paths) = (host.clone(), host.factory.paths(host, window)?);
    host.blocking(move || at.factory.discovery().current(&paths)).await
}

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

/// Accepts the review as read at `revision`: writes the agreement and starts the factory.
#[command(trust = trusted)]
pub async fn factory_activate(host: &Arc<Host>, window: &str, revision: u32) -> IdeResult<()> {
    host.factory.activate(host, window, revision).await
}

#[command(trust = always)]
pub async fn factory_kinds() -> IdeResult<Vec<FactoryKind>> {
    Ok(ide_factory::kinds::built_in())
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

#[command(trust = always)]
pub async fn factory_design(host: &Arc<Host>, window: &str) -> IdeResult<DesignBook> {
    host.factory.required(host, window).await?.read(|s| s.design.clone()).await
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
    let now = crate::factory::now_ms();
    factory
        .record(|c| {
            let from = from_ms.or_else(|| c.state.retros.iter().map(|r| r.to_ms).reduce(f64::max)).unwrap_or(0.0);
            let retro = ide_factory::retro::make(c.state, from, now)?;
            c.state.retros.push(retro.clone());
            Ok(retro)
        })
        .await
}

/// What keeps going wrong in the project and what is done about it. `edges`: the borders of the
/// parts the numbers are wanted for, oldest first, as the person's calendar has them.
#[command(trust = always)]
pub async fn factory_health(host: &Arc<Host>, window: &str, edges: Vec<f64>) -> IdeResult<Health> {
    let now = crate::factory::now_ms();
    host.factory.required(host, window).await?.read(move |s| ide_factory::health::look(s, &edges, now)).await?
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
    from_git(host, window, move |root, state| versions::candidate_diff(root, state, task, &letter, against.as_deref()))
        .await
}

/// What the worktree of a task changes so far, committed or not.
#[command(trust = always)]
pub async fn factory_work_diff(host: &Arc<Host>, window: &str, task: u32) -> IdeResult<FactoryWorkDiff> {
    from_git(host, window, move |root, state| versions::work_diff(root, state, task)).await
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
    let data = host.factory.paths(host, window)?.data;
    from_git(host, window, move |root, state| {
        coverage::of_candidate(root, &data, state, task, &letter, |digest| factory.proof_path(digest))
    })
    .await
}

#[command(trust = always)]
pub async fn factory_restore_preview(host: &Arc<Host>, window: &str, version: u32) -> IdeResult<FactoryRestorePreview> {
    from_git(host, window, move |root, state| versions::preview(root, state, version)).await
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

/// What cleaning up would remove and leave. Changes nothing.
#[command(trust = always)]
pub async fn factory_cleanup_preview(host: &Arc<Host>, window: &str) -> IdeResult<CleanupReceipt> {
    host.factory.cleanup_preview(host, window).await
}

/// An earlier content of a drawing or entry of the design book; `None` when it was not kept.
#[command(trust = always)]
pub async fn factory_design_version(host: &Arc<Host>, window: &str, digest: String) -> IdeResult<Option<String>> {
    let root = host.factory.paths(host, window)?.root;
    host.blocking(move || crate::factory::design::version(&root, &digest)).await
}

/// The unified diff of an edit made by hand.
#[command(trust = always)]
pub async fn factory_edit_diff(host: &Arc<Host>, window: &str, edit: String) -> IdeResult<String> {
    from_git(host, window, move |root, state| versions::edit_diff(root, state, &edit)).await
}

ide_command::domain!(
    factory: factory_snapshot,
    factory_task,
    factory_task_trace,
    factory_standup,
    factory_read_comments,
    factory_act,
    factory_setup_start,
    factory_setup,
    factory_setup_edit,
    factory_setup_cancel,
    factory_activate,
    factory_kinds,
    factory_hosts,
    factory_projects,
    factory_design,
    factory_skills,
    factory_search,
    factory_retros,
    factory_retro_make,
    factory_health,
    factory_proof,
    factory_flow_run,
    factory_candidate_diff,
    factory_work_diff,
    factory_coverage,
    factory_restore_preview,
    factory_refresh_sources,
    factory_keep_running,
    factory_turn_off,
    factory_kept,
    factory_turn_on,
    factory_attach,
    factory_cleanup_preview,
    factory_edit_diff,
    factory_design_version,
);
