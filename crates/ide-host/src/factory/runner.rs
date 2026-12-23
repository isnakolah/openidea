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
use super::{
    FactoryService, Listed, comments, design, erase, git, landing, mirror, now_ms, prompts, review, reviewing, serving,
    skills, tools, usage, versions, worked,
};
use crate::Host;
use futures::FutureExt as _;
use ide_agent::{
    AgentEntry, AgentEvent, AgentManager, AgentPrompt, AgentStatus, AgentTask, AgentTaskFactory, FactoryCall,
    Isolation, NewAgentTask,
};
use ide_core::event::{IdeEvent, NotifyLevel};
use ide_core::{CancellationToken, IdeError, IdeResult, IpcPath};
use ide_factory::limits::{self, SpendReport};
use ide_factory::line::Start;
use ide_factory::state::{Effect, EffectKind, EffectOutcome, TaskRecord};
use ide_factory::{
    Actor, DeliveryState, Factory, FactoryAction, FactoryPaths, FactoryRequest, LandingMode, Member, MemberState,
    Message, OutsideReading, PlanWindow, PullRequest, PullRequestState, Role, StartKind, State, TaskState,
    WorkspaceState, engine,
};
use parking_lot::Mutex;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};
use tokio::sync::mpsc;

const SUBSCRIBER: &str = "__factory__";
/// The folder of the version the person is asked to try.
const TRY: &str = "try";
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
const TO_END: Duration = Duration::from_secs(20);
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
            limited_until: None,
            stopping: false,
            again: None,
            failing: None,
            began: Instant::now(),
            heard: Instant::now(),
            in_tool: false,
            stopped_at: None,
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
    pub places: Places,
    /// Names the project in the seats of its sessions.
    pub key: String,
    /// What the factory starts waits here for room.
    pub gate: Arc<Gate>,
    host: Weak<Host>,
    runtime: tokio::runtime::Handle,
    stop: CancellationToken,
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
    /// When the leases of those in line were last renewed.
    line_renewed: Mutex<BTreeMap<String, Instant>>,
}

impl Running {
    /// Begins the work of an open factory. It goes on until [`Self::shut`]. Without `works` it only
    /// answers and records.
    pub fn start(host: &Arc<Host>, factory: Factory, places: Places, key: String, works: bool) -> Arc<Self> {
        let (events, incoming) = mpsc::unbounded_channel();
        let running = Arc::new(Self {
            factory,
            places,
            key,
            gate: Arc::default(),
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
            read_at: Mutex::new(Instant::now() + READ_AGAIN),
            reviewed_at: Mutex::new(Instant::now()),
            jira_at: Mutex::new(Instant::now()),
            outside: Mutex::default(),
            comments_at: Mutex::new(Instant::now() + READ_AGAIN),
            busy: AtomicBool::new(false),
            measuring: AtomicBool::new(false),
            line_renewed: Mutex::default(),
        });
        if works {
            running.measure();
        }
        super::spawn(&host.runtime, running.clone().work());
        super::spawn(&host.runtime, running.clone().listen(incoming));
        running
    }

    /// Ends the work at once; the agents end with the host.
    pub fn halt(&self) {
        self.stop.cancel();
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
        let sessions: Vec<String> = self.seats.lock().values().map(|s| s.session.clone()).collect();
        let agents = self.subscribed.lock().upgrade();
        if let Some(agents) = agents {
            agents.unsubscribe(&self.subscriber());
            self.end_turns(&agents, &sessions).await;
            agents.detach_factory();
        }
        if let Err(e) = self.factory.close().await {
            tracing::warn!("factory: closing: {}", e.message);
        }
    }

    pub fn build_env(&self) -> Vec<(String, String)> {
        let mut env = self.env.lock().clone();
        // Git's tidying after a commit is for the whole repository, which a member can't write.
        if std::env::var_os("GIT_CONFIG_COUNT").is_none() {
            let quiet = [("GIT_CONFIG_KEY_0", "maintenance.auto"), ("GIT_CONFIG_VALUE_0", "false")];
            env.extend([("GIT_CONFIG_COUNT", "1")].into_iter().chain(quiet).map(|(k, v)| (k.to_owned(), v.to_owned())));
        }
        env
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
            *subscribed = Arc::downgrade(agents);
        }
    }

    /// The session that is `member` now.
    pub fn holder(&self, member: &str) -> Option<String> {
        self.seats.lock().get(member).map(|s| s.session.clone())
    }

    fn sit(&self, member: &str, session: &str) {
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
        Ok(Ground {
            worktree: task.cwd.0,
            root: self.places.root.clone(),
            worktrees: self.places.worktrees.clone(),
            data: self.places.data.clone(),
            home: dirs::home_dir(),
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
            if !project.light && versions::same(&super::home(&project), &self.places.root) {
                project.sink.emit(event.clone());
                told = true;
            }
        }
        told && !host.automations.is_headless_worker()
    }

    /// News for the person: in a window of the project, else as a notification of the system.
    async fn announce(&self, title: &str, text: &str) {
        let event = IdeEvent::Notify {
            level: NotifyLevel::Info,
            title: title.to_owned(),
            body: (!text.is_empty()).then(|| text.to_owned()),
        };
        let here = self.host().is_ok_and(|h| h.local_desktop || h.automations.is_headless_worker());
        if self.tell(&event) || !here {
            return;
        }
        let project = self.factory.read(|s| s.title.clone()).await.unwrap_or_default();
        let (title, text) = (format!("{project}: {title}"), text.to_owned());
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
            if self.may_work() {
                match self.factory.take_effects().await {
                    Ok(effects) => effects.into_iter().for_each(|effect| self.queue(effect)),
                    Err(e) => tracing::warn!("factory: reading what to do: {}", e.message),
                }
            }
            erase(self.list()).await;
            tokio::select! {
                _ = self.stop.cancelled() => return,
                event = changed.recv() => {
                    use tokio::sync::broadcast::error::RecvError;
                    match event {
                        Ok((revision, tasks)) => {
                            self.tell(&IdeEvent::FactoryChanged { revision, tasks });
                        }
                        // The window reads everything again.
                        Err(RecvError::Lagged(_)) => {
                            let revision = self.factory.read(|s| s.revision).await.unwrap_or_default();
                            self.tell(&IdeEvent::FactoryChanged { revision, tasks: Vec::new() });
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
                        erase(self.note_addresses()).await;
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
                    if looked.elapsed() >= LOOK_FOR_EDITS {
                        looked = Instant::now();
                        if let Err(e) = erase(self.look_for_edits()).await {
                            tracing::warn!("factory: looking for edits: {}", e.message);
                        }
                    }
                }
            }
        }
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
        if !named {
            *self.outside.lock() = None;
            return Ok(());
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

    pub fn outside(&self) -> Option<OutsideReading> {
        self.outside.lock().clone()
    }

    pub fn read_outside_now(&self) {
        *self.jira_at.lock() = Instant::now();
        *self.reviewed_at.lock() = Instant::now();
    }

    /// The window reads the snapshot again. No task has the number 0: the open ones did not change.
    fn tell_outside(&self) {
        self.tell(&IdeEvent::FactoryChanged { revision: 0, tasks: vec![0] });
    }

    async fn mirror_tickets(&self, host: &Arc<Host>) -> IdeResult<()> {
        let root = &self.places.root;
        let prs = mirror::pull_requests(host, root, &self.stop).await;
        let mirrored = erase(self.mirror_with(host, prs.as_deref().unwrap_or_default())).await;
        // What was done on the tickets the board has is found without Jira, too.
        let seen = Arc::new(worked::read(root, self.agents_now(), prs).await?);
        let same = seen.clone();
        if self.factory.read(move |s| engine::worked::changes(s, &same)).await? {
            self.factory.record(move |c| engine::worked::found(c, &seen)).await?;
        }
        mirrored
    }

    async fn mirror_with(&self, host: &Arc<Host>, prs: &[ide_azure_devops::AdoPrSummary]) -> IdeResult<()> {
        let Some(tickets) = mirror::read(host, &self.places.root, prs, &self.stop).await? else { return Ok(()) };
        let same = {
            let tickets = tickets.clone();
            self.factory.read(move |s| engine::mirror::unchanged(s, &tickets)).await?
        };
        if !same {
            self.factory.record(move |c| engine::mirror::sync(c, tickets)).await?;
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
        let root = self.places.root.clone();
        let (client, repo) = {
            let (host, root) = (host.clone(), root.clone());
            super::blocking(move || review::ado(&host, &root)).await?
        };
        for (id, pr, record) in open {
            let (mut update, merge) = review::read(&client, &repo, pr.id, &self.stop).await?;
            if update.state == PullRequestState::Merged {
                let (at, target) = (root.clone(), pr.target.clone());
                let commit = super::blocking(move || review::merged_commit(&at, &target, merge.as_deref())).await?;
                erase(self.keep_version(Some(id), &commit, None)).await?;
                update.merge_commit = Some(commit);
                update.note = review::move_ticket(&host, &root, &record, "merged").await;
            }
            self.factory.record(move |c| engine::review_seen(c, id, update)).await?;
        }
        Ok(())
    }

    /// Puts the pull requests that ask for the person's review on the board, and follows the
    /// reviews that are there. Only where the team's own work goes out by pull request.
    async fn watch_requests(&self) -> IdeResult<()> {
        let host = self.host()?;
        let (looks, open) = self.factory.read(|s| (review::by_pull_request(s), engine::reviewing::followed(s))).await?;
        for id in open {
            reviewing::refresh(&host, &self.factory, &self.places.root, id).await;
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
        let copies = known.iter().map(|(id, ..)| (*id, self.places.worktrees.join(check_folder(*id))));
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
        let lane = match &effect.kind {
            EffectKind::StartWork { member }
            | EffectKind::Wake { member, .. }
            | EffectKind::EndTurn { member }
            | EffectKind::Release { member }
            | EffectKind::HoldMember { member }
            | EffectKind::FreeMember { member } => format!("member {member}"),
            // The branch moves for one at a time.
            EffectKind::Integrate { .. } | EffectKind::RestoreVersion { .. } => "branch".into(),
            EffectKind::OpenPullRequest { .. } | EffectKind::PushUpdate { .. } | EffectKind::SendReview => {
                "review".into()
            }
            EffectKind::DescribePullRequest { .. } => "describe".into(),
            EffectKind::FindTicket { .. } => "tickets".into(),
            EffectKind::RecreateWorkspace
            | EffectKind::CleanUp { .. }
            | EffectKind::PrepareTry { .. }
            | EffectKind::PrepareReview { .. }
            | EffectKind::DropReview => "folders".into(),
            EffectKind::PauseAll | EffectKind::ResumeAll => "pause".into(),
            EffectKind::Notify { .. } => "notify".into(),
            EffectKind::RefreshSources | EffectKind::ResolveSkills => "read".into(),
        };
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
                    let outcome =
                        outcome.unwrap_or_else(|_| Err(IdeError::internal("this step broke off inside OpenIDEA")));
                    let outcome = outcome.unwrap_or_else(|e| EffectOutcome::Failed { reason: e.message });
                    if let EffectOutcome::Failed { reason } = &outcome {
                        tracing::warn!("factory: {:?} failed: {reason}", effect.kind);
                    }
                    // What isn't recorded as ended is never handed out again while this host lives.
                    let mut wait = Duration::from_secs(1);
                    while let Err(e) = running.factory.finish_effect(&effect.id, outcome.clone()).await {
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

    async fn perform(self: &Arc<Self>, effect: &Effect) -> IdeResult<EffectOutcome> {
        match &effect.kind {
            EffectKind::StartWork { member } => erase(self.start_work(effect, member)).await,
            EffectKind::Wake { member, deliveries } => erase(self.wake(effect, member, deliveries)).await,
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
                let outcome = erase(landing::integrate(self, task, candidate, &self.stop)).await?;
                if let EffectOutcome::Integrated { landing } = &outcome {
                    erase(self.keep_version(Some(task), &landing.commit, None)).await?;
                    self.sampler.lock().disk_changed();
                } else if matches!(outcome, EffectOutcome::Rejected { .. }) {
                    landing::forget(self, task).await;
                }
                Ok(outcome)
            }
            EffectKind::RestoreVersion { version } => {
                let (root, state) = (self.places.root.clone(), self.factory.read(State::clone).await?);
                let (version, id) = (*version, effect.id.clone());
                let commit = super::blocking(move || versions::restore(&root, &state, version, &id)).await?;
                erase(self.keep_version(None, &commit, Some(version))).await?;
                Ok(EffectOutcome::Restored { commit })
            }
            EffectKind::DescribePullRequest { candidate } => {
                let record = self.record_of(effect.task).await?;
                let k = record
                    .candidates
                    .iter()
                    .find(|k| &k.letter == candidate)
                    .cloned()
                    .ok_or_else(|| IdeError::not_found(format!("There is no candidate {candidate}")))?;
                let root = self.places.root.clone();
                let diff = super::blocking(move || review::describe(&root, &k.base, &k.commit)).await?;
                Ok(EffectOutcome::Described { diff })
            }
            EffectKind::FindTicket { keys } => {
                let host = self.host()?;
                erase(review::look_up_ticket(&host, &self.places.root, keys)).await
            }
            EffectKind::OpenPullRequest { candidate } => erase(self.open_pull_request(effect, candidate)).await,
            EffectKind::PushUpdate { candidate } => {
                let (branch, commit) = self.branch_at(effect, candidate).await?;
                let (root, cancel, pushed) = (self.places.root.clone(), self.stop.clone(), commit.clone());
                super::blocking(move || review::push(&root, &branch, &pushed, &cancel)).await?;
                Ok(EffectOutcome::Pushed { commit })
            }
            EffectKind::PrepareReview { .. } => {
                let host = self.host()?;
                erase(reviewing::prepare(&host, &self.factory, &self.places, effect.task, &self.stop)).await
            }
            EffectKind::SendReview => {
                let host = self.host()?;
                erase(reviewing::send(&host, &self.factory, &self.places, effect.task, &self.stop)).await
            }
            EffectKind::DropReview => {
                let host = self.host()?;
                erase(reviewing::drop_checkout(&host, &self.factory, &self.places, effect.task)).await
            }
            EffectKind::RecreateWorkspace => {
                let record = self.record_of(effect.task).await?;
                let places = self.places.clone();
                let made = super::blocking(move || versions::recreate(&places.root, &places.worktrees, &record));
                Ok(EffectOutcome::Workspace { workspace: made.await? })
            }
            EffectKind::PrepareTry { version } => {
                let (root, at, version) = (self.places.root.clone(), self.places.worktrees.join(TRY), *version);
                let folder = super::blocking(move || {
                    let commit = versions::commit_of(&root, &versions::version_ref(version))
                        .ok_or_else(|| IdeError::not_found(format!("Version {version} is not kept here")))?;
                    // What the person made while trying the last one stays.
                    git::moved(&root, &at, &commit, false)?;
                    Ok(at.join(git::project_folder(&root)?))
                });
                Ok(EffectOutcome::Prepared { folder: IpcPath(folder.await?) })
            }
            EffectKind::CleanUp { task } => {
                let host = self.host()?;
                let receipt = erase(resources::clean_up(&host, &self.factory, &self.places, *task, &effect.id)).await?;
                self.sampler.lock().disk_changed();
                if let Some(id) = task {
                    erase(self.forget_branch(*id)).await;
                }
                Ok(EffectOutcome::Cleaned { receipt })
            }
            EffectKind::Notify { title, text, .. } => {
                self.announce(title, text).await;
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
        }
    }

    /// The task's branch and the commit of `candidate` on it.
    async fn branch_at(&self, effect: &Effect, candidate: &str) -> IdeResult<(String, String)> {
        let record = self.record_of(effect.task).await?;
        let k = record
            .candidates
            .iter()
            .find(|k| k.letter == candidate)
            .ok_or_else(|| IdeError::not_found(format!("There is no candidate {candidate}")))?;
        let branch = record.workspace.branch.clone().unwrap_or_else(|| k.branch.clone());
        Ok((branch, k.commit.clone()))
    }

    /// Pushes the task's branch and opens its pull request, or finds the one a cut-off attempt
    /// opened; then moves its ticket to review.
    async fn open_pull_request(&self, effect: &Effect, candidate: &str) -> IdeResult<EffectOutcome> {
        let task = effect.task.ok_or_else(|| IdeError::internal("a pull request without a task"))?;
        let (branch, commit) = self.branch_at(effect, candidate).await?;
        let (record, text, target) = self
            .factory
            .read(|s| {
                let record = s.tasks.get(&task).cloned();
                let text = record.as_ref().map(|r| engine::pull_request_text(s, r));
                let target = match &s.delegation.landing {
                    LandingMode::PullRequest { target } => target.clone().unwrap_or_default(),
                    LandingMode::Merge => String::new(),
                };
                (record, text, target)
            })
            .await?;
        let (Some(record), Some((title, description))) = (record, text) else {
            return Err(IdeError::not_found(format!("There is no task #{task}")));
        };
        let host = self.host()?;
        let root = self.places.root.clone();
        let (client, repo) = {
            let (host, root, branch, commit, cancel) =
                (host.clone(), root.clone(), branch.clone(), commit.clone(), self.stop.clone());
            super::blocking(move || {
                let found = review::ado(&host, &root)?;
                review::push(&root, &branch, &commit, &cancel)?;
                Ok(found)
            })
            .await?
        };
        let opened = review::open(&client, &repo, &branch, &target, (&title, &description), &self.stop).await;
        let pr = match opened {
            Ok(pr) => pr,
            // A cut-off attempt may have opened it, and it can't be looked up now.
            Err(e) if effect.interrupted => return Ok(EffectOutcome::Unclear { reason: e.message }),
            Err(e) => return Err(e),
        };
        let note = review::move_ticket(&host, &root, &record, "review").await;
        Ok(EffectOutcome::PullRequestOpened {
            pull_request: review::pull_request(&pr, candidate, &commit, now_ms()),
            note,
        })
    }

    /// The local branch of a task whose pull request was merged goes once its workspace has.
    async fn forget_branch(&self, task: u32) {
        let gone = self.factory.read(|s| {
            let t = s.tasks.get(&task)?;
            let merged = t.card.pull_request.as_ref().is_some_and(|p| p.state == PullRequestState::Merged);
            let reclaimed = t.workspace.state == WorkspaceState::Reclaimed;
            if merged && reclaimed { t.workspace.branch.clone() } else { None }
        });
        let Ok(Some(branch)) = gone.await else { return };
        let root = self.places.root.clone();
        if let Err(e) = super::blocking(move || review::forget_branch(&root, &branch)).await {
            tracing::warn!("factory: deleting the branch of #{task}: {}", e.message);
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
        let (root, commit) = (self.places.root.clone(), commit.to_owned());
        super::blocking(move || versions::make(&root, &commit, &manifest)).await.map(drop)
    }

    // -----------------------------------------------------------------------------------------
    // Members at work

    async fn start_work(self: &Arc<Self>, effect: &Effect, name: &str) -> IdeResult<EffectOutcome> {
        let task = effect.task.ok_or_else(|| IdeError::internal("work without a task"))?;
        let start = Start { kind: StartKind::Session, task: Some(task), member: Some(name.to_owned()), what: None };
        // Paused meanwhile, it starts with everybody else when the factory goes on.
        let wanted = |s: &State| !s.paused && s.tasks.get(&task).is_some_and(|t| t.holder() == Some(name));
        let Some(_room) = erase(gate::room(self, start, wanted, &self.stop)).await? else {
            return Ok(EffectOutcome::Done);
        };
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
                self.open_session(
                    &agents,
                    &state,
                    member,
                    seat,
                    Some(&workspace),
                    format!("#{task} {}", record.card.title),
                )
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
        Ok(EffectOutcome::Started {
            member: name.to_owned(),
            session: session.id,
            worktree: Some(IpcPath(workspace)),
            branch: session.branch,
        })
    }

    /// The folder a member works in on `record`: the task's own workspace, or for a Tester a copy
    /// of exactly the candidate.
    async fn workspace(&self, state: &State, member: &Member, record: &TaskRecord) -> IdeResult<PathBuf> {
        let id = record.card.id;
        let (root, worktrees) = (self.places.root.clone(), self.places.worktrees.clone());
        if member.role == Role::Tester {
            let candidate = record.candidate().ok_or_else(|| IdeError::invalid(format!("#{id} has no candidate")))?;
            let (at, commit) = (worktrees.join(check_folder(id)), candidate.commit.clone());
            return super::blocking(move || {
                git::moved(&root, &at, &commit, true)?;
                Ok(at.join(git::project_folder(&root)?))
            })
            .await;
        }
        let (known, branch) = (record.workspace.path.clone(), record.workspace.branch.clone());
        let pull_request = review::by_pull_request(state);
        let ticket = record.ticket.clone().filter(|_| pull_request);
        let own = state.delegation.branch.clone();
        super::blocking(move || {
            let folder = git::project_folder(&root)?;
            if let Some(known) = known.map(|p| p.0).filter(|p| p.is_dir()) {
                return Ok(known);
            }
            // A task for a ticket is named like any branch of that ticket.
            let named = ticket.as_ref().map(|t| review::names(&root, t)).transpose()?;
            let branch =
                branch.or_else(|| named.as_ref().map(|n| n.0.clone())).unwrap_or_else(|| format!("factory/{id}"));
            // A workspace that was begun, or whose folder is gone while its branch is there.
            if let Some(there) = git::checkout_of(&root, &branch)? {
                if named.is_some() && !there.starts_with(&worktrees) {
                    return Err(IdeError::unavailable(format!(
                        "{branch} is checked out in {}. Finish or remove that worktree first.",
                        there.display()
                    )));
                }
                return Ok(there.join(folder));
            }
            let base = review::base_ref(&root, pull_request, &own, true);
            let path = worktrees.join(named.map_or_else(|| format!("factory-{id}"), |n| n.1));
            std::fs::create_dir_all(&worktrees)?;
            let repo = ide_vcs::Repo::discover(&root)?
                .ok_or_else(|| IdeError::unavailable("The project is not in a Git repository"))?;
            git::run(&root, &["worktree", "prune"])?;
            if git::commit_of(&root, &git::branch_ref(&branch))?.is_some() {
                repo.add_worktree(&path, &branch, None)?;
            } else {
                repo.add_worktree(&path, &base, Some(&branch))?;
            }
            if let Err(e) = repo.copy_worktree_config(&path, ide_vcs::copy_worktree_dependencies_enabled()) {
                tracing::warn!("preparing {}: {}", path.display(), e.message);
            }
            Ok(path.join(folder))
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
        let place = workspace.unwrap_or(&self.places.root).to_path_buf();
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
        let mut why = IdeError::unavailable("The agent could not be started");
        for (tried, model) in models.into_iter().enumerate() {
            let request = NewAgentTask {
                project_root: None,
                prompt: AgentPrompt { text: title.clone(), ..Default::default() },
                provider: provider.clone(),
                config: agents.member_choices(&provider, model.as_deref(), member.effort.as_deref()),
                isolation: if workspace.is_some() { Isolation::Worktree } else { Isolation::Local },
                base: None,
                worktree_path: workspace.map(|w| IpcPath(w.to_path_buf())),
                mcp_overrides: usage::servers_off(state, seat.task),
                tool_profile: None,
                skill_overrides: skilled.overrides.clone(),
                memory_overrides: None,
                idle: true,
                ephemeral: false,
                prompt_optimization: false,
                swarm: false,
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
                            if let (Some((model, why)), Some(m)) = (other, c.state.member_mut(&name)) {
                                m.usual_model = m.usual_model.take().or(m.model.take());
                                m.model = model;
                                m.model_reason = Some(format!("The usual model was not available: {why}"));
                            }
                            Ok(())
                        })
                        .await?;
                    return Ok(made);
                }
                Err(e) => why = e,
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
        if agents.message_reached(session, &prompts::marker(mark))?.is_none() {
            let now = agents.task_snapshot(session);
            let as_is = |t: &&AgentTask| AgentManager::works_as(t, member.model.as_deref(), member.effort.as_deref());
            if let Some(task) = now.as_ref().filter(|t| !as_is(t)) {
                for choice in agents.member_choices(&task.provider, member.model.as_deref(), member.effort.as_deref()) {
                    if let Err(e) = agents.set_config(session, &choice.id, choice.value.clone()).await {
                        tracing::warn!("factory: {} keeps its model: {}", member.label, e.message);
                    }
                }
            }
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
                    let why = task.error.unwrap_or_else(|| "it gave no reason".into());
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
        // What is still to be said; the rest was settled in the meantime.
        let open: Vec<String> = deliveries
            .iter()
            .filter(|id| {
                state.messages.iter().flat_map(|m| &m.deliveries).any(|d| {
                    d.id == **id
                        && matches!(
                            d.state,
                            DeliveryState::Queued | DeliveryState::PickedUp | DeliveryState::ForInformation
                        )
                })
            })
            .cloned()
            .collect();
        if open.is_empty() {
            return Ok(EffectOutcome::Done);
        }
        let mut fresh = false;
        let session = match self.session_to_wake(&agents, &state, member).await? {
            Some(session) => session,
            // Who builds or tests has a session for a task. Without one it would start in the person's
            // checkout, knowing nothing, to answer what the board answers.
            None if member.task.is_none() && matches!(member.role, Role::Builder | Role::Tester) => {
                return erase(self.nobody_there(&state, member, open)).await;
            }
            None => {
                fresh = true;
                // The Lead always answers: without it nobody could give room back or ask for more.
                let start =
                    Start { kind: StartKind::Session, task: member.task, member: Some(name.to_owned()), what: None };
                let there = |s: &State| s.member(name).is_some_and(|m| m.state != MemberState::Gone);
                let _room = if member.role == Role::Lead {
                    None
                } else {
                    match erase(gate::room(self, start, there, &self.stop)).await? {
                        Some(room) => Some(room),
                        None => return Ok(EffectOutcome::Done),
                    }
                };
                let seat = AgentTaskFactory {
                    project: self.key.clone(),
                    member: name.to_owned(),
                    role: role_id(member.role).into(),
                    task: None,
                    candidate: None,
                    rules: Some(prompts::rules(&state, member)),
                };
                self.open_session(&agents, &state, member, seat, None, member.label.clone()).await?.id
            }
        };
        if fresh {
            self.leave_others(&agents, name, &session);
        }
        self.sit(name, &session);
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
            self.say(&agents, member, &session, &mark, text).await?;
        }
        let actor = Actor::Member { name: name.to_owned(), role: member.role };
        for delivery in open {
            let request =
                FactoryRequest { id: format!("pickup-{delivery}"), action: FactoryAction::PickUp { delivery } };
            // Someone may have settled it while the session began.
            if let Err(e) = self.factory.act(actor.clone(), request).await {
                tracing::debug!("factory: picking up for {name}: {}", e.message);
            }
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

    /// Asks the sessions to stop and waits a moment for their turns to end.
    async fn end_turns(&self, agents: &AgentManager, sessions: &[String]) {
        for seat in self.seats.lock().values_mut().filter(|s| sessions.contains(&s.session)) {
            seat.stopping = true;
        }
        let busy = |id: &String| {
            agents.task_snapshot(id).is_some_and(|t| {
                matches!(t.status, AgentStatus::Running | AgentStatus::Starting | AgentStatus::NeedsInput)
            })
        };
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
            let (root, at) = (self.places.root.clone(), self.places.worktrees.join(check_folder(task)));
            if let Err(e) = super::blocking(move || git::drop_checkout(&root, &at)).await {
                tracing::warn!("factory: removing a Tester's copy: {}", e.message);
            }
        }
        Ok(EffectOutcome::Done)
    }

    /// The members stop; the Lead still answers. Their steps stay on record as begun.
    async fn pause(self: &Arc<Self>) -> IdeResult<EffectOutcome> {
        let agents = self.agents()?;
        let leads: Vec<String> = self
            .factory
            .read(|s| s.members.iter().filter(|m| m.role == Role::Lead).map(|m| m.name.clone()).collect())
            .await?;
        let seats = self.seats.lock().clone();
        let (names, sessions): (Vec<String>, Vec<String>) =
            seats.into_iter().filter(|(name, _)| !leads.contains(name)).map(|(name, s)| (name, s.session)).unzip();
        self.end_turns(&agents, &sessions).await;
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
        if record.holder() != Some(&member.name) {
            return Ok(());
        }
        let seat = self.holder(&member.name);
        let session = seat.filter(|id| {
            let known = agents.task_snapshot(id);
            known.and_then(|t| t.factory).is_some_and(|f| f.task == member.task)
        });
        if let Some(session) = session {
            return self.say(&agents, member, &session, mark, prompts::go_on(why, mark)).await;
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
        erase(self.start_work(&effect, &member.name)).await.map(drop)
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
        let worked = matches!(before, AgentStatus::Running | AgentStatus::Starting | AgentStatus::NeedsInput);
        let ended = matches!(task.status, AgentStatus::Ready | AgentStatus::Failed | AgentStatus::Limited);
        if !(worked && ended) {
            return Ok(());
        }
        erase(self.settle_cost(&name, &task)).await?;
        if let Err(e) = erase(self.note_left(&task.cwd.0)).await {
            tracing::debug!("factory: what {name} left: {}", e.message);
        }
        if stopping {
            return Ok(());
        }
        match task.status {
            AgentStatus::Ready if task.queue.is_empty() => erase(self.turn_ended(&name, &task)).await,
            AgentStatus::Limited => {
                let provider = task.provider.clone();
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

    async fn note_left(&self, at: &Path) -> IdeResult<()> {
        if versions::same(at, &self.places.root) {
            return Ok(());
        }
        let known = self
            .factory
            .read(|s| {
                let here = s.edits.iter().filter(|e| versions::same(&e.worktree.0, at));
                here.flat_map(|e| e.files.iter().cloned()).collect::<BTreeSet<_>>()
            })
            .await?;
        let dir = at.to_path_buf();
        let files = super::blocking(move || git::uncommitted(&dir, &git::project_folder(&dir)?)).await?;
        self.left.lock().insert(at.to_path_buf(), files.into_iter().filter(|f| !known.contains(f)).collect());
        Ok(())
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
        let paid = self.factory.record(|c| Ok(ide_factory::usage::settled(c, report))).await?;
        // Beside the loop: the agent is asked what fills its context, and may take a while to say.
        let (running, name, session) = (self.clone(), name.to_owned(), task.id.clone());
        super::spawn(&self.runtime, async move {
            let (Ok(host), Ok(agents)) = (running.host(), running.agents_now()) else { return };
            let (factory, places) = (&running.factory, &running.places);
            let look = usage::Look { host: &host, agents: &agents, factory, places, sessions: Vec::new() };
            if let Err(e) = erase(look.note(&name, &session, paid, true)).await {
                tracing::debug!("factory: what {name} used: {}", e.message);
            }
        });
        Ok(())
    }

    /// Follows the plan and the calls of a session: its steps, and that it is alive.
    async fn session_did(self: &Arc<Self>, session: &str, entry: AgentEntry) -> IdeResult<()> {
        let Some(name) = self.name_of(session) else { return Ok(()) };
        match entry {
            AgentEntry::Plan { items, .. } => {
                let Some(now) = items.iter().find(|i| i.status == "in_progress").map(|i| i.content.clone()) else {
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
            AgentEntry::Tool { title, .. } => {
                {
                    let mut seats = self.seats.lock();
                    let Some(seat) = seats.get_mut(&name) else { return Ok(()) };
                    if seat.renewed.is_some_and(|at| at.elapsed() < Duration::from_secs(20)) {
                        return Ok(());
                    }
                    seat.renewed = Some(Instant::now());
                }
                let title: String = title.lines().next().unwrap_or_default().chars().take(80).collect();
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
        let state = self.factory.read(State::clone).await?;
        let Some(member) = state.member(name).filter(|_| !state.paused && !engine::held(&state, name)) else {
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

    /// The agent itself failed: it goes on after a wait that grows with every failure in a row.
    async fn session_failed(self: &Arc<Self>, name: &str, task: &AgentTask) -> IdeResult<()> {
        let why = task.error.clone().unwrap_or_else(|| "it gave no reason".into());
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
            let there = |n: &&String| s.member(n).is_some_and(|m| m.state != MemberState::Gone);
            if s.paused { BTreeSet::new() } else { names.into_iter().filter(there).cloned().collect() }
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
        let mark = uuid::Uuid::new_v4().simple().to_string();
        let text = prompts::again(&state, member, why, &mark);
        tracing::debug!("factory: {} goes on", member.label);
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
        let called = self.factory.read(|s| {
            self.gate.with(|line| {
                line.tidy(&idle, now);
                let went = line.let_in(s, now);
                (line.to_call(s, &idle, now), went)
            })
        });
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

    /// What the person changed by hand in the project's own checkout, and in the workspaces where
    /// no agent is writing now. Where no turn has ended since this host started, nobody can tell
    /// whose a change is, and nothing is said.
    async fn look_for_edits(&self) -> IdeResult<()> {
        let state = self.factory.read(State::clone).await?;
        let root = self.places.root.clone();
        let before = state.edits.clone();
        let mut checkouts = vec![versions::Checkout { path: root, task: None, by_agents: BTreeSet::new() }];
        for record in state.tasks.values().filter(|t| !matches!(t.card.state, TaskState::Done)) {
            let Some(path) = record.workspace.path.as_ref().map(|p| p.0.clone()).filter(|p| p.is_dir()) else {
                continue;
            };
            let writes = record
                .holder()
                .and_then(|h| self.seats.lock().get(h).map(|s| s.status))
                .is_some_and(|s| matches!(s, AgentStatus::Running | AgentStatus::Starting | AgentStatus::NeedsInput));
            let left =
                self.left.lock().iter().find(|(at, _)| versions::same(at, &path)).map(|(_, files)| files.clone());
            if let Some(by_agents) = left.filter(|_| !writes) {
                checkouts.push(versions::Checkout { path, task: Some(record.card.id), by_agents });
            }
        }
        let found = super::blocking(move || versions::find_edits(&state, &checkouts)).await?;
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
        Role::Tester => "tester",
        Role::Designer => "designer",
        Role::Architect => "architect",
        Role::Reviewer => "reviewer",
        Role::Specialist => "specialist",
    }
}

pub(super) fn check_folder(task: u32) -> String {
    format!("check-{task}")
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
