//! One project's running factory: does what its changes ask of the host and tells it what came of
//! it.
//!
//! An effect may have happened already when it is handed out again, so every one is looked for
//! first: a session by its seat, a message by the mark in it, a workspace by its folder, a landing
//! by the trailer of its commit. Effects of one member, and everything that moves the branch, run
//! in the order they were made; the rest runs side by side.

use super::gate::{self, Gate};
use super::permit::{self, Ground};
use super::resources::{self, Places, Sampler};
use super::workspace::Standing;
use super::{
    FactoryService, Listed, brief, by_hand, comments, committer, design, erase, git, landing, looks, made, mirror,
    names, now_ms, prompts, quick, reading, review, reviewing, saved, serving, skills, sub_tasks, tools, undo_start,
    usage, versions, worked, workspace,
};
use crate::Host;
use crate::project::Project;
use futures::FutureExt as _;
use ide_agent::{
    AgentEntry, AgentEvent, AgentManager, AgentPrompt, AgentStatus, AgentTask, AgentTaskFactory, FactoryCall,
    Isolation, NewAgentTask,
};
use ide_core::error::ErrorKind;
use ide_core::event::{IdeEvent, NotifyLevel};
use ide_core::{CancellationToken, IdeError, IdeResult, IpcPath};
use ide_factory::files::{self, Commands};
use ide_factory::limits::{self, SpendReport};
use ide_factory::line::Start;
use ide_factory::repositories::elsewhere;
use ide_factory::setup::{leaves_out, source};
use ide_factory::state::{Effect, EffectKind, EffectOutcome, TaskRecord};
use ide_factory::{
    Actor, Change, DeliveryState, DesignBuiltBy, DesignShelf, Factory, FactoryAction, FactoryPaths, FactoryRequest,
    LandingMode, Member, MemberState, Message, MessageKind, Network, OutsideReading, PlanWindow, PullRequest,
    PullRequestState, RepositoryId, Role, StartKind, State, TaskState, WorkspaceState, engine, secrets,
};
use parking_lot::Mutex;
use std::collections::hash_map::Entry;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};
use tokio::sync::mpsc;

const SUBSCRIBER: &str = "__factory__";
const TICK: Duration = Duration::from_secs(5);
const MEASURE: Duration = Duration::from_secs(30);
/// The person hears of a line that nothing moves after this.
const NOTHING_MOVES_MS: f64 = 60_000.0;
const READ_SOURCES: Duration = Duration::from_secs(15 * 60);
/// After a reading that failed, so that a connection that came back is noticed.
const READ_AGAIN: Duration = Duration::from_secs(2 * 60);
const LOOK_FOR_EDITS: Duration = Duration::from_secs(60);
/// Open pull requests are read this often.
const READ_REVIEWS: Duration = Duration::from_secs(2 * 60);
/// The person's Jira tickets are read this often.
const READ_JIRA: Duration = Duration::from_secs(3 * 60);
/// The comments of open tasks, in Jira and on their pull requests, are read this often.
const READ_COMMENTS: Duration = Duration::from_secs(3 * 60);
/// A session has this long to begin its turn.
const TO_BEGIN: Duration = Duration::from_secs(180);
/// A turn that ends when its member is taken off or paused has this long to end by itself.
const TO_END: Duration = Duration::from_secs(engine::TO_END_SECONDS);
/// How soon an agent that was told to stop answers.
const CANCELLED: Duration = Duration::from_secs(5);
/// Turns that may end with the work still open before the member counts as stuck.
const REMINDERS: u32 = 2;
/// A session that failed goes on after these waits; the last one repeats. An outage of the
/// provider or the network passes by itself, so nobody is asked to do anything about it.
const AGAIN: [Duration; 6] = [
    Duration::from_secs(10),
    Duration::from_secs(30),
    Duration::from_secs(90),
    Duration::from_secs(5 * 60),
    Duration::from_secs(15 * 60),
    Duration::from_secs(30 * 60),
];
/// Failures in a row before somebody hears of it.
const PATIENCE: u32 = 6;
/// Work of this length says that what failed before is over.
const RECOVERED: Duration = Duration::from_secs(10 * 60);
/// A turn that says nothing for so long hangs; a tool may take longer before it answers.
const SILENT: Duration = Duration::from_secs(45 * 60);
const SILENT_TOOL: Duration = Duration::from_secs(90 * 60);
/// An agent that was told to stop and still runs after this is closed.
const DEAF: Duration = Duration::from_secs(2 * 60);
/// A provider that doesn't say when its limit ends is asked again after this.
const LIMIT_UNKNOWN_MS: f64 = 15.0 * 60_000.0;

/// What the host keeps about the session behind a member.
#[derive(Clone, Debug)]
struct Seated {
    session: String,
    status: AgentStatus,
    reminders: u32,
    recoveries: u32,
    /// The step the record has now.
    step: Option<String>,
    renewed: Option<Instant>,
    /// The last call it was told of came without its texts.
    is_withheld: bool,
    /// Goes on then: the usage limit of its provider was reached.
    limited_until: Option<f64>,
    /// Told on purpose to stop, so its end is nobody's failure.
    stopping: bool,
    /// When it is tried again after a failure, and what that was.
    again: Option<(Instant, String)>,
    failing: Option<String>,
    /// When its turn began, and when it was last heard of.
    began: Instant,
    heard: Instant,
    /// A tool of it is at work.
    in_tool: bool,
    /// Told to stop because it hung.
    stopped_at: Option<Instant>,
    /// Somebody waits for it to begin on a message, and hears by that when it fails.
    asked: bool,
    /// Its failure was heard that way.
    heard_failing: bool,
}

/// What came of a model the account does not allow.
struct Refused {
    /// The member has another one now.
    left: bool,
    /// Nobody knew it before.
    news: bool,
}

impl Seated {
    fn new(session: String) -> Self {
        Self {
            session,
            status: AgentStatus::Ready,
            reminders: 0,
            recoveries: 0,
            step: None,
            renewed: None,
            is_withheld: false,
            limited_until: None,
            stopping: false,
            again: None,
            failing: None,
            began: Instant::now(),
            heard: Instant::now(),
            in_tool: false,
            stopped_at: None,
            asked: false,
            heard_failing: false,
        }
    }

    /// What it needs now, when its agent `runs` a turn or doesn't.
    fn needs(&self, runs: bool, now: Instant) -> Need {
        let since = |at: Instant| now.saturating_duration_since(at);
        match (&self.again, self.stopped_at) {
            (Some((at, _)), _) if now >= *at => Need::Again,
            _ if !runs => Need::Nothing,
            (_, Some(at)) if since(at) >= DEAF => Need::Close,
            (_, None) if since(self.heard) >= if self.in_tool { SILENT_TOOL } else { SILENT } => Need::Stop,
            _ => Need::Nothing,
        }
    }

    fn well(&mut self) {
        self.recoveries = 0;
        self.failing = None;
        self.again = None;
    }
}

/// How the turn of a member that was told to stop ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum TurnEnd {
    ByItself,
    /// It took too long and was cancelled.
    Stopped,
    /// Cancelled, and its agent has not answered yet.
    StillRuns,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Need {
    Nothing,
    /// Its wait after a failure is over.
    Again,
    /// Its turn hangs.
    Stop,
    /// It doesn't hear that it should stop.
    Close,
}

pub struct Running {
    pub factory: Factory,
    /// Those of the factory's own project: for its files, its agents and its window. What a task does in
    /// its repository has the places of that one, see [`Self::places_of`].
    pub places: Places,
    /// [`Self::all_places`] as they were last read, for those who can't wait for the record.
    known_places: Mutex<Vec<(Option<RepositoryId>, Places)>>,
    /// Names the project in the seats of its sessions.
    pub key: String,
    /// What the factory starts waits here for room.
    pub gate: Arc<Gate>,
    host: Weak<Host>,
    runtime: tokio::runtime::Handle,
    pub(super) stop: CancellationToken,
    /// Names this run of the host in cost reports.
    run: String,
    seats: Mutex<BTreeMap<String, Seated>>,
    lanes: Mutex<HashMap<String, mpsc::UnboundedSender<Effect>>>,
    sampler: Arc<Mutex<Sampler>>,
    /// What each session uses, by task.
    watch: usage::Watch,
    /// Calls the hook let through on a grant, for the permission request of the same call.
    let_through: Mutex<HashMap<(String, String), Instant>>,
    events: mpsc::UnboundedSender<AgentEvent>,
    subscribed: Mutex<Weak<AgentManager>>,
    listed: Mutex<Option<Listed>>,
    works: bool,
    /// The share of the allowed cores a member's builds take, for agents that start from now on.
    env: Mutex<Vec<(String, String)>>,
    /// The process of each member's agent, where the agent tells.
    pids: Mutex<BTreeMap<String, u32>>,
    /// What was in no commit when a turn ended in a workspace: work of agents, not of the person.
    left: Mutex<HashMap<PathBuf, BTreeSet<String>>>,
    /// Whether [`Self::settle`] has looked since this process has the record.
    settled: tokio::sync::Mutex<bool>,
    /// What the person edited by hand in the workspace of each task, as the record has it.
    edited: Mutex<BTreeMap<u32, BTreeSet<String>>>,
    /// Held while the commits of a task are changed, merged or pushed, or its workspace is made.
    commits: Mutex<HashMap<u32, Arc<tokio::sync::Mutex<()>>>>,
    /// When the connected sources are read again.
    read_at: Mutex<Instant>,
    /// When the open pull requests are read again.
    reviewed_at: Mutex<Instant>,
    jira_at: Mutex<Instant>,
    /// How that went, when the project names a Jira site.
    outside: Mutex<Option<OutsideReading>>,
    comments_at: Mutex<Instant>,
    /// This process has the record and its factory something to do.
    busy: AtomicBool,
    measuring: AtomicBool,
    /// Looks for edits and running results now, beside the loop.
    looking: AtomicBool,
    /// When the leases of those in line were last renewed.
    line_renewed: Mutex<BTreeMap<String, Instant>>,
    /// What the members do, step by step.
    pub(super) steps: super::steps::Steps,
    /// The windows were told of the repositories in these folders.
    shown: Mutex<Vec<PathBuf>>,
    pub(super) reading: reading::run::Now,
    /// Held while a session of the Architect is looked for or opened: a message and a reading may both
    /// want one.
    opening: tokio::sync::Mutex<()>,
    /// Held for as long as an Architect is asked something: a turn is about one question.
    asking: Arc<tokio::sync::Mutex<()>>,
    pub(super) briefs: brief::Desk,
    /// What the windows were last told to read about the repositories.
    network: Mutex<Option<Network>>,
}

/// An Architect who has no task, and the session it is asked in.
pub(super) struct AtHand {
    agents: Arc<AgentManager>,
    pub member: Member,
    pub session: String,
    /// Nobody else asks one meanwhile.
    _alone: tokio::sync::OwnedMutexGuard<()>,
}

impl AtHand {
    /// What the session has cost so far, in dollars.
    pub fn spent(&self) -> f64 {
        let cost = self.agents.task_snapshot(&self.session).and_then(|t| t.usage).and_then(|u| u.cost);
        cost.filter(|c| c.currency == "USD").map_or(0.0, |c| c.amount)
    }
}

impl Running {
    /// Begins the work of an open factory. It goes on until [`Self::shut`]. Without `works` it only
    /// answers and records.
    pub fn start(host: &Arc<Host>, factory: Factory, places: Places, key: String, works: bool) -> Arc<Self> {
        let (events, incoming) = mpsc::unbounded_channel();
        let gate = Arc::new(Gate::new(host.factory.machine.clone(), places.root.clone()));
        let steps = super::steps::Steps::open(&host.runtime, &places);
        let running = Arc::new(Self {
            factory,
            known_places: Mutex::new(vec![(None, places.clone())]),
            places,
            key,
            gate,
            host: Arc::downgrade(host),
            runtime: host.runtime.clone(),
            stop: CancellationToken::new(),
            run: uuid::Uuid::new_v4().simple().to_string(),
            seats: Mutex::default(),
            lanes: Mutex::default(),
            sampler: Arc::default(),
            watch: Default::default(),
            let_through: Mutex::default(),
            events,
            subscribed: Mutex::default(),
            listed: Mutex::default(),
            works,
            env: Mutex::default(),
            pids: Mutex::default(),
            left: Mutex::default(),
            settled: Default::default(),
            edited: Mutex::default(),
            commits: Mutex::default(),
            read_at: Mutex::new(Instant::now() + READ_AGAIN),
            reviewed_at: Mutex::new(Instant::now()),
            jira_at: Mutex::new(Instant::now()),
            outside: Mutex::default(),
            comments_at: Mutex::new(Instant::now() + READ_AGAIN),
            busy: AtomicBool::new(false),
            measuring: AtomicBool::new(false),
            looking: AtomicBool::new(false),
            line_renewed: Mutex::default(),
            steps,
            shown: Mutex::default(),
            reading: Default::default(),
            opening: Default::default(),
            asking: Default::default(),
            briefs: Default::default(),
            network: Mutex::default(),
        });
        if works {
            running.measure();
            let (machine, follower) = (host.factory.machine.clone(), running.clone());
            super::spawn(&host.runtime, async move {
                let heard = |others| {
                    let factory = follower.factory.clone();
                    async move { factory.elsewhere(others).await.is_ok() }
                };
                machine.follow(&follower.places.root, &follower.stop, heard).await;
            });
        }
        super::spawn(&host.runtime, running.clone().work());
        super::spawn(&host.runtime, running.clone().listen(incoming));
        running
    }

    /// Ends the work at once; the agents end with the host.
    pub fn halt(&self) {
        self.stop.cancel();
        self.gate.close();
    }

    pub fn uses(&self, agents: &Arc<AgentManager>) -> bool {
        !self.is_stopped() && self.subscribed.lock().upgrade().is_some_and(|known| Arc::ptr_eq(&known, agents))
    }

    /// Agents may run here now.
    fn may_work(&self) -> bool {
        self.works && self.host().is_ok_and(|host| super::trusted(&host, &self.places.root))
    }

    /// Stops the work here and lets the members end their turn. Everything is on record: the next
    /// host goes on from there.
    pub async fn shut(self: &Arc<Self>) {
        self.stop.cancel();
        self.gate.close();
        let sessions: Vec<String> = self.seats.lock().values().map(|s| s.session.clone()).collect();
        let agents = self.subscribed.lock().upgrade();
        if let Some(agents) = agents {
            agents.unsubscribe(&self.subscriber());
            self.steps.detach(&agents);
            let ends = self.end_turns(&agents, &sessions).await;
            // Nobody listens to the sessions any more, and the next host has to know what they left.
            for (session, _) in ends.iter().filter(|(_, end)| *end != TurnEnd::StillRuns) {
                let (Some(name), Some(task)) = (self.name_of(session), agents.task_snapshot(session)) else { continue };
                if let Err(e) = erase(self.note_left(&task.cwd.0, &name)).await {
                    tracing::warn!("factory: what {name} left: {}", e.message);
                }
            }
            // Turning off pauses first, and this may have ended that pause's own wait.
            if self.factory.read(|s| s.paused).await.unwrap_or_default()
                && let Err(e) = self.note_stopped(&ends).await
            {
                tracing::warn!("factory: who was stopped: {}", e.message);
            }
            agents.detach_factory();
        }
        if let Err(e) = self.factory.close().await {
            tracing::warn!("factory: closing: {}", e.message);
        }
    }

    /// What every program of a member gets. Where a name is in it twice, the last one counts.
    pub fn build_env(&self) -> Vec<(String, String)> {
        let mut env = self.env.lock().clone();
        // Git's tidying after a commit is for the whole repository, which a member can't write.
        if std::env::var_os("GIT_CONFIG_COUNT").is_none() {
            let quiet = [("GIT_CONFIG_KEY_0", "maintenance.auto"), ("GIT_CONFIG_VALUE_0", "false")];
            env.extend([("GIT_CONFIG_COUNT", "1")].into_iter().chain(quiet).map(|(k, v)| (k.to_owned(), v.to_owned())));
        }
        // The factory pushes; a script a member runs must not.
        for (_, at) in self.known_places() {
            env.extend(permit::without_push(&at.root, &env));
        }
        env
    }

    /// The places of one repository; `None` is the factory's own project. One that nobody knows or that
    /// has no folder now is an error, never the project itself.
    pub(super) async fn places_in(&self, repository: Option<&str>) -> IdeResult<Places> {
        if elsewhere(repository).is_none() {
            return Ok(self.places.clone());
        }
        self.factory.read(|s| self.places.of(s, repository)).await?
    }

    /// The places `task` is worked on in.
    pub(super) async fn places_of(&self, task: u32) -> IdeResult<Places> {
        self.with_repository(Some(task)).await.map(|(_, places)| places)
    }

    async fn with_repository(&self, task: Option<u32>) -> IdeResult<(Option<RepositoryId>, Places)> {
        let task = task.ok_or_else(|| IdeError::internal("the effect names no task"))?;
        let read = |s: &State| {
            let record = s.tasks.get(&task).ok_or_else(|| IdeError::not_found(format!("There is no task #{task}.")))?;
            Ok((record.card.repository.clone(), self.places.of_task(s, record)?))
        };
        self.factory.read(read).await?
    }

    /// The places of the repository a version is of.
    async fn places_of_version(&self, version: u32) -> IdeResult<(Option<RepositoryId>, Places)> {
        let read = |s: &State| {
            let known = s.versions.iter().find(|v| v.number == version);
            let known = known.ok_or_else(|| IdeError::not_found(format!("There is no Version {version}")))?;
            Ok((known.repository.clone(), self.places.of(s, known.repository.as_deref())?))
        };
        self.factory.read(read).await?
    }

    /// The project's first, then those of every repository that has a folder now.
    pub(super) async fn all_places(&self) -> Vec<(Option<RepositoryId>, Places)> {
        if let Ok(all) = self.factory.read(|s| self.places.all(s)).await {
            *self.known_places.lock() = all;
        }
        self.known_places()
    }

    /// [`Self::all_places`] as they were when an agent or a step was last begun.
    pub(super) fn known_places(&self) -> Vec<(Option<RepositoryId>, Places)> {
        self.known_places.lock().clone()
    }

    /// The factory's windows show what is done in the project and in the repositories the person agreed to,
    /// also where new work was stopped.
    async fn show_repositories(&self) {
        let works = |s: &State| super::window::repositories(&self.places, s);
        let (Ok(roots), Ok(host)) = (self.factory.read(works).await, self.host()) else { return };
        // A window that opened since hears it too; the same folders again change nothing.
        if roots.is_empty() && self.shown.lock().is_empty() {
            return;
        }
        *self.shown.lock() = roots.clone();
        let home = self.places.root.clone();
        let told = super::blocking(move || {
            for project in host.projects() {
                if !project.light && versions::same(&host.factory.home(&project), &home) {
                    project.set_factory_repositories(roots.clone());
                }
            }
            Ok(())
        });
        if let Err(e) = told.await {
            tracing::warn!("factory: showing the other repositories: {}", e.message);
        }
    }

    /// The commands that build and test the product of `task`: the project's own are in its files,
    /// those of another repository in the terms the person agreed to.
    pub(super) async fn commands_of(&self, task: u32) -> IdeResult<Commands> {
        let (repository, places) = self.with_repository(Some(task)).await?;
        if elsewhere(repository.as_deref()).is_none() {
            return super::blocking(move || Ok(files::commands(&places.root))).await;
        }
        let terms = self.factory.read(|s| s.terms(repository.as_deref())).await?;
        Ok(Commands { build: terms.build, tests: terms.tests })
    }

    pub fn agent_started(&self, member: &str, pid: u32) {
        self.pids.lock().insert(member.to_owned(), pid);
        self.runtime.spawn_blocking(move || resources::step_back(pid));
    }

    /// The agents that still run, for measuring.
    fn agent_pids(&self) -> Vec<(Option<String>, u32)> {
        let mut pids = self.pids.lock();
        pids.retain(|_, pid| ide_core::process::process_alive(*pid));
        pids.iter().map(|(member, pid)| (Some(member.clone()), *pid)).collect()
    }

    pub fn is_busy(&self) -> bool {
        self.busy.load(Ordering::Acquire)
    }

    pub fn is_stopped(&self) -> bool {
        self.stop.is_cancelled()
    }

    pub fn runtime(&self) -> &tokio::runtime::Handle {
        &self.runtime
    }

    pub(super) fn host(&self) -> IdeResult<Arc<Host>> {
        self.host.upgrade().ok_or_else(|| IdeError::unavailable("The host is closing"))
    }

    pub fn paths(&self) -> FactoryPaths {
        FactoryPaths { root: self.places.root.clone(), data: self.places.data.clone() }
    }

    fn agents_now(&self) -> IdeResult<Arc<AgentManager>> {
        let host = self.host()?;
        host.automations.factory_agents(&host, &self.places.root)
    }

    /// The project's agents: those of its window, else ones without a window. A window that opened
    /// or closed may have brought others.
    fn agents(self: &Arc<Self>) -> IdeResult<Arc<AgentManager>> {
        if self.is_stopped() {
            return Err(IdeError::unavailable("The factory is stopping"));
        }
        let agents = self.agents_now()?;
        self.attach(&agents);
        Ok(agents)
    }

    /// The next factory of the project may listen before this one has stopped.
    fn subscriber(&self) -> String {
        format!("{SUBSCRIBER}{}", self.run)
    }

    fn attach(self: &Arc<Self>, agents: &Arc<AgentManager>) {
        let mut subscribed = self.subscribed.lock();
        if !subscribed.upgrade().is_some_and(|known| Arc::ptr_eq(&known, agents)) {
            agents.attach_factory(Arc::new(tools::Seats(Arc::downgrade(self))));
            let events = self.events.clone();
            agents.subscribe_as(
                &self.subscriber(),
                Arc::new(move |event| {
                    let _ = events.send(event);
                }),
            );
            self.steps.attach(self, agents);
            *subscribed = Arc::downgrade(agents);
        }
    }

    /// The session that is `member` now.
    pub fn holder(&self, member: &str) -> Option<String> {
        self.seats.lock().get(member).map(|s| s.session.clone())
    }

    pub(super) fn sit(&self, member: &str, session: &str) {
        let mut seats = self.seats.lock();
        if seats.get(member).is_none_or(|s| s.session != session) {
            seats.insert(member.to_owned(), Seated::new(session.to_owned()));
        }
    }

    /// The member did something on the board: it is neither stuck nor failing.
    pub fn acted(&self, member: &str) {
        if let Some(seat) = self.seats.lock().get_mut(member) {
            seat.reminders = 0;
            seat.well();
        }
    }

    pub fn ground(&self, session: &str) -> IdeResult<Ground> {
        let agents = self.agents_now()?;
        let task = agents.task_snapshot(session).ok_or_else(|| IdeError::not_found("This session has ended"))?;
        let all = self.known_places();
        // Only a session in another repository names its folder of worktrees.
        let own = match &task.worktrees_dir {
            None => 0,
            Some(dir) => all
                .iter()
                .position(|(_, at)| versions::same(&at.worktrees, &dir.0))
                .ok_or_else(|| IdeError::unavailable("The repository of this session can't be reached now"))?,
        };
        let others = all.iter().enumerate().filter(|(i, _)| *i != own);
        let others = others.flat_map(|(_, (_, at))| [at.root.clone(), at.worktrees.clone()]).collect();
        let at = all[own].1.clone();
        Ok(Ground {
            worktree: task.cwd.0,
            root: at.root,
            worktrees: at.worktrees,
            data: at.data,
            home: dirs::home_dir(),
            others,
        })
    }

    /// Whether a call of a member may run. What it uses an access for goes on record.
    pub async fn permit(&self, session: &str, seat: &AgentTaskFactory, call: &FactoryCall) -> IdeResult<()> {
        let ground = self.ground(session)?;
        let holder = self.holder(&seat.member);
        // The agent asks for permission for a call its hook has just let through.
        let line = call.input.get("command").and_then(|c| c.as_str()).unwrap_or_default().to_owned();
        let same = (session.to_owned(), format!("{} {line}", call.tool.as_deref().unwrap_or_default()));
        let hook = call.kind.is_none();
        if !hook && self.let_through.lock().remove(&same).is_some_and(|at| at.elapsed() < Duration::from_secs(60)) {
            return Ok(());
        }
        let used = self
            .factory
            .read(|state| permit::permit(state, holder.as_deref(), session, seat, &ground, call))
            .await?
            .map_err(IdeError::invalid)?;
        if used.is_empty() {
            return Ok(());
        }
        let what = if line.is_empty() { call.tool.clone().unwrap_or_default() } else { line };
        self.factory.record(|c| used.iter().try_for_each(|grant| engine::use_access(c, grant, &what))).await?;
        if hook {
            self.let_through.lock().insert(same, Instant::now());
        }
        Ok(())
    }

    /// Ends `cancel` with the factory; until the guard is dropped.
    pub fn stop_with(&self, cancel: &CancellationToken) -> impl Drop + use<> {
        struct Guard(tokio::task::JoinHandle<()>);
        impl Drop for Guard {
            fn drop(&mut self) {
                self.0.abort();
            }
        }
        let (stop, cancel) = (self.stop.clone(), cancel.clone());
        Guard(super::spawn(&self.runtime, async move {
            stop.cancelled().await;
            cancel.cancel();
        }))
    }

    /// The windows on the project or one of its worktrees; whether there was one.
    pub(super) fn tell(&self, event: &IdeEvent) -> bool {
        let Ok(host) = self.host() else { return false };
        let mut told = false;
        for project in host.projects() {
            if !project.light && versions::same(&host.factory.home(&project), &self.places.root) {
                project.sink.emit(event.clone());
                told = true;
            }
        }
        told && !host.automations.is_headless_worker()
    }

    /// Whether a window on this computer shows the project.
    fn has_window(&self) -> bool {
        self.host().is_ok_and(|host| {
            let shows = |p: &Arc<Project>| !p.light && versions::same(&host.factory.home(p), &self.places.root);
            !host.automations.is_headless_worker() && host.projects().iter().any(shows)
        })
    }

    /// News for the person: in a window of the project, else as a notification of the system.
    /// `in_window`: an open window says it by itself, so it hears nothing more.
    async fn announce(&self, title: &str, text: &str, in_window: bool) {
        if in_window && self.has_window() {
            return;
        }
        let event = IdeEvent::Notify {
            level: NotifyLevel::Info,
            title: title.to_owned(),
            body: (!text.is_empty()).then(|| text.to_owned()),
        };
        let here = self.host().is_ok_and(|h| h.local_desktop || h.automations.is_headless_worker());
        if self.tell(&event) || !here {
            return;
        }
        let worded = self.factory.read(|s| {
            let named = |text| prompts::with_keys(s, text);
            (format!("{}: {}", s.title, named(title)), named(text))
        });
        let (title, text) = worded.await.unwrap_or_else(|_| (title.to_owned(), text.to_owned()));
        if let Err(e) = super::blocking(move || super::notify::show(&title, &text)).await {
            tracing::warn!("factory: telling the person: {}", e.message);
        }
    }

    // -----------------------------------------------------------------------------------------
    // The loop

    async fn work(self: Arc<Self>) {
        let mut changed = self.factory.changed();
        let mut tick = tokio::time::interval(TICK);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let (mut measured, mut looked) = (Instant::now(), Instant::now());
        let mut writes = false;
        loop {
            // Before anything is handed out: no agent runs yet.
            if self.factory.is_writer().await {
                erase(self.settle()).await;
            } else {
                // The agents of another process may be at work.
                *self.settled.lock().await = false;
                self.left.lock().clear();
                self.gate.clear();
            }
            // Before an agent goes on: what it may write and where it may push goes by these.
            self.all_places().await;
            self.show_repositories().await;
            if self.may_work() {
                match self.factory.take_effects().await {
                    Ok(effects) => effects.into_iter().for_each(|effect| self.queue(effect)),
                    Err(e) => tracing::warn!("factory: reading what to do: {}", e.message),
                }
            }
            erase(self.list()).await;
            self.note_edited().await;
            tokio::select! {
                _ = self.stop.cancelled() => return,
                event = changed.recv() => {
                    use tokio::sync::broadcast::error::RecvError;
                    match event {
                        Ok((revision, tasks)) => {
                            let network = self.network_changed().await;
                            self.tell(&IdeEvent::FactoryChanged { revision, tasks, network });
                        }
                        // The window reads everything again.
                        Err(RecvError::Lagged(_)) => {
                            let revision = self.factory.read(|s| s.revision).await.unwrap_or_default();
                            self.tell(&IdeEvent::FactoryChanged { revision, tasks: Vec::new(), network: true });
                        }
                        Err(RecvError::Closed) => return,
                    }
                }
                _ = tick.tick() => {
                    if self.host().is_ok_and(|host| FactoryService::is_wanted(&host, &self.places.data)) {
                        erase(self.shut()).await;
                        if let Ok(host) = self.host() {
                            host.factory.forget(&self.places.root);
                        }
                        return;
                    }
                    // Another process undid the start or turned it off: there is nothing to follow or to take over.
                    if undo_start::is_undone(&self.places.data) || self.factory.was_turned_off().await {
                        erase(self.shut()).await;
                        if let Ok(host) = self.host() {
                            host.factory.forget(&self.places.root);
                        }
                        return;
                    }
                    if !self.may_work() {
                        continue;
                    }
                    // Also takes over when the process that had the record is gone.
                    if let Err(e) = self.factory.tick().await {
                        tracing::warn!("factory: {}", e.message);
                    }
                    if !self.factory.is_writer().await {
                        if let Ok(host) = self.host() {
                            FactoryService::ask_for(&host, &self.places.data);
                            FactoryService::stand_by(&host, &self.places.data);
                        }
                        writes = false;
                        continue;
                    }
                    if !std::mem::replace(&mut writes, true)
                        && let Ok(host) = self.host()
                    {
                        FactoryService::has_it(&host, &self.places.data);
                        let running = self.clone();
                        super::spawn(&self.runtime, async move {
                            let stop = running.stop.clone();
                            if let Err(e) = erase(design::start(&running.factory, &running.paths(), stop)).await {
                                tracing::warn!("factory: starting the design book: {}", e.message);
                            }
                        });
                    }
                    erase(self.tick()).await;
                    if measured.elapsed() >= MEASURE {
                        measured = Instant::now();
                        self.look(false);
                        // Nobody watches the folder of a project without a window.
                        design::on_disk(&self);
                        design::when_running(&self);
                        if let Err(e) = erase(self.close_leftovers()).await {
                            tracing::warn!("factory: closing earlier sessions: {}", e.message);
                        }
                        self.measure();
                    } else if self.gate.is_waiting() {
                        self.measure();
                    }
                    self.read_sources();
                    self.read_reviews();
                    self.read_jira();
                    self.read_comments();
                    reading::schedule::look(&self);
                    if looked.elapsed() >= LOOK_FOR_EDITS && self.look(true) {
                        looked = Instant::now();
                    }
                }
            }
        }
    }

    /// Whether what the pages about repositories show is something else than before.
    async fn network_changed(&self) -> bool {
        let shown = |s: &State| (!s.network.is_empty()).then(|| engine::network::network(s));
        let Ok(now) = self.factory.read(shown).await else { return true };
        let mut known = self.network.lock();
        let changed = *known != now;
        *known = now;
        changed
    }

    /// Looks beside the loop for what runs, and for what was edited with `edits`: both go through every
    /// workspace, and a message to the Lead must not wait for that. `false`: it is still at the last look.
    fn look(self: &Arc<Self>, edits: bool) -> bool {
        if self.looking.swap(true, Ordering::AcqRel) {
            return false;
        }
        let running = self.clone();
        super::spawn(&self.runtime, async move {
            tokio::select! {
                _ = running.stop.cancelled() => {}
                () = erase(async {
                    if !edits {
                        return running.note_addresses().await;
                    }
                    if let Err(e) = running.look_for_edits().await {
                        tracing::warn!("factory: looking for edits: {}", e.message);
                    }
                }) => {}
            }
            running.looking.store(false, Ordering::Release);
        });
        true
    }

    /// Measures beside the loop: looking through large folders takes a while.
    fn measure(self: &Arc<Self>) {
        if self.measuring.swap(true, Ordering::AcqRel) {
            return;
        }
        let running = self.clone();
        super::spawn(&self.runtime, async move {
            if let Ok(host) = running.host() {
                let pids = running.agent_pids();
                let look = running.gate.look();
                let measured = resources::measure(&host, &running.factory, &running.sampler, &running.places, pids);
                let looks = match erase(measured).await {
                    Ok(looks) => {
                        running.gate.looked(look);
                        Some(looks)
                    }
                    Err(e) => {
                        tracing::warn!("factory: measuring: {}", e.message);
                        None
                    }
                };
                if let Err(e) = erase(running.note_plans()).await {
                    tracing::warn!("factory: noting what is left of the plan: {}", e.message);
                }
                running.look_at_use(&host, looks.as_ref()).await;
            }
            running.measuring.store(false, Ordering::Release);
        });
        // Large folders take minutes, and nobody in line should wait for that.
        if self.sampler.lock().sizes_due() {
            let running = self.clone();
            super::spawn(&self.runtime, async move {
                let sized = resources::measure_folders(&running.factory, &running.sampler, &running.places);
                if let Err(e) = erase(sized).await {
                    tracing::warn!("factory: measuring the folders: {}", e.message);
                }
            });
        }
    }

    /// What the members' agents last said about the plan they run on. Nothing is asked for it.
    async fn note_plans(&self) -> IdeResult<()> {
        let Some(agents) = self.subscribed.lock().upgrade() else { return Ok(()) };
        let ours = agents.factory_members().into_iter();
        let ours = ours.filter(|t| t.factory.as_ref().is_some_and(|f| f.project == self.key));
        let providers: BTreeSet<String> = ours.map(|t| t.provider).collect();
        let windows: Vec<PlanWindow> = providers
            .iter()
            .flat_map(|provider| {
                agents.usage_limits(provider).into_iter().map(move |w| PlanWindow {
                    provider: provider.clone(),
                    window: w.window,
                    used_percent: w.used_percent,
                    resets_ms: w.resets_ms,
                })
            })
            .collect();
        let now = now_ms();
        let news = self.factory.read(|s| limits::plans_after(s, now, windows.clone()) != s.usage.plans).await?;
        if news {
            self.factory
                .record(|c| {
                    limits::plans(c, windows);
                    Ok(())
                })
                .await?;
        }
        Ok(())
    }

    /// What the tasks and the sessions that work on them use now.
    async fn look_at_use(&self, host: &Arc<Host>, looks: Option<&resources::TaskLooks>) {
        let Ok(agents) = self.agents_now() else { return };
        let sessions = self.seats.lock().iter().map(|(name, seat)| (name.clone(), seat.session.clone())).collect();
        let look = usage::Look { host, agents: &agents, factory: &self.factory, places: &self.places, sessions };
        if let Err(e) = erase(look.again(&self.watch, looks)).await {
            tracing::debug!("factory: what the tasks use: {}", e.message);
        }
    }

    /// Keeps what is known of the factory without opening it.
    async fn list(&self) {
        let Ok(now) = self.factory.read(|s| Listed::of(&self.places.root, s)).await else { return };
        let writes = self.factory.is_writer().await;
        self.busy.store(writes && now.active, Ordering::Release);
        if !writes {
            return;
        }
        let before = self.listed.lock().replace(now.clone());
        if before.as_ref() == Some(&now) {
            return;
        }
        if let Err(e) = now.write(&self.places.data) {
            tracing::warn!("factory: listing {}: {}", self.places.root.display(), e.message);
        }
        // Whether this computer has something to start after a restart.
        if self.works
            && before.is_none_or(|b| b.active != now.active)
            && let Ok(host) = self.host()
        {
            let synced = self.runtime.spawn_blocking(move || host.automations.sync_boot_service(&host));
            let _ = synced.await;
        }
    }

    /// Reads the connected sources now and then while a window shows the project. A reading that
    /// fails is tried again; the sources themselves show from when they are.
    fn read_sources(self: &Arc<Self>) {
        {
            let mut at = self.read_at.lock();
            if Instant::now() < *at {
                return;
            }
            *at = Instant::now() + READ_SOURCES;
        }
        let running = self.clone();
        super::spawn(&self.runtime, async move {
            tokio::select! {
                _ = running.stop.cancelled() => {}
                read = erase(running.refresh_sources()) => if let Err(e) = read {
                    tracing::info!("factory: reading the connected sources: {}", e.message);
                    *running.read_at.lock() = Instant::now() + READ_AGAIN;
                },
            }
        });
    }

    /// Reads the open pull requests now and then. Unlike the sources this needs no window: the
    /// host's own sign-ins are used.
    fn read_reviews(self: &Arc<Self>) {
        {
            let mut at = self.reviewed_at.lock();
            if Instant::now() < *at {
                return;
            }
            *at = Instant::now() + READ_REVIEWS;
        }
        let running = self.clone();
        super::spawn(&self.runtime, async move {
            tokio::select! {
                _ = running.stop.cancelled() => {}
                () = erase(async {
                    for read in [running.watch_reviews().await, running.watch_requests().await] {
                        if let Err(e) = read {
                            tracing::info!("factory: reading the pull requests: {}", e.message);
                        }
                    }
                }) => {}
            }
        });
    }

    /// Reads the person's Jira tickets now and then, for the board's Jira cards. Like the pull
    /// requests, with the host's own sign-ins.
    fn read_jira(self: &Arc<Self>) {
        {
            let mut at = self.jira_at.lock();
            if Instant::now() < *at {
                return;
            }
            *at = Instant::now() + READ_JIRA;
        }
        let running = self.clone();
        super::spawn(&self.runtime, async move {
            tokio::select! {
                _ = running.stop.cancelled() => {}
                read = erase(running.mirror_jira()) => if let Err(e) = read {
                    tracing::info!("factory: reading the Jira tickets: {}", e.message);
                },
            }
        });
    }

    /// Reads now and then what people wrote about the open tasks, with the host's own sign-ins.
    fn read_comments(self: &Arc<Self>) {
        {
            let mut at = self.comments_at.lock();
            if Instant::now() < *at {
                return;
            }
            *at = Instant::now() + READ_COMMENTS;
        }
        let running = self.clone();
        super::spawn(&self.runtime, async move {
            let read = async {
                let host = running.host()?;
                comments::read_all(&host, &running.places.root, &running.factory, &running.stop).await
            };
            tokio::select! {
                _ = running.stop.cancelled() => {}
                read = erase(read) => if let Err(e) = read {
                    tracing::info!("factory: reading the comments: {}", e.message);
                },
            }
        });
    }

    async fn mirror_jira(&self) -> IdeResult<()> {
        let host = self.host()?;
        let root = self.places.root.clone();
        let named = super::blocking(move || Ok(review::workflow(&root).is_some_and(|w| w.jira.is_some()))).await?;
        if !named || self.is_left_out(source::JIRA).await? {
            *self.outside.lock() = None;
            // The person's own work is followed all the same.
            let asks = !self.is_left_out(source::AZURE).await?;
            let prs = mirror::pull_requests(&host, &[(None, self.places.clone())], asks, &self.stop).await;
            return erase(self.follow_work(&host, &prs)).await;
        }
        let first = {
            let mut outside = self.outside.lock();
            let outside = outside.get_or_insert(OutsideReading { reading: false, last_ms: None, problem: None });
            outside.reading = true;
            outside.last_ms.is_none()
        };
        // Later looks are too short to be worth a word.
        if first {
            self.tell_outside();
        }
        let read = erase(self.mirror_tickets(&host)).await;
        if let Some(outside) = self.outside.lock().as_mut() {
            outside.reading = false;
            outside.problem = read.as_ref().err().map(|e| e.message.clone());
            if read.is_ok() {
                outside.last_ms = Some(now_ms());
            }
        }
        self.tell_outside();
        read
    }

    /// Whether the person left the tracker out, so that nothing is asked of it.
    async fn is_left_out(&self, id: &'static str) -> IdeResult<bool> {
        self.factory.read(move |s| leaves_out(&s.sources, id)).await
    }

    pub fn outside(&self) -> Option<OutsideReading> {
        self.outside.lock().clone()
    }

    pub fn read_outside_now(&self) {
        *self.jira_at.lock() = Instant::now();
        *self.reviewed_at.lock() = Instant::now();
    }

    /// The window reads the snapshot again. No task has the number 0: the open ones did not change.
    fn tell_outside(&self) {
        self.tell(&IdeEvent::FactoryChanged { revision: 0, tasks: vec![0], network: false });
    }

    async fn mirror_tickets(&self, host: &Arc<Host>) -> IdeResult<()> {
        let asks = !self.is_left_out(source::AZURE).await?;
        let prs = mirror::pull_requests(host, &self.all_places().await, asks, &self.stop).await;
        let mirrored = erase(self.mirror_with(host, &prs)).await;
        // What was done on the tickets the board has is found without Jira, too.
        self.follow_work(host, &prs).await?;
        mirrored
    }

    /// The person's own work is followed in the project.
    async fn follow_work(&self, host: &Arc<Host>, prs: &[mirror::Pulls]) -> IdeResult<()> {
        let root = &self.places.root;
        let prs = mirror::Pulls::of_home(prs).map(<[_]>::to_vec);
        let own = self.factory.read(|s| worked::Own::of(s, None)).await?;
        let threads = worked::threads(host, root, prs.as_deref().unwrap_or_default(), &own, &self.stop);
        let threads = erase(threads).await;
        self.note_work(worked::read(root, self.agents_now(), prs, threads, own).await?).await
    }

    async fn note_work(&self, seen: engine::worked::Seen) -> IdeResult<()> {
        let seen = Arc::new(seen);
        let same = seen.clone();
        if self.factory.read(move |s| engine::worked::changes(s, &same)).await? {
            self.factory.record(move |c| engine::worked::found(c, &seen)).await?;
        }
        Ok(())
    }

    /// Reads the branch of the person's own work `task` before the team gets it, so that a commit of
    /// a minute ago goes with it.
    pub(crate) async fn look_before_hand_over(&self, task: u32) -> IdeResult<()> {
        let own = self.factory.read(move |s| worked::Own::of(s, Some(task))).await?;
        if !own.has_branches() {
            return Ok(());
        }
        let root = self.places_in(own.repository()).await?.root;
        self.note_work(super::blocking(move || Ok(worked::only_branches(&root, &own))).await?).await
    }

    async fn mirror_with(&self, host: &Arc<Host>, prs: &[mirror::Pulls]) -> IdeResult<()> {
        let Some(tickets) = mirror::read(host, &self.places.root, prs, &self.stop).await? else { return Ok(()) };
        let same = {
            let tickets = tickets.clone();
            self.factory.read(move |s| engine::mirror::unchanged(s, &tickets)).await?
        };
        if !same {
            let sync = move |c: &mut Change<'_>| match leaves_out(&c.state.sources, source::JIRA) {
                // Left out by the person while it was read.
                true => Ok(()),
                false => engine::mirror::sync(c, tickets),
            };
            self.factory.record(sync).await?;
        }
        Ok(())
    }

    async fn watch_reviews(&self) -> IdeResult<()> {
        let open: Vec<(u32, PullRequest, TaskRecord)> = self
            .factory
            .read(|s| {
                let open = |t: &TaskRecord| {
                    let pr = t.card.pull_request.clone().filter(|p| p.state == PullRequestState::Open)?;
                    Some((t.card.id, pr, t.clone()))
                };
                s.tasks.values().filter_map(open).collect()
            })
            .await?;
        if open.is_empty() {
            return Ok(());
        }
        let host = self.host()?;
        // Signed in once for each repository. One that can't be read keeps nobody else's waiting.
        let mut services = HashMap::new();
        let mut failed = Ok(());
        for (id, pr, record) in open {
            let repository = elsewhere(record.card.repository.as_deref()).map(str::to_owned);
            if let Entry::Vacant(entry) = services.entry(repository.clone()) {
                let found = erase(self.sign_in(&host, repository.as_deref())).await;
                entry.insert(found.map_err(|e| failed = Err(e)).ok());
            }
            let Some(Some(service)) = services.get(&repository) else { continue };
            if let Err(e) = erase(self.watch_review(&host, service, id, &pr, &record)).await {
                failed = Err(e);
                services.insert(repository, None);
            }
        }
        failed
    }

    async fn sign_in(&self, host: &Arc<Host>, repository: Option<&str>) -> IdeResult<Reviews> {
        let (host, root) = (host.clone(), self.places_in(repository).await?.root);
        super::blocking(move || {
            let (client, repo) = review::ado(&host, &root)?;
            Ok(Reviews { client, repo, remote: review::remote(&root), root })
        })
        .await
    }

    async fn watch_review(
        &self,
        host: &Arc<Host>,
        at: &Reviews,
        id: u32,
        pr: &PullRequest,
        record: &TaskRecord,
    ) -> IdeResult<()> {
        let (mut update, merge) = review::read(&at.client, &at.repo, pr.id, &self.stop).await?;
        if update.state == PullRequestState::Merged {
            let (root, remote, target) = (at.root.clone(), at.remote.clone(), pr.target.clone());
            let merged = move || review::merged_commit(&root, &remote, &target, merge.as_deref());
            let commit = super::blocking(merged).await?;
            erase(self.keep_version(Some(id), &commit, None)).await?;
            update.merge_commit = Some(commit);
            // The tickets are the project's, wherever the work is.
            update.note = review::move_ticket(host, &self.places.root, record, "merged").await;
            let whole = erase(review::move_whole(host, &self.places.root, &self.factory, id, "merged")).await;
            update.note = match (update.note.take(), whole) {
                (Some(own), Some(whole)) => Some(format!("{own} {whole}")),
                (own, whole) => own.or(whole),
            };
        }
        self.factory.record(move |c| engine::review_seen(c, id, update)).await
    }

    /// Puts the pull requests that ask for the person's review on the board, and follows the
    /// reviews that are there. Only where the team's own work goes out by pull request.
    async fn watch_requests(&self) -> IdeResult<()> {
        if self.is_left_out(source::AZURE).await? {
            return Ok(());
        }
        let host = self.host()?;
        let read = |s: &State| (review::by_pull_request(s, None), engine::reviewing::followed(s));
        let (looks, open) = self.factory.read(read).await?;
        for id in open {
            match self.places_of(id).await {
                Ok(at) => reviewing::refresh(&host, &self.factory, &at.root, id).await,
                Err(e) => tracing::info!("factory: reading the review #{id} again: {}", e.message),
            }
        }
        if looks {
            let requests = reviewing::requests(&host, &self.places.root, &self.stop).await?;
            self.factory.record(move |c| engine::reviewing::asked(c, requests)).await?;
        }
        Ok(())
    }

    /// Without a window nothing is read: its sign-ins and connections are the window's.
    async fn refresh_sources(&self) -> IdeResult<()> {
        let host = self.host()?;
        let Some((window, _)) = host.window_project(&self.places.root) else { return Ok(()) };
        host.factory.discovery().refresh(&host, &window, &self.paths(), &self.factory).await
    }

    /// Ends sessions a start left behind when its task went on without it: the member has another
    /// one, or none, by now.
    async fn close_leftovers(self: &Arc<Self>) -> IdeResult<()> {
        let agents = self.agents()?;
        let ours: Vec<AgentTask> = agents
            .factory_members()
            .into_iter()
            .filter(|t| t.status != AgentStatus::Archived && t.factory.as_ref().is_some_and(|f| f.project == self.key))
            .collect();
        let known: BTreeMap<String, (Option<u32>, Option<String>)> = self
            .factory
            .read(|s| {
                let there = s.members.iter().filter(|m| m.state != MemberState::Gone);
                there.map(|m| (m.name.clone(), (m.task, m.session.clone()))).collect()
            })
            .await?;
        for task in ours {
            let Some(seat) = task.factory.as_deref() else { continue };
            let current = self.holder(&seat.member).as_deref() == Some(&task.id)
                || known
                    .get(&seat.member)
                    .is_some_and(|(at, session)| *at == seat.task || session.as_deref() == Some(&task.id));
            if current {
                continue;
            }
            let _ = agents.cancel(&task.id, None);
            agents.archive(&task.id)?;
        }
        Ok(())
    }

    /// Where the result of a task runs now, from its workspace.
    async fn note_addresses(&self) {
        let read = self.factory.read(|s| {
            let of =
                |t: &TaskRecord| Some((t.card.id, t.workspace.path.as_ref()?.0.clone(), t.workspace.running.clone()));
            s.tasks.values().filter_map(of).filter(|(_, path, _)| *path != self.places.root).collect::<Vec<_>>()
        });
        let Ok(known) = read.await else { return };
        if known.is_empty() {
            return;
        }
        // A Tester runs the candidate in its own copy.
        let mut copies = Vec::new();
        for (id, ..) in &known {
            if let Ok(at) = self.places_of(*id).await {
                copies.push((*id, at.worktrees.join(names::check_folder(&at, *id))));
            }
        }
        let folders = known.iter().map(|(id, path, _)| (*id, path.clone())).chain(copies).collect();
        let Ok(now) = super::blocking(move || Ok(serving::addresses(folders))).await else { return };
        let changed: Vec<(u32, Option<String>)> = known
            .into_iter()
            .map(|(id, _, before)| (id, before, now.get(&id).cloned()))
            .filter(|(_, before, now)| before != now)
            .map(|(id, _, now)| (id, now))
            .collect();
        if changed.is_empty() {
            return;
        }
        let noted = self.factory.record(|c| {
            for (id, address) in changed {
                if let Some(t) = c.state.tasks.get_mut(&id) {
                    t.workspace.running = address;
                    c.touch(id);
                }
            }
            Ok(())
        });
        if let Err(e) = noted.await {
            tracing::warn!("factory: noting what runs: {}", e.message);
        }
    }

    fn queue(self: &Arc<Self>, effect: Effect) {
        let lane = lane_of(&effect);
        let mut lanes = self.lanes.lock();
        let sender = lanes.entry(lane).or_insert_with(|| {
            let (sender, mut effects) = mpsc::unbounded_channel::<Effect>();
            let running = self.clone();
            super::spawn(&self.runtime, async move {
                loop {
                    let effect = tokio::select! {
                        _ = running.stop.cancelled() => return,
                        effect = effects.recv() => effect,
                    };
                    let Some(effect) = effect else { return };
                    // A stopped one stays open and is looked up by the next host.
                    let outcome = tokio::select! {
                        _ = running.stop.cancelled() => return,
                        // A fault in one step must not end the lane: nothing after it would happen.
                        outcome = AssertUnwindSafe(erase(running.perform(&effect))).catch_unwind() => outcome,
                    };
                    let done = outcome
                        .unwrap_or_else(|_| Err(IdeError::internal("this step broke off inside OpenIDEA").into()));
                    let for_good = done.as_ref().is_err_and(|e| e.for_good);
                    let outcome = ended(done);
                    if let EffectOutcome::Failed { reason } = &outcome {
                        tracing::warn!("factory: {:?} failed: {reason}", effect.kind);
                    }
                    // What isn't recorded as ended is never handed out again while this host lives.
                    let mut wait = Duration::from_secs(1);
                    while let Err(e) = running.record_end(&effect.id, &outcome, for_good).await {
                        tracing::error!("factory: recording the end of a step: {}", e.message);
                        // The process that has the record now finds out for itself.
                        if !running.factory.is_writer().await {
                            break;
                        }
                        tokio::select! {
                            _ = running.stop.cancelled() => return,
                            _ = tokio::time::sleep(wait) => wait = (wait * 2).min(Duration::from_secs(60)),
                        }
                    }
                }
            });
            sender
        });
        let _ = sender.send(effect);
    }

    async fn record_end(&self, id: &str, outcome: &EffectOutcome, for_good: bool) -> IdeResult<()> {
        match outcome {
            EffectOutcome::Failed { reason } if for_good => self.factory.refuse_effect(id, reason.clone()).await,
            _ => self.factory.finish_effect(id, outcome.clone()).await,
        }
    }

    async fn perform(self: &Arc<Self>, effect: &Effect) -> Result<EffectOutcome, Stopped> {
        let _commits = match (&effect.kind, effect.task) {
            (
                EffectKind::Integrate { .. }
                | EffectKind::OpenPullRequest { .. }
                | EffectKind::PushUpdate { .. }
                | EffectKind::Recommit { .. }
                | EffectKind::SwitchBranch { .. }
                | EffectKind::StartOver { .. }
                | EffectKind::DropWork
                | EffectKind::BringWorkBack,
                Some(task),
            ) => Some(self.commits_of(task).await),
            _ => None,
        };
        let done: IdeResult<EffectOutcome> = match &effect.kind {
            EffectKind::StartWork { member } | EffectKind::Wake { member, .. } => {
                // The first part that begins moves the ticket of the whole.
                if let (EffectKind::StartWork { .. }, Some(task), Ok(host)) = (&effect.kind, effect.task, self.host())
                    && let Some(note) =
                        erase(review::move_whole(&host, &self.places.root, &self.factory, task, "start")).await
                {
                    tracing::info!("factory: {note}");
                }
                let _commits = match &effect.kind {
                    EffectKind::Wake { .. } => self.before_turn(member).await?,
                    // It takes the commits itself.
                    _ => None,
                };
                let done = erase(self.with_a_model(effect, member)).await;
                if let (EffectKind::Wake { .. }, Err(e)) = (&effect.kind, &done) {
                    self.lead_failed(member, &e.message).await;
                }
                Ok(done?)
            }
            EffectKind::StopTurn { member, deliveries, whole } => {
                erase(self.stop_turn(member, deliveries, *whole)).await
            }
            EffectKind::EndTurn { member } => {
                if let Some(session) = self.holder(member) {
                    let agents = self.agents()?;
                    erase(self.end_turns(&agents, std::slice::from_ref(&session))).await;
                }
                Ok(EffectOutcome::Done)
            }
            EffectKind::Release { member } => erase(self.release(member)).await,
            EffectKind::PauseAll => erase(self.pause()).await,
            EffectKind::ResumeAll => erase(self.resume(&effect.id)).await,
            EffectKind::HoldMember { member } => erase(self.hold(member)).await,
            EffectKind::FreeMember { member } => erase(self.free(&effect.id, member)).await,
            EffectKind::Integrate { candidate } => {
                let task = effect.task.ok_or_else(|| IdeError::internal("a landing without a task"))?;
                self.remind_waits_out(task, candidate).await?;
                self.note_copy(Some(task), |at| names::land_folder(at, task), false).await?;
                let outcome = match erase(landing::integrate(self, task, candidate, &self.stop)).await {
                    Ok(outcome) => outcome,
                    Err(e) => return Err(self.not_landed(task, candidate, e).await),
                };
                if let EffectOutcome::Integrated { landing } = &outcome {
                    erase(self.keep_version(Some(task), &landing.commit, None)).await?;
                    self.sampler.lock().disk_changed();
                } else if matches!(outcome, EffectOutcome::Rejected { .. }) {
                    landing::forget(self, task).await;
                }
                Ok(outcome)
            }
            EffectKind::RestoreVersion { version } => {
                let (version, id) = (*version, effect.id.clone());
                let found = self.places_of_version(version).await.map_err(Stopped::when(&[ErrorKind::NotFound]))?;
                let is_home = found.0.is_none();
                let (places, state) = (found.1, self.factory.read(State::clone).await?);
                let state_built_by = state.design.built_by;
                let has_built = is_home && state.design.pages.iter().any(|p| p.shelf == DesignShelf::Built);
                let restored = super::blocking(move || versions::restore(&places, &state, version, &id)).await;
                // The version is gone, or the product is as it was in it.
                let commit = restored.map_err(Stopped::when(&[ErrorKind::NotFound, ErrorKind::InvalidInput]))?;
                erase(self.keep_version(None, &commit, Some(version))).await?;
                if has_built {
                    // Designs do not go back with the product.
                    let note = went_back(version, state_built_by);
                    let told = self.factory.record(|c| {
                        ide_factory::design::note(c, note);
                        Ok(())
                    });
                    told.await?;
                    design::on_disk(self);
                }
                Ok(EffectOutcome::Restored { commit })
            }
            EffectKind::DescribePullRequest { candidate } => {
                let record = self.record_of(effect.task).await?;
                let k = record
                    .candidates
                    .iter()
                    .find(|k| &k.letter == candidate)
                    .cloned()
                    .ok_or_else(|| Stopped::because(format!("There is no candidate {candidate}")))?;
                let root = self.places_in(record.card.repository.as_deref()).await?.root;
                let diff = super::blocking(move || review::describe(&root, &k.base, &k.commit)).await?;
                Ok(EffectOutcome::Described { diff })
            }
            EffectKind::FindTicket { keys } => {
                let host = self.host()?;
                erase(review::look_up_ticket(&host, &self.places.root, keys)).await
            }
            EffectKind::OpenPullRequest { candidate } => Ok(erase(self.open_pull_request(effect, candidate)).await?),
            EffectKind::PushUpdate { candidate } => {
                // It may have been handed out before the person set the task aside.
                if self.is_aside(effect.task).await? {
                    return Ok(EffectOutcome::Done);
                }
                let (branch, commit) = self.branch_at(effect, candidate).await?;
                self.may_leave(effect, &commit).await?;
                let root = self.with_repository(effect.task).await?.1.root;
                // Looking for secrets takes a while.
                if self.is_aside(effect.task).await? {
                    return Ok(EffectOutcome::Done);
                }
                self.may_go_out(effect.task, candidate).await?;
                let (host, home, there) = (self.host()?, self.places.root.clone(), root.clone());
                super::blocking(move || super::push_check::may_push(&host, &home, &there))
                    .await
                    .map_err(Stopped::when(&[ErrorKind::InvalidInput]))?;
                let (cancel, pushed) = (self.stop.clone(), commit.clone());
                super::blocking(move || review::push(&root, &review::remote(&root), &branch, &pushed, &cancel)).await?;
                Ok(EffectOutcome::Pushed { commit })
            }
            // After a cut-off it looks at the branch itself, so the move always ends: done or refused.
            EffectKind::Recommit { move_id } => {
                let task = effect.task.ok_or_else(|| IdeError::internal("a change of commits without a task"))?;
                self.note_copy(Some(task), |at| names::commit_folder(at, task), false).await?;
                erase(committer::recommit(self, task, move_id, &self.stop)).await?;
                Ok(EffectOutcome::Done)
            }
            EffectKind::SwitchBranch { branch } => {
                let record = self.record_of(effect.task).await?;
                let places = self.places_in(record.card.repository.as_deref()).await?;
                let at = record.workspace.path.map(|p| p.0).filter(|at| !versions::same(at, &places.root));
                let at = at.ok_or_else(|| Stopped::because("The task has no folder of its own"))?;
                let branch = branch.clone();
                blocking_step(move || switch_back(&places.root, &at, &branch)).await?;
                Ok(EffectOutcome::Done)
            }
            EffectKind::StartOver { .. } => {
                let task = effect.task.ok_or_else(|| IdeError::internal("a new start without a task"))?;
                self.start_over(task).await?;
                Ok(EffectOutcome::Done)
            }
            EffectKind::PrepareRepository { repository } => {
                let ready = erase(super::repositories::prepare(self, repository)).await?;
                self.sampler.lock().disk_changed();
                Ok(ready)
            }
            EffectKind::ReadRepository { repository } => {
                let read = reading::run::perform(self, repository).await;
                self.sampler.lock().disk_changed();
                Ok(read)
            }
            EffectKind::WriteBrief => Ok(erase(brief::write(self, effect.task)).await?),
            EffectKind::MakeSubTask => erase(sub_tasks::make(self, effect.task)).await,
            EffectKind::DropSubTask { key } => erase(sub_tasks::remove(self, effect.task, key)).await,
            EffectKind::PrepareReview { .. } => {
                let host = self.host()?;
                if let Some(review) = self.record_of(effect.task).await?.review {
                    self.note_copy(effect.task, |at| names::review_folder(at, review.id), true).await?;
                }
                let at = self.with_repository(effect.task).await?.1;
                erase(reviewing::prepare(&host, &self.factory, &at, effect.task, &self.stop)).await
            }
            EffectKind::SendReview => {
                let host = self.host()?;
                let at = self.with_repository(effect.task).await?.1;
                let sent = erase(reviewing::send(&host, &self.factory, &at, effect.task, &self.stop)).await;
                // Somebody pushed since it was read: the person looks again first.
                Ok(sent.map_err(Stopped::when(&[ErrorKind::OutOfSync]))?)
            }
            EffectKind::DropReview => {
                let host = self.host()?;
                let at = self.with_repository(effect.task).await?.1;
                erase(reviewing::drop_checkout(&host, &self.factory, &at, effect.task)).await
            }
            EffectKind::RecreateWorkspace => {
                let record = self.record_of(effect.task).await?;
                let places = self.places_in(record.card.repository.as_deref()).await?;
                let made = super::blocking(move || versions::recreate(&places, &record));
                // No commit of the task is left.
                let workspace = made.await.map_err(Stopped::when(&[ErrorKind::NotFound]))?;
                Ok(EffectOutcome::Workspace { workspace })
            }
            EffectKind::PrepareTry { version } => {
                let version = *version;
                let found = self.places_of_version(version).await.map_err(Stopped::when(&[ErrorKind::NotFound]))?;
                let (repository, places) = found;
                let known = self.factory.read(undo_start::known).await?;
                let prepared = blocking_step(move || {
                    let Places { root, data, worktrees, .. } = &places;
                    let at = worktrees.join(names::version_folder(&places));
                    made::copy_in(data, &at, true, repository.as_deref())?;
                    let commit = versions::commit_of(root, &names::version_ref(&places, version))
                        .ok_or_else(|| Stopped::because(format!("Version {version} is not kept here")))?;
                    // New files the person made while trying the last one stay, but what they changed
                    // in the project's own files is written over.
                    let kept = saved::keep(data, &at, &known, saved::Kind::Task)
                        .map_err(Stopped::when(&[ErrorKind::InvalidInput]))?;
                    git::moved(root, &at, &commit, false)?;
                    Ok((git::in_checkout(&at, &git::project_folder(root)?), kept))
                });
                let (folder, kept) = prepared.await?;
                if let (Some(kept), Ok(host)) = (kept, self.host()) {
                    super::tell_saved(&host, &self.places.root, &[kept]);
                }
                Ok(EffectOutcome::Prepared { folder: IpcPath(folder) })
            }
            EffectKind::CleanUp { task, old_saved, by_person } => {
                let host = self.host()?;
                let wanted = resources::Wanted { task: *task, old_saved: *old_saved, left: *by_person };
                let receipt =
                    erase(resources::clean_up(&host, &self.factory, &self.places, wanted, &effect.id)).await?;
                self.sampler.lock().disk_changed();
                if let Some(id) = task {
                    erase(self.forget_branch(*id)).await;
                    erase(self.forget_commits(*id)).await;
                }
                erase(self.forget_landed(*task)).await;
                Ok(EffectOutcome::Cleaned { receipt })
            }
            EffectKind::DropWork => {
                let record = self.record_of(effect.task).await?;
                let places = self.places_in(record.card.repository.as_deref()).await?;
                let repository = record.card.repository.clone();
                let rules = self.factory.read(move |s| s.terms(repository.as_deref()).commit).await?;
                let (tip, saved) = blocking_step(move || quick::drop_work(&places, &record, &rules)).await?;
                self.sampler.lock().disk_changed();
                Ok(EffectOutcome::WorkDropped { tip, saved })
            }
            EffectKind::BringWorkBack => {
                let record = self.record_of(effect.task).await?;
                let places = self.places_in(record.card.repository.as_deref()).await?;
                let workspace = blocking_step(move || quick::bring_back(&places, &record)).await?;
                self.sampler.lock().disk_changed();
                Ok(EffectOutcome::Workspace { workspace })
            }
            EffectKind::ForgetBranch => {
                erase(self.forget_landed(effect.task)).await;
                Ok(EffectOutcome::Done)
            }
            EffectKind::Notify { title, text, decision, in_window } => {
                // Questions from before the flag name only their decision.
                self.announce(title, text, *in_window || decision.is_some()).await;
                Ok(EffectOutcome::Done)
            }
            EffectKind::RefreshSources => {
                // Nothing the person has to decide: it is read again later.
                if let Err(e) = erase(self.refresh_sources()).await {
                    tracing::info!("factory: reading the connected sources: {}", e.message);
                    *self.read_at.lock() = Instant::now() + READ_AGAIN;
                }
                Ok(EffectOutcome::Done)
            }
            EffectKind::ResolveSkills => {
                erase(skills::refresh(&self.factory, &self.paths(), dirs::home_dir())).await?;
                Ok(EffectOutcome::Done)
            }
        };
        Ok(done?)
    }

    /// Why a merge failed. It fails every time when its candidate or the commit is gone, and when it was
    /// refused: the branch has it already, or the copy it is made in holds work of somebody.
    async fn not_landed(&self, task: u32, candidate: &str, error: IdeError) -> Stopped {
        let read = self.factory.read(|s| {
            let all = s.tasks.get(&task).map(|t| t.candidates.as_slice()).unwrap_or_default();
            all.iter().find(|k| k.letter == candidate).map(|k| k.commit.clone())
        });
        let commit = match read.await {
            Ok(Some(commit)) => commit,
            Ok(None) => return Stopped::because(error.message),
            Err(_) => return error.into(),
        };
        let Ok(Places { root, .. }) = self.places_of(task).await else { return error.into() };
        if super::blocking(move || is_gone(&root, &commit)).await.unwrap_or(false) {
            return Stopped::because(commit_gone(candidate));
        }
        Stopped::when(&[ErrorKind::InvalidInput])(error)
    }

    /// The task's branch and the commit of `candidate` on it.
    async fn branch_at(&self, effect: &Effect, candidate: &str) -> Result<(String, String), Stopped> {
        let record = self.record_of(effect.task).await?;
        let k = record
            .candidates
            .iter()
            .find(|k| k.letter == candidate)
            .ok_or_else(|| Stopped::because(format!("There is no candidate {candidate}")))?;
        let branch = record.workspace.branch.clone().unwrap_or_else(|| k.branch.clone());
        let (root, commit) = (self.places_in(record.card.repository.as_deref()).await?.root, k.commit.clone());
        if super::blocking(move || is_gone(&root, &commit)).await? {
            return Err(Stopped::because(commit_gone(candidate)));
        }
        Ok((branch, k.commit.clone()))
    }

    /// Refuses a commit that would take a secret along, also one that a later commit took out again.
    /// Every push of the factory asks this first; the commits can't change until it is done. A secret
    /// stays in them until the next hand-over; only a look that failed is worth another try.
    async fn may_leave(&self, effect: &Effect, commit: &str) -> Result<(), Stopped> {
        let record = self.record_of(effect.task).await?;
        let (known, repository) = (record.not_secret, record.card.repository);
        let read = |s: &State| {
            let repository = repository.as_deref();
            let of_task = effect.task.and_then(|t| s.tasks.get(&t)).map(|t| s.branch_of(t));
            let branch = of_task.unwrap_or_else(|| s.terms(repository).branch);
            (branch, review::by_pull_request(s, repository))
        };
        let (branch, by_pull_request) = self.factory.read(read).await?;
        let (root, commit) = (self.places_in(repository.as_deref()).await?.root, commit.to_owned());
        super::blocking(move || committer::may_leave(&root, &branch, by_pull_request, &commit, &known))
            .await
            .map_err(Stopped::when(&[ErrorKind::InvalidInput]))
    }

    /// Pushes the task's branch and opens its pull request, or finds the one a cut-off attempt
    /// opened; then moves its ticket to review.
    async fn open_pull_request(&self, effect: &Effect, candidate: &str) -> Result<EffectOutcome, Stopped> {
        let task = effect.task.ok_or_else(|| IdeError::internal("a pull request without a task"))?;
        // It may have been handed out before the person set the task aside.
        if self.is_aside(effect.task).await? {
            return Ok(EffectOutcome::Done);
        }
        let (branch, commit) = self.branch_at(effect, candidate).await?;
        // Before anything is said or sent, so a refusal never reads as if something had gone out.
        self.may_leave(effect, &commit).await?;
        let (record, text, target) = self
            .factory
            .read(|s| {
                let record = s.tasks.get(&task).cloned();
                let text = record.as_ref().map(|r| engine::pull_request_text(s, r));
                let repository = record.as_ref().and_then(|r| r.card.repository.as_deref());
                let target = match s.terms(repository).landing {
                    LandingMode::PullRequest { target } => target.unwrap_or_default(),
                    LandingMode::Merge => String::new(),
                };
                (record, text, target)
            })
            .await?;
        let (Some(record), Some((title, description))) = (record, text) else {
            return Err(Stopped::because(format!("There is no task #{task}")));
        };
        let root = self.places_in(record.card.repository.as_deref()).await?.root;
        self.remind_waits_out(task, candidate).await?;
        let host = self.host()?;
        let (at, home, there) = (host.clone(), self.places.root.clone(), root.clone());
        super::blocking(move || super::push_check::may_push(&at, &home, &there))
            .await
            .map_err(Stopped::when(&[ErrorKind::InvalidInput]))?;
        // Looking for secrets takes a while.
        if self.is_aside(effect.task).await? {
            return Ok(EffectOutcome::Done);
        }
        self.may_go_out(effect.task, candidate).await?;
        let ((client, repo), pushed) = {
            let (host, root, branch, commit, cancel) =
                (host.clone(), root.clone(), branch.clone(), commit.clone(), self.stop.clone());
            blocking_step(move || {
                // Where `origin` leads is for the person to change.
                let found = review::ado(&host, &root).map_err(Stopped::when(&[ErrorKind::Unavailable]))?;
                Ok((found, review::push(&root, &review::remote(&root), &branch, &commit, &cancel)))
            })
            .await?
        };
        if let Err(e) = pushed {
            self.went_out(format!("{branch} was being pushed when it failed, and it may have arrived")).await?;
            return Err(e.into());
        }
        if self.is_aside(effect.task).await? {
            self.went_out(format!("{branch} was pushed")).await?;
            return Ok(EffectOutcome::Done);
        }
        // One that was abandoned is followed by a new one.
        let known = record.card.pull_request.as_ref().filter(|p| p.state == PullRequestState::Open).map(|p| p.id);
        let texts = (title.as_str(), description.as_str());
        let opened = review::open(&client, &repo, known, &branch, &commit, &target, texts, &self.stop).await;
        if opened.is_err() {
            self.went_out(format!("{branch} was pushed")).await?;
        }
        let pr = match opened {
            Ok(pr) => pr,
            // Another commit went out as this branch: trying again can't change it.
            Err(e) if e.kind == ErrorKind::AlreadyExists => return Err(Stopped::because(e.message)),
            // A cut-off attempt may have opened it, and it can't be looked up now.
            Err(e) if effect.interrupted => return Ok(EffectOutcome::Unclear { reason: e.message }),
            Err(e) => return Err(e.into()),
        };
        // The tickets are the project's, wherever the work is.
        let note = review::move_ticket(&host, &self.places.root, &record, "review").await;
        let repository = record.card.repository.clone();
        let pull_request = PullRequest { repository, ..review::pull_request(&pr, candidate, &commit, now_ms()) };
        Ok(EffectOutcome::PullRequestOpened { pull_request, note })
    }

    /// Whether the person set the task aside: then nothing of it is sent out.
    async fn is_aside(&self, task: Option<u32>) -> IdeResult<bool> {
        self.factory.read(|s| task.and_then(|t| s.tasks.get(&t)).is_some_and(TaskRecord::is_aside)).await
    }

    /// Refuses for good what is not the newest candidate any more, or whose folder is on another branch.
    async fn may_go_out(&self, task: Option<u32>, candidate: &str) -> Result<(), Stopped> {
        let task = task.ok_or_else(|| IdeError::internal("a push without a task"))?;
        let may = self.factory.read(|s| engine::may_go_out(s, task, candidate)).await?;
        may.map_err(|e| Stopped::because(e.message))
    }

    /// Something left this computer without a result that says so, so the start can't be undone.
    async fn went_out(&self, what: String) -> IdeResult<()> {
        self.factory
            .record(|c| {
                c.state.outward.get_or_insert(what);
                Ok(())
            })
            .await
    }

    /// The local branch of a task whose pull request was merged goes once its workspace has.
    async fn forget_branch(&self, task: u32) {
        let gone = self.factory.read(|s| {
            let t = s.tasks.get(&task)?;
            let merged = t.card.pull_request.as_ref().is_some_and(|p| p.state == PullRequestState::Merged);
            let reclaimed = t.workspace.state == WorkspaceState::Reclaimed;
            let ours: Vec<String> = t.candidates.iter().map(|k| k.commit.clone()).collect();
            if merged && reclaimed { t.workspace.branch.clone().zip(Some(ours)) } else { None }
        });
        let Ok(Some((branch, ours))) = gone.await else { return };
        let Ok(Places { root, .. }) = self.places_of(task).await else { return };
        let forgotten = super::blocking(move || {
            let Some(tip) = git::commit_of(&root, &git::branch_ref(&branch))? else { return Ok(()) };
            if has_more(&root, &branch, &ours)? {
                tracing::info!("factory: {branch} stays: it has commits that nobody handed over");
                return Ok(());
            }
            review::forget_branch(&root, &branch, &tip)
        });
        if let Err(e) = forgotten.await {
            tracing::warn!("factory: deleting the branch of #{task}: {}", e.message);
        }
    }

    /// The branches of tasks that were merged here go: their commits are in the project's branch, and
    /// versions and candidates have refs of their own. `None`: those of every such task. One that has to
    /// stay is looked at again with the next cleanup.
    async fn forget_landed(&self, only: Option<u32>) {
        let Ok(host) = self.host() else { return };
        let read = self.factory.read(|s| {
            let of = |t: &TaskRecord| {
                let landing = t.landing.as_ref().filter(|_| is_merged_here(t))?;
                let folder = t.workspace.path.as_ref().map(|p| p.0.clone());
                Some((t.card.id, t.workspace.branch.clone()?, folder, landing.branch.clone()))
            };
            s.tasks.values().filter(|t| only.is_none_or(|id| id == t.card.id)).filter_map(of).collect::<Vec<_>>()
        });
        for (task, branch, folder, into) in read.await.unwrap_or_default() {
            let Ok((repository, places)) = self.with_repository(Some(task)).await else { continue };
            let open: Vec<PathBuf> = host.projects().iter().map(|p| p.root.clone()).collect();
            let (name, at) = (branch.clone(), folder.clone());
            let _commits = self.commits_of(task).await;
            let gone = super::blocking(move || {
                if !workspace::is_made(&places, task, repository.as_deref(), &name)? {
                    return Ok(None);
                }
                workspace::let_go(&places, &name, at.as_deref(), &into, &open)
            });
            match gone.await {
                Ok(None) => {}
                Ok(Some(why)) => tracing::info!("factory: {branch} stays: {why}"),
                Err(e) => tracing::warn!("factory: deleting the branch of #{task}: {}", e.message),
            }
            // A new round may have begun in the folder meanwhile.
            let goes_on = self.factory.read(|s| s.tasks.get(&task).is_some_and(|t| t.card.state != TaskState::Done));
            if let Some(at) = folder.filter(|at| at.is_dir())
                && goes_on.await.unwrap_or_default()
                && let Err(e) = super::blocking(move || workspace::back_on_branch(&at, &branch)).await
            {
                tracing::warn!("factory: the branch of #{task}: {}", e.message);
            }
        }
    }

    /// What the Committer kept of a task's folder goes once the folder has.
    async fn forget_commits(&self, task: u32) {
        let gone = |s: &State| s.tasks.get(&task).is_some_and(|t| t.workspace.state == WorkspaceState::Reclaimed);
        if !self.factory.read(gone).await.unwrap_or_default() {
            return;
        }
        let Ok(places) = self.places_of(task).await else { return };
        if let Err(e) = super::blocking(move || committer::forget(&places, task)).await {
            tracing::warn!("factory: removing what was kept of #{task}: {}", e.message);
        }
    }

    async fn record_of(&self, task: Option<u32>) -> IdeResult<TaskRecord> {
        let task = task.ok_or_else(|| IdeError::internal("the effect names no task"))?;
        let record = self.factory.read(|s| s.tasks.get(&task).cloned()).await?;
        record.ok_or_else(|| IdeError::not_found(format!("There is no task #{task}")))
    }

    /// Keeps the commit of the version that is about to be recorded, under the number the record
    /// claims for it: a merge read from a pull request and a landing here never share one.
    async fn keep_version(&self, task: Option<u32>, commit: &str, restores: Option<u32>) -> IdeResult<()> {
        if self.factory.read(|s| s.versions.iter().any(|v| v.commit == commit)).await? {
            return Ok(());
        }
        let claimed = commit.to_owned();
        let number = self.factory.record(move |c| Ok(engine::claim_version(c, &claimed))).await?;
        let known = self
            .factory
            .read(|s| {
                let proof: BTreeSet<String> = task
                    .and_then(|t| s.tasks.get(&t))
                    .map(|t| t.checks.iter().flat_map(|k| k.proof.iter().map(|p| p.digest.clone())).collect())
                    .unwrap_or_default();
                if s.versions.iter().any(|v| v.commit == commit) {
                    return None;
                }
                let title = match (task.and_then(|t| s.tasks.get(&t)), restores) {
                    (Some(t), _) => t.card.title.clone(),
                    (None, Some(version)) => format!("Back to Version {version}"),
                    (None, None) => String::new(),
                };
                Some(versions::Manifest {
                    version: number,
                    task,
                    title,
                    at_ms: now_ms(),
                    restores,
                    proof: proof.into_iter().collect(),
                })
            })
            .await?;
        let Some(manifest) = known else { return Ok(()) };
        let places = match (task, restores) {
            (Some(task), _) => self.places_of(task).await?,
            (None, Some(version)) => self.places_of_version(version).await?.1,
            (None, None) => self.places.clone(),
        };
        let commit = commit.to_owned();
        super::blocking(move || versions::make(&places, &commit, &manifest)).await.map(drop)
    }

    // -----------------------------------------------------------------------------------------
    // Members at work

    /// Starts or wakes `name`. A model the account does not allow is not tried again: the next one of
    /// its role is, at once, and without any left it waits for the person.
    async fn with_a_model(self: &Arc<Self>, effect: &Effect, name: &str) -> Result<EffectOutcome, Stopped> {
        let mut effect = effect.clone();
        let id = effect.id.clone();
        let mut times = 0;
        loop {
            let read = |s: &State| (engine::waits_for_model(s, name), s.member(name).and_then(|m| m.model.clone()));
            let (waits, model) = self.factory.read(read).await?;
            if let Some(model) = waits {
                return Err(Stopped::because(engine::no_model(&model)));
            }
            let done = match &effect.kind {
                EffectKind::Wake { deliveries, .. } => {
                    erase(self.wake(&effect, name, deliveries)).await.map_err(Stopped::from)
                }
                _ => erase(self.start_work(&effect, name)).await,
            };
            let e = match done {
                Ok(done) => return Ok(done),
                Err(e) => e,
            };
            match self.note_refused(name, model.as_deref(), &e.message, false).await? {
                Some(refused) if refused.news => {}
                // Without news the same would happen again at once.
                Some(refused) if !refused.left => continue,
                _ => return Err(e),
            }
            // The message that failed is in the conversation: what follows it needs a mark of its own.
            times += 1;
            effect.id = format!("{id}-model{times}");
            effect.interrupted = true;
        }
    }

    /// Takes note when `error` says that the account may not use the model of `name`. `None`: it says
    /// something else.
    async fn note_refused(
        &self,
        name: &str,
        ran: Option<&str>,
        error: &str,
        go_on: bool,
    ) -> IdeResult<Option<Refused>> {
        let read = |s: &State| {
            let (provider, model) = engine::refused_in(s, name, ran, error)?;
            let news = !engine::is_refused(s, &provider, &model);
            Some((provider, model, news))
        };
        let Some((provider, model, news)) = self.factory.read(read).await? else { return Ok(None) };
        if news {
            tracing::warn!("factory: {name} may not use {model} with this account");
            if let Ok(agents) = self.agents_now() {
                agents.forget_models(&provider);
            }
        }
        let left = self.factory.record(|c| Ok(engine::model_refused(c, name, &model, go_on && news))).await?;
        Ok(Some(Refused { left, news }))
    }

    async fn start_work(self: &Arc<Self>, effect: &Effect, name: &str) -> Result<EffectOutcome, Stopped> {
        let task = effect.task.ok_or_else(|| IdeError::internal("work without a task"))?;
        // Paused meanwhile, it starts with everybody else when the factory goes on.
        let wanted = |s: &State| !s.paused && s.tasks.get(&task).is_some_and(|t| t.holder() == Some(name));
        let (_room, _commits) = loop {
            let start = Start { kind: StartKind::Session, task: Some(task), member: Some(name.to_owned()), what: None };
            let Some(room) = erase(gate::room(self, start, wanted, &self.stop)).await? else {
                return Ok(EffectOutcome::Done);
            };
            if let Ok(commits) = self.commits_lock(task).try_lock_owned() {
                break (room, commits);
            }
            // A merge that has the commits may wait for room itself, so the room is given back first.
            drop(room);
            drop(self.commits_of(task).await);
        };
        if let Err(e) = self.start_over(task).await {
            // It goes on from where it is and is looked at again.
            tracing::warn!("factory: starting #{task} over: {}", e.message);
        }
        let state = self.factory.read(State::clone).await?;
        let (Some(member), Some(record)) = (state.member(name), state.tasks.get(&task)) else {
            return Ok(EffectOutcome::Done);
        };
        // It was taken back in the meantime, or the person has it for now.
        if record.holder() != Some(name) || member.state == MemberState::Gone || engine::held(&state, name) {
            return Ok(EffectOutcome::Done);
        }
        let agents = self.agents()?;
        let candidate = (member.role == Role::Tester).then(|| record.candidate().map(|c| c.letter.clone())).flatten();
        let workspace = self.workspace(&state, member, record).await?;
        let seat = AgentTaskFactory {
            project: self.key.clone(),
            member: name.to_owned(),
            role: role_id(member.role).into(),
            task: Some(task),
            candidate,
            rules: Some(prompts::rules(&state, member)),
        };
        let at_work = state.members.iter().filter(|m| m.task.is_some()).count().max(1) as u32;
        *self.env.lock() = resources::build_env(&state.limits, at_work);
        let known = match self.seated(&agents, &seat, &workspace) {
            Some(known) if self.takes_model(&agents, member, &known).await => Some(known),
            Some(other) => {
                agents.archive(&other.id)?;
                None
            }
            None => None,
        };
        let session = match known {
            Some(known) => known,
            None => {
                self.open_session(&agents, &state, member, seat, Some(&workspace), prompts::session_title(record))
                    .await?
            }
        };
        self.leave_others(&agents, name, &session.id);
        self.sit(name, &session.id);
        let cut = effect.interrupted && self.was_cut(&agents, &session.id, &effect.id)?;
        let mark = if cut { format!("{}-{}", effect.id, effect.attempts) } else { effect.id.clone() };
        let mut text = prompts::work(&state, member, record, cut, &mark);
        if member.role == Role::Tester && record.candidates.len() > 1 {
            let data = self.places.data.clone();
            let runs = super::blocking(move || super::checks::runs(&data, task)).await.unwrap_or_default();
            text = format!("{}\n{text}", prompts::tested_before(record, &runs));
        }
        self.say(&agents, member, &session.id, &mark, text).await?;
        // The task's branch is the one that was made for it; somebody may have another checked out there.
        let branch = match member.role {
            Role::Tester => session.branch,
            _ => {
                let (data, repository) = (self.places.data.clone(), record.card.repository.clone());
                let made = move || workspace::branch_of(&data, task, repository.as_deref());
                let known = record.workspace.branch.clone();
                known.or(super::blocking(made).await?).or(session.branch)
            }
        };
        Ok(EffectOutcome::Started {
            member: name.to_owned(),
            session: session.id,
            worktree: Some(IpcPath(workspace)),
            branch,
        })
    }

    /// The folder a member works in on `record`: the task's own workspace, or for a Tester a copy
    /// of exactly the candidate.
    async fn workspace(
        self: &Arc<Self>,
        state: &State,
        member: &Member,
        record: &TaskRecord,
    ) -> Result<PathBuf, Stopped> {
        let id = record.card.id;
        if member.role == Role::Tester {
            self.note_copy(Some(id), |at| names::check_folder(at, id), false).await?;
            let places = self.places.of_task(state, record)?;
            let candidate = record.candidate().ok_or_else(|| Stopped::because(format!("#{id} has no candidate")))?;
            // Git goes on when this is cut off: whoever waits for the factory to stop waits for that too.
            let alive = self.clone();
            let (at, commit) = (places.worktrees.join(names::check_folder(&places, id)), candidate.commit.clone());
            let (Places { root, data, .. }, known) = (places, undo_start::known(state));
            return blocking_step(move || {
                let _alive = alive;
                // A check left it, as far as anybody knows.
                let kept = saved::keep(&data, &at, &known, saved::Kind::Check)
                    .map_err(Stopped::when(&[ErrorKind::InvalidInput]))?;
                if let Some(kept) = kept {
                    tracing::info!("factory: {}", kept.said());
                }
                git::moved(&root, &at, &commit, true)?;
                Ok(git::in_checkout(&at, &git::project_folder(&root)?))
            })
            .await;
        }
        let repository = record.card.repository.as_deref();
        let pull_request = review::by_pull_request(state, repository);
        let wanted = workspace::Wanted {
            task: id,
            path: record.workspace.path.clone().map(|p| p.0),
            branch: record.workspace.branch.clone(),
            start: record.start_commit.clone(),
            patch: record.left_patch.as_ref().map(|file| self.places.data.join(file)),
            ticket: record.ticket.clone().filter(|_| pull_request),
            pull_request,
            base: state.branch_of(record),
            repository: record.card.repository.clone(),
        };
        let (alive, places) = (self.clone(), self.places.of_task(state, record)?);
        blocking_step(move || {
            let _alive = alive;
            workspace::of_task(&places, &wanted)
        })
        .await
    }

    /// A session that already has this seat and folder. A Tester goes on with the next candidate in the
    /// conversation in which it tested the one before.
    fn seated(&self, agents: &AgentManager, seat: &AgentTaskFactory, workspace: &Path) -> Option<AgentTask> {
        let mut all = agents.factory_members();
        // An archived one may have been put away for its model.
        all.sort_by_key(|t| t.status == AgentStatus::Archived);
        let mut all = all.into_iter();
        let same = |f: &AgentTaskFactory| AgentTaskFactory { candidate: seat.candidate.clone(), ..f.clone() } == *seat;
        let known = all.find(|t| t.factory.as_deref().is_some_and(same) && versions::same(&t.cwd.0, workspace))?;
        if known.factory.as_deref() != Some(seat) {
            agents.reseat(&known.id, seat.clone()).ok()?;
        }
        if known.status == AgentStatus::Archived {
            agents.unarchive(&known.id).ok()?;
        }
        Some(known)
    }

    /// Whether a session works with the member's model and effort now; one that has another is changed to it
    /// once its turn has ended.
    async fn takes_model(&self, agents: &AgentManager, member: &Member, known: &AgentTask) -> bool {
        if AgentManager::works_as(known, member.model.as_deref(), member.effort.as_deref()) {
            return true;
        }
        self.end_turns(agents, std::slice::from_ref(&known.id)).await;
        for choice in agents.member_choices(&known.provider, member.model.as_deref(), member.effort.as_deref()) {
            if let Err(e) = agents.set_config(&known.id, &choice.id, choice.value.clone()).await {
                tracing::info!("factory: {} starts again for its model: {}", member.label, e.message);
                return false;
            }
        }
        true
    }

    async fn open_session(
        self: &Arc<Self>,
        agents: &Arc<AgentManager>,
        state: &State,
        member: &Member,
        seat: AgentTaskFactory,
        workspace: Option<&Path>,
        title: String,
    ) -> IdeResult<AgentTask> {
        let setup = state.team.iter().find(|r| r.role == member.role);
        let provider = match setup.map(|r| r.provider.trim()).filter(|p| !p.is_empty()) {
            Some(provider) => provider.to_owned(),
            None => {
                let known = agents.clone();
                let first = super::blocking(move || Ok(known.providers().first().map(|p| p.id.clone()))).await?;
                first.ok_or_else(|| IdeError::unavailable("No agent is installed on this computer"))?
            }
        };
        // Who is on no task works in the factory's own project.
        let repository = seat.task.and_then(|t| state.tasks.get(&t)).and_then(|t| t.card.repository.as_deref());
        let places = self.places.of(state, repository)?;
        // What its agent may write goes by these.
        self.all_places().await;
        let mut servers = usage::servers_off(state, seat.task);
        if elsewhere(repository).is_some() {
            // It searches the factory's own project and would answer about that one.
            servers.insert(ide_agent::mcp::BUILTIN_MCP_NAME.to_owned(), false);
        }
        let place = workspace.unwrap_or(&places.root).to_path_buf();
        let (paths, at, library, role) = (self.paths(), place.clone(), state.skills.clone(), member.role);
        let skilled =
            super::blocking(move || skills::for_session(&paths, &at, dirs::home_dir().as_deref(), &library, role))
                .await?;
        let mut preface = prompts::role(state, member, &place);
        if let Some(briefing) = &skilled.briefing {
            preface.push('\n');
            preface.push_str(briefing);
        }
        // The usual model first, then what the person set for when it is not available.
        let mut models = vec![member.model.clone()];
        models.extend(setup.map(|r| r.fallback.clone()).unwrap_or_default().into_iter().map(Some));
        let refused = |m: &Option<String>| m.as_ref().is_some_and(|m| engine::is_refused(state, &provider, m));
        models.retain(|m| !refused(m));
        let mut why = IdeError::unavailable("The agent could not be started");
        for (tried, model) in models.into_iter().enumerate() {
            let request = NewAgentTask {
                project_root: Some(IpcPath(places.root.clone())),
                prompt: AgentPrompt { text: title.clone(), ..Default::default() },
                provider: provider.clone(),
                config: agents.member_choices(&provider, model.as_deref(), member.effort.as_deref()),
                isolation: if workspace.is_some() { Isolation::Worktree } else { Isolation::Local },
                base: None,
                worktree_path: workspace.map(|w| IpcPath(w.to_path_buf())),
                mcp_overrides: servers.clone(),
                tool_profile: None,
                skill_overrides: skilled.overrides.clone(),
                memory_overrides: None,
                idle: true,
                ephemeral: false,
                prompt_optimization: false,
                swarm: false,
                worktrees_dir: Some(IpcPath(places.worktrees.clone())),
            };
            // The Lead's session is about everything, so its name says it all.
            let title = if title == member.label { title.clone() } else { format!("{} · {title}", member.label) };
            match agents.create_member(request, title, seat.clone(), preface.clone()).await {
                Ok(made) => {
                    let (name, pins, task) = (member.name.clone(), skilled.pins, seat.task);
                    let other = (tried > 0).then(|| (model.clone(), why.message.clone()));
                    self.factory
                        .record(move |c| {
                            if let Some(task) = task {
                                ide_factory::skills::used(&mut c.state.skills, &pins, task, &name, c.now_ms);
                            }
                            if let (Some((model, why)), Some(m)) = (other, c.state.member_mut(&name))
                                && m.model != model
                            {
                                m.usual_model = m.usual_model.take().or(m.model.take());
                                m.model = model;
                                m.model_reason = Some(format!("The usual model was not available: {why}"));
                            }
                            Ok(())
                        })
                        .await?;
                    return Ok(made);
                }
                Err(e) => {
                    self.note_refused(&member.name, model.as_deref(), &e.message, false).await?;
                    why = e;
                }
            }
        }
        Err(why)
    }

    /// Whether the message `mark` names arrived and its turn ended with the host that sent it.
    fn was_cut(&self, agents: &AgentManager, session: &str, mark: &str) -> IdeResult<bool> {
        let works = |t: AgentTask| {
            use AgentStatus as A;
            matches!(t.status, A::Running | A::Starting | A::NeedsInput | A::Limited) || !t.queue.is_empty()
        };
        let reached = agents.message_reached(session, &prompts::marker(mark))? == Some(true);
        Ok(reached && !agents.task_snapshot(session).is_some_and(works))
    }

    /// Sends `text` once: a message whose mark is already in the conversation is not repeated.
    /// Returns when the agent has begun on it, or says why it didn't.
    async fn say(
        &self,
        agents: &AgentManager,
        member: &Member,
        session: &str,
        mark: &str,
        text: String,
    ) -> IdeResult<()> {
        if let Some(seat) = self.seats.lock().get_mut(&member.name) {
            (seat.asked, seat.heard_failing) = (true, false);
        }
        let said = self.say_and_wait(agents, member, session, mark, text).await;
        if let Some(seat) = self.seats.lock().get_mut(&member.name) {
            (seat.asked, seat.heard_failing) = (false, said.is_err());
        }
        said
    }

    /// Gives a session the member's model and effort, as far as it takes them.
    async fn give_model(&self, agents: &AgentManager, member: &Member, session: &str) {
        let now = agents.task_snapshot(session);
        let as_is = |t: &&AgentTask| AgentManager::works_as(t, member.model.as_deref(), member.effort.as_deref());
        let Some(task) = now.as_ref().filter(|t| !as_is(t)) else { return };
        for choice in agents.member_choices(&task.provider, member.model.as_deref(), member.effort.as_deref()) {
            if let Err(e) = agents.set_config(session, &choice.id, choice.value.clone()).await {
                tracing::warn!("factory: {} keeps its model: {}", member.label, e.message);
            }
        }
    }

    async fn say_and_wait(
        &self,
        agents: &AgentManager,
        member: &Member,
        session: &str,
        mark: &str,
        text: String,
    ) -> IdeResult<()> {
        if agents.message_reached(session, &prompts::marker(mark))?.is_none() {
            self.give_model(agents, member, session).await;
            if let Some(seat) = self.seats.lock().get_mut(&member.name) {
                seat.stopping = false;
                seat.reminders = 0;
            }
            agents.prompt(session, AgentPrompt { text, ..Default::default() }, false).await?;
        }
        let until = Instant::now() + TO_BEGIN;
        loop {
            let task = agents.task_snapshot(session).ok_or_else(|| IdeError::not_found("The session is gone"))?;
            match task.status {
                AgentStatus::Failed => {
                    let why = self.error_of(&task).await;
                    return Err(IdeError::unavailable(format!("The agent stopped: {why}")));
                }
                // It goes on by itself when the limit ends.
                AgentStatus::Limited => return Ok(()),
                AgentStatus::Archived => return Err(IdeError::unavailable("The session was archived")),
                // Queued behind the turn that runs, or begun.
                AgentStatus::Running | AgentStatus::NeedsInput => return Ok(()),
                // A short turn may have ended already.
                AgentStatus::Ready if agents.message_reached(session, &prompts::marker(mark))? == Some(true) => {
                    return Ok(());
                }
                // The turn it waited behind was cancelled, and then nothing sends the queue.
                AgentStatus::Ready => {
                    let marker = prompts::marker(mark);
                    if let Some(queued) = task.queue.iter().find(|q| q.prompt.text.contains(&marker)) {
                        agents.send_queued_now(session, &queued.id).await?;
                    }
                }
                AgentStatus::Starting => {}
            }
            if Instant::now() >= until {
                return Err(IdeError::unavailable("The agent did not begin within three minutes"));
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }

    /// Earlier sessions of a member stop: one session is one member.
    fn leave_others(&self, agents: &AgentManager, member: &str, session: &str) {
        for task in agents.factory_members() {
            let ours = task.factory.as_ref().is_some_and(|f| f.member == member && f.project == self.key);
            if ours && task.id != session && task.status != AgentStatus::Archived {
                let _ = agents.cancel(&task.id, None);
                if let Err(e) = agents.archive(&task.id) {
                    tracing::warn!("factory: closing an earlier session of {member}: {}", e.message);
                }
            }
        }
    }

    async fn wake(self: &Arc<Self>, effect: &Effect, name: &str, deliveries: &[String]) -> IdeResult<EffectOutcome> {
        let state = self.factory.read(State::clone).await?;
        // Whoever is held is woken again when it is handed back.
        let Some(member) = state.member(name).filter(|m| m.state != MemberState::Gone && !engine::held(&state, name))
        else {
            return Ok(EffectOutcome::Done);
        };
        let agents = self.agents()?;
        let lead = member.role == Role::Lead;
        // What is still to be said; the rest was settled in the meantime.
        let open: Vec<String> = deliveries
            .iter()
            .filter(|id| {
                state.messages.iter().flat_map(|m| &m.deliveries).any(|d| {
                    let wanted = match d.state {
                        DeliveryState::Queued | DeliveryState::PickedUp | DeliveryState::ForInformation => true,
                        // An earlier try failed, and this is the next one.
                        DeliveryState::NotDelivered => lead,
                        _ => false,
                    };
                    d.id == **id && wanted
                })
            })
            .cloned()
            .collect();
        if open.is_empty() {
            return Ok(EffectOutcome::Done);
        }
        let mut fresh = false;
        let opening = if member.role == Role::Architect { Some(self.opening.lock().await) } else { None };
        let session = match self.session_to_wake(&agents, &state, member).await? {
            Some(session) => session,
            // Who builds or tests has a session for a task. Without one it would start in the person's
            // checkout, knowing nothing, to answer what the board answers.
            None if member.task.is_none() && matches!(member.role, Role::Builder | Role::Tester) => {
                return erase(self.nobody_there(&state, member, open)).await;
            }
            None => {
                fresh = true;
                match erase(self.fresh_session(&agents, &state, member, &self.stop)).await? {
                    Some(session) => session,
                    None => return Ok(EffectOutcome::Done),
                }
            }
        };
        if fresh {
            self.leave_others(&agents, name, &session);
        }
        self.sit(name, &session);
        drop(opening);
        if lead && open.iter().any(|id| engine::is_persons(&state, id)) {
            self.person_first(&agents, &session).await?;
        }
        let mut left = Vec::new();
        for id in &open {
            if agents.message_reached(&session, &prompts::marker(id))?.is_none() {
                left.push(id.clone());
            }
        }
        // An edited message is said again to whoever works on it.
        let edited = |id: &String| {
            let mut all = state.messages.iter().filter(|m| m.edited_ms.is_some()).flat_map(|m| &m.deliveries);
            all.any(|d| d.id == *id && d.state == DeliveryState::PickedUp)
        };
        let again: Vec<String> = open.iter().filter(|id| !left.contains(id) && edited(id)).cloned().collect();
        let mut said = left.clone();
        if let Some(first) = left.first().cloned() {
            left.extend(again);
            let mut text = prompts::wake(&state, member, &left);
            if fresh && member.role == Role::Lead {
                text = format!("Where the work stands:\n{}\n{text}", tools::board(&state, member));
            }
            self.say(&agents, member, &session, &first, text).await?;
        } else if !again.is_empty() {
            let text = prompts::wake(&state, member, &again);
            agents.prompt(&session, AgentPrompt { text, ..Default::default() }, false).await?;
        } else if effect.interrupted && self.was_cut(&agents, &session, &open[0])? {
            let mark = format!("{}-{}", effect.id, effect.attempts);
            let text = format!(
                "{}\n\n{}",
                prompts::wake(&state, member, &open),
                prompts::go_on("You were cut off while you answered this.", &mark)
            );
            said.clone_from(&open);
            self.say(&agents, member, &session, &mark, text).await?;
        }
        let limited = agents.task_snapshot(&session).filter(|t| lead && t.status == AgentStatus::Limited);
        if let Some(task) = &limited {
            self.lead_failed(name, &limit_reached(&task.provider)).await;
        }
        // What failed meanwhile is not on its way, and the person is told so.
        let failed: BTreeSet<String> = self
            .factory
            .read(|s| {
                let all = s.messages.iter().flat_map(|m| &m.deliveries);
                all.filter(|d| d.state == DeliveryState::NotDelivered).map(|d| d.id.clone()).collect()
            })
            .await?;
        let actor = Actor::Member { name: name.to_owned(), role: member.role };
        for delivery in open {
            if failed.contains(&delivery) && (limited.is_some() || !said.contains(&delivery)) {
                continue;
            }
            // One that was taken back is picked up once more, so the id is this try's own.
            let request = FactoryRequest {
                id: format!("pickup-{delivery}-{}-{}", effect.id, effect.attempts),
                action: FactoryAction::PickUp { delivery },
            };
            // Someone may have settled it while the session began.
            if let Err(e) = self.factory.act(actor.clone(), request).await {
                tracing::debug!("factory: picking up for {name}: {}", e.message);
            }
        }
        Ok(EffectOutcome::Done)
    }

    /// A new session for `member` outside its task. `None`: it left while it waited for room.
    async fn fresh_session(
        self: &Arc<Self>,
        agents: &Arc<AgentManager>,
        state: &State,
        member: &Member,
        cancel: &CancellationToken,
    ) -> IdeResult<Option<String>> {
        let name = &member.name;
        // The Lead always answers: without it nobody could give room back or ask for more.
        let start = Start { kind: StartKind::Session, task: member.task, member: Some(name.clone()), what: None };
        let there = |s: &State| s.member(name).is_some_and(|m| m.state != MemberState::Gone);
        let _room = if member.role == Role::Lead {
            None
        } else {
            match erase(gate::room(self, start, there, cancel)).await? {
                Some(room) => Some(room),
                None => return Ok(None),
            }
        };
        let seat = AgentTaskFactory {
            project: self.key.clone(),
            member: name.clone(),
            role: role_id(member.role).into(),
            task: None,
            candidate: None,
            rules: Some(prompts::rules(state, member)),
        };
        Ok(Some(self.open_session(agents, state, member, seat, None, member.label.clone()).await?.id))
    }

    /// An Architect to ask something outside a task. `None`: the team has none that is free now, or
    /// nobody may work.
    pub(super) async fn architect(self: &Arc<Self>, cancel: &CancellationToken) -> IdeResult<Option<AtHand>> {
        if !self.may_work() {
            return Ok(None);
        }
        let alone = tokio::select! {
            alone = self.asking.clone().lock_owned() => alone,
            _ = cancel.cancelled() => return Err(IdeError::cancelled()),
        };
        let opening = tokio::select! {
            opening = self.opening.lock() => opening,
            _ = cancel.cancelled() => return Err(IdeError::cancelled()),
        };
        let state = self.factory.read(State::clone).await?;
        let is_free = |m: &&Member| {
            m.role == Role::Architect
                && m.state != MemberState::Gone
                && m.task.is_none()
                && !engine::held(&state, &m.name)
        };
        let Some(member) = state.members.iter().find(is_free).filter(|_| !state.paused).cloned() else {
            return Ok(None);
        };
        let agents = self.agents()?;
        let session = match self.session_to_wake(&agents, &state, &member).await? {
            Some(session) => session,
            None => {
                let made = erase(self.fresh_session(&agents, &state, &member, cancel)).await?;
                let Some(session) = made else { return Ok(None) };
                self.leave_others(&agents, &member.name, &session);
                session
            }
        };
        self.sit(&member.name, &session);
        drop(opening);
        Ok(Some(AtHand { agents, member, session, _alone: alone }))
    }

    /// Asks it. Returns when its agent has begun, or the message waits behind another turn.
    pub(super) async fn put_to(&self, at: &AtHand, mark: &str, text: String) -> IdeResult<()> {
        self.say(&at.agents, &at.member, &at.session, mark, text).await
    }

    /// Where the turn is that the message `mark` began.
    pub(super) fn turn_of(&self, at: &AtHand, mark: &str) -> IdeResult<reading::architect::Turn> {
        use reading::architect::Turn;
        let task = at.agents.task_snapshot(&at.session).ok_or_else(|| IdeError::not_found("The session is gone"))?;
        match task.status {
            AgentStatus::Running | AgentStatus::Starting | AgentStatus::NeedsInput => Ok(Turn::Open),
            AgentStatus::Ready => {
                let reached = at.agents.message_reached(&at.session, &prompts::marker(mark))?;
                Ok(if reached == Some(true) { Turn::Ended } else { Turn::Open })
            }
            AgentStatus::Limited => Err(IdeError::unavailable(limit_reached(&task.provider))),
            AgentStatus::Failed | AgentStatus::Archived => Err(IdeError::unavailable("The agent stopped")),
        }
    }

    /// Nobody waits for the answer any more: a message that was not begun on is taken out, and a turn
    /// that began on it is stopped.
    pub(super) async fn take_back(&self, at: &AtHand, mark: &str) {
        let marker = prompts::marker(mark);
        let Some(task) = at.agents.task_snapshot(&at.session) else { return };
        if let Some(queued) = task.queue.iter().find(|q| q.prompt.text.contains(&marker)) {
            if let Err(e) = at.agents.unqueue(&at.session, &queued.id) {
                tracing::debug!("factory: taking a question back: {}", e.message);
            }
            return;
        }
        let works = !matches!(task.status, AgentStatus::Ready | AgentStatus::Failed | AgentStatus::Archived);
        if !works || at.agents.message_reached(&at.session, &marker).ok().flatten().is_none() {
            return;
        }
        if let Some(seat) = self.seats.lock().get_mut(&at.member.name) {
            seat.stopping = true;
        }
        let _ = at.agents.cancel(&at.session, None);
    }

    /// Whoever wrote to the Lead hears at once that it can't answer now, and why.
    async fn lead_failed(&self, name: &str, why: &str) {
        let leads = self.factory.read(|s| s.member(name).is_some_and(|m| m.role == Role::Lead));
        if !leads.await.unwrap_or_default() {
            return;
        }
        let noted = self.factory.record(|c| {
            engine::lead_failed(c, why);
            Ok(())
        });
        if let Err(e) = noted.await {
            tracing::warn!("factory: that the Lead failed: {}", e.message);
        }
    }

    /// Takes the factory's own messages out of the Lead's queue. They come after what the person wrote,
    /// and during a pause not at all.
    async fn person_first(&self, agents: &AgentManager, session: &str) -> IdeResult<()> {
        let queue: Vec<(String, Vec<String>)> = agents
            .task_snapshot(session)
            .map(|t| t.queue.iter().map(|q| (q.id.clone(), prompts::marked(&q.prompt.text))).collect())
            .unwrap_or_default();
        if queue.is_empty() {
            return Ok(());
        }
        let ours = self.factory.read(|s| {
            let known = |id: &String| s.messages.iter().flat_map(|m| &m.deliveries).any(|d| d.id == *id);
            let ours = |ids: &Vec<String>| ids.iter().any(known) && !ids.iter().any(|id| engine::is_persons(s, id));
            queue.into_iter().filter(|(_, ids)| ours(ids)).collect::<Vec<_>>()
        });
        let mut back = Vec::new();
        for (queued, ids) in ours.await? {
            // Its turn may have begun just now.
            if agents.unqueue(session, &queued).is_ok() {
                back.extend(ids);
            }
        }
        self.hold_back(back).await
    }

    async fn hold_back(&self, deliveries: Vec<String>) -> IdeResult<()> {
        if deliveries.is_empty() {
            return Ok(());
        }
        self.factory
            .record(|c| {
                engine::hold_back(c, &deliveries);
                Ok(())
            })
            .await
    }

    /// The person stops an answer: see [`EffectKind::StopTurn`].
    async fn stop_turn(self: &Arc<Self>, name: &str, deliveries: &[String], whole: bool) -> IdeResult<EffectOutcome> {
        let Some(session) = self.holder(name) else { return Ok(EffectOutcome::Done) };
        let agents = self.agents()?;
        let Some(task) = agents.task_snapshot(&session) else { return Ok(EffectOutcome::Done) };
        let has = |text: &str, id: &String| text.contains(&prompts::marker(id));
        // What only waits is taken out of the queue. Whatever else was in the same message is said again.
        let mut rest = Vec::new();
        let mut waited = false;
        for q in task.queue.iter().filter(|q| deliveries.iter().any(|d| has(&q.prompt.text, d))) {
            if agents.unqueue(&session, &q.id).is_ok() {
                waited = true;
                rest.extend(prompts::marked(&q.prompt.text).into_iter().filter(|id| !deliveries.contains(id)));
            }
        }
        self.hold_back(rest).await?;
        let busy = || {
            agents.task_snapshot(&session).is_some_and(|t| {
                matches!(t.status, AgentStatus::Running | AgentStatus::Starting | AgentStatus::NeedsInput)
            })
        };
        if !busy() || waited && !whole {
            return Ok(EffectOutcome::Done);
        }
        // The marks are looked for in the text.
        agents.wait_to_show(&session).await;
        let last = agents.read_entries(&session, None, |entries| {
            entries.iter().rev().find_map(|e| match e {
                AgentEntry::User { text, .. } => Some(text.clone()),
                _ => None,
            })
        })?;
        let last = last.unwrap_or_default();
        let mut on_it = deliveries.iter().any(|d| has(&last, d));
        for id in deliveries {
            // Begun, and not in the conversation yet.
            on_it |= agents.message_reached(&session, &prompts::marker(id))? == Some(false);
        }
        let newer = self.factory.read(|s| {
            let of = s.messages.iter().filter(|m| m.author == "You").flat_map(|m| &m.deliveries);
            let open = of.filter(|d| matches!(d.state, DeliveryState::Queued | DeliveryState::PickedUp));
            open.filter(|d| !deliveries.contains(&d.id)).any(|d| has(&last, &d.id))
        });
        if !on_it && (!whole || newer.await?) {
            return Ok(EffectOutcome::Done);
        }
        if let Some(seat) = self.seats.lock().get_mut(name) {
            (seat.stopping, seat.stopped_at) = (true, Some(Instant::now()));
        }
        agents.cancel(&session, None)?;
        let until = Instant::now() + CANCELLED;
        while Instant::now() < until && busy() {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        if let Some(seat) = self.seats.lock().get_mut(name) {
            seat.stopping = false;
        }
        // Nothing sends the queue after a turn that was cancelled.
        let next = agents.task_snapshot(&session).filter(|t| t.status == AgentStatus::Ready);
        if let Some(next) = next.and_then(|t| t.queue.first().map(|q| q.id.clone()))
            && let Err(e) = agents.send_queued_now(&session, &next).await
        {
            tracing::debug!("factory: {name} goes on after a stop: {}", e.message);
        }
        Ok(EffectOutcome::Done)
    }

    /// Nobody would read these: who asked hears it and asks somebody else or reads the board.
    async fn nobody_there(&self, state: &State, member: &Member, open: Vec<String>) -> IdeResult<EffectOutcome> {
        let actor = Actor::Member { name: member.name.clone(), role: member.role };
        for delivery in open {
            let informs = |d: &ide_factory::Delivery| d.id == delivery && d.state == DeliveryState::ForInformation;
            if state.messages.iter().flat_map(|m| &m.deliveries).any(informs) {
                continue;
            }
            let reason = format!(
                "{} has no task now, so nobody reads this. What it did is on the board; new work is a task",
                member.label
            );
            if let Err(e) = self.act(actor.clone(), FactoryAction::BlockDelivery { delivery, reason }).await {
                tracing::debug!("factory: turning a request to {} down: {}", member.name, e.message);
            }
        }
        Ok(EffectOutcome::Done)
    }

    /// The session a member is talked to in: the one of its task, else the last one it had.
    async fn session_to_wake(
        &self,
        agents: &AgentManager,
        state: &State,
        member: &Member,
    ) -> IdeResult<Option<String>> {
        let holder = self.holder(&member.name);
        let ours: Vec<AgentTask> = agents
            .factory_members()
            .into_iter()
            .filter(|t| t.factory.as_ref().is_some_and(|f| f.member == member.name && f.project == self.key))
            .collect();
        let known = holder.or_else(|| member.session.clone());
        let last = ours.iter().find(|t| known.as_deref() == Some(&t.id));
        let last = last.or_else(|| ours.iter().find(|t| t.factory.as_ref().is_some_and(|f| f.task == member.task)));
        let Some(last) = last else { return Ok(None) };
        // The workspace of a finished task may be cleaned away.
        if !last.cwd.0.is_dir() {
            return Ok(None);
        }
        // A Tester's copy is of one candidate; a question later is answered from the project.
        let seat = last.factory.as_deref();
        let over = seat
            .and_then(|f| f.task)
            .and_then(|t| state.tasks.get(&t))
            .is_some_and(|t| t.card.state == TaskState::Done);
        if over && member.task.is_none() {
            return Ok(None);
        }
        // It began with other instructions, or for another part of the work. One that is in the middle of a
        // turn ends that first.
        let idle = !matches!(last.status, AgentStatus::Running | AgentStatus::Starting | AgentStatus::NeedsInput);
        let same = seat.and_then(|f| f.rules.as_deref()) == Some(prompts::rules(state, member).as_str());
        if member.task.is_none() && idle && !same && last.queue.is_empty() {
            return Ok(None);
        }
        if last.status == AgentStatus::Archived {
            agents.unarchive(&last.id)?;
        }
        Ok(Some(last.id.clone()))
    }

    /// Asks the sessions to stop and waits a moment for their turns to end. Returns how those that had
    /// a turn ended it.
    async fn end_turns(&self, agents: &AgentManager, sessions: &[String]) -> Vec<(String, TurnEnd)> {
        for seat in self.seats.lock().values_mut().filter(|s| sessions.contains(&s.session)) {
            seat.stopping = true;
        }
        let busy = |id: &String| {
            agents.task_snapshot(id).is_some_and(|t| {
                matches!(t.status, AgentStatus::Running | AgentStatus::Starting | AgentStatus::NeedsInput)
            })
        };
        let at_work: Vec<&String> = sessions.iter().filter(|id| busy(id)).collect();
        // Every call is refused by now, so a turn normally ends by itself.
        let until = Instant::now() + TO_END;
        while Instant::now() < until && sessions.iter().any(busy) {
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let cancelled: Vec<&String> = sessions.iter().filter(|id| busy(id)).collect();
        for id in &cancelled {
            let _ = agents.cancel(id, None);
        }
        // A message sent before the turn is over would wait behind it.
        let until = Instant::now() + CANCELLED;
        while Instant::now() < until && cancelled.iter().any(|id| busy(id)) {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        let end = |id: &String| match (cancelled.contains(&id), busy(id)) {
            (false, _) => TurnEnd::ByItself,
            (true, false) => TurnEnd::Stopped,
            (true, true) => TurnEnd::StillRuns,
        };
        let had_one = sessions.iter().filter(|id| at_work.contains(id) || cancelled.contains(id));
        had_one.map(|id| (id.clone(), end(id))).collect()
    }

    /// Says in a task's conversation that a pause cut its member off. One that ended its turn by itself
    /// needs no word.
    async fn note_stopped(&self, ends: &[(String, TurnEnd)]) -> IdeResult<()> {
        let cut: Vec<(String, TurnEnd)> = ends
            .iter()
            .filter(|(_, end)| *end != TurnEnd::ByItself)
            .filter_map(|(session, end)| Some((self.name_of(session)?, *end)))
            .collect();
        if cut.is_empty() {
            return Ok(());
        }
        self.factory
            .record(|c| {
                for (name, end) in cut {
                    if let Some(message) = stopped_word(c.state, &name, end, c.now_ms) {
                        c.tasks.extend(message.task);
                        c.state.messages.push(message);
                    }
                }
                Ok(())
            })
            .await
    }

    async fn release(self: &Arc<Self>, name: &str) -> IdeResult<EffectOutcome> {
        let agents = self.agents()?;
        // It may have been given something new since.
        let at_work = self.factory.read(|s| s.member(name).is_some_and(|m| m.task.is_some())).await?;
        let Some(session) = self.holder(name).filter(|_| !at_work) else { return Ok(EffectOutcome::Done) };
        self.end_turns(&agents, std::slice::from_ref(&session)).await;
        let task = agents.task_snapshot(&session);
        agents.archive(&session)?;
        self.off_the_canvas(&[name.to_owned()]).await?;
        {
            let mut seats = self.seats.lock();
            if seats.get(name).is_some_and(|s| s.session == session) {
                seats.remove(name);
            }
        }
        // A Tester's copy was only for its checks; what they proved is kept elsewhere.
        if let Some(seat) = task.and_then(|t| t.factory).filter(|f| f.candidate.is_some())
            && let Some(task) = seat.task
            // One that came back is tested again there, in the same conversation.
            && self.factory.read(|s| s.tasks.get(&task).is_none_or(|t| !engine::comes_again(t))).await?
        {
            let (places, known) = (self.places_of(task).await, self.factory.read(undo_start::known).await?);
            let gone = super::blocking(move || {
                let places = places?;
                let at = places.worktrees.join(names::check_folder(&places, task));
                let Places { root, data, .. } = places;
                if let Some(kept) = saved::keep(&data, &at, &known, saved::Kind::Check)? {
                    tracing::info!("factory: {}", kept.said());
                }
                git::drop_checkout(&root, &at)
            });
            if let Err(e) = gone.await {
                tracing::warn!("factory: removing a Tester's copy: {}", e.message);
            }
        }
        Ok(EffectOutcome::Done)
    }

    /// The members stop; the Lead still answers. A step is on record since it began, so nobody is asked
    /// to save one.
    async fn pause(self: &Arc<Self>) -> IdeResult<EffectOutcome> {
        let agents = self.agents()?;
        let leads: Vec<String> = self
            .factory
            .read(|s| s.members.iter().filter(|m| m.role == Role::Lead).map(|m| m.name.clone()).collect())
            .await?;
        let seats = self.seats.lock().clone();
        let (names, sessions): (Vec<String>, Vec<String>) =
            seats.into_iter().filter(|(name, _)| !leads.contains(name)).map(|(name, s)| (name, s.session)).unzip();
        // The Lead goes on answering the person. What the factory still wanted from it waits.
        for lead in leads.iter().filter_map(|name| self.holder(name)) {
            self.person_first(&agents, &lead).await?;
        }
        let ends = self.end_turns(&agents, &sessions).await;
        self.note_stopped(&ends).await?;
        self.off_the_canvas(&names).await?;
        Ok(EffectOutcome::Done)
    }

    /// Members whose session ended hold no frame of the design book any more.
    async fn off_the_canvas(&self, names: &[String]) -> IdeResult<()> {
        let on = |s: &State| -> Vec<String> {
            let there = |n: &&String| {
                s.design.present.iter().any(|p| p.member == **n)
                    || s.design.frames.iter().any(|f| f.holder.as_ref() == Some(*n))
            };
            names.iter().filter(there).cloned().collect()
        };
        let on = self.factory.read(on).await?;
        if on.is_empty() {
            return Ok(());
        }
        self.factory
            .record(|c| {
                on.iter().for_each(|name| ide_factory::design::leave(c.state, name));
                Ok(())
            })
            .await
    }

    /// Everyone who holds a task goes on from its last step.
    async fn resume(self: &Arc<Self>, mark: &str) -> IdeResult<EffectOutcome> {
        let state = self.factory.read(State::clone).await?;
        let mut failed = None;
        let there = |m: &&Member| m.state != MemberState::Gone && m.role != Role::Lead;
        for member in state.members.iter().filter(there).filter(|m| !engine::held(&state, &m.name)) {
            let why = "The factory was paused and goes on now.";
            if let Err(e) = erase(self.from_last_step(&state, member, why, mark)).await {
                failed = Some(format!("{} did not go on: {}", member.label, e.message));
            }
        }
        Ok(failed.map_or(EffectOutcome::Done, |reason| EffectOutcome::Failed { reason }))
    }

    /// The person took the running product: the member's turn ends, what it runs stays up.
    async fn hold(self: &Arc<Self>, name: &str) -> IdeResult<EffectOutcome> {
        if self.factory.read(|s| engine::held(s, name)).await?
            && let Some(session) = self.holder(name)
        {
            self.end_turns(self.agents()?.as_ref(), &[session]).await;
        }
        Ok(EffectOutcome::Done)
    }

    async fn free(self: &Arc<Self>, mark: &str, name: &str) -> IdeResult<EffectOutcome> {
        let state = self.factory.read(State::clone).await?;
        let Some(member) = state.member(name).filter(|m| m.state != MemberState::Gone) else {
            return Ok(EffectOutcome::Done);
        };
        // Taken again, or paused: then resuming brings it back.
        if !state.paused && !engine::held(&state, name) {
            let why =
                "The person had taken over what you were running and hands it back now. It may not be as you left it.";
            erase(self.from_last_step(&state, member, why, mark)).await?;
        }
        Ok(EffectOutcome::Done)
    }

    /// A member that holds a task goes on with it, in its session if that is still there.
    async fn from_last_step(self: &Arc<Self>, state: &State, member: &Member, why: &str, mark: &str) -> IdeResult<()> {
        let agents = self.agents()?;
        let Some(record) = member.task.and_then(|t| state.tasks.get(&t)) else { return Ok(()) };
        // Whoever waits for a model goes on when there is one.
        if record.holder() != Some(&member.name) || engine::waits_for_model(state, &member.name).is_some() {
            return Ok(());
        }
        let seat = self.holder(&member.name);
        let session = seat.filter(|id| {
            let known = agents.task_snapshot(id);
            known.and_then(|t| t.factory).is_some_and(|f| f.task == member.task)
        });
        if let Some(session) = session {
            let said = self.say(&agents, member, &session, mark, prompts::go_on(why, mark)).await;
            let Err(e) = said else { return Ok(()) };
            // With another model it is started anew.
            return match self.note_refused(&member.name, member.model.as_deref(), &e.message, true).await? {
                Some(refused) if refused.news || !refused.left => Ok(()),
                _ => Err(e),
            };
        }
        // Its session ended with the host: it starts like after a crash.
        let effect = Effect {
            id: format!("{mark}-{}", member.name),
            kind: EffectKind::StartWork { member: member.name.clone() },
            task: member.task,
            at_ms: now_ms(),
            attempts: 0,
            started_ms: None,
            interrupted: true,
            due_ms: 0.0,
        };
        let started = erase(self.with_a_model(&effect, &member.name)).await;
        started.map(drop).map_err(|e| IdeError::unavailable(e.message))
    }

    // -----------------------------------------------------------------------------------------
    // What the sessions report

    async fn listen(self: Arc<Self>, mut events: mpsc::UnboundedReceiver<AgentEvent>) {
        loop {
            let event = tokio::select! {
                _ = self.stop.cancelled() => return,
                event = events.recv() => event,
            };
            if let Some(session) = event.as_ref().and_then(session_of) {
                let mut seats = self.seats.lock();
                if let Some(seat) = seats.values_mut().find(|s| s.session == session) {
                    seat.heard = Instant::now();
                    if let Some(AgentEvent::Entry { subagent: None, entry, .. }) = &event {
                        use ide_agent::AgentToolStatus::{Pending, Running};
                        seat.in_tool =
                            matches!(entry, AgentEntry::Tool { status, .. } if matches!(status, Pending | Running));
                    }
                }
            }
            let done = match event {
                None => return,
                Some(AgentEvent::Task { task }) => erase(self.session_changed(*task)).await,
                Some(AgentEvent::Entry { task, subagent: None, entry, .. }) => {
                    erase(self.session_did(&task, entry)).await
                }
                Some(_) => Ok(()),
            };
            if let Err(e) = done {
                tracing::warn!("factory: following a session: {}", e.message);
            }
        }
    }

    fn name_of(&self, session: &str) -> Option<String> {
        self.seats.lock().iter().find(|(_, s)| s.session == session).map(|(name, _)| name.clone())
    }

    async fn session_changed(self: &Arc<Self>, task: AgentTask) -> IdeResult<()> {
        let Some(name) = self.name_of(&task.id) else { return Ok(()) };
        let (before, stopping) = {
            let mut seats = self.seats.lock();
            let Some(seat) = seats.get_mut(&name) else { return Ok(()) };
            let before = std::mem::replace(&mut seat.status, task.status);
            if task.status == AgentStatus::Limited {
                let until = task.resets_ms.filter(|at| *at > now_ms()).unwrap_or(now_ms() + LIMIT_UNKNOWN_MS);
                seat.limited_until.get_or_insert(until);
            } else if task.status == AgentStatus::Running {
                seat.limited_until = None;
                if before != AgentStatus::Running {
                    (seat.began, seat.heard, seat.in_tool, seat.stopped_at) =
                        (Instant::now(), Instant::now(), false, None);
                }
            }
            (before, seat.stopping)
        };
        if before == task.status {
            return Ok(());
        }
        let works = |s| matches!(s, AgentStatus::Running | AgentStatus::Starting | AgentStatus::NeedsInput);
        let worked = works(before);
        if !worked
            && works(task.status)
            && let Err(e) = erase(self.note_began(&task.cwd.0, &name)).await
        {
            tracing::warn!("factory: that {name} is at work: {}", e.message);
        }
        let ended = matches!(task.status, AgentStatus::Ready | AgentStatus::Failed | AgentStatus::Limited);
        if !(worked && ended) {
            return Ok(());
        }
        erase(self.settle_cost(&name, &task)).await?;
        if let Err(e) = erase(self.note_left(&task.cwd.0, &name)).await {
            tracing::debug!("factory: what {name} left: {}", e.message);
        }
        self.after_turn().await;
        if stopping {
            return Ok(());
        }
        match task.status {
            AgentStatus::Ready if task.queue.is_empty() => erase(self.turn_ended(&name, &task)).await,
            AgentStatus::Limited => {
                let provider = task.provider.clone();
                self.lead_failed(&name, &limit_reached(&provider)).await;
                self.factory
                    .record(|c| {
                        engine::renew(c, &name, Some(format!("Waits for the usage limit of {provider} to end")));
                        Ok(())
                    })
                    .await
            }
            AgentStatus::Failed => erase(self.session_failed(&name, &task)).await,
            _ => Ok(()),
        }
    }

    /// Makes a task that waits for it anew from the branch the factory works from now, unless there is work of
    /// its own in it. While a turn runs in its folder it goes on waiting. Who calls this has its commits.
    async fn start_over(&self, task: u32) -> Result<(), Stopped> {
        let read = self.factory.read(|s| {
            let t = s.tasks.get(&task).filter(|t| t.card.starts_over)?;
            let (path, branch) = (t.workspace.path.clone().map(|p| p.0), t.workspace.branch.clone());
            Some((engine::branch::may_start_over(t), path, branch, s.branch_of(t), s.delegation.branch.clone()))
        });
        let Some((may, path, branch, from, to)) = read.await? else { return Ok(()) };
        let standing = if may {
            let (places, path, branch, from, to) =
                (self.places.clone(), path.clone(), branch.clone(), from.clone(), to.clone());
            super::blocking(move || {
                workspace::standing(&places, task, path.as_deref(), branch.as_deref(), [&from, &to])
            })
            .await?
        } else {
            Standing::OwnWork
        };
        let made = match standing {
            Standing::OwnWork => standing,
            Standing::Nothing if path.as_ref().is_some_and(|at| self.turn_runs_in(at)) => return Ok(()),
            Standing::Nothing => {
                let (places, to) = (self.places.clone(), to.clone());
                blocking_step(move || {
                    workspace::start_over(&places, task, path.as_deref(), branch.as_deref(), &from, &to)
                })
                .await?
            }
        };
        self.factory
            .record(|c| match made {
                Standing::OwnWork => engine::branch::stays(c, task),
                Standing::Nothing => engine::branch::started_over(c, task, &to),
            })
            .await?;
        self.sampler.lock().disk_changed();
        Ok(())
    }

    /// Whether a member is at work in the folder at `at`, or about to be.
    fn turn_runs_in(&self, at: &Path) -> bool {
        let Ok(agents) = self.agents_now() else { return false };
        let sessions: Vec<String> = self.seats.lock().values().map(|s| s.session.clone()).collect();
        sessions.iter().filter_map(|id| agents.task_snapshot(id)).any(|t| {
            let works = matches!(t.status, AgentStatus::Running | AgentStatus::Starting | AgentStatus::NeedsInput);
            (works || !t.queue.is_empty()) && versions::same(&t.cwd.0, at)
        })
    }

    /// The task of `member` starts over, if it waits for that, before a turn begins in it. What this answers
    /// keeps its commits until the turn has begun.
    async fn before_turn(&self, member: &str) -> IdeResult<Option<tokio::sync::OwnedMutexGuard<()>>> {
        let read = self.factory.read(|s| {
            let task = s.member(member)?.task?;
            s.tasks.get(&task).is_some_and(|t| t.card.starts_over).then_some(task)
        });
        let Some(task) = read.await? else { return Ok(None) };
        let commits = self.commits_of(task).await;
        if let Err(e) = self.start_over(task).await {
            tracing::warn!("factory: starting #{task} over: {}", e.message);
        }
        Ok(Some(commits))
    }

    /// A turn ended: tasks that waited for that start over before the next one begins.
    async fn after_turn(&self) {
        let waiting =
            |s: &State| -> Vec<u32> { s.tasks.values().filter(|t| t.card.starts_over).map(|t| t.card.id).collect() };
        for task in self.factory.read(waiting).await.unwrap_or_default() {
            // Whoever has them looks by itself, and this loop waits for nobody.
            let Ok(_commits) = self.commits_lock(task).try_lock_owned() else { continue };
            if let Err(e) = self.start_over(task).await {
                tracing::warn!("factory: starting #{task} over: {}", e.message);
            }
        }
    }

    /// Notes a copy in the folder of the worktrees of the task's repository that is about to be made,
    /// unless it is there.
    async fn note_copy(
        &self,
        task: Option<u32>,
        folder: impl FnOnce(&Places) -> String + Send,
        persons: bool,
    ) -> IdeResult<()> {
        let (repository, places) = self.with_repository(task).await?;
        let at = places.worktrees.join(folder(&places));
        super::blocking(move || made::copy_in(&places.data, &at, persons, repository.as_deref())).await
    }

    fn commits_lock(&self, task: u32) -> Arc<tokio::sync::Mutex<()>> {
        self.commits.lock().entry(task).or_default().clone()
    }

    /// Whoever holds it is the only one that changes the commits of `task`.
    async fn commits_of(&self, task: u32) -> tokio::sync::OwnedMutexGuard<()> {
        self.commits_lock(task).lock_owned().await
    }

    /// Says once for each candidate which files still wait for the person's word when it goes out.
    /// It stops nothing.
    async fn remind_waits_out(&self, task: u32, candidate: &str) -> IdeResult<()> {
        let about = format!("waits-out {task} {candidate}");
        let due = |s: &State| !s.book.said.contains_key(&about) && engine::commits::reminder(s, task).is_some();
        if !self.factory.read(due).await? {
            return Ok(());
        }
        self.factory
            .record(|c| {
                if let Some(text) = engine::commits::reminder(c.state, task) {
                    c.state.book.said.insert(about.clone(), String::new());
                    let message = committers_word(c.state, task, &text, c.now_ms);
                    c.state.messages.push(message);
                    c.touch(task);
                }
                Ok(())
            })
            .await
    }

    async fn note_edited(&self) {
        let read = self.factory.read(|s| {
            let mut all: BTreeMap<u32, BTreeSet<String>> = BTreeMap::new();
            for edit in &s.edits {
                let Some(task) = edit.task else { continue };
                let own = s.tasks.get(&task).and_then(|t| t.workspace.path.as_ref());
                // One in the project's own folder may be filed under a task, but it is not in its workspace.
                if own.is_some_and(|p| versions::same(&p.0, &edit.worktree.0)) {
                    all.entry(task).or_default().extend(edit.files.iter().cloned());
                }
            }
            all
        });
        if let Ok(edited) = read.await {
            *self.edited.lock() = edited;
        }
    }

    pub(super) fn edited_in(&self, task: u32) -> BTreeSet<String> {
        self.edited.lock().get(&task).cloned().unwrap_or_default()
    }

    /// The person saved the file at the absolute `path` through the IDE. In a workspace it is theirs
    /// from now on, also while an agent is at work there and after a restart.
    pub(crate) async fn person_saved(self: &Arc<Self>, path: &Path) -> IdeResult<()> {
        let of = |t: &TaskRecord| Some((t.card.id, t.workspace.path.as_ref()?.0.clone()));
        let mut workspaces: Vec<(u32, PathBuf)> =
            self.factory.read(|s| s.tasks.values().filter_map(of).collect()).await?;
        let (places, path) = (self.places.clone(), path.to_path_buf());
        super::blocking(move || {
            workspaces.retain(|(_, at)| !versions::same(at, &places.root));
            by_hand::note(&places.data, &workspaces, &path)
        })
        .await
    }

    /// Whether it can be told whose the open files in `folder` are: it was settled when this host
    /// started, or a turn has ended there since.
    pub(super) fn knows_whose(&self, folder: &Path) -> bool {
        self.left_in(folder).is_some()
    }

    /// Whether an agent is at work in the workspace of `record` now.
    fn is_written(&self, record: &TaskRecord) -> bool {
        record
            .holder()
            .and_then(|h| self.seats.lock().get(h).map(|s| s.status))
            .is_some_and(|s| matches!(s, AgentStatus::Running | AgentStatus::Starting | AgentStatus::NeedsInput))
    }

    fn left_in(&self, path: &Path) -> Option<BTreeSet<String>> {
        self.left.lock().iter().find(|(at, _)| versions::same(at, path)).map(|(_, files)| files.clone())
    }

    /// Whose the open files in the workspace of each task are.
    pub(super) fn wrote(&self, state: &State) -> BTreeMap<u32, undo_start::Wrote> {
        let of = |t: &TaskRecord| {
            let wrote = if self.is_written(t) {
                undo_start::Wrote::Everything
            } else {
                let left = t.workspace.path.as_ref().and_then(|p| self.left_in(&p.0));
                left.map_or(undo_start::Wrote::Unknown, undo_start::Wrote::Only)
            };
            (t.card.id, wrote)
        };
        state.tasks.values().map(of).collect()
    }

    /// What is new in the workspace at `at` from now on may be the work of `member`.
    pub(super) async fn note_began(&self, at: &Path, member: &str) -> IdeResult<()> {
        if versions::same(at, &self.places.root) {
            return Ok(());
        }
        let (dir, data, member) = (at.to_path_buf(), self.places.data.clone(), member.to_owned());
        super::blocking(move || looks::began(&data, &dir, &member)).await
    }

    /// The turn of `member` at `at` has ended: what is open there and not the person's is of agents.
    pub(super) async fn note_left(&self, at: &Path, member: &str) -> IdeResult<()> {
        if versions::same(at, &self.places.root) {
            return Ok(());
        }
        let mut known = self.factory.read(|s| looks::edited_in(s, at)).await?;
        let (dir, data, member) = (at.to_path_buf(), self.places.data.clone(), member.to_owned());
        let left = super::blocking(move || {
            known.extend(by_hand::in_folder(&data, &dir));
            let files = git::uncommitted(&dir, &git::project_folder(&dir)?)?;
            let left = files.into_iter().filter(|f| !known.contains(f)).collect();
            looks::ended(&data, &dir, &member, &left)?;
            Ok(left)
        });
        let left = left.await?;
        self.set_left(at, left);
        Ok(())
    }

    /// A session may write the path of a workspace in another way than the record does.
    fn set_left(&self, at: &Path, files: BTreeSet<String>) {
        let mut left = self.left.lock();
        left.retain(|known, _| !versions::same(known, at));
        left.insert(at.to_path_buf(), files);
    }

    /// The workspaces of open tasks, where no agent is at work.
    fn quiet(&self, state: &State) -> Vec<looks::Workspace> {
        let open = state.tasks.values().filter(|t| t.card.state != TaskState::Done && !self.is_written(t));
        open.filter_map(|t| looks::Workspace::of(state, t))
            .filter(|w| w.folder.is_dir() && !versions::same(&w.folder, &self.places.root))
            .collect()
    }

    /// Looks once at the workspaces after a start, before an agent runs: what differs from what agents
    /// left is the person's.
    pub(super) async fn settle(&self) {
        let mut settled = self.settled.lock().await;
        if std::mem::replace(&mut *settled, true) {
            return;
        }
        let Ok(workspaces) = self.factory.read(|s| self.quiet(s)).await else { return };
        let data = self.places.data.clone();
        let look = super::blocking(move || {
            let mut found = Vec::new();
            for at in workspaces {
                match looks::settle(&data, &at) {
                    Ok(Some(left)) => found.push((at.folder, left)),
                    Ok(None) => tracing::info!("factory: whose the files of #{} are can't be told yet", at.task),
                    Err(e) => tracing::warn!("factory: whose the files of #{} are: {}", at.task, e.message),
                }
            }
            Ok(found)
        });
        if let Ok(found) = look.await {
            for (at, left) in found {
                self.set_left(&at, left);
            }
        }
    }

    async fn settle_cost(self: &Arc<Self>, name: &str, task: &AgentTask) -> IdeResult<()> {
        let dollars = task.usage.as_ref().and_then(|u| u.cost.as_deref()).filter(|c| c.currency == "USD");
        let report = SpendReport {
            session: task.id.clone(),
            run: self.run.clone(),
            member: name.to_owned(),
            task: task.factory.as_ref().and_then(|f| f.task),
            model: task.model.clone(),
            total_usd: dollars.map(|c| c.amount),
        };
        let began = self.seats.lock().get(name).map(|s| now_ms() - s.began.elapsed().as_secs_f64() * 1000.0);
        let paid = self
            .factory
            .record(|c| {
                ide_factory::design::turn_over(c, name, began.unwrap_or(c.now_ms));
                Ok(ide_factory::usage::settled(c, report))
            })
            .await?;
        // Beside the loop: the agent is asked what fills its context, and may take a while to say.
        let (running, name, session) = (self.clone(), name.to_owned(), task.id.clone());
        super::spawn(&self.runtime, async move {
            let (Ok(host), Ok(agents)) = (running.host(), running.agents_now()) else { return };
            let (factory, places) = (&running.factory, &running.places);
            let look = usage::Look { host: &host, agents: &agents, factory, places, sessions: Vec::new() };
            if let Err(e) = erase(look.note(&running.watch, &name, &session, paid, true)).await {
                tracing::debug!("factory: what {name} used: {}", e.message);
            }
        });
        Ok(())
    }

    /// Follows the plan and the calls of a session: its steps, and that it is alive.
    async fn session_did(self: &Arc<Self>, session: &str, entry: AgentEntry) -> IdeResult<()> {
        let Some(name) = self.name_of(session) else { return Ok(()) };
        // Its texts come later. Until then a card only shows that the member is alive.
        let is_withheld = entry.is_withheld();
        match entry {
            AgentEntry::Plan { .. } if is_withheld => Ok(()),
            AgentEntry::Plan { items, .. } => {
                let Some(now) = items.iter().find(|i| i.status == "in_progress").map(|i| secrets::mask(&i.content))
                else {
                    return Ok(());
                };
                {
                    let mut seats = self.seats.lock();
                    let Some(seat) = seats.get_mut(&name) else { return Ok(()) };
                    if seat.step.as_deref() == Some(&now) {
                        return Ok(());
                    }
                    seat.step = Some(now.clone());
                }
                let total = items.len() as u32;
                self.factory
                    .record(|c| {
                        let task = c.state.member(&name).and_then(|m| m.task);
                        let Some(task) =
                            task.filter(|t| c.state.tasks.get(t).is_some_and(|t| t.holder() == Some(&name)))
                        else {
                            engine::renew(c, &name, Some(now));
                            return Ok(());
                        };
                        engine::end_step(c, task)?;
                        engine::begin_step(c, task, &now, Some(total))
                    })
                    .await
            }
            entry @ AgentEntry::Tool { .. } => {
                // Made before the lock is taken.
                let title = super::steps::words::activity(&entry).filter(|_| !is_withheld).unwrap_or_default();
                {
                    let mut seats = self.seats.lock();
                    let Some(seat) = seats.get_mut(&name) else { return Ok(()) };
                    // The same call with its texts is not kept waiting by the one without.
                    let was_withheld = std::mem::replace(&mut seat.is_withheld, is_withheld);
                    if seat.renewed.is_some_and(|at| at.elapsed() < Duration::from_secs(20))
                        && (is_withheld || !was_withheld)
                    {
                        return Ok(());
                    }
                    seat.renewed = Some(Instant::now());
                }
                self.factory
                    .record(|c| {
                        engine::renew(c, &name, (!title.is_empty()).then_some(title));
                        Ok(())
                    })
                    .await
            }
            _ => Ok(()),
        }
    }

    /// A turn ended. Work or an answer that is still open is asked for, twice at most.
    async fn turn_ended(self: &Arc<Self>, name: &str, task: &AgentTask) -> IdeResult<()> {
        if let Some(seat) = self.seats.lock().get_mut(name) {
            seat.well();
        }
        self.factory
            .record(|c| {
                engine::renew(c, name, None);
                engine::has_read(c, name);
                Ok(())
            })
            .await?;
        self.take_up(name, &task.id).await?;
        let state = self.factory.read(State::clone).await?;
        // The Lead still owes the person an answer during a pause.
        let works = |m: &&Member| (!state.paused || m.role == Role::Lead) && !engine::held(&state, name);
        let Some(member) = state.member(name).filter(works) else {
            return Ok(());
        };
        let agents = self.agents()?;
        if !agents.holds_seat(&task.id) && self.holder(name).as_deref() == Some(&task.id) {
            // Everything it tried was refused. A new process gets a new credential.
            tracing::warn!("factory: {name} lost its seat and starts again");
            agents.archive(&task.id)?;
            agents.unarchive(&task.id)?;
            self.factory
                .record(|c| {
                    engine::unreachable(c, name, "It lost its connection to the board and starts again.");
                    Ok(())
                })
                .await?;
            return self.try_later(name, "it lost its connection to the board").await;
        }
        let actor = Actor::Member { name: name.to_owned(), role: member.role };
        let mine = member.task.and_then(|t| state.tasks.get(&t)).filter(|t| {
            let wanted = if member.role == Role::Tester { TaskState::Testing } else { TaskState::Building };
            let held = t.card.hold.is_some();
            // It waits for an answer to go on, the Lead's or the person's: then it is woken by it.
            use ide_factory::GrantState::{Escalated, Waiting};
            let waits = state
                .grants
                .iter()
                .any(|g| g.task == t.card.id && g.by == name && matches!(g.state, Waiting | Escalated))
                || state.messages.iter().any(|m| {
                    m.task == Some(t.card.id)
                        && m.author == name
                        && m.at_ms >= t.lease.as_ref().map_or(0.0, |_| t.card.since_ms)
                        && m.deliveries
                            .iter()
                            .any(|d| matches!(d.state, DeliveryState::Queued | DeliveryState::PickedUp))
                });
            t.holder() == Some(name) && t.card.state == wanted && !held && !waits
        });
        if let Some(record) = mine {
            let id = record.card.id;
            self.factory.record(|c| engine::end_step(c, id)).await?;
            if self.remind(name) {
                let text = prompts::unfinished(record, member.role);
                return agents.prompt(&task.id, AgentPrompt { text, ..Default::default() }, false).await;
            }
            let reason = "Its turn ended three times with the task still open, and it gave no reason.".to_owned();
            return self.act(actor, FactoryAction::Stuck { task: id, reason }).await;
        }
        let asked = |m: &Message| {
            // The factory itself asks only for a review of somebody else's pull request.
            (m.author != "Factory" || m.task.and_then(|t| state.tasks.get(&t)).is_some_and(TaskRecord::is_review))
                && (!state.paused || m.author == "You")
                && m.deliveries.iter().any(|d| d.member.as_deref() == Some(name) && d.state == DeliveryState::PickedUp)
        };
        let open: Vec<&Message> = state.messages.iter().filter(|m| asked(m)).collect();
        if open.is_empty() {
            return Ok(());
        }
        if self.remind(name) {
            let text = prompts::unanswered(&open);
            return agents.prompt(&task.id, AgentPrompt { text, ..Default::default() }, false).await;
        }
        for d in open.iter().flat_map(|m| &m.deliveries) {
            if d.member.as_deref() == Some(name) && d.state == DeliveryState::PickedUp {
                let reason = format!("{} ended its turn three times without an answer", member.label);
                self.act(actor.clone(), FactoryAction::BlockDelivery { delivery: d.id.clone(), reason }).await?;
            }
        }
        Ok(())
    }

    /// The Lead's agent came back and read what had failed before: that is in its hands again.
    async fn take_up(&self, name: &str, session: &str) -> IdeResult<()> {
        let failed: Vec<String> = self
            .factory
            .read(|s| {
                let lead = s.member(name).is_some_and(|m| m.role == Role::Lead);
                let all = s.messages.iter().flat_map(|m| &m.deliveries);
                let theirs = |d: &&ide_factory::Delivery| {
                    d.member.as_deref() == Some(name) && d.state == DeliveryState::NotDelivered
                };
                all.filter(theirs).filter(|_| lead).map(|d| d.id.clone()).collect()
            })
            .await?;
        if failed.is_empty() {
            return Ok(());
        }
        let agents = self.agents_now()?;
        let actor = Actor::Member { name: name.to_owned(), role: Role::Lead };
        for delivery in failed {
            if agents.message_reached(session, &prompts::marker(&delivery))? == Some(true) {
                self.act(actor.clone(), FactoryAction::PickUp { delivery }).await?;
            }
        }
        Ok(())
    }

    fn remind(&self, name: &str) -> bool {
        let mut seats = self.seats.lock();
        let Some(seat) = seats.get_mut(name) else { return false };
        seat.reminders += 1;
        seat.reminders <= REMINDERS
    }

    async fn act(&self, actor: Actor, action: FactoryAction) -> IdeResult<()> {
        let id = uuid::Uuid::new_v4().simple().to_string();
        self.factory.act(actor, FactoryRequest { id, action }).await.map(drop)
    }

    /// What an agent stopped with, as people may read it: this goes on the board.
    async fn error_of(&self, task: &AgentTask) -> String {
        let Some(mut why) = task.error.clone() else { return "it gave no reason".into() };
        if task.factory.is_some() {
            // It stays on the board, so it is not written before the values to hide are known.
            let unknown = || "its reason is hidden, because its secret files could not be read in time".to_owned();
            let Ok(agents) = self.agents_now() else { return unknown() };
            if !agents.wait_to_show(&task.id).await {
                return unknown();
            }
            if why == ide_agent::WITHHELD {
                let Some(told) = agents.task_snapshot(&task.id).and_then(|t| t.error) else { return unknown() };
                why = told;
            }
        }
        let shown = match task.factory.as_deref() {
            Some(seat) => self.steps.hide(seat, &why),
            None => secrets::hide(&why, &secrets::Hidden::default()),
        };
        shown.unwrap_or(why)
    }

    /// The agent itself failed: it goes on after a wait that grows with every failure in a row.
    async fn session_failed(self: &Arc<Self>, name: &str, task: &AgentTask) -> IdeResult<()> {
        let why = self.error_of(task).await;
        let ran = task.model.as_deref();
        if self.factory.read(|s| engine::refused_in(s, name, ran, &why).is_some()).await? {
            let known = self.seats.lock().get(name).is_none_or(|s| s.asked || s.heard_failing);
            let failed = |t: AgentTask| t.status == AgentStatus::Failed;
            // Whoever asked it hears this too, or it already runs on another one.
            if known || !self.agents()?.task_snapshot(&task.id).is_some_and(failed) {
                return Ok(());
            }
            match self.note_refused(name, ran, &why, true).await? {
                Some(refused) if !refused.left => {
                    self.lead_failed(name, &why).await;
                    return Ok(());
                }
                Some(refused) if refused.news => {
                    let works = |s: &State| s.member(name).is_some_and(|m| m.task.is_some() && m.role != Role::Lead);
                    // One with a task is started anew by the record.
                    if self.factory.read(works).await? {
                        return Ok(());
                    }
                    let why = "Your model is not available here. You go on with another one.";
                    if erase(self.go_on(name, &task.id, why)).await.is_ok() {
                        return Ok(());
                    }
                }
                _ => {}
            }
        }
        self.try_later(name, &why).await
    }

    async fn try_later(self: &Arc<Self>, name: &str, why: &str) -> IdeResult<()> {
        let (tries, wait) = {
            let mut seats = self.seats.lock();
            let Some(seat) = seats.get_mut(name) else { return Ok(()) };
            if seat.began.elapsed() >= RECOVERED && seat.failing.is_none() {
                seat.recoveries = 0;
            }
            seat.recoveries += 1;
            let wait = AGAIN[(seat.recoveries as usize - 1).min(AGAIN.len() - 1)];
            seat.again = Some((Instant::now() + wait, format!("Your agent stopped with an error: {why}.")));
            seat.failing = Some(why.to_owned());
            (seat.recoveries, wait)
        };
        let known = self
            .factory
            .read(|s| {
                let leads = s.members.iter().filter(|m| m.role == Role::Lead).map(|m| m.name.clone());
                (s.member(name).map(|m| (m.role, m.task)), leads.collect::<Vec<_>>())
            })
            .await?;
        let (Some((role, task)), leads) = known else { return Ok(()) };
        if role == Role::Lead {
            self.lead_failed(name, why).await;
        }
        let lead_fails = leads.iter().any(|l| self.seats.lock().get(l).is_some_and(|s| s.failing.is_some()));
        if tries < PATIENCE {
            if task.is_none() {
                return Ok(());
            }
            let doing = format!("Its agent stopped ({why}) and is tried again {}", in_words(wait));
            return self
                .factory
                .record(|c| {
                    engine::renew(c, name, Some(doing));
                    Ok(())
                })
                .await;
        }
        let what = format!("Its agent failed {tries} times in a row: {why}");
        match task {
            // Where the Lead fails too it is no fault of this task, and nobody could help.
            Some(_) if lead_fails => Ok(()),
            Some(id) => {
                if let Some(seat) = self.seats.lock().get_mut(name) {
                    seat.again = None;
                }
                self.off_the_canvas(&[name.to_owned()]).await?;
                let actor = Actor::Member { name: name.to_owned(), role };
                self.act(actor, FactoryAction::Stuck { task: id, reason: what }).await
            }
            None if tries == PATIENCE => {
                self.factory
                    .record(|c| {
                        engine::unreachable(c, name, &what);
                        Ok(())
                    })
                    .await
            }
            None => Ok(()),
        }
    }

    /// What a session that broke off, hung or is gone needs now.
    async fn recover(self: &Arc<Self>, agents: &AgentManager) {
        let seats = self.seats.lock().clone();
        for (name, seat) in &seats {
            let Some(task) = agents.task_snapshot(&seat.session) else { continue };
            match seat.needs(task.status == AgentStatus::Running, Instant::now()) {
                Need::Nothing => {}
                Need::Close => {
                    // Its lease runs out, and it starts again from its last step.
                    tracing::warn!("factory: {name} hangs and is closed");
                    let _ = agents.archive(&seat.session);
                    self.seats.lock().remove(name);
                    self.lose(name).await;
                }
                Need::Stop => {
                    let quiet = seat.heard.elapsed().as_secs() / 60;
                    tracing::warn!("factory: {name} has said nothing for {quiet} minutes");
                    if let Some(seat) = self.seats.lock().get_mut(name) {
                        seat.stopped_at = Some(Instant::now());
                    }
                    let _ = agents.cancel(&seat.session, None);
                }
                Need::Again => {
                    let why = seat.again.as_ref().map(|(_, why)| why.clone()).unwrap_or_default();
                    if let Some(seat) = self.seats.lock().get_mut(name) {
                        seat.again = None;
                    }
                    if let Err(e) = erase(self.go_on(name, &seat.session, &why)).await
                        && let Err(e) = erase(self.try_later(name, &e.message)).await
                    {
                        tracing::warn!("factory: {name} goes on: {}", e.message);
                    }
                }
            }
        }
        // Someone read a request and its session is gone, with an earlier host or with its agents.
        let read = |s: &State| -> BTreeSet<String> {
            let open = s.messages.iter().flat_map(|m| &m.deliveries).filter(|d| d.state == DeliveryState::PickedUp);
            let names: BTreeSet<&String> = open.filter_map(|d| d.member.as_ref()).collect();
            let there = |n: &&String| {
                s.member(n).is_some_and(|m| m.state != MemberState::Gone && (!s.paused || m.role == Role::Lead))
            };
            names.into_iter().filter(there).cloned().collect()
        };
        for name in self.factory.read(read).await.unwrap_or_default() {
            let there = self.holder(&name).is_some_and(|session| agents.task_snapshot(&session).is_some());
            if !there {
                self.seats.lock().remove(&name);
                self.lose(&name).await;
            }
        }
    }

    async fn lose(&self, name: &str) {
        let lost = self.factory.record(|c| {
            engine::lost_session(c, name);
            Ok(())
        });
        if let Err(e) = lost.await {
            tracing::warn!("factory: {name} lost its session: {}", e.message);
        }
    }

    /// Continues a session that is not working, if it still is this member's.
    async fn go_on(self: &Arc<Self>, name: &str, session: &str, why: &str) -> IdeResult<()> {
        let state = self.factory.read(State::clone).await?;
        let stopped = |m: &Member| state.paused && m.role != Role::Lead || engine::held(&state, name);
        let Some(member) = state.member(name).filter(|m| !stopped(m)) else { return Ok(()) };
        if self.holder(name).as_deref() != Some(session) {
            return Ok(());
        }
        let agents = self.agents()?;
        let idle = agents
            .task_snapshot(session)
            .is_some_and(|t| matches!(t.status, AgentStatus::Failed | AgentStatus::Limited | AgentStatus::Ready));
        if !idle {
            return Ok(());
        }
        let theirs = |m: &Message| m.deliveries.iter().any(|d| prompts::told_again(&state, member, d));
        if state.paused && !state.messages.iter().any(theirs) {
            // Nothing of the person's is open: the rest waits for the resume.
            if let Some(seat) = self.seats.lock().get_mut(name) {
                seat.again = Some((Instant::now() + AGAIN[1], why.to_owned()));
            }
            return Ok(());
        }
        let mark = uuid::Uuid::new_v4().simple().to_string();
        let text = prompts::again(&state, member, why, &mark);
        tracing::debug!("factory: {} goes on", member.label);
        self.give_model(&agents, member, session).await;
        if let Some(seat) = self.seats.lock().get_mut(name) {
            seat.heard_failing = false;
        }
        agents.prompt(session, AgentPrompt { text, ..Default::default() }, false).await
    }

    // -----------------------------------------------------------------------------------------
    // Time

    /// Moves the line along: who waits is alive, who only waits for room is told when there is
    /// some, and when nothing is left that could make room the person is asked.
    async fn tend_line(self: &Arc<Self>) {
        let agents = self.subscribed.lock().upgrade();
        let seats = self.seats.lock().clone();
        let runs = |seat: &Seated| {
            use AgentStatus::{NeedsInput, Running, Starting};
            let task = agents.as_ref().and_then(|a| a.task_snapshot(&seat.session));
            task.is_some_and(|t| matches!(t.status, Running | Starting | NeedsInput))
        };
        let busy: BTreeSet<String> =
            seats.iter().filter(|(_, seat)| runs(seat)).map(|(name, _)| name.clone()).collect();
        let idle: BTreeSet<String> = seats.keys().filter(|name| !busy.contains(*name)).cloned().collect();
        let now = now_ms();
        let called = self.factory.read(|s| self.gate.tend(s, &busy, &idle, now));
        let called = called.await.unwrap_or_default();
        for name in &called {
            let Some(seat) = seats.get(name) else { continue };
            let why = "There is room now for the command that had to wait. Run it again.";
            if let Err(e) = erase(self.go_on(name, &seat.session, why)).await {
                tracing::warn!("factory: {name} goes on after its wait: {}", e.message);
            }
        }
        gate::show(self).await;
        let waiting = self.gate.with(|line| (line.members(), false));
        if waiting.is_empty() {
            return;
        }
        let late: Vec<String> = {
            let mut renewed = self.line_renewed.lock();
            renewed.retain(|name, _| waiting.contains(name));
            for (_, seat) in self.seats.lock().iter_mut().filter(|(name, _)| waiting.contains(*name)) {
                seat.heard = Instant::now();
            }
            let late = |name: &&String| renewed.get(*name).is_none_or(|at| at.elapsed() > Duration::from_secs(300));
            let late: Vec<String> = waiting.iter().filter(late).cloned().collect();
            renewed.extend(late.iter().map(|name| (name.clone(), Instant::now())));
            late
        };
        // Waiting in line is no silence either.
        if !late.is_empty() {
            let renewed = self.factory.record(|c| {
                late.iter().for_each(|name| engine::renew(c, name, None));
                Ok(())
            });
            let _ = renewed.await;
        }
        let works = busy.iter().any(|name| !waiting.contains(name) && name != "Lead");
        if works || !self.gate.with(|line| (line.is_quiet(), false)) {
            return;
        }
        let stuck = self.factory.read(|s| {
            limits::is_stuck(s) && s.usage.queue.first().is_some_and(|q| now - q.since_ms >= NOTHING_MOVES_MS)
        });
        if stuck.await.unwrap_or(false) {
            let asked = self.factory.record(|c| {
                limits::stuck(c);
                Ok(())
            });
            if let Err(e) = asked.await {
                tracing::warn!("factory: asking for more memory: {}", e.message);
            }
        }
    }

    async fn tick(self: &Arc<Self>) {
        erase(self.tend_line()).await;
        self.let_through.lock().retain(|_, at| at.elapsed() < Duration::from_secs(60));
        // A window may have brought another agent manager.
        if let Ok(host) = self.host()
            && let Some(agents) = host.automations.factory_agents_there(&host, &self.places.root)
        {
            self.attach(&agents);
        }
        let now = now_ms();
        let seats = self.seats.lock().clone();
        let waiting: Vec<(String, Seated)> = seats.into_iter().filter(|(_, s)| s.limited_until.is_some()).collect();
        for (name, seat) in waiting {
            if seat.limited_until.is_some_and(|until| now >= until) {
                if let Some(seat) = self.seats.lock().get_mut(&name) {
                    seat.limited_until = None;
                }
                if let Err(e) = erase(self.go_on(&name, &seat.session, "The usage limit has ended.")).await
                    && let Err(e) = erase(self.try_later(&name, &e.message)).await
                {
                    tracing::warn!("factory: {name} goes on after its limit: {}", e.message);
                }
            } else if seat.renewed.is_none_or(|at| at.elapsed() > Duration::from_secs(300)) {
                if let Some(seat) = self.seats.lock().get_mut(&name) {
                    seat.renewed = Some(Instant::now());
                }
                // Waiting for a limit is no silence.
                let renewed = self.factory.record(|c| {
                    engine::renew(c, &name, None);
                    Ok(())
                });
                let _ = renewed.await;
            }
        }
        // A long command says nothing for a while and is still work.
        let agents = self.subscribed.lock().upgrade();
        if let Some(agents) = agents {
            erase(self.recover(&agents)).await;
            let busy: Vec<String> = {
                let mut seats = self.seats.lock();
                let mut busy = Vec::new();
                for (name, seat) in seats.iter_mut() {
                    let runs = agents.task_snapshot(&seat.session).is_some_and(|t| t.status == AgentStatus::Running);
                    // So is waiting for the next try; a Lead that fails has no lease to keep.
                    let works = runs || seat.again.is_some() && seat.recoveries < PATIENCE;
                    if works && seat.renewed.is_none_or(|at| at.elapsed() > Duration::from_secs(300)) {
                        seat.renewed = Some(Instant::now());
                        busy.push(name.clone());
                    }
                }
                busy
            };
            if !busy.is_empty() {
                let renewed = self.factory.record(|c| {
                    busy.iter().for_each(|name| engine::renew(c, name, None));
                    Ok(())
                });
                let _ = renewed.await;
            }
        }
    }

    /// Which branch is checked out in the workspace of each open task, when it is not the task's own.
    async fn note_branches(&self, state: &State) -> IdeResult<()> {
        let open = state.tasks.values().filter(|t| {
            t.card.state != TaskState::Done && t.workspace.state == WorkspaceState::Ready && !t.is_review()
        });
        let of = |t: &TaskRecord| Some((t.card.id, t.workspace.path.clone()?.0, t.workspace.branch.clone()?));
        let all: Vec<_> = open.filter_map(of).collect();
        let now = super::blocking(move || {
            let on = |(id, at, own): (u32, PathBuf, String)| {
                // One that can't be read says nothing new. On no branch is not another one.
                let there = git::text(&at, &["branch", "--show-current"]).ok()?;
                Some((id, own.clone(), Some(there.trim().to_owned()).filter(|b| !b.is_empty() && *b != own)))
            };
            Ok(all.into_iter().filter_map(on).collect::<Vec<_>>())
        })
        .await?;
        let is_new =
            |(id, _, on): &(u32, String, Option<String>)| state.tasks.get(id).is_some_and(|t| t.workspace.on != *on);
        let news: Vec<_> = now.into_iter().filter(is_new).collect();
        if news.is_empty() {
            return Ok(());
        }
        self.factory
            .record(|c| {
                for (id, own, on) in news {
                    // The person may have answered which one is right meanwhile.
                    if c.state.tasks.get(&id).is_some_and(|t| t.workspace.branch.as_ref() == Some(&own)) {
                        engine::checked_out(c, id, on.as_deref().unwrap_or(&own));
                    }
                }
                Ok(())
            })
            .await
    }

    /// What the person changed by hand in the project's own checkout, and in the workspaces where
    /// no agent is writing now. Where nobody can tell whose a change is, nothing is said.
    pub(super) async fn look_for_edits(&self) -> IdeResult<()> {
        let state = self.factory.read(State::clone).await?;
        if let Err(e) = self.note_branches(&state).await {
            tracing::warn!("factory: looking at the branches of the workspaces: {}", e.message);
        }
        let root = self.places.root.clone();
        let before = state.edits.clone();
        let mut checkouts = vec![versions::Checkout { path: root, task: None, by_agents: BTreeSet::new() }];
        let quiet = self.quiet(&state).into_iter().filter_map(|w| Some((self.left_in(&w.folder)?, w)));
        let quiet: Vec<_> = quiet.collect();
        let data = self.places.data.clone();
        let (found, more) = super::blocking(move || {
            let mut more = Vec::new();
            for (mut by_agents, at) in quiet {
                let also = looks::also_by_agents(&data, &at, &by_agents)?;
                by_agents.extend(also.iter().cloned());
                more.push((at.folder.clone(), also));
                checkouts.push(versions::Checkout { path: at.folder, task: Some(at.task), by_agents });
            }
            let found = versions::find_edits(&state, &checkouts)?;
            for edit in &found {
                if let Some(task) = edit.task {
                    by_hand::add(&data, task, &edit.worktree.0, &edit.files.iter().cloned().collect())?;
                }
            }
            Ok((found, more))
        })
        .await?;
        for (folder, also) in more.into_iter().filter(|(_, also)| !also.is_empty()) {
            if let Some(left) = self.left_in(&folder) {
                self.set_left(&folder, left.into_iter().chain(also).collect());
            }
        }
        let known = |f: &ide_factory::ManualEdit| {
            before.iter().any(|e| {
                e.id == f.id && (&e.files, e.added, e.removed, e.at_ms) == (&f.files, f.added, f.removed, f.at_ms)
            })
        };
        let gone = before.iter().any(|e| e.task.is_none() && !found.iter().any(|f| f.id == e.id));
        if !gone && found.iter().all(known) {
            return Ok(());
        }
        self.factory
            .record(|c| {
                versions::record_edits(c, found);
                Ok(())
            })
            .await
    }
}

fn limit_reached(provider: &str) -> String {
    format!("The usage limit of {provider} is reached")
}

fn in_words(wait: Duration) -> String {
    match wait.as_secs() {
        s @ ..60 => format!("in {s} seconds"),
        s => format!("in {} minutes", s.div_ceil(60)),
    }
}

/// The session an event is about.
fn session_of(event: &AgentEvent) -> Option<&str> {
    match event {
        AgentEvent::Task { task } => Some(&task.id),
        AgentEvent::Entry { task, .. } | AgentEvent::Append { task, .. } | AgentEvent::ToolOutput { task, .. } => {
            Some(task)
        }
        _ => None,
    }
}

fn role_id(role: Role) -> &'static str {
    match role {
        Role::Lead => "lead",
        Role::Builder => "builder",
        Role::Committer => "committer",
        Role::Tester => "tester",
        Role::Designer => "designer",
        Role::Architect => "architect",
        Role::Reviewer => "reviewer",
        Role::Specialist => "specialist",
    }
}

/// The pull requests of one repository.
struct Reviews {
    client: ide_azure_devops::AdoClient,
    repo: ide_azure_devops::AdoRepoRef,
    root: PathBuf,
    remote: String,
}

/// Whether the repository answers and does not have `commit`.
fn is_gone(root: &Path, commit: &str) -> IdeResult<bool> {
    Ok(git::commit_of(root, commit)?.is_none() && git::commit_of(root, "HEAD")?.is_some())
}

fn commit_gone(candidate: &str) -> String {
    format!("The commit of candidate {candidate} is gone")
}

/// Why a step did not come to its end.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Stopped {
    pub message: String,
    /// Trying again can't change it: somebody has to do something first. Anything else may pass.
    pub for_good: bool,
}

impl Stopped {
    /// A reason that stays.
    pub fn because(message: impl Into<String>) -> Self {
        Self { message: message.into(), for_good: true }
    }

    /// For good when the error is of one of `kinds`, for a call where these say nothing that may pass.
    fn when(kinds: &'static [ErrorKind]) -> impl Fn(IdeError) -> Self {
        // A program that is missing can be installed meanwhile.
        move |e| Self { for_good: e.data.is_none() && kinds.contains(&e.kind), message: e.message }
    }
}

impl From<IdeError> for Stopped {
    fn from(e: IdeError) -> Self {
        Self { message: e.message, for_good: false }
    }
}

async fn blocking_step<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Stopped> + Send + 'static,
) -> Result<T, Stopped> {
    super::blocking(move || Ok(f())).await?
}

/// What the design's history says after the product went back: Built is not part of a version.
fn went_back(version: u32, built_by: DesignBuiltBy) -> String {
    match built_by {
        DesignBuiltBy::Browser | DesignBuiltBy::Command => {
            format!("The product is as in Version {version}. Run the capture: Built still shows what came after.")
        }
        DesignBuiltBy::Pictures => {
            format!("The product is as in Version {version}. Built still shows the pictures of what came after.")
        }
    }
}

/// How a step ended, for the record.
fn ended(done: Result<EffectOutcome, Stopped>) -> EffectOutcome {
    done.unwrap_or_else(|e| EffectOutcome::Failed { reason: e.message })
}

/// Whether the task is done and the factory merged its work itself, without a pull request.
pub(super) fn is_merged_here(task: &TaskRecord) -> bool {
    task.card.state == TaskState::Done
        && task.landing.is_some()
        && task.card.pull_request.is_none()
        && !task.is_review()
}

/// Whether the local branch has commits that are in no hand-over and on no remote or tag.
fn has_more(root: &Path, branch: &str, handed_over: &[String]) -> IdeResult<bool> {
    let name = git::branch_ref(branch);
    if git::commit_of(root, &name)?.is_none() {
        return Ok(false);
    }
    let mut args = vec!["rev-list", "--max-count=1", &name, "--not"];
    args.extend(handed_over.iter().map(String::as_str));
    args.extend(["--remotes", "--tags"]);
    Ok(!git::text(root, &args)?.is_empty())
}

/// Checks `branch` out again in the folder at `at`, when everything there is in a commit of a branch.
/// Never in the checkout of `root`, which is the person's.
fn switch_back(root: &Path, at: &Path, branch: &str) -> Result<(), Stopped> {
    if !at.is_dir() {
        return Err(Stopped::because("The folder of this task is not there"));
    }
    let top = git::top(at)?;
    if versions::same(&top, &git::top(root)?) {
        return Err(Stopped::because("The task has no folder of its own"));
    }
    let on = git::run(&top, &["symbolic-ref", "-q", "--short", "HEAD"])?;
    if on.ok && on.stdout.trim() == branch {
        return Ok(());
    }
    if !on.ok && !saved::is_on_a_ref(&top, &git::head(&top)?, &[])? {
        return Err(Stopped::because("The folder has a commit that is on no branch"));
    }
    let open = git::uncommitted(&top, "")?;
    if let Some(first) = open.first() {
        return Err(Stopped::because(format!("The folder has changes that are in no commit: {first}")));
    }
    git::text(&top, &["switch", "--quiet", "--no-guess", "--no-overwrite-ignore", branch])?;
    Ok(())
}

/// Effects of one lane happen one after another, in the order they were made.
fn lane_of(effect: &Effect) -> String {
    match &effect.kind {
        // Beside the member's own steps: one of them may be what is stopped.
        EffectKind::StopTurn { member, .. } => format!("stop {member}"),
        EffectKind::StartOver { member } => match member {
            Some(member) => format!("member {member}"),
            None => "folders".into(),
        },
        EffectKind::StartWork { member }
        | EffectKind::Wake { member, .. }
        | EffectKind::EndTurn { member }
        | EffectKind::Release { member }
        | EffectKind::HoldMember { member }
        | EffectKind::FreeMember { member } => format!("member {member}"),
        // The branch moves for one at a time.
        EffectKind::Integrate { .. } | EffectKind::RestoreVersion { .. } => "branch".into(),
        EffectKind::OpenPullRequest { .. } | EffectKind::PushUpdate { .. } | EffectKind::SendReview => "review".into(),
        EffectKind::Recommit { .. } | EffectKind::SwitchBranch { .. } | EffectKind::ForgetBranch => {
            format!("commits {}", effect.task.unwrap_or_default())
        }
        EffectKind::DescribePullRequest { .. } => "describe".into(),
        EffectKind::FindTicket { .. } => "tickets".into(),
        EffectKind::RecreateWorkspace
        | EffectKind::DropWork
        | EffectKind::BringWorkBack
        | EffectKind::CleanUp { .. }
        | EffectKind::PrepareTry { .. }
        | EffectKind::PrepareReview { .. }
        | EffectKind::DropReview => "folders".into(),
        // A clone takes long, and nothing else waits for it.
        EffectKind::PrepareRepository { repository } => format!("repository {repository}"),
        EffectKind::ReadRepository { repository } => format!("reading {repository}"),
        // It waits for the Architect, and no other ticket has to wait for it.
        EffectKind::WriteBrief => format!("brief {}", effect.task.unwrap_or_default()),
        // One after the other, so that none is deleted before it is made.
        EffectKind::MakeSubTask | EffectKind::DropSubTask { .. } => "sub-tasks".into(),
        EffectKind::PauseAll | EffectKind::ResumeAll => "pause".into(),
        EffectKind::Notify { .. } => "notify".into(),
        EffectKind::RefreshSources | EffectKind::ResolveSkills => "read".into(),
    }
}

/// A message of the Committer that asks nobody for anything.
pub(super) fn committers_word(state: &State, task: u32, text: &str, at_ms: f64) -> Message {
    let record = state.tasks.get(&task);
    Message {
        id: uuid::Uuid::new_v4().simple().to_string(),
        task: Some(task),
        kind: MessageKind::Notice,
        author: "Committer".into(),
        text: text.into(),
        at_ms,
        edited_ms: None,
        earlier: Vec::new(),
        reply_to: None,
        round: record.and_then(|t| t.rounds.last()).map(|r| r.number),
        candidate: record.and_then(TaskRecord::candidate).map(|k| k.letter.clone()),
        deliveries: Vec::new(),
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

/// What the task of `name` says after a pause, when its turn did not end by itself.
fn stopped_word(state: &State, name: &str, end: TurnEnd, at_ms: f64) -> Option<Message> {
    let member = state.member(name).filter(|m| m.role != Role::Lead)?;
    let task = member.task?;
    let record = state.tasks.get(&task).filter(|t| t.holder() == Some(name))?;
    let label = &member.label;
    let files = "The files it changed are still in its workspace.";
    let text = match (end, &record.step) {
        (TurnEnd::ByItself, _) => return None,
        (TurnEnd::Stopped, Some(step)) => format!(
            "{label} did not end its turn in time after the pause and was stopped. {files} What it was in the middle of \
             is cut off. The last step on record is “{}”.",
            step.text
        ),
        (TurnEnd::Stopped, None) => format!(
            "{label} did not end its turn in time after the pause and was stopped. {files} What it was in the middle of \
             is cut off, and no step is on record yet."
        ),
        (TurnEnd::StillRuns, _) => {
            format!("{label} was told to stop after the pause, but its turn has not ended yet. {files}")
        }
    };
    Some(Message { author: "Factory".into(), ..committers_word(state, task, &text, at_ms) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn going_back_says_that_built_stays_as_it_was() {
        for by in [DesignBuiltBy::Browser, DesignBuiltBy::Command] {
            assert!(went_back(3, by).contains("Version 3. Run the capture:"));
        }
        // Nobody can run one there.
        let pictures = went_back(3, DesignBuiltBy::Pictures);
        assert!(pictures.contains("Version 3. Built still shows") && !pictures.contains("Run the capture"));
    }

    #[tokio::test]
    async fn a_task_says_when_a_pause_cut_its_member_off() {
        let shop = Shop::new().await;
        let builder = shop.builder.clone();
        shop.running.seats.lock().insert(builder.clone(), Seated::new("s1".into()));
        let said = async || {
            let read = |s: &State| {
                let of_task = s.messages.iter().filter(|m| m.task == Some(1) && m.author == "Factory");
                of_task.map(|m| (m.text.clone(), m.deliveries.len())).collect::<Vec<_>>()
            };
            shop.running.factory.read(read).await.unwrap()
        };
        let note = async |end| shop.running.note_stopped(&[("s1".into(), end)]).await.unwrap();

        note(TurnEnd::ByItself).await;
        assert!(said().await.is_empty(), "it ended in order");
        note(TurnEnd::Stopped).await;
        let now = said().await;
        assert!(now.len() == 1 && now[0].0.contains("was stopped") && now[0].0.contains("no step is on record"));
        assert_eq!(now[0].1, 0, "it asks nobody");

        shop.running.factory.record(|c| engine::begin_step(c, 1, "Writes the form", Some(4))).await.unwrap();
        note(TurnEnd::Stopped).await;
        assert!(said().await[1].0.ends_with("The last step on record is “Writes the form”."));
        note(TurnEnd::StillRuns).await;
        assert!(said().await[2].0.contains("has not ended yet"));

        // Someone else has the task by now.
        shop.running
            .factory
            .record(|c| {
                c.state.tasks.get_mut(&1).unwrap().lease = None;
                Ok(())
            })
            .await
            .unwrap();
        note(TurnEnd::Stopped).await;
        assert_eq!(said().await.len(), 3);
    }

    #[test]
    fn the_commits_of_a_task_are_changed_one_move_at_a_time() {
        let effect = |id: &str, task| Effect {
            id: id.into(),
            kind: EffectKind::Recommit { move_id: id.into() },
            task: Some(task),
            at_ms: 0.0,
            attempts: 0,
            started_ms: None,
            interrupted: false,
            due_ms: 0.0,
        };
        assert_eq!(lane_of(&effect("m1", 7)), lane_of(&effect("m2", 7)));
        assert_ne!(lane_of(&effect("m1", 7)), lane_of(&effect("m1", 8)), "another task does not wait");
        assert_eq!(role_id(Role::Committer), "committer");
    }

    #[test]
    fn the_reminder_is_a_plain_message_of_the_committer() {
        let mut state = State::new("p", "Orders", "web");
        state.tasks.insert(7, TaskRecord::new(7, "Refuse late orders", 0.0));
        let said = committers_word(&state, 7, "1 file still waits for you: a.txt. It is not in the pull request.", 5.0);
        assert_eq!((said.author.as_str(), said.kind, said.task), ("Committer", MessageKind::Notice, Some(7)));
        assert!(said.deliveries.is_empty() && said.decision.is_none(), "it asks nobody and stops nothing");
    }

    #[test]
    fn a_turn_that_hangs_is_stopped_and_then_closed() {
        let mut seat = Seated::new("s".into());
        let begun = seat.heard;
        let after = |minutes: u64| begun + Duration::from_secs(minutes * 60);
        assert_eq!(seat.needs(true, after(44)), Need::Nothing);
        assert_eq!(seat.needs(true, after(46)), Need::Stop);
        assert_eq!(seat.needs(false, after(46)), Need::Nothing, "waiting is no hanging");
        // A long build says nothing either.
        seat.in_tool = true;
        assert_eq!(seat.needs(true, after(89)), Need::Nothing);
        assert_eq!(seat.needs(true, after(91)), Need::Stop);
        seat.stopped_at = Some(after(91));
        assert_eq!(seat.needs(true, after(92)), Need::Nothing);
        assert_eq!(seat.needs(true, after(94)), Need::Close);
    }

    #[test]
    fn a_failed_session_goes_on_after_its_wait_until_it_is_well() {
        let mut seat = Seated::new("s".into());
        let at = seat.began + Duration::from_secs(10);
        seat.again = Some((at, "No network".into()));
        assert_eq!(seat.needs(false, at - Duration::from_secs(1)), Need::Nothing);
        assert_eq!(seat.needs(false, at), Need::Again);
        seat.well();
        assert_eq!(seat.needs(false, at), Need::Nothing);
        assert!(AGAIN.windows(2).all(|w| w[0] < w[1]));
        assert_eq!((in_words(AGAIN[0]), in_words(AGAIN[2])), ("in 10 seconds".into(), "in 2 minutes".into()));
    }

    /// A factory whose own loop does nothing, with task 1 in the hands of its Builder. The tests
    /// carry out steps themselves; no agent is ever started.
    struct Shop {
        p: super::super::versions::tests::Project,
        running: Arc<Running>,
        builder: String,
        /// `running` only knows it weakly.
        _host: Arc<Host>,
    }

    impl Drop for Shop {
        fn drop(&mut self) {
            self.running.halt();
        }
    }

    impl Shop {
        async fn new() -> Self {
            Self::heard_by(Box::new(|_| Arc::new(ide_core::NullSink))).await
        }

        /// `sink_for`: what the windows of its host hear.
        async fn heard_by(sink_for: crate::SinkFactory) -> Self {
            let p = super::super::versions::tests::project();
            let base = p.dir.path().join("host");
            std::fs::create_dir_all(&base).unwrap();
            let host = Host::new(crate::HostConfig { sink_for, ..crate::HostConfig::for_test(&base) }).shared();
            let places = Places {
                root: p.root.clone(),
                data: p.dir.path().join("data"),
                worktrees: p.worktrees.clone(),
                tag: String::new(),
            };
            let paths = FactoryPaths { root: places.root.clone(), data: places.data.clone() };
            let factory = Factory::activate(paths, super::super::on_word::tests::setup()).await.unwrap();
            let builder = factory
                .record(|c| {
                    let member = c.state.members.iter_mut().find(|m| m.role == Role::Builder).unwrap();
                    member.task = Some(1);
                    let name = member.name.clone();
                    let mut task = TaskRecord::new(1, "Refuse late orders", c.now_ms);
                    task.card.state = TaskState::Building;
                    let until_ms = c.now_ms + 3_600_000.0;
                    task.lease = Some(ide_factory::state::Lease { member: name.clone(), generation: 1, until_ms });
                    c.state.tasks.insert(1, task);
                    c.state.tasks.insert(2, TaskRecord::new(2, "Round the bill", c.now_ms));
                    c.touch(1);
                    Ok(name)
                })
                .await
                .unwrap();
            let running = Running::start(&host, factory, places, "orders".into(), false);
            Self { p, running, builder, _host: host }
        }

        fn effect(kind: EffectKind, task: u32, interrupted: bool) -> Effect {
            Effect {
                id: uuid::Uuid::new_v4().simple().to_string(),
                kind,
                task: Some(task),
                at_ms: 0.0,
                attempts: 1,
                started_ms: Some(1.0),
                interrupted,
                due_ms: 0.0,
            }
        }

        /// Puts `kind` on record, has the runner carry it out once and waits until it has ended. One that
        /// is only put off for another try never ends here.
        async fn order(&self, kind: EffectKind, task: u32) {
            let factory = &self.running.factory;
            let wanted = kind.clone();
            factory
                .record(move |c| {
                    c.effect(Some(task), wanted);
                    Ok(())
                })
                .await
                .unwrap();
            let taken = factory.take_effects().await.unwrap();
            let effect = taken.into_iter().find(|e| e.kind == kind && e.task == Some(task)).expect("it is handed out");
            assert_eq!(effect.attempts, 1);
            let id = effect.id.clone();
            self.running.queue(effect);
            let until = Instant::now() + SOON;
            loop {
                let open = factory.unfinished().await.unwrap().into_iter().find(|e| e.id == id);
                let Some(open) = open else { return };
                assert!(open.started_ms.is_some(), "{kind:?} is put off and tried again");
                assert!(Instant::now() < until, "{kind:?} never ended");
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }

        /// Carries `kind` out beside the test.
        fn begin(&self, kind: EffectKind, task: u32) -> tokio::task::JoinHandle<EffectOutcome> {
            let (running, effect) = (self.running.clone(), Self::effect(kind, task, false));
            tokio::spawn(async move { ended(erase(running.perform(&effect)).await) })
        }
    }

    const SOON: Duration = Duration::from_secs(20);
    const A_WHILE: Duration = Duration::from_millis(300);

    fn recommit(id: &str) -> EffectKind {
        EffectKind::Recommit { move_id: id.into() }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn commits_are_not_changed_beside_a_merge_or_a_push() {
        let shop = Shop::new().await;
        let letter = || "A".to_owned();
        let kinds = [
            EffectKind::Integrate { candidate: letter() },
            EffectKind::OpenPullRequest { candidate: letter() },
            EffectKind::PushUpdate { candidate: letter() },
            recommit("m2"),
        ];
        for kind in kinds {
            // A change of the commits is under way.
            let held = shop.running.commits_of(1).await;
            let mut waits = shop.begin(kind.clone(), 1);
            assert!(tokio::time::timeout(A_WHILE, &mut waits).await.is_err(), "{kind:?} did not wait");
            // Another task's commits are its own.
            tokio::time::timeout(SOON, shop.begin(recommit("m3"), 2)).await.expect("it waited for task 1").unwrap();
            drop(held);
            tokio::time::timeout(SOON, waits).await.unwrap_or_else(|_| panic!("{kind:?} never went on")).unwrap();
        }
        assert!(shop.running.commits_lock(1).try_lock().is_ok(), "nobody keeps it");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn work_on_a_task_does_not_begin_while_its_commits_change() {
        let shop = Shop::new().await;
        let holder = shop.running.factory.read(|s| s.tasks[&1].holder().map(str::to_owned)).await.unwrap();
        assert_eq!(holder.as_ref(), Some(&shop.builder));
        let held = shop.running.commits_of(1).await;
        let starts = shop.begin(EffectKind::StartWork { member: shop.builder.clone() }, 1);
        // The limits let it in, so that only the commits keep it.
        let line = || shop.running.gate.with(|line| (line.shown(), false));
        let until = Instant::now() + SOON;
        while line().is_empty() {
            assert!(!starts.is_finished() && Instant::now() < until, "it never asked for room");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        let id = line()[0].id.clone().unwrap();
        gate::start_now(&shop.running, &id).await.unwrap();
        while !line().is_empty() {
            assert!(Instant::now() < until, "it was not let in");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        tokio::time::sleep(A_WHILE).await;
        assert!(!starts.is_finished(), "it began beside a change of the commits");
        assert!(line().is_empty(), "it waits for the commits and not for room");

        // The factory is paused by the time the commits are free, so it ends without an agent.
        shop.running
            .factory
            .record(|c| {
                c.state.paused = true;
                Ok(())
            })
            .await
            .unwrap();
        drop(held);
        let outcome = tokio::time::timeout(SOON, starts).await.expect("it never went on").unwrap();
        assert_eq!(outcome, EffectOutcome::Done);
    }

    /// A sheet with one file that waits for the person.
    fn sheet() -> ide_factory::CommitSheet {
        let file = ide_factory::SheetFile {
            path: "src/clock.ts".into(),
            from: None,
            state: ide_factory::CommitFileState::Modified,
            added: 1,
            removed: 1,
        };
        ide_factory::CommitSheet {
            state: ide_factory::CommitState::Ready,
            candidate: Some("A".into()),
            commits: vec![],
            left: vec![ide_factory::LeftFile {
                file,
                reason: ide_factory::LeftReason::EitherWay,
                why: "It stops the clock at 22:00".into(),
                by: None,
                secrets: vec![],
                decision: None,
                can_discard: true,
                moved_to: None,
            }],
            sorting: vec![],
            adding: vec![],
            decision: None,
            note: None,
            undo: None,
            pushed: false,
            at_ms: 1.0,
        }
    }

    #[tokio::test]
    async fn a_lead_that_fails_is_said_under_the_persons_message_at_once() {
        let shop = Shop::new().await;
        let (running, builder) = (&shop.running, shop.builder.as_str());
        let lead = running.factory.read(|s| s.members.iter().find(|m| m.role == Role::Lead).unwrap().name.clone());
        let lead = lead.await.unwrap();
        let ask = FactoryAction::AskLead { text: "How far is it?".into(), about: None, proof: vec![] };
        running.act(Actor::Person, ask).await.unwrap();
        let state = async || {
            let read = |s: &State| {
                let asked = s.messages.iter().rev().find(|m| m.author == "You").unwrap();
                (asked.deliveries[0].state, asked.deliveries[0].reason.clone())
            };
            running.factory.read(read).await.unwrap()
        };
        running.lead_failed(builder, "No network").await;
        assert_eq!(state().await.0, DeliveryState::Queued, "that is no failure of the Lead");
        running.lead_failed(&lead, "No network").await;
        assert_eq!(state().await, (DeliveryState::NotDelivered, Some("No network".into())));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_turn_that_ends_leaves_its_design_on_the_last_message() {
        let shop = Shop::new().await;
        let (running, host) = (&shop.running, &shop._host);
        let agents = host.automations.factory_agents(host, &shop.p.root).unwrap();
        running.attach(&agents);
        let mut state = running.factory.read(State::clone).await.unwrap();
        state.team.iter_mut().for_each(|r| r.provider = "claude".into());
        let lead = state.members.iter().find(|m| m.role == Role::Lead).unwrap().clone();
        let seat = AgentTaskFactory {
            project: "orders".into(),
            member: lead.name.clone(),
            role: role_id(lead.role).into(),
            task: None,
            candidate: None,
            rules: None,
        };
        // It is idle: no agent starts.
        let opened = running.open_session(&agents, &state, &lead, seat, None, lead.label.clone());
        let session = erase(opened).await.unwrap();
        running.seats.lock().insert(lead.name.clone(), Seated::new(session.id.clone()));

        let actor = Actor::Member { name: lead.name.clone(), role: Role::Lead };
        let page = ide_factory::DesignPage { id: "tips".into(), title: "Tips".into(), ..Default::default() };
        let usual = ide_factory::DesignFrameState {
            id: "usual".into(),
            title: "Usual".into(),
            digest: Some(ide_factory::design::digest("<p>Tip</p>")),
            ..Default::default()
        };
        let frame = ide_factory::DesignFrame {
            id: "tips/bar".into(),
            page: "tips".into(),
            title: "Bar".into(),
            width: 300.0,
            height: 40.0,
            states: vec![usual],
            ..Default::default()
        };
        let action = FactoryAction::DesignDraw { page: Box::new(page), frames: vec![frame] };
        running.factory.draw(actor.clone(), FactoryRequest { id: "draw".into(), action }).await.unwrap();
        let says = async |text: &str| {
            let post = FactoryAction::Post { task: None, text: text.into(), reply_to: None, proof: vec![], pin: None };
            running.act(actor.clone(), post).await.unwrap();
            erase(running.settle_cost(&lead.name, &session)).await.unwrap();
            let read = |s: &State| {
                let said = s.messages.iter().rev().find(|m| m.text == text).unwrap();
                said.design.as_ref().map(|d| (d.spot.clone(), d.shelf))
            };
            running.factory.read(read).await.unwrap()
        };
        assert_eq!(says("The bar has a tip now.").await, Some(("tips/bar/usual".into(), DesignShelf::Next)));
        assert_eq!(says("Nothing else is open.").await, None, "the next turn came to no design");
    }

    #[test]
    fn a_stop_does_not_wait_for_the_step_it_stops() {
        let member = || "Lead".to_owned();
        let stop = EffectKind::StopTurn { member: member(), deliveries: vec!["d1".into()], whole: false };
        let wake = EffectKind::Wake { member: member(), deliveries: vec!["d2".into()] };
        assert_ne!(lane_of(&Shop::effect(stop, 1, false)), lane_of(&Shop::effect(wake, 1, false)));
    }

    #[tokio::test]
    async fn a_change_of_commits_that_was_cut_off_always_ends() {
        let shop = Shop::new().await;
        let again =
            async |id: &str, task| ended(erase(shop.running.perform(&Shop::effect(recommit(id), task, true))).await);
        // It was carried out before the computer stopped.
        assert_eq!(again("m1", 1).await, EffectOutcome::Done);

        // It can't be carried out any more: the task's folder is gone. The record says so.
        shop.running
            .factory
            .record(|c| {
                let before = sheet();
                let mut now = before.clone();
                now.left[0].decision = Some(ide_factory::LeftDecision::Included);
                let task = c.state.tasks.get_mut(&1).unwrap();
                task.sheet = Some(now);
                task.moves_wanted.push(ide_factory::SheetMove {
                    id: "m2".into(),
                    path: "src/clock.ts".into(),
                    decision: ide_factory::LeftDecision::Included,
                    at_ms: 1.0,
                    before: Some(before),
                });
                Ok(())
            })
            .await
            .unwrap();
        assert_eq!(again("m2", 1).await, EffectOutcome::Done);
        let note = shop.running.factory.read(|s| s.tasks[&1].sheet.as_ref().and_then(|s| s.note.clone()));
        let note = note.await.unwrap().expect("why it was refused");
        assert!(note.contains("could not be included") && note.contains("is gone"), "{note}");

        // An error is a failure with its reason, which is tried again. It is never unclear.
        let failed = again("m3", 9).await;
        assert_eq!(failed, EffectOutcome::Failed { reason: "There is no task #9.".into() });
    }

    #[tokio::test]
    async fn files_that_wait_are_named_once_for_each_candidate() {
        let shop = Shop::new().await;
        let said = async || {
            let of = |s: &State| {
                let all =
                    s.messages.iter().filter(|m| m.author == "Committer" && m.text.contains("still waits for you"));
                all.map(|m| (m.task, m.text.contains("clock.ts"))).collect::<Vec<_>>()
            };
            shop.running.factory.read(of).await.unwrap()
        };
        shop.running.remind_waits_out(1, "A").await.unwrap();
        assert!(said().await.is_empty(), "nothing waits");
        let with = |sheet: ide_factory::CommitSheet| {
            shop.running.factory.record(move |c| {
                c.state.tasks.get_mut(&1).unwrap().sheet = Some(sheet);
                Ok(())
            })
        };
        with(sheet()).await.unwrap();
        for _ in 0..3 {
            // A push that failed is tried again.
            shop.running.remind_waits_out(1, "A").await.unwrap();
        }
        assert_eq!(said().await, [(Some(1), true)]);
        for _ in 0..2 {
            shop.running.remind_waits_out(1, "B").await.unwrap();
        }
        assert_eq!(said().await.len(), 2, "the next candidate goes out without it too");
        // Once the person has decided, there is nothing to say.
        let mut decided = sheet();
        decided.left[0].decision = Some(ide_factory::LeftDecision::LeftOut);
        with(decided).await.unwrap();
        shop.running.remind_waits_out(1, "C").await.unwrap();
        assert_eq!(said().await.len(), 2);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn nothing_leaves_while_a_commit_of_the_branch_holds_a_secret() {
        use super::super::versions::tests::{commit, git_in};
        let shop = Shop::new().await;
        let root = &shop.p.root;
        let remote = shop.p.dir.path().join("origin.git");
        git_in(root, &["init", "-q", "--bare", remote.to_str().unwrap()]);
        git_in(root, &["remote", "add", "origin", remote.to_str().unwrap()]);
        git_in(root, &["push", "-q", "origin", "main"]);
        let there = || git_in(&remote, &["for-each-ref", "--format=%(refname) %(objectname)"]);
        let before = there();

        // The Builder's own step has it; the next one took it out again.
        let at = shop.p.worktrees.join("factory-1");
        git_in(root, &["worktree", "add", "-q", "-b", "factory/1", at.to_str().unwrap(), "main"]);
        let secret = ["f2Lm9Pz4", "Rt8Wn3Vb"].concat();
        std::fs::write(at.join("step.ts"), format!("const token: string = \"{secret}\";\n")).unwrap();
        commit(&at, "Try the token");
        std::fs::write(at.join("step.ts"), "export const read = () => process.env.TOKEN;\n").unwrap();
        let tip = commit(&at, "Read it from outside");
        let candidate = |commit: String| ide_factory::Candidate {
            letter: "A".into(),
            round: 1,
            commit,
            base: "main".into(),
            branch: "factory/1".into(),
            by: "Builder".into(),
            at_ms: 1.0,
            files: 1,
            added: 1,
            removed: 0,
            state: ide_factory::CandidateState::Passed,
            note: None,
        };
        let hand_over = |commit: String| {
            shop.running.factory.record(move |c| {
                c.state.delegation.landing = LandingMode::PullRequest { target: Some("main".into()) };
                let task = c.state.tasks.get_mut(&1).unwrap();
                task.candidates = vec![candidate(commit)];
                task.workspace.branch = Some("factory/1".into());
                Ok(())
            })
        };
        hand_over(tip).await.unwrap();

        let why = "An earlier commit on this branch holds a secret in step.ts, line 1. Nothing was pushed or merged. \
                   Hand over again, so that the commits are made without it.";
        let letter = || "A".to_owned();
        let kinds =
            [EffectKind::PushUpdate { candidate: letter() }, EffectKind::OpenPullRequest { candidate: letter() }];
        for kind in kinds {
            let refused = erase(shop.running.perform(&Shop::effect(kind.clone(), 1, false))).await.unwrap_err();
            assert_eq!(refused, Stopped::because(why), "{kind:?}");

            // As the runner does it: after one try the task waits for the person and says why.
            shop.order(kind.clone(), 1).await;
            assert_eq!(there(), before, "{kind:?} sent something");
            let state = shop.running.factory.read(State::clone).await.unwrap();
            let task = &state.tasks[&1];
            assert!(task.card.pull_request.is_none() && state.outward.is_none(), "nothing went out");
            assert_eq!(task.card.state, TaskState::NeedsYou);
            assert!(task.card.hold.as_ref().unwrap().text.contains(why), "{:?}", task.card.hold);
            assert!(!serde_json::to_string(&state).unwrap().contains(&secret));
        }

        // Handed over again, the commits are made without it, and the push arrives.
        git_in(&at, &["reset", "-q", "--soft", "main"]);
        let clean = commit(&at, "Read the token from outside");
        hand_over(clean.clone()).await.unwrap();
        let push = Shop::effect(EffectKind::PushUpdate { candidate: letter() }, 1, false);
        let outcome = erase(shop.running.perform(&push)).await.unwrap();
        assert_eq!(outcome, EffectOutcome::Pushed { commit: clean.clone() });
        assert!(there().contains(&format!("refs/heads/factory/1 {clean}")));
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_script_a_member_runs_cannot_push_and_can_fetch() {
        use super::super::versions::tests::{commit, git_in};
        let shop = Shop::new().await;
        let root = &shop.p.root;
        let remote = shop.p.dir.path().join("origin.git");
        git_in(root, &["init", "-q", "--bare", "-b", "main", remote.to_str().unwrap()]);
        git_in(root, &["remote", "add", "origin", remote.to_str().unwrap()]);
        git_in(root, &["push", "-q", "origin", "main"]);
        let there = || git_in(&remote, &["for-each-ref", "--format=%(refname) %(objectname)"]);

        // The member's worktree has a commit, and somebody else pushed one meanwhile.
        let at = shop.p.worktrees.join("factory-1");
        git_in(root, &["worktree", "add", "-q", "-b", "factory/1", at.to_str().unwrap(), "main"]);
        std::fs::write(at.join("b.txt"), "two\n").unwrap();
        commit(&at, "Refuse late orders");
        std::fs::write(root.join("own.txt"), "newer\n").unwrap();
        let newer = commit(root, "Round the bill");
        git_in(root, &["push", "-q", remote.to_str().unwrap(), "main"]);
        git_in(root, &["update-ref", "-d", "refs/remotes/origin/main"]);
        let before = there();

        let script = |text: &str, env: Vec<(String, String)>| {
            std::fs::write(at.join("release.sh"), text).unwrap();
            let out = std::process::Command::new("sh").arg("release.sh").current_dir(&at).envs(env).output().unwrap();
            let said = |bytes: &[u8]| String::from_utf8_lossy(bytes).trim().to_owned();
            (out.status.success(), said(&out.stdout), said(&out.stderr))
        };
        let env = || shop.running.build_env();
        for line in ["git push origin HEAD", "git push --all origin"] {
            let (went, _, said) = script(line, env());
            assert!(!went && said.contains("openidea-factory-no-push"), "{line}: {said}");
            assert_eq!(there(), before, "{line} sent something");
        }
        let (went, tip, said) = script("git fetch -q origin && git rev-parse origin/main", env());
        assert!(went, "{said}");
        assert_eq!(tip, newer);
        if std::env::var_os("GIT_CONFIG_COUNT").is_none() {
            assert_eq!(script("git config maintenance.auto", env()).1, "false", "the earlier setting still counts");
        }
        // It is these settings that stop it.
        assert!(script("git push -q origin HEAD", Vec::new()).0);
        assert_ne!(there(), before);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_window_says_a_question_by_itself_and_hears_other_news() {
        let heard: Arc<Mutex<Vec<String>>> = Arc::default();
        let into = heard.clone();
        let shop = Shop::heard_by(Box::new(move |_| {
            let into = into.clone();
            let sink: ide_core::SharedSink = Arc::new(move |event: IdeEvent| {
                if let IdeEvent::Notify { title, .. } = event {
                    into.lock().push(title);
                }
            });
            sink
        }))
        .await;
        let notify = async |title: &str, decision: Option<&str>, in_window| {
            let (title, decision) = (title.to_owned(), decision.map(str::to_owned));
            let kind = EffectKind::Notify { title, text: "Which clock counts?".into(), decision, in_window };
            let outcome = erase(shop.running.perform(&Shop::effect(kind, 1, false))).await.unwrap();
            assert_eq!(outcome, EffectOutcome::Done);
        };
        assert!(!shop.running.has_window());
        shop._host.open_project("main", &shop.p.root).unwrap();
        assert!(shop.running.has_window());
        notify("Needs you", Some("d1"), true).await;
        // As a record from before the flag has it.
        notify("Needs you", Some("d2"), false).await;
        notify("The Lead is not answering", None, true).await;
        notify("Version 4", None, false).await;
        let ours = ["Needs you", "The Lead is not answering", "Version 4"];
        let said: Vec<String> = heard.lock().iter().filter(|t| ours.contains(&t.as_str())).cloned().collect();
        assert_eq!(said, ["Version 4"]);
        shop._host.close_project("main");
        assert!(!shop.running.has_window());
    }

    #[test]
    fn a_notice_from_before_the_flag_is_read() {
        let (title, text) = ("Version 4".to_owned(), "It is ready".to_owned());
        let now = EffectKind::Notify { title, text, decision: None, in_window: false };
        let mut before = serde_json::to_value(&now).unwrap();
        assert!(before.as_object_mut().unwrap().remove("inWindow").is_some());
        assert_eq!(serde_json::from_value::<EffectKind>(before).unwrap(), now);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn what_the_person_saves_beside_an_agent_is_theirs_also_after_a_restart() {
        use super::super::versions::tests::git_in;
        let shop = Shop::new().await;
        shop.running.settle().await;
        let at = shop.p.worktrees.join("factory-1");
        git_in(&shop.p.root, &["worktree", "add", "-q", "-b", "factory/1", at.to_str().unwrap(), "main"]);
        let folder = at.clone();
        let has = shop.running.factory.record(move |c| {
            c.state.tasks.get_mut(&1).unwrap().workspace.path = Some(IpcPath(folder));
            Ok(())
        });
        has.await.unwrap();
        let mut seat = Seated::new("s1".into());
        seat.status = AgentStatus::Running;
        shop.running.seats.lock().insert(shop.builder.clone(), seat);
        let theirs = async |running: &Arc<Running>| {
            let running = running.clone();
            let read = super::super::blocking(move || Ok(versions::by_hand(&running, 1)));
            read.await.unwrap().into_iter().collect::<Vec<_>>()
        };

        // The Builder is at work and has changed one file; the person saves another.
        std::fs::write(at.join("a.txt"), "two\n").unwrap();
        std::fs::write(at.join("clock.ts"), "mine\n").unwrap();
        shop.running.person_saved(&at.join("clock.ts")).await.unwrap();
        assert_eq!(theirs(&shop.running).await, ["clock.ts"]);
        assert!(!shop.running.knows_whose(&at), "no turn has ended there");
        // One in the project's own folder belongs to no task.
        std::fs::write(shop.p.root.join("own.txt"), "mine\n").unwrap();
        shop.running.person_saved(&shop.p.root.join("own.txt")).await.unwrap();
        assert_eq!(theirs(&shop.running).await, ["clock.ts"]);

        // When the turn ends, only the Builder's file counts as an agent's.
        let builder = shop.builder.clone();
        shop.running.note_left(&at, &builder).await.unwrap();
        assert!(shop.running.knows_whose(&at));
        assert_eq!(shop.running.left_in(&at), Some(BTreeSet::from(["a.txt".to_owned()])));

        // The host starts anew and knows nothing but what is written down.
        let (factory, places) = (shop.running.factory.clone(), shop.running.places.clone());
        shop.running.halt();
        let again = Running::start(&shop._host, factory, places, "orders".into(), false);
        again.settle().await;
        assert_eq!(again.left_in(&at), Some(BTreeSet::from(["a.txt".to_owned()])));
        assert_eq!(theirs(&again).await, ["clock.ts"]);
        // An agent went on in it: it is not only the person's any more.
        std::fs::write(at.join("clock.ts"), "mine and more\n").unwrap();
        assert!(theirs(&again).await.is_empty());

        // That turn never ends: the next host can't tell who wrote it.
        again.note_began(&at, &builder).await.unwrap();
        again.halt();
        let (factory, places) = (again.factory.clone(), again.places.clone());
        let last = Running::start(&shop._host, factory, places, "orders".into(), false);
        last.settle().await;
        assert!(!last.knows_whose(&at) && theirs(&last).await.is_empty());
        last.note_left(&at, &builder).await.unwrap();
        assert!(last.knows_whose(&at));
        last.halt();
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_commit_of_a_minute_ago_is_handed_over_too() {
        use super::super::versions::tests::{commit, git_in};
        let shop = Shop::new().await;
        let root = &shop.p.root;
        git_in(root, &["switch", "-q", "-c", "csv-export"]);
        std::fs::write(root.join("export.ts"), "half\n").unwrap();
        let known = commit(root, "Begin the export");
        let own = ide_factory::OwnWork {
            kind: ide_factory::OwnWorkKind::Branch,
            label: "csv-export".into(),
            branch: Some("csv-export".into()),
            commit: Some(known),
            commits: 1,
            uncommitted: 0,
            last_ms: None,
            session: None,
            agent: None,
            pull_request: None,
            url: None,
            threads: 0,
            author: None,
            asks_review: false,
        };
        let has = shop.running.factory.record(move |c| {
            c.state.tasks.get_mut(&2).unwrap().card.own = Some(own);
            Ok(())
        });
        has.await.unwrap();
        std::fs::write(root.join("export.ts"), "whole\n").unwrap();
        let newest = commit(root, "Finish the export");
        std::fs::write(root.join("notes.txt"), "open\n").unwrap();

        // A task that is no work of theirs has nothing to read.
        shop.running.look_before_hand_over(1).await.unwrap();
        shop.running.look_before_hand_over(2).await.unwrap();
        let now = shop.running.factory.read(|s| s.tasks[&2].card.own.clone().unwrap()).await.unwrap();
        assert_eq!((now.commit, now.commits), (Some(newest), 2));
        assert!(now.uncommitted > 0);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_model_the_account_does_not_allow_is_noted_once_and_then_nobody_starts() {
        let shop = Shop::new().await;
        let (running, builder) = (&shop.running, shop.builder.as_str());
        running
            .factory
            .record(|c| {
                for r in c.state.team.iter_mut().filter(|r| r.role == Role::Builder) {
                    r.model = Some("claude-opus-5-6".into());
                    r.fallback = vec!["claude-opus-5-5".into()];
                }
                Ok(())
            })
            .await
            .unwrap();
        let error = |model: &str| format!("The agent stopped: Model \"{model}\" is restricted by your organization.");
        assert!(running.note_refused(builder, None, "No network", false).await.unwrap().is_none());
        let first = running.note_refused(builder, None, &error("claude-opus-5-6"), false).await.unwrap().unwrap();
        assert!(first.left && first.news);
        let model = running.factory.read(|s| s.member(builder).unwrap().model.clone()).await.unwrap();
        assert_eq!(model.as_deref(), Some("claude-opus-5-5"));
        let again = running.note_refused(builder, None, &error("claude-opus-5-6"), false).await.unwrap().unwrap();
        assert!(again.left && !again.news);

        let last = running.note_refused(builder, None, &error("claude-opus-5-5"), false).await.unwrap().unwrap();
        assert!(!last.left && last.news);
        let start = Shop::effect(EffectKind::StartWork { member: builder.into() }, 1, false);
        let stopped = erase(running.perform(&start)).await.unwrap_err();
        assert!(stopped.for_good, "it is not put off for another try");
        assert_eq!(stopped.message, "Waits for another model: claude-opus-5-6 is not available for your account");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn what_can_never_work_is_not_tried_again() {
        use super::super::versions::tests::{commit, git_in};
        let shop = Shop::new().await;
        let root = &shop.p.root;
        let refused = async |kind: EffectKind, task| {
            erase(shop.running.perform(&Shop::effect(kind, task, false))).await.unwrap_err()
        };
        let letter = || "A".to_owned();
        // No such candidate, no such version.
        for kind in [
            EffectKind::Integrate { candidate: letter() },
            EffectKind::PushUpdate { candidate: letter() },
            EffectKind::OpenPullRequest { candidate: letter() },
            EffectKind::DescribePullRequest { candidate: letter() },
            EffectKind::RestoreVersion { version: 7 },
            EffectKind::PrepareTry { version: 7 },
        ] {
            assert!(refused(kind.clone(), 1).await.for_good, "{kind:?}");
        }

        let hand_over = |commit: String| {
            let running = &shop.running;
            running.factory.record(move |c| {
                let candidate = ide_factory::Candidate {
                    letter: "A".into(),
                    round: 1,
                    commit,
                    base: "main".into(),
                    branch: "factory/1".into(),
                    by: "Builder".into(),
                    at_ms: 1.0,
                    files: 1,
                    added: 1,
                    removed: 0,
                    state: ide_factory::CandidateState::Passed,
                    note: None,
                };
                c.state.tasks.get_mut(&1).unwrap().candidates = vec![candidate];
                Ok(())
            })
        };
        // The commit is gone; and the person merged it by hand.
        hand_over("0".repeat(40)).await.unwrap();
        for kind in [
            EffectKind::Integrate { candidate: letter() },
            EffectKind::PushUpdate { candidate: letter() },
            EffectKind::OpenPullRequest { candidate: letter() },
        ] {
            assert_eq!(refused(kind, 1).await, Stopped::because("The commit of candidate A is gone"));
        }
        std::fs::write(root.join("b.txt"), "two\n").unwrap();
        let merged = commit(root, "Merged by hand");
        hand_over(merged).await.unwrap();
        let why = refused(EffectKind::Integrate { candidate: letter() }, 1).await;
        assert!(why.for_good && why.message.contains("already has everything"), "{why:?}");

        // The copy it is merged in has a commit that somebody made there.
        let copy = shop.p.worktrees.join("land-1");
        git::detached(root, &copy, &git::head(root).unwrap()).unwrap();
        std::fs::write(copy.join("own.txt"), "mine\n").unwrap();
        commit(&copy, "My own fix");
        let why = refused(EffectKind::Integrate { candidate: letter() }, 1).await;
        assert!(why.for_good && why.message.contains("on no branch"), "{why:?}");
        assert_eq!(std::fs::read_to_string(copy.join("own.txt")).unwrap(), "mine\n");

        // A remote that does not answer may be there again in a moment.
        git_in(root, &["remote", "add", "origin", shop.p.dir.path().join("not-there.git").to_str().unwrap()]);
        assert!(!refused(EffectKind::PushUpdate { candidate: letter() }, 1).await.for_good);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_choice_to_remove_old_saved_files_reaches_the_cleanup() {
        let shop = Shop::new().await;
        let folder = shop.running.places.data.join(saved::FOLDER).join("ORD-733");
        std::fs::create_dir_all(folder.join("files")).unwrap();
        std::fs::write(folder.join("files/a.txt"), "mine\n").unwrap();
        let long_ago = std::time::SystemTime::now() - Duration::from_secs(40 * 24 * 3600);
        for (file, text) in [("about.json", "{}"), (saved::FROM, "task")] {
            std::fs::write(folder.join(file), text).unwrap();
            std::fs::File::options().write(true).open(folder.join(file)).unwrap().set_modified(long_ago).unwrap();
        }
        for (old_saved, stays) in [(false, true), (true, false)] {
            let effect = Shop::effect(EffectKind::CleanUp { task: None, old_saved, by_person: true }, 1, false);
            let outcome = erase(shop.running.perform(&effect)).await.unwrap();
            assert!(matches!(outcome, EffectOutcome::Cleaned { .. }), "{outcome:?}");
            assert_eq!(folder.join("files/a.txt").exists(), stays, "chosen: {old_saved}");
        }
    }

    #[test]
    fn a_branch_with_more_than_was_handed_over_is_not_deleted() {
        use super::super::versions::tests::{commit, git_in, project};
        let p = project();
        git_in(&p.root, &["switch", "-q", "-c", "factory/1"]);
        std::fs::write(p.root.join("a.txt"), "two\n").unwrap();
        let handed_over = commit(&p.root, "Refuse late orders");
        assert!(!has_more(&p.root, "factory/1", std::slice::from_ref(&handed_over)).unwrap());
        assert!(!has_more(&p.root, "factory/9", &[]).unwrap(), "there is no such branch");
        std::fs::write(p.root.join("own.txt"), "mine\n").unwrap();
        commit(&p.root, "My own fix");
        assert!(has_more(&p.root, "factory/1", std::slice::from_ref(&handed_over)).unwrap());
        assert!(has_more(&p.root, "factory/1", &["0".repeat(40)]).is_err(), "then nobody knows, and it stays");
    }

    /// Task 1 was built in its own folder, merged into main, and is done there. Returns the folder and
    /// the commit.
    async fn merged_here(shop: &Shop) -> (PathBuf, String) {
        use super::super::versions::tests::{commit, git_in};
        let at = shop.work_in(1, Role::Builder).await;
        std::fs::write(at.join("late.txt"), "no\n").unwrap();
        let tip = commit(&at, "Refuse late orders");
        git_in(&shop.p.root, &["merge", "-q", "--no-ff", "-m", "Refuse late orders", &tip]);
        let (folder, candidate) = (at.clone(), passed(tip.clone(), "factory/1"));
        let done = shop.running.factory.record(move |c| {
            let task = c.state.tasks.get_mut(&1).unwrap();
            task.workspace.path = Some(IpcPath(folder));
            task.workspace.branch = Some("factory/1".into());
            task.workspace.state = WorkspaceState::Ready;
            task.landing = Some(ide_factory::Landing {
                version: 1,
                commit: candidate.commit.clone(),
                branch: "main".into(),
                at_ms: 1.0,
                candidate: "A".into(),
                rechecked: 1,
                suite_passed: None,
                suite_total: None,
                recovery_kept: false,
                unsteady: vec![],
                unchecked: vec![],
                built: false,
            });
            task.candidates = vec![candidate];
            task.card.state = TaskState::Done;
            task.lease = None;
            for member in &mut c.state.members {
                member.task = None;
            }
            Ok(())
        });
        done.await.unwrap();
        (at, tip)
    }

    fn task_branches(shop: &Shop) -> String {
        let names = ["for-each-ref", "--format=%(refname:short)", "refs/heads/factory/"];
        super::super::versions::tests::git_in(&shop.p.root, &names)
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_branch_of_what_was_merged_here_goes_at_landing_or_with_a_cleanup() {
        use super::super::versions::tests::git_in;
        let clean_up = || EffectKind::CleanUp { task: None, old_saved: false, by_person: true };
        for kind in [EffectKind::ForgetBranch, clean_up()] {
            let shop = Shop::new().await;
            let (at, tip) = merged_here(&shop).await;
            assert_eq!(task_branches(&shop), "factory/1");
            shop.perform(kind).await;
            assert_eq!(task_branches(&shop), "");
            if at.is_dir() {
                assert_eq!(git_in(&at, &["rev-parse", "HEAD"]), tip);
            }
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_merged_branch_stays_while_its_folder_has_work_that_is_in_no_commit() {
        let shop = Shop::new().await;
        let (at, _) = merged_here(&shop).await;
        std::fs::write(at.join("notes.txt"), "mine\n").unwrap();
        shop.perform(EffectKind::ForgetBranch).await;
        assert_eq!(task_branches(&shop), "factory/1");
        assert_eq!(std::fs::read_to_string(at.join("notes.txt")).unwrap(), "mine\n");
        // The next look finds nothing in the way.
        std::fs::remove_file(at.join("notes.txt")).unwrap();
        shop.perform(EffectKind::ForgetBranch).await;
        assert_eq!(task_branches(&shop), "");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn comments_on_a_merged_result_go_on_in_its_folder_with_the_branch_made_again() {
        use super::super::versions::tests::{commit, git_in};
        let shop = Shop::new().await;
        let (at, tip) = merged_here(&shop).await;
        shop.perform(EffectKind::ForgetBranch).await;
        assert_eq!(task_branches(&shop), "");

        let pin = ide_factory::PinDraft {
            text: "Say why it is refused".into(),
            pin: ide_factory::Pin {
                surface: "/".into(),
                x: 0.5,
                y: 0.5,
                target: None,
                version: Some(1),
                moment_ms: None,
                still: None,
                state: ide_factory::PinState::Open,
            },
        };
        shop.running.act(Actor::Person, FactoryAction::SendPins { task: 1, pins: vec![pin] }).await.unwrap();
        let state = shop.running.factory.read(|s| s.tasks[&1].card.state).await.unwrap();
        assert_eq!(state, TaskState::Building);
        assert_eq!(shop.work_in(1, Role::Builder).await, at, "the same folder");
        assert_eq!(git_in(&at, &["branch", "--show-current"]), "factory/1");
        std::fs::write(at.join("late.txt"), "no, and it says why\n").unwrap();
        let next = commit(&at, "Say why");
        assert_eq!(git_in(&shop.p.root, &["rev-parse", "factory/1", "factory/1^"]), format!("{next}\n{tip}"));
        // A deletion that comes late leaves the task its branch.
        shop.perform(EffectKind::ForgetBranch).await;
        assert_eq!(task_branches(&shop), "factory/1");
    }

    #[tokio::test]
    async fn an_edit_in_the_copy_to_try_is_saved_before_the_next_version() {
        let shop = Shop::new().await;
        use super::super::versions::tests::{commit, git_in};
        let root = &shop.p.root;
        let first = git_in(root, &["rev-parse", "HEAD"]);
        std::fs::write(root.join("a.txt"), "two\n").unwrap();
        let second = commit(root, "Refuse late orders");
        for (n, at) in [(1, &first), (2, &second)] {
            git_in(root, &["update-ref", &names::version_ref(&shop.running.places, n), at]);
            let version = ide_factory::Version {
                number: n,
                task: Some(1),
                title: format!("Version {n}"),
                commit: at.clone(),
                at_ms: 1.0,
                current: false,
                playable: false,
                restores: None,
                needed_by: vec![],
                repository: None,
            };
            let made = shop.running.factory.record(move |c| {
                c.state.versions.push(version);
                Ok(())
            });
            made.await.unwrap();
        }
        let ready = async |version| {
            let effect = Shop::effect(EffectKind::PrepareTry { version }, 1, false);
            match erase(shop.running.perform(&effect)).await.unwrap() {
                EffectOutcome::Prepared { folder } => folder.0,
                other => panic!("{other:?}"),
            }
        };
        let at = ready(1).await;
        std::fs::write(at.join("a.txt"), "mine\n").unwrap();
        ready(2).await;
        assert_eq!(std::fs::read_to_string(at.join("a.txt")).unwrap(), "two\n");
        let kept = shop.running.places.data.join(saved::FOLDER).join(names::TRY);
        assert_eq!(std::fs::read_to_string(kept.join("files/a.txt")).unwrap(), "mine\n");
        assert!(kept.join("changes.patch").exists());
        assert_eq!(saved::Kind::of(&kept), Some(saved::Kind::Task), "no cleanup takes it by itself");
    }

    use super::super::resources::tests::{called, whole, works_in};
    use super::super::versions::tests::{Project, commit, git_in};

    fn passed(commit: String, branch: &str) -> ide_factory::Candidate {
        ide_factory::Candidate {
            letter: "A".into(),
            round: 1,
            commit,
            base: "main".into(),
            branch: branch.into(),
            by: "Builder".into(),
            at_ms: 1.0,
            files: 1,
            added: 1,
            removed: 0,
            state: ide_factory::CandidateState::Passed,
            note: None,
        }
    }

    impl Shop {
        /// Task 1 is in `payments`, with a workspace, a candidate and a remote there; task 2 stays home.
        async fn elsewhere(&self) -> (Project, PathBuf, String) {
            let there = called("payments");
            let remote = there.dir.path().join("payments.git");
            git_in(&there.root, &["init", "-q", "--bare", remote.to_str().unwrap()]);
            git_in(&there.root, &["remote", "add", "origin", remote.to_str().unwrap()]);
            git_in(&there.root, &["push", "-q", "origin", "main"]);
            self._host.trust.decide(&there.root, true, false).unwrap();
            let root = there.root.clone();
            let moved = self.running.factory.record(move |c| {
                works_in(c.state, "payments", &root);
                c.state.tasks.get_mut(&1).unwrap().card.repository = Some("payments".into());
                Ok(())
            });
            moved.await.unwrap();
            let at = self.work_in(1, Role::Builder).await;
            std::fs::write(at.join("late.txt"), "no\n").unwrap();
            let tip = commit(&at, "Refuse late orders");
            let (candidate, path) = (passed(tip.clone(), "factory/shop-1"), at.clone());
            let handed = self.running.factory.record(move |c| {
                let task = c.state.tasks.get_mut(&1).unwrap();
                task.candidates = vec![candidate];
                task.workspace.path = Some(IpcPath(path));
                task.workspace.branch = Some("factory/shop-1".into());
                task.workspace.state = WorkspaceState::Ready;
                Ok(())
            });
            handed.await.unwrap();
            (there, at, tip)
        }

        async fn work_in(&self, task: u32, role: Role) -> PathBuf {
            let state = self.running.factory.read(State::clone).await.unwrap();
            let member = state.members.iter().find(|m| m.role == role).unwrap();
            self.running.workspace(&state, member, &state.tasks[&task]).await.unwrap()
        }

        async fn perform(&self, kind: EffectKind) -> EffectOutcome {
            erase(self.running.perform(&Self::effect(kind, 1, false))).await.unwrap()
        }

        async fn set_aside(&self) {
            let action = FactoryAction::SetAside { task: 1, reason: String::new() };
            self.running.act(Actor::Person, action).await.unwrap();
        }
    }

    impl Shop {
        /// Task 1 has begun on `main`, and the person changes the branch to `next`.
        async fn works_from_next(&self, before: impl FnOnce(&Path)) -> PathBuf {
            git_in(&self.p.root, &["switch", "-q", "-c", "next"]);
            std::fs::write(self.p.root.join("next.txt"), "next\n").unwrap();
            commit(&self.p.root, "What the work needs");
            git_in(&self.p.root, &["switch", "-q", "main"]);
            let at = self.work_in(1, Role::Builder).await;
            let path = at.clone();
            let branch = git_in(&at, &["branch", "--show-current"]);
            let noted = self.running.factory.record(move |c| {
                let task = c.state.tasks.get_mut(&1).unwrap();
                task.workspace.path = Some(IpcPath(path));
                task.workspace.branch = Some(branch);
                task.workspace.state = WorkspaceState::Ready;
                Ok(())
            });
            noted.await.unwrap();
            before(&at);
            let action = FactoryAction::SetBranch { branch: "next".into() };
            self.running.act(Actor::Person, action).await.unwrap();
            at
        }

        async fn lands_on(&self, task: u32) -> (String, bool) {
            let read = |s: &State| (s.branch_of(&s.tasks[&task]), s.tasks[&task].card.starts_over);
            self.running.factory.read(read).await.unwrap()
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_untouched_task_starts_over_when_the_turn_in_it_ends() {
        let shop = Shop::new().await;
        let at = shop.works_from_next(|_| {}).await;
        assert_eq!(shop.lands_on(1).await, ("main".into(), true));
        // Somebody has its commits: nothing happens until they are free.
        let held = shop.running.commits_of(1).await;
        shop.running.after_turn().await;
        assert!(!at.join("next.txt").exists());
        drop(held);
        shop.running.after_turn().await;
        assert_eq!(shop.lands_on(1).await, ("next".into(), false));
        assert!(at.join("next.txt").is_file());
        let said = |s: &State| s.messages.iter().any(|m| m.task == Some(1) && m.text.starts_with("Started over"));
        assert!(shop.running.factory.read(said).await.unwrap());
        // A task that begins now begins there.
        let second = shop.work_in(2, Role::Builder).await;
        assert!(second.join("next.txt").is_file());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_task_with_a_commit_stays_on_its_branch() {
        let shop = Shop::new().await;
        let late = |at: &Path| {
            std::fs::write(at.join("late.txt"), "no\n").unwrap();
            commit(at, "Refuse late orders");
        };
        let at = shop.works_from_next(late).await;
        let look = shop.perform(EffectKind::StartOver { member: Some(shop.builder.clone()) }).await;
        assert_eq!((look, shop.lands_on(1).await), (EffectOutcome::Done, ("main".into(), false)));
        assert!(at.join("late.txt").is_file() && !at.join("next.txt").exists());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_task_lands_on_the_branch_it_began_on() {
        let shop = Shop::new().await;
        let at = shop.works_from_next(|at| std::fs::write(at.join("late.txt"), "no\n").unwrap()).await;
        shop.perform(EffectKind::StartOver { member: None }).await;
        let tip = commit(&at, "Refuse late orders");
        let candidate = passed(tip, &git_in(&at, &["branch", "--show-current"]));
        let handed = shop.running.factory.record(move |c| {
            let task = c.state.tasks.get_mut(&1).unwrap();
            task.card.state = TaskState::NeedsYou;
            task.may_touch = vec!["late.txt".into()];
            task.candidates = vec![candidate];
            Ok(())
        });
        handed.await.unwrap();
        let next = git_in(&shop.p.root, &["rev-parse", "next"]);
        let landed = shop.perform(EffectKind::Integrate { candidate: "A".into() }).await;
        let EffectOutcome::Integrated { landing } = landed else { panic!("{landed:?}") };
        assert_eq!(landing.branch, "main");
        assert_eq!(git_in(&shop.p.root, &["rev-parse", "next"]), next);
        git_in(&shop.p.root, &["cat-file", "-e", "main:late.txt"]);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_branch_that_is_not_there_is_refused() {
        let shop = Shop::new().await;
        let paths = FactoryPaths { root: shop.p.root.clone(), data: shop.running.places.data.clone() };
        let factory = &shop.running.factory;
        let ask = |branch: &str| ide_factory::FactoryRequest {
            id: format!("to-{branch}"),
            action: FactoryAction::SetBranch { branch: branch.into() },
        };
        let host = &shop._host;
        let error = crate::ops::factory::act(host, &paths, factory, ask("nowhere")).await.unwrap_err();
        assert_eq!(error.message, "The branch nowhere does not exist");
        assert_eq!(factory.read(|s| s.delegation.branch.clone()).await.unwrap(), "main");
        git_in(&shop.p.root, &["branch", "next"]);
        crate::ops::factory::act(host, &paths, factory, ask("next")).await.unwrap();
        assert_eq!(factory.read(|s| s.delegation.branch.clone()).await.unwrap(), "next");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn each_task_has_the_places_of_its_repository() {
        let shop = Shop::new().await;
        let (there, at, _) = shop.elsewhere().await;
        let running = &shop.running;
        assert_eq!(at, there.worktrees.join("factory-shop-1"));
        assert_eq!(running.places_of(1).await.unwrap().root, there.root);
        assert_eq!(running.places_of(2).await.unwrap().root, shop.p.root);
        for own in [None, Some("home")] {
            assert_eq!(running.places_in(own).await.unwrap().root, shop.p.root);
        }
        let all: Vec<_> = running.all_places().await.into_iter().map(|(id, at)| (id, at.root)).collect();
        assert_eq!(all, [(None, shop.p.root.clone()), (Some("payments".into()), there.root.clone())]);
        // Never the project itself instead.
        assert_eq!(running.places_in(Some("notify")).await.unwrap_err().kind, ErrorKind::NotFound);
        assert_eq!(running.places_of(9).await.unwrap_err().kind, ErrorKind::NotFound);
        std::fs::rename(&there.root, there.root.with_file_name("moved")).unwrap();
        assert_eq!(running.places_of(1).await.unwrap_err().kind, ErrorKind::Unavailable);
        assert_eq!(running.all_places().await.len(), 1);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_commands_of_a_task_elsewhere_are_the_agreed_ones() {
        let shop = Shop::new().await;
        let (_there, ..) = shop.elsewhere().await;
        let agreed = shop.running.factory.record(|c| {
            let terms = &mut c.state.repositories[0].terms;
            (terms.build, terms.tests) = (Some("make".into()), Some("make check".into()));
            Ok(())
        });
        agreed.await.unwrap();
        let there = shop.running.commands_of(1).await.unwrap();
        assert_eq!((there.build.as_deref(), there.tests.as_deref()), (Some("make"), Some("make check")));
        let home = shop.running.commands_of(2).await.unwrap();
        assert_ne!(home.tests.as_deref(), Some("make check"));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_steps_of_a_task_elsewhere_leave_the_project_as_it_is() {
        let shop = Shop::new().await;
        let before = whole(&shop.p);
        let (there, at, tip) = shop.elsewhere().await;
        assert_eq!(whole(&shop.p), before, "making the workspace");
        let remote = there.dir.path().join("payments.git");

        let copy = shop.work_in(1, Role::Tester).await;
        assert_eq!(copy, there.worktrees.join("check-shop-1"));
        assert_eq!(git_in(&copy, &["rev-parse", "HEAD"]), tip);
        assert_eq!(whole(&shop.p), before, "the Tester's copy");

        let letter = || "A".to_owned();
        let described = shop.perform(EffectKind::DescribePullRequest { candidate: letter() }).await;
        assert!(matches!(&described, EffectOutcome::Described { diff } if diff.contains("late.txt")), "{described:?}");
        let pushed = shop.perform(EffectKind::PushUpdate { candidate: letter() }).await;
        assert_eq!(pushed, EffectOutcome::Pushed { commit: tip.clone() });
        assert_eq!(git_in(&remote, &["rev-parse", "refs/heads/factory/shop-1"]), tip);
        assert_eq!(whole(&shop.p), before, "describing and pushing");

        // Its folder is gone and made again, there.
        git_in(&there.root, &["worktree", "remove", at.to_str().unwrap()]);
        let again = shop.perform(EffectKind::RecreateWorkspace).await;
        let EffectOutcome::Workspace { workspace } = again else { panic!("{again:?}") };
        assert!(workspace.path.unwrap().0.starts_with(&there.worktrees));
        assert_eq!(whole(&shop.p), before, "making the workspace again");

        // What the factory made there is on record with its repository.
        let noted = made::read(&shop.running.places.data).unwrap();
        assert!(noted.copies.iter().all(|c| c.repository.as_deref() == Some("payments")), "{:?}", noted.copies);
        assert!(noted.branches.iter().all(|b| b.repository.as_deref() == Some("payments")), "{:?}", noted.branches);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_merge_that_fails_elsewhere_leaves_the_project_as_it_is() {
        let shop = Shop::new().await;
        let (_there, ..) = shop.elsewhere().await;
        let before = whole(&shop.p);
        let gone = shop.running.factory.record(|c| {
            c.state.tasks.get_mut(&1).unwrap().candidates[0].commit = "0".repeat(40);
            Ok(())
        });
        gone.await.unwrap();
        let integrate = Shop::effect(EffectKind::Integrate { candidate: "A".into() }, 1, false);
        let why = erase(shop.running.perform(&integrate)).await.unwrap_err();
        assert_eq!(why, Stopped::because("The commit of candidate A is gone"));
        assert_eq!(whole(&shop.p), before);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_task_that_is_set_aside_sends_nothing_out() {
        let shop = Shop::new().await;
        let (there, ..) = shop.elsewhere().await;
        let remote = there.dir.path().join("payments.git");
        let sent = || git_in(&remote, &["for-each-ref", "--format=%(refname) %(objectname)"]);
        let before = sent();
        shop.set_aside().await;
        // Both were handed out before that.
        for kind in
            [EffectKind::PushUpdate { candidate: "A".into() }, EffectKind::OpenPullRequest { candidate: "A".into() }]
        {
            assert_eq!(shop.perform(kind.clone()).await, EffectOutcome::Done, "{kind:?}");
            assert_eq!(sent(), before, "{kind:?} sent something");
        }
        let outward = shop.running.factory.read(|s| s.outward.clone()).await.unwrap();
        assert_eq!(outward, None);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn another_branch_in_a_workspace_is_noted_and_the_tasks_own_stays() {
        let shop = Shop::new().await;
        let (_there, at, _) = shop.elsewhere().await;
        let of = async || shop.running.factory.read(|s| s.tasks[&1].workspace.clone()).await.unwrap();
        git_in(&at, &["checkout", "-q", "-b", "try-something"]);
        shop.running.look_for_edits().await.unwrap();
        let now = of().await;
        assert_eq!((now.branch.as_deref(), now.on.as_deref()), (Some("factory/shop-1"), Some("try-something")));
        git_in(&at, &["checkout", "-q", "factory/shop-1"]);
        shop.running.look_for_edits().await.unwrap();
        assert_eq!(of().await.on, None);

        // The person was asked which one is right, and switched back by hand.
        git_in(&at, &["checkout", "-q", "try-something"]);
        let asked = shop.running.factory.record(|c| Ok(engine::ask_which_branch(c, 1, "try-something")));
        assert!(asked.await.unwrap());
        let waiting =
            async || shop.running.factory.read(|s| s.waiting().filter(|d| d.id.starts_with("branch-")).count()).await;
        assert_eq!(waiting().await.unwrap(), 1);
        git_in(&at, &["checkout", "-q", "factory/shop-1"]);
        shop.running.look_for_edits().await.unwrap();
        assert_eq!((of().await.on, waiting().await.unwrap()), (None, 0));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_candidate_that_is_not_the_newest_or_not_on_its_branch_is_not_pushed() {
        let shop = Shop::new().await;
        let (there, _, tip) = shop.elsewhere().await;
        let remote = there.dir.path().join("payments.git");
        let sent = || git_in(&remote, &["for-each-ref", "--format=%(refname) %(objectname)"]);
        let before = sent();
        let push = Shop::effect(EffectKind::PushUpdate { candidate: "A".into() }, 1, false);
        let refused = async || erase(shop.running.perform(&push)).await.unwrap_err();
        let on = |branch: Option<&str>| {
            let branch = branch.map(str::to_owned);
            shop.running.factory.record(move |c| {
                c.state.tasks.get_mut(&1).unwrap().workspace.on = branch;
                Ok(())
            })
        };
        on(Some("try-something")).await.unwrap();
        let why = refused().await;
        assert!(why.for_good && why.message.contains("is on another branch"), "{why:?}");
        on(None).await.unwrap();

        let newer = shop.running.factory.record(move |c| {
            let newer = ide_factory::Candidate { letter: "B".into(), round: 2, ..passed(tip, "factory/shop-1") };
            c.state.tasks.get_mut(&1).unwrap().candidates.push(newer);
            Ok(())
        });
        newer.await.unwrap();
        let why = refused().await;
        assert!(why.for_good && why.message.contains("not the newest one"), "{why:?}");
        assert_eq!(sent(), before);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn pushing_is_closed_in_every_repository() {
        let shop = Shop::new().await;
        let (there, ..) = shop.elsewhere().await;
        let own = shop.p.dir.path().join("own.git");
        git_in(&shop.p.root, &["init", "-q", "--bare", own.to_str().unwrap()]);
        git_in(&shop.p.root, &["remote", "add", "origin", own.to_str().unwrap()]);
        shop.running.all_places().await;
        for root in [&shop.p.root, &there.root] {
            let mut push = std::process::Command::new("git");
            push.args(["push", "origin", "HEAD:refs/heads/by-hand"]).current_dir(root).envs(shop.running.build_env());
            let out = push.output().unwrap();
            let said = String::from_utf8_lossy(&out.stderr);
            assert!(!out.status.success() && said.contains("openidea-factory-no-push"), "{said}");
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_version_of_another_repository_is_tried_and_gone_back_to_there() {
        let shop = Shop::new().await;
        let (there, ..) = shop.elsewhere().await;
        let before = whole(&shop.p);
        let places = shop.running.places_of(1).await.unwrap();
        let first = git_in(&there.root, &["rev-parse", "HEAD"]);
        git_in(&there.root, &["update-ref", &names::version_ref(&places, 1), &first]);
        std::fs::write(there.root.join("b.txt"), "two\n").unwrap();
        commit(&there.root, "Refund twice");
        let version = ide_factory::Version {
            number: 1,
            task: Some(1),
            title: "Refund once".into(),
            commit: first,
            at_ms: 1.0,
            current: false,
            playable: false,
            restores: None,
            needed_by: vec![],
            repository: Some("payments".into()),
        };
        let made = shop.running.factory.record(move |c| {
            c.state.versions.push(version);
            Ok(())
        });
        made.await.unwrap();

        let tried = shop.perform(EffectKind::PrepareTry { version: 1 }).await;
        let EffectOutcome::Prepared { folder } = tried else { panic!("{tried:?}") };
        assert_eq!(folder.0, there.worktrees.join("try-shop"));
        assert!(!folder.0.join("b.txt").exists());
        assert_eq!(whole(&shop.p), before, "trying it");

        let back = shop.perform(EffectKind::RestoreVersion { version: 1 }).await;
        let EffectOutcome::Restored { commit } = back else { panic!("{back:?}") };
        assert_eq!(git_in(&there.root, &["rev-parse", "main"]), commit);
        assert_eq!(whole(&shop.p), before, "going back");
    }

    /// The review card of pull request 7 in `payments`, read at `commit`, on its way out with one comment.
    #[cfg(all(unix, debug_assertions))]
    async fn review_of_7(shop: &Shop, commit: &str) -> u32 {
        let request = engine::reviewing::ReviewRequest {
            id: 7,
            url: String::new(),
            title: "Refund twice".into(),
            author: "Noor Bakr".into(),
            source: "feature/refund".into(),
            target: "main".into(),
        };
        let finding = ide_factory::ReviewFinding {
            id: "f1".into(),
            path: Some("refund.txt".into()),
            line: Some(0),
            text: "Refund once.".into(),
            tag: ide_factory::ReviewTag::MustFix,
            why: None,
            keep: true,
            own: false,
            edited: false,
            thread: None,
        };
        let commit = commit.to_owned();
        let made = shop.running.factory.record(move |c| {
            engine::reviewing::asked_in(c, Some("payments"), vec![request])?;
            let task = engine::reviewing::card_in(c.state, Some("payments"), 7).unwrap();
            let review = c.state.tasks.get_mut(&task).unwrap().review.as_mut().unwrap();
            review.commit = Some(commit);
            review.stage = ide_factory::ReviewStage::Sending;
            review.vote = ide_factory::ReviewVote::Approve;
            review.findings = vec![finding];
            Ok(task)
        });
        made.await.unwrap()
    }

    /// `origin` of `root` is repository `name` on Azure DevOps by its address, and `bare` by what Git
    /// reaches there.
    #[cfg(all(unix, debug_assertions))]
    fn on_azure(root: &Path, org: &str, name: &str, bare: &Path) {
        let script = bare.with_extension("sh");
        let text = "for line; do :; done\nverb=${line%% *}\nexec git \"${verb#git-}\" \"$(dirname \"$0\")/BARE\"\n";
        let bare = bare.file_name().unwrap().to_str().unwrap();
        std::fs::write(&script, text.replace("BARE", bare)).unwrap();
        let address = format!("git@ssh.dev.azure.com:v3/{org}/shop/{name}");
        git_in(root, &["config", "core.sshCommand", &format!("sh '{}'", script.display())]);
        git_in(root, &["config", "ssh.variant", "simple"]);
        git_in(root, &["remote", "set-url", "origin", &address]);
    }

    /// Both repositories are on Azure DevOps, each with a finished pull request, so that a step that
    /// takes home for the other one finds something there.
    #[cfg(all(unix, debug_assertions))]
    async fn azure(org: &str) -> (Shop, Project, String, super::super::review::stand_in::StandIn) {
        use super::super::review::stand_in::{Pr, StandIn};
        let shop = Shop::new().await;
        let (there, _, tip) = shop.elsewhere().await;
        let own = shop.p.dir.path().join("orders.git");
        git_in(&shop.p.root, &["init", "-q", "--bare", own.to_str().unwrap()]);
        git_in(&shop.p.root, &["remote", "add", "origin", own.to_str().unwrap()]);
        git_in(&shop.p.root, &["push", "-q", "origin", "main"]);
        on_azure(&shop.p.root, org, "orders", &own);
        on_azure(&there.root, org, "payments", &there.dir.path().join("payments.git"));
        let azure = StandIn::start(org);
        for name in ["orders", "payments"] {
            let mut old = Pr::new(3, "feature/old", "c0");
            old.status = "completed".into();
            azure.add(name, old);
        }
        (shop, there, tip, azure)
    }

    /// A pull request of somebody else, which only the remote of `payments` has.
    #[cfg(all(unix, debug_assertions))]
    fn asked_for(there: &Project, azure: &super::super::review::stand_in::StandIn) -> String {
        let root = &there.root;
        git_in(root, &["checkout", "-q", "-b", "feature/refund"]);
        std::fs::write(root.join("refund.txt"), "twice\n").unwrap();
        let commit = commit(root, "Refund twice");
        git_in(root, &["push", "-q", "origin", "feature/refund"]);
        git_in(root, &["checkout", "-q", "main"]);
        git_in(root, &["branch", "-q", "-D", "feature/refund"]);
        git_in(root, &["update-ref", "-d", "refs/remotes/origin/feature/refund"]);
        // Home has one with the same number.
        for name in ["orders", "payments"] {
            azure.add(name, super::super::review::stand_in::Pr::new(7, "feature/refund", &commit));
        }
        commit
    }

    #[cfg(all(unix, debug_assertions))]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_pull_request_elsewhere_is_opened_there() {
        let (shop, there, tip, azure) = azure("runner-open").await;
        let before = whole(&shop.p);
        let own = git_in(&shop.p.dir.path().join("orders.git"), &["for-each-ref"]);
        azure.pushed("factory/shop-1", &tip);
        let opened = shop.perform(EffectKind::OpenPullRequest { candidate: "A".into() }).await;
        let EffectOutcome::PullRequestOpened { pull_request, .. } = opened else { panic!("{opened:?}") };
        assert_eq!((pull_request.id, pull_request.repository.as_deref()), (4, Some("payments")));
        assert_eq!(azure.writes(), ["payments open 4 factory/shop-1"]);
        let remote = there.dir.path().join("payments.git");
        assert_eq!(git_in(&remote, &["rev-parse", "refs/heads/factory/shop-1"]), tip);
        assert_eq!(whole(&shop.p), before);
        assert_eq!(git_in(&shop.p.dir.path().join("orders.git"), &["for-each-ref"]), own);
    }

    #[cfg(all(unix, debug_assertions))]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn azure_devops_is_asked_nothing_while_it_is_left_out() {
        let (shop, _there, _, azure) = azure("runner-left-out").await;
        let asked = || azure.asked().iter().filter(|path| path.contains("/pullrequests")).count();
        let leave_out = async |out: bool| {
            let change = move |c: &mut Change<'_>| engine::sources::set_left_out(c, source::AZURE, out);
            shop.running.factory.record(change).await.unwrap();
        };
        leave_out(true).await;
        erase(shop.running.mirror_jira()).await.unwrap();
        erase(shop.running.watch_requests()).await.unwrap();
        assert_eq!(asked(), 0, "{:?}", azure.asked());

        leave_out(false).await;
        erase(shop.running.mirror_jira()).await.unwrap();
        assert!(asked() > 0);
    }

    #[cfg(all(unix, debug_assertions))]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn another_open_pull_request_of_the_branch_is_final_also_after_a_cut_off() {
        let (shop, _there, _, azure) = azure("runner-exists").await;
        azure.add("payments", super::super::review::stand_in::Pr::new(123, "factory/shop-1", "theirs"));
        let before = whole(&shop.p);
        let why = "Another pull request is open from `factory/shop-1`: !123. Close it, or take its branch.";
        let open = || EffectKind::OpenPullRequest { candidate: "A".into() };
        // After a cut-off any other error leaves it unclear whether one was opened.
        let refused = erase(shop.running.perform(&Shop::effect(open(), 1, true))).await;
        assert_eq!(refused.unwrap_err(), Stopped::because(why));

        // One try, and the person is told.
        shop.order(open(), 1).await;
        let task = shop.running.factory.read(|s| s.tasks[&1].clone()).await.unwrap();
        assert_eq!(task.card.state, TaskState::NeedsYou);
        assert!(task.card.hold.as_ref().unwrap().text.contains(why), "{:?}", task.card.hold);
        assert!(task.card.pull_request.is_none() && azure.writes().is_empty());
        assert_eq!(whole(&shop.p), before);
    }

    #[cfg(all(unix, debug_assertions))]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_review_elsewhere_is_checked_out_and_dropped_there() {
        let (shop, there, _, azure) = azure("runner-review").await;
        let commit = asked_for(&there, &azure);
        let task = review_of_7(&shop, &commit).await;
        let before = whole(&shop.p);
        let step = async |kind| erase(shop.running.perform(&Shop::effect(kind, task, false))).await.unwrap();

        let prepared = step(EffectKind::PrepareReview { ask: false }).await;
        let EffectOutcome::ReviewPrepared { reading, checkout } = prepared else { panic!("{prepared:?}") };
        assert_eq!((reading.commit.as_deref(), checkout.files), (Some(commit.as_str()), 1));
        let workspace = checkout.workspace;
        let at = workspace.path.clone().unwrap().0;
        assert_eq!(at, there.worktrees.join("pr-shop-7"));
        assert_eq!(std::fs::read_to_string(at.join("refund.txt")).unwrap(), "twice\n");
        let noted = made::read(&shop.running.places.data).unwrap().copies;
        let of = noted.iter().find(|c| c.path == at).expect("it is noted").repository.as_deref();
        assert_eq!(of, Some("payments"));
        assert_eq!(whole(&shop.p), before, "preparing it");

        let known = shop.running.factory.record(move |c| {
            c.state.tasks.get_mut(&task).unwrap().workspace = workspace;
            Ok(())
        });
        known.await.unwrap();
        // The folder home would have for it.
        let homes = shop.p.worktrees.join("pr-7");
        std::fs::create_dir_all(&homes).unwrap();
        // What the person tried stays.
        std::fs::write(at.join("notes.txt"), "ask Noor\n").unwrap();
        let kept = step(EffectKind::DropReview).await;
        assert!(matches!(&kept, EffectOutcome::Workspace { workspace } if workspace.note.is_some()), "{kept:?}");
        assert!(at.join("notes.txt").exists());
        std::fs::remove_file(at.join("notes.txt")).unwrap();
        let gone = step(EffectKind::DropReview).await;
        let EffectOutcome::Workspace { workspace } = gone else { panic!("{gone:?}") };
        assert_eq!(workspace.state, WorkspaceState::Reclaimed);
        assert!(!at.exists() && !git_in(&there.root, &["worktree", "list"]).contains("pr-shop-7"));
        assert!(homes.is_dir());
        std::fs::remove_dir(&homes).unwrap();
        assert_eq!(whole(&shop.p), before, "dropping it");
        assert!(azure.writes().is_empty(), "reading writes nothing");
    }

    #[cfg(all(unix, debug_assertions))]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_review_elsewhere_is_sent_there_and_one_that_is_out_of_date_only_once() {
        let (shop, there, _, azure) = azure("runner-send").await;
        let commit = asked_for(&there, &azure);
        let task = review_of_7(&shop, &commit).await;
        let before = whole(&shop.p);

        // Somebody pushed since it was read.
        azure.change("payments", 7, |pr| pr.commit = "c2".into());
        let send = Shop::effect(EffectKind::SendReview, task, false);
        let refused = erase(shop.running.perform(&send)).await.unwrap_err();
        assert!(refused.for_good && refused.message.contains("has new commits since it was read"), "{refused:?}");
        shop.order(EffectKind::SendReview, task).await;
        let review = shop.running.factory.read(move |s| s.tasks[&task].review.clone().unwrap()).await.unwrap();
        assert_eq!(review.problem.as_deref(), Some(refused.message.as_str()), "the person is told");
        assert_eq!(review.stage, ide_factory::ReviewStage::Drafted);
        assert!(azure.writes().is_empty(), "{:?}", azure.writes());

        azure.change("payments", 7, |pr| pr.commit = commit.clone());
        let sent = erase(shop.running.perform(&send)).await.unwrap();
        assert!(matches!(sent, EffectOutcome::ReviewSent { .. }), "{sent:?}");
        assert_eq!(azure.writes(), ["payments comment 7 Refund once.", "payments vote 7 10"]);
        assert_eq!(whole(&shop.p), before);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn commits_of_a_task_elsewhere_are_changed_there() {
        let shop = Shop::new().await;
        let (there, at, tip) = shop.elsewhere().await;
        // Moving a file to another task asks no agent for a message.
        std::fs::write(at.join("a.txt"), "one\nsalad\n").unwrap();
        let left = shop.running.factory.record(|c| {
            let mut left = sheet();
            left.left[0].file.path = "a.txt".into();
            c.state.tasks.get_mut(&1).unwrap().sheet = Some(left);
            Ok(())
        });
        left.await.unwrap();
        let before = whole(&shop.p);
        let action = FactoryAction::CommitMoveToTask { task: 1, paths: vec!["a.txt".into()] };
        shop.running.act(Actor::Person, action).await.unwrap();
        let read = |s: &State| {
            let id = s.tasks[&1].moves_wanted.last().unwrap().id.clone();
            (id, s.tasks.values().last().unwrap().card.repository.clone())
        };
        let (id, repository) = shop.running.factory.read(read).await.unwrap();
        assert_eq!(repository.as_deref(), Some("payments"));

        assert_eq!(shop.perform(recommit(&id)).await, EffectOutcome::Done);
        assert_eq!(std::fs::read_to_string(at.join("a.txt")).unwrap(), "one\n");
        let patch = shop.running.places.data.join(engine::commits::patch_file(&id));
        assert!(std::fs::read_to_string(patch).unwrap().contains("+salad"));
        assert_eq!(git_in(&at, &["rev-parse", "HEAD"]), tip);
        let kept = git_in(&there.root, &["for-each-ref", "--format=%(refname)", "refs/openidea/"]);
        assert!(!kept.is_empty() && kept.lines().all(|r| r.starts_with("refs/openidea/factory-shop/")), "{kept}");
        assert_eq!(whole(&shop.p), before);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_included_file_of_a_task_elsewhere_is_a_new_commit_there() {
        let shop = Shop::new().await;
        let (there, at, tip) = shop.elsewhere().await;
        std::fs::write(at.join("a.txt"), "one\nsalad\n").unwrap();
        let handed_over = shop.running.factory.record(|c| {
            let mut left = sheet();
            left.left[0].file.path = "a.txt".into();
            let task = c.state.tasks.get_mut(&1).unwrap();
            (task.sheet, task.card.state, task.lease) = (Some(left), TaskState::Testing, None);
            Ok(())
        });
        handed_over.await.unwrap();
        let (home, main) = (whole(&shop.p), git_in(&there.root, &["rev-parse", "main"]));
        let include = FactoryAction::CommitInclude { task: 1, paths: vec!["a.txt".into()] };
        shop.running.act(Actor::Person, include).await.unwrap();
        let id = shop.running.factory.read(|s| s.tasks[&1].moves_wanted.last().unwrap().id.clone()).await.unwrap();
        assert_eq!(shop.perform(recommit(&id)).await, EffectOutcome::Done);

        assert_eq!(git_in(&at, &["rev-parse", "HEAD^"]), tip, "the commit that was handed over stays");
        assert_eq!(git_in(&at, &["show", "HEAD:a.txt"]), "one\nsalad");
        let head = git_in(&at, &["rev-parse", "HEAD"]);
        assert_eq!(git_in(&there.root, &["rev-parse", "factory/shop-1"]), head);
        assert_eq!(git_in(&there.root, &["rev-parse", "main"]), main);
        assert_eq!(whole(&shop.p), home);
    }

    #[cfg(all(unix, debug_assertions))]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn nothing_is_pushed_from_a_repository_nobody_trusts() {
        let (shop, there, _, azure) = azure("runner-untrusted").await;
        shop._host.trust.decide(&there.root, false, false).unwrap();
        let remote = there.dir.path().join("payments.git");
        let before = git_in(&remote, &["for-each-ref"]);
        let candidate = || "A".to_owned();
        for kind in
            [EffectKind::OpenPullRequest { candidate: candidate() }, EffectKind::PushUpdate { candidate: candidate() }]
        {
            let refused = erase(shop.running.perform(&Shop::effect(kind, 1, false))).await.unwrap_err();
            assert!(refused.for_good && refused.message.contains("not trusted"), "{refused:?}");
        }
        assert!(azure.writes().is_empty());
        assert_eq!(git_in(&remote, &["for-each-ref"]), before);
    }

    #[cfg(all(unix, debug_assertions))]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_repository_is_made_ready_once_the_person_agreed() {
        use ide_factory::TryState;
        let (shop, there, ..) = azure("runner-prepare").await;
        let host = &shop._host;
        host.trust.decide(&there.root, false, false).unwrap();
        git_in(&there.root, &["checkout", "-q", "-b", "mine"]);
        let ran = there.dir.path().join("ran");
        let agree = async |build: String| {
            let agreed = shop.running.factory.record(move |c| {
                let r = &mut c.state.repositories[0];
                r.work = ide_factory::RepositoryWork::Preparing;
                (r.terms.build, r.terms.tests) = (Some(build), Some("exit 3".into()));
                Ok(())
            });
            agreed.await.unwrap();
        };
        let prepare = || Shop::effect(EffectKind::PrepareRepository { repository: "payments".into() }, 1, false);
        let build = "true".to_owned();
        agree(build.clone()).await;
        let home = whole(&shop.p);

        // Before the agreement is carried out nobody runs anything there.
        let (places, factory) = (&shop.running.places, &shop.running.factory);
        let touch = format!("touch '{}'", ran.display());
        let stop = CancellationToken::new();
        let early = super::super::repositories::try_known(host, places, factory, "payments", Some(&touch), None, &stop);
        assert!(early.await.unwrap_err().message.contains("not trusted"));
        assert!(!ran.exists());

        let ready = erase(shop.running.perform(&prepare())).await.unwrap();
        let EffectOutcome::RepositoryReady { repository, root, cloned, tried } = ready else { panic!("{ready:?}") };
        assert_eq!((repository.as_str(), &root.0, cloned), ("payments", &there.root, false));
        let states: Vec<_> = tried.iter().map(|t| t.state).collect();
        assert_eq!(states, [TryState::Passed, TryState::Failed], "failing tests don't stop it");
        assert!(host.trust.trusted(&there.root).unwrap());
        assert_eq!(git_in(&there.root, &["rev-parse", "--abbrev-ref", "HEAD"]), "mine");
        assert_eq!(whole(&shop.p), home);

        agree("exit 4".into()).await;
        let failed = erase(shop.running.perform(&prepare())).await.unwrap_err();
        assert!(failed.for_good && failed.message.contains("payments does not build with `exit 4`"), "{failed:?}");
        let known = factory.read(|s| s.repositories[0].tried.clone()).await.unwrap();
        assert!(known.iter().any(|t| t.command.as_deref() == Some("exit 4") && t.state == TryState::Failed));
    }

    /// Writes down what it hears and passes it on; the person stops the work after the result of `stop_after`.
    #[cfg(all(unix, debug_assertions))]
    struct Heard {
        to: super::super::repositories::OfFactory,
        all: Mutex<Vec<String>>,
        stop_after: Option<&'static str>,
    }

    #[cfg(all(unix, debug_assertions))]
    impl super::super::discovery::trying::Report for Heard {
        fn began(&self, step: ide_factory::PrepareStep) -> futures::future::BoxFuture<'_, IdeResult<bool>> {
            use ide_factory::PrepareStep;
            async move {
                self.all.lock().push(match &step {
                    PrepareStep::Cloning => "cloning".into(),
                    PrepareStep::Fetching => "fetching".into(),
                    PrepareStep::Trying { command } => format!("trying {command}"),
                });
                let goes_on = self.to.began(step.clone()).await?;
                let shown = self.to.factory.read(|s| s.book.preparing.get("payments").cloned()).await?;
                assert_eq!(shown, goes_on.then_some(step), "the window sees it while it goes on");
                Ok(goes_on)
            }
            .boxed()
        }

        fn tried(&self, result: ide_factory::TriedCommand) -> futures::future::BoxFuture<'_, IdeResult<()>> {
            async move {
                let command = result.command.clone().unwrap();
                self.all.lock().push(format!("{command}: {:?}", result.state));
                self.to.tried(result).await?;
                if self.stop_after == Some(command.as_str()) {
                    let stop = FactoryAction::StopWork { repository: "payments".into() };
                    let request = FactoryRequest { id: uuid::Uuid::new_v4().simple().to_string(), action: stop };
                    self.to.factory.act(Actor::Person, request).await?;
                }
                Ok(())
            }
            .boxed()
        }
    }

    #[cfg(all(unix, debug_assertions))]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn each_step_of_a_preparation_is_told_as_it_begins() {
        let (shop, there, ..) = azure("runner-steps").await;
        let factory = &shop.running.factory;
        let go = async |build: &'static str, stop_after| {
            let agreed = factory.record(move |c| {
                let r = &mut c.state.repositories[0];
                r.work = ide_factory::RepositoryWork::Preparing;
                (r.terms.build, r.terms.tests) = (Some(build.into()), Some("exit 3".into()));
                Ok(())
            });
            agreed.await.unwrap();
            let to = super::super::repositories::OfFactory { factory: factory.clone(), id: "payments".into() };
            let heard = Arc::new(Heard { to, all: Mutex::default(), stop_after });
            let made = super::super::repositories::prepare_with(&shop.running, "payments", heard.clone());
            let made = erase(made).await;
            let all = heard.all.lock().clone();
            (made, all)
        };

        let (made, all) = go("true", None).await;
        assert!(matches!(made, Ok(EffectOutcome::RepositoryReady { .. })), "{made:?}");
        assert_eq!(all, ["fetching", "trying true", "true: Passed", "trying exit 3", "exit 3: Failed"]);

        // Tests that are not run don't begin.
        let (made, all) = go("exit 4", None).await;
        assert!(made.unwrap_err().for_good);
        assert_eq!(all, ["fetching", "trying exit 4", "exit 4: Failed", "exit 3: CanNotRun"]);

        // The person stops it while the build runs: that one ends, and nothing else begins.
        let before = git_in(&there.root, &["worktree", "list", "--porcelain"]);
        let (made, all) = go("exit 0", Some("exit 0")).await;
        let stopped = made.unwrap_err();
        assert!(!stopped.for_good && stopped.message.contains("was stopped"), "{stopped:?}");
        assert_eq!(all, ["fetching", "trying exit 0", "exit 0: Passed", "trying exit 3"]);
        assert_eq!(git_in(&there.root, &["worktree", "list", "--porcelain"]), before, "the copy is gone");
        let root = factory.read(|s| s.repositories[0].root.clone()).await.unwrap();
        assert_eq!(root, Some(IpcPath(there.root.clone())), "its folder stays known");

        // Work can't land there any more: that is known before it is refused, and nothing begins.
        git_in(&there.root, &["remote", "set-url", "origin", "https://git.example.com/acme/payments.git"]);
        let (made, all) = go("exit 0", None).await;
        assert!(made.unwrap_err().for_good && all.is_empty(), "{all:?}");
        let landing = factory.read(|s| s.book.landing.get("payments").cloned()).await.unwrap();
        assert!(matches!(landing, Some(ide_factory::RepositoryLanding::Nowhere { .. })), "{landing:?}");
    }

    #[cfg(all(unix, debug_assertions))]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_folder_an_earlier_clone_left_is_named_once() {
        let (shop, ..) = azure("runner-left").await;
        let factory = &shop.running.factory;
        let remote = "https://dev.azure.com/runner-left/shop/_git/payments";
        let left = shop.p.root.with_file_name("payments.part");
        std::fs::create_dir_all(&left).unwrap();
        let marker = serde_json::json!({
            "factory": shop.running.places.data,
            "remote": ide_factory::repositories::remote_key(remote).unwrap(),
            "process": u32::MAX - 1,
        });
        std::fs::write(left.join("openidea-factory-clone.json"), marker.to_string()).unwrap();
        std::fs::write(left.join("notes.txt"), "mine\n").unwrap();
        // The person stopped it after the clone was cut off.
        let stopped = factory.record(|c| {
            let r = &mut c.state.repositories[0];
            (r.work, r.remote) = (ide_factory::RepositoryWork::Stopped, Some(remote.into()));
            Ok(())
        });
        stopped.await.unwrap();
        for _ in 0..2 {
            let kind = EffectKind::PrepareRepository { repository: "payments".into() };
            let refused = erase(shop.running.perform(&Shop::effect(kind, 1, false))).await.unwrap_err();
            assert!(refused.for_good && refused.message.contains("was stopped"), "{refused:?}");
        }
        let at = left.display().to_string();
        let said =
            factory.read(move |s| s.messages.iter().filter(|m| m.text.contains(&at)).cloned().collect::<Vec<_>>());
        let said = said.await.unwrap();
        assert_eq!(said.len(), 1);
        assert_eq!((said[0].task, said[0].author.as_str()), (None, "Factory"));
        assert!(left.join("notes.txt").exists());
    }

    /// What a member prints is shown without the values of its secret files, also without their name.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_value_of_a_secret_file_is_in_no_event_of_a_conversation() {
        const VALUE: &str = "blue-kettle-song";
        let shop = Shop::new().await;
        let (_there, at, _) = shop.elsewhere().await;
        std::fs::write(at.join(".env.test"), format!("SHOP_PHRASE={VALUE}\n")).unwrap();
        std::fs::write(at.join("notes.txt"), format!("we say {VALUE} at the door\nand then we go in\n")).unwrap();
        let (running, host) = (&shop.running, &shop._host);
        let agents = host.automations.factory_agents(host, &shop.p.root).unwrap();
        running.attach(&agents);
        let seen: Arc<Mutex<Vec<String>>> = Arc::default();
        let sink = seen.clone();
        agents.subscribe_as(
            "a window",
            Arc::new(move |event| match event {
                AgentEvent::Entry { entry, .. } => sink.lock().push(serde_json::to_string(&entry).unwrap()),
                AgentEvent::Append { text, .. } | AgentEvent::ToolOutput { text, .. } => sink.lock().push(text),
                _ => {}
            }),
        );
        let mut state = running.factory.read(State::clone).await.unwrap();
        state.team.iter_mut().for_each(|r| r.provider = "claude".into());
        let builder = state.member(&shop.builder).unwrap().clone();
        let seat = AgentTaskFactory {
            project: "orders".into(),
            member: builder.name.clone(),
            role: role_id(builder.role).into(),
            task: Some(1),
            candidate: None,
            rules: None,
        };
        // It is idle: no agent starts.
        let opened = running.open_session(&agents, &state, &builder, seat.clone(), Some(&at), builder.label.clone());
        let made = erase(opened).await.unwrap();
        // The files are read beside the session, long before an agent has started.
        for _ in 0..500 {
            if running.steps.hide(&seat, VALUE).is_some() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        agents.run_shell(&made.id, "cat notes.txt", CancellationToken::new()).await.unwrap();
        for _ in 0..500 {
            if seen.lock().concat().contains("and then we go in") {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let shown = seen.lock().concat();
        assert!(shown.contains("and then we go in"), "{shown}");
        assert!(!shown.contains(VALUE), "{shown}");
        let read = serde_json::to_string(&agents.entries(&made.id, None).unwrap()).unwrap();
        assert!(read.contains("and then we go in") && !read.contains(VALUE), "{read}");

        // What the agent fails with goes on the board.
        let token = ["gh", "p_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].concat();
        let failed = AgentTask { error: Some(format!("no access with {token} and {VALUE}")), ..made.clone() };
        running.seats.lock().insert(builder.name.clone(), Seated::new(made.id.clone()));
        erase(running.session_failed(&builder.name, &failed)).await.unwrap();
        let board = running.factory.read(|s| format!("{s:?}")).await.unwrap();
        assert!(board.contains("no access with"), "it says why");
        assert!(!board.contains(&token) && !board.contains(VALUE));

        // Once the factory is gone, what looks like a secret stays hidden.
        use ide_agent::FactorySeats as _;
        let hidden = tools::Seats(std::sync::Weak::new()).hide(&seat, &format!("it is {token}")).unwrap();
        assert!(!hidden.contains(&token), "{hidden}");
    }

    /// The first call comes without its texts, because the secret files are still being read.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_card_says_nothing_of_a_call_until_its_texts_can_be_shown() {
        let shop = Shop::new().await;
        let running = &shop.running;
        running.seats.lock().insert(shop.builder.clone(), Seated::new("s1".into()));
        let call = |command: &str| -> AgentEntry {
            serde_json::from_value(serde_json::json!({
                "type": "tool", "id": "t", "title": command, "kind": "execute", "status": "running",
                "locations": [], "output": null, "diffs": [], "command": command,
            }))
            .unwrap()
        };
        let board = async || running.factory.read(|s| format!("{s:?}")).await.unwrap();
        erase(running.session_did("s1", call(ide_agent::WITHHELD))).await.unwrap();
        assert!(!board().await.contains("Runs"), "nothing is said of it");
        // At once, although the card was renewed a moment ago.
        erase(running.session_did("s1", call("shop order"))).await.unwrap();
        assert!(board().await.contains("Runs shop order"));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_task_elsewhere_is_cleaned_up_there_and_only_when_that_is_known_to_be_safe() {
        let shop = Shop::new().await;
        let (there, at, tip) = shop.elsewhere().await;
        let places = shop.running.places_of(1).await.unwrap();
        git_in(&there.root, &["merge", "-q", "--no-ff", "-m", "Land", &tip]);
        let landed = git_in(&there.root, &["rev-parse", "HEAD"]);
        git_in(&there.root, &["update-ref", &names::version_ref(&places, 1), &landed]);
        let done = shop.running.factory.record(move |c| {
            for m in c.state.members.iter_mut().filter(|m| m.task == Some(1)) {
                (m.task, m.worktree) = (None, None);
            }
            let task = c.state.tasks.get_mut(&1).unwrap();
            (task.lease, task.card.state) = (None, TaskState::Done);
            let merged = super::super::review::tests::opened(12, Some("payments"));
            task.card.pull_request = Some(PullRequest { state: PullRequestState::Merged, ..merged });
            task.landing = Some(ide_factory::Landing {
                version: 1,
                commit: landed,
                branch: "main".into(),
                at_ms: 1.0,
                candidate: "A".into(),
                rechecked: 1,
                suite_passed: None,
                suite_total: None,
                unsteady: vec![],
                unchecked: vec![],
                recovery_kept: true,
                built: false,
            });
            Ok(())
        });
        done.await.unwrap();
        // Home has a branch and a folder of the same names.
        git_in(&shop.p.root, &["branch", "factory/shop-1"]);
        std::fs::create_dir_all(shop.p.worktrees.join("factory-shop-1")).unwrap();
        let (home, before) = (whole(&shop.p), whole(&there));
        let clean = async || {
            let done = shop.perform(EffectKind::CleanUp { task: Some(1), old_saved: false, by_person: false }).await;
            let EffectOutcome::Cleaned { receipt } = done else { panic!("{done:?}") };
            receipt
        };
        let state = async || shop.running.factory.read(|s| s.tasks[&1].workspace.state).await.unwrap();

        // The check finds something that is nowhere else.
        std::fs::write(at.join("notes.txt"), "mine\n").unwrap();
        let receipt = clean().await;
        assert!(receipt.reclaimed.is_empty() && !receipt.left_alone.is_empty(), "{receipt:?}");
        assert_eq!((whole(&shop.p), whole(&there)), (home.clone(), before.clone()));
        assert_eq!(std::fs::read_to_string(at.join("notes.txt")).unwrap(), "mine\n");
        assert_eq!(state().await, WorkspaceState::Ready);
        std::fs::remove_file(at.join("notes.txt")).unwrap();

        // The check can't be made: the repository is not there now.
        let away = there.root.with_file_name("away");
        std::fs::rename(&there.root, &away).unwrap();
        let receipt = clean().await;
        std::fs::rename(&away, &there.root).unwrap();
        assert!(receipt.reclaimed.is_empty() && !receipt.left_alone.is_empty(), "{receipt:?}");
        assert_eq!((whole(&shop.p), whole(&there)), (home.clone(), before));
        assert!(at.join("late.txt").exists());
        assert_eq!(state().await, WorkspaceState::Ready);

        let receipt = clean().await;
        assert_eq!(receipt.reclaimed.len(), 1, "{receipt:?}");
        assert!(!at.exists() && there.root.join("a.txt").exists());
        assert_eq!(state().await, WorkspaceState::Reclaimed);
        assert_eq!(git_in(&there.root, &["branch", "--list", "factory/shop-1"]), "", "it was merged");
        git_in(&there.root, &["rev-parse", "--verify", &names::version_ref(&places, 1)]);
        assert_eq!(whole(&shop.p), home);
    }

    /// The one step that is the project's wherever the task is: there is one Jira.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_ticket_of_a_task_elsewhere_is_looked_up_as_the_project_says() {
        let shop = Shop::new().await;
        let (there, ..) = shop.elsewhere().await;
        for (root, project) in [(&shop.p.root, "ORD"), (&there.root, "PAY")] {
            let jira = "version = 1\n[jira]\nbase_url = \"https://jira.example.invalid\"";
            let text = format!("{jira}\nproject = \"{project}\"\n");
            std::fs::create_dir_all(root.join(".openidea")).unwrap();
            std::fs::write(root.join(ide_workspace::workflow::FILE), text).unwrap();
        }
        let before = (whole(&shop.p), whole(&there));
        // It names no ticket of the project, so nobody is asked.
        let found = shop.perform(EffectKind::FindTicket { keys: vec!["PAY-9".into()] }).await;
        assert_eq!(found, EffectOutcome::NoTicket { reason: "It names no ORD ticket.".into(), unreachable: false });
        assert_eq!((whole(&shop.p), whole(&there)), before);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_session_and_its_ground_are_in_the_repository_of_the_task() {
        let shop = Shop::new().await;
        let (there, at, _) = shop.elsewhere().await;
        let (running, host) = (&shop.running, &shop._host);
        let before = whole(&shop.p);
        let agents = host.automations.factory_agents(host, &shop.p.root).unwrap();
        agents.attach_factory(Arc::new(tools::Seats(Arc::downgrade(running))));
        let mut state = running.factory.read(State::clone).await.unwrap();
        state.team.iter_mut().for_each(|r| r.provider = "claude".into());
        let builder = state.member(&shop.builder).unwrap().clone();
        let lead = state.members.iter().find(|m| m.role == Role::Lead).unwrap().clone();
        // They are idle: no agent starts.
        let open = async |member: &Member, task: Option<u32>, workspace: Option<&Path>| {
            let seat = AgentTaskFactory {
                project: "orders".into(),
                member: member.name.clone(),
                role: role_id(member.role).into(),
                task,
                candidate: None,
                rules: None,
            };
            erase(running.open_session(&agents, &state, member, seat, workspace, member.label.clone())).await.unwrap()
        };

        let made = open(&builder, Some(1), Some(&at)).await;
        assert_eq!(made.cwd.0, at);
        assert_eq!(made.project_root, Some(IpcPath(there.root.clone())));
        assert_eq!(made.worktrees_dir, Some(IpcPath(there.worktrees.clone())));
        assert_eq!(made.mcp_overrides.get(ide_agent::mcp::BUILTIN_MCP_NAME), Some(&false), "it answers about home");
        let ground = running.ground(&made.id).unwrap();
        assert_eq!((&ground.worktree, &ground.root, &ground.worktrees), (&at, &there.root, &there.worktrees));
        assert_eq!(ground.others, [shop.p.root.clone(), shop.p.worktrees.clone()]);
        assert_eq!(ground.data, running.places.data);

        // Who is on no task works at home.
        let homes = open(&lead, None, None).await;
        assert_eq!((&homes.cwd.0, &homes.worktrees_dir), (&shop.p.root, &None));
        assert!(!homes.mcp_overrides.contains_key(ide_agent::mcp::BUILTIN_MCP_NAME));
        let ground = running.ground(&homes.id).unwrap();
        assert_eq!((&ground.root, &ground.worktrees), (&shop.p.root, &shop.p.worktrees));
        assert_eq!(ground.others, [there.root.clone(), there.worktrees.clone()]);
        assert_eq!(whole(&shop.p), before);

        // Without its repository a session has no ground, and never home's.
        std::fs::rename(&there.root, there.root.with_file_name("away")).unwrap();
        running.all_places().await;
        assert_eq!(running.ground(&made.id).unwrap_err().kind, ErrorKind::Unavailable);
        assert!(running.ground(&homes.id).is_ok());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_folder_of_a_task_goes_back_to_its_branch_only_when_nothing_is_lost() {
        let shop = Shop::new().await;
        let (there, at, _) = shop.elsewhere().await;
        let before = whole(&shop.p);
        let on = || git_in(&at, &["rev-parse", "--abbrev-ref", "HEAD"]);
        let back = || Shop::effect(EffectKind::SwitchBranch { branch: "factory/shop-1".into() }, 1, false);
        git_in(&at, &["checkout", "-q", "-b", "try-something"]);
        std::fs::write(at.join("a.txt"), "mine\n").unwrap();
        let why = erase(shop.running.perform(&back())).await.unwrap_err();
        assert!(why.for_good && why.message.contains("in no commit: a.txt"), "{why:?}");
        assert_eq!(on(), "try-something");
        assert_eq!(std::fs::read_to_string(at.join("a.txt")).unwrap(), "mine\n");

        // A commit that only this folder leads to.
        git_in(&at, &["checkout", "-q", "--detach"]);
        commit(&at, "A try");
        let why = erase(shop.running.perform(&back())).await.unwrap_err();
        assert!(why.for_good && why.message.contains("on no branch"), "{why:?}");
        git_in(&at, &["checkout", "-q", "-B", "try-something"]);
        assert_eq!(erase(shop.running.perform(&back())).await.unwrap(), EffectOutcome::Done);
        assert_eq!(on(), "factory/shop-1");
        assert_eq!(whole(&shop.p), before);

        // Never in the person's own checkout, also when the record names it.
        git_in(&there.root, &["checkout", "-q", "-b", "mine"]);
        let root = there.root.clone();
        let wrong = shop.running.factory.record(move |c| {
            c.state.tasks.get_mut(&1).unwrap().workspace.path = Some(IpcPath(root));
            Ok(())
        });
        wrong.await.unwrap();
        let why = erase(shop.running.perform(&back())).await.unwrap_err();
        assert_eq!(why, Stopped::because("The task has no folder of its own"));
        assert_eq!(git_in(&there.root, &["rev-parse", "--abbrev-ref", "HEAD"]), "mine");
    }
}
