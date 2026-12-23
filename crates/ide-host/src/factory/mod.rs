//! Runs the software factories of this host's projects: opens them, does the work their changes
//! cause ([`runner`]), gives members their board tools ([`tools`]) and serves the command line
//! ([`cli`]). Works the same in the desktop app, the remote daemon and without any window.
//!
//! One process works on a factory: the one that holds its record. Others follow it and take over
//! when it ends; a scheduler without windows gives it up when an app with windows wants it.

mod checks;
pub mod cli;
pub(crate) mod comments;
pub(crate) mod committer;
mod confine;
pub mod coverage;
mod craft;
pub mod design;
pub mod discovery;
pub mod flow_runs;
pub mod game;
pub(crate) mod gate;
mod git;
mod landing;
mod made;
pub(crate) mod mirror;
mod notify;
pub(crate) mod on_word;
mod permit;
mod prompts;
pub mod push_check;
pub mod resources;
pub(crate) mod review;
pub(crate) mod reviewing;
mod runner;
mod saved;
mod serving;
pub mod skills;
mod tools;
pub(crate) mod undo_start;
mod usage;
pub mod versions;
mod worked;
mod workspace;

use crate::Host;
use crate::project::{Project, agent_worktrees_dir, project_key};
use discovery::Discovery;
use ide_core::event::{IdeEvent, NotifyLevel};
use ide_core::{IdeError, IdeResult};
use ide_factory::{
    Actor, CleanupReceipt, Factory, FactoryAction, FactoryHost, FactoryPaths, FactoryRequest, OutsideReading, OwnFiles,
    Proof, State, TaskState,
};
use parking_lot::Mutex;
use resources::Places;
use runner::Running;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock, Weak};
use std::time::Duration;

const LISTED: &str = "project.json";
/// Asks the process that has the factory open to let go of it.
const WANTED: &str = "wanted";
/// The process number of a scheduler that follows the factory, ready to take over.
const STANDBY: &str = "standby";
/// Written when the person wants the factory to go on after this app: a scheduler that follows it
/// waits this long for the app to end.
const KEEP: &str = "keep";
const STANDS_BY: Duration = Duration::from_secs(10);
const TO_STAND_BY: Duration = Duration::from_secs(25);
/// A scheduler nobody hands a factory to in this time ends.
const TO_BE_NEEDED: Duration = Duration::from_secs(300);
const TURNED_OFF: &str = "The factory was turned off.";
const LOOK_AGAIN: Duration = Duration::from_secs(30);

pub(crate) use crate::ops::blocking;

/// Hides the type of a large future. The compiler otherwise proves again for every caller that all
/// of it, with everything it awaits, may move between threads; that takes minutes.
pub(crate) fn erase<'a, T>(work: impl Future<Output = T> + Send + 'a) -> futures::future::BoxFuture<'a, T> {
    Box::pin(work)
}

pub(crate) fn spawn<T: Send + 'static>(
    runtime: &tokio::runtime::Handle,
    work: impl Future<Output = T> + Send + 'static,
) -> tokio::task::JoinHandle<T> {
    runtime.spawn(erase(work))
}

pub(crate) fn now_ms() -> f64 {
    discovery::now_ms()
}

/// What Welcome and a starting host know of a factory without opening it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Listed {
    pub root: PathBuf,
    pub title: String,
    pub paused: bool,
    /// There is work its members can go on with.
    pub active: bool,
    pub running: u32,
    pub needs_you: u32,
}

/// Somebody on the team has a request that is not settled.
fn awaited(s: &State) -> bool {
    use ide_factory::DeliveryState::{PickedUp, Queued};
    let asked = s.messages.iter().flat_map(|m| &m.deliveries);
    asked.filter(|d| matches!(d.state, Queued | PickedUp)).any(|d| {
        d.member.as_deref().and_then(|name| s.member(name)).is_some_and(|m| m.state != ide_factory::MemberState::Gone)
    })
}

impl Listed {
    fn of(root: &Path, s: &State) -> Self {
        let open = s.tasks.values().filter(|t| !t.is_aside());
        // Somebody has to read the pull request of a task in review: its comments and its merge move the task on.
        let moving = |t: TaskState| {
            matches!(t, TaskState::Planned | TaskState::Building | TaskState::Testing | TaskState::Review)
        };
        let running = s.members.iter().filter(|m| m.task.is_some()).count() as u32;
        Self {
            root: root.to_path_buf(),
            title: s.title.clone(),
            paused: s.paused,
            active: !s.paused
                && s.external == ide_factory::ExternalMode::None
                && (open.clone().any(|t| moving(t.card.state)) || awaited(s) || ide_factory::engine::goal::goes_on(s)),
            running,
            needs_you: s.waiting().count() as u32,
        }
    }

    fn read(data: &Path) -> Option<Self> {
        serde_json::from_slice(&std::fs::read(data.join(LISTED)).ok()?).ok()
    }

    fn write(&self, data: &Path) -> IdeResult<()> {
        let text = serde_json::to_vec(self).map_err(|e| IdeError::internal(e.to_string()))?;
        ide_vfs::write_atomic_private(&data.join(LISTED), &text).map(drop)
    }
}

/// Which OpenIDEA of this computer has the factory of a project. The app and the server keep their
/// data apart, so the repository says it, in a file of its own that Git ignores.
#[derive(Clone, Debug, Serialize, Deserialize)]
struct Owner {
    name: String,
    data: PathBuf,
}

impl Owner {
    /// Next to the repository's own files; `None` outside one, where nothing can be built either.
    fn file(root: &Path) -> Option<PathBuf> {
        let git = root.ancestors().map(|a| a.join(".git")).find(|g| g.is_dir())?;
        Some(git.join(format!("openidea-factory-{}.json", project_key(root))))
    }

    /// The other one that has it. A factory that is gone or turned off there is nobody's.
    fn of(own: &FactoryPaths) -> Option<Self> {
        let owner: Self = serde_json::from_slice(&std::fs::read(Self::file(&own.root)?).ok()?).ok()?;
        let there = FactoryPaths { root: own.root.clone(), data: owner.data.clone() };
        (!versions::same(&owner.data, &own.data) && owner.data.is_dir() && !discovery::is_off(&there)).then_some(owner)
    }

    fn claim(host: &Host, own: &FactoryPaths) -> IdeResult<()> {
        if let Some(other) = Self::of(own) {
            return Err(other.refusal());
        }
        let Some(file) = Self::file(&own.root) else { return Ok(()) };
        let name = if host.local_desktop { "The OpenIDEA app" } else { "The OpenIDEA server" };
        let owner = Self { name: name.into(), data: own.data.clone() };
        let text = serde_json::to_vec(&owner).map_err(|e| IdeError::internal(e.to_string()))?;
        if std::fs::read(&file).is_ok_and(|there| there == text) {
            return Ok(());
        }
        ide_vfs::write_atomic_private(&file, &text).map(drop)
    }

    fn give_up(own: &FactoryPaths) {
        if Self::of(own).is_none()
            && let Some(file) = Self::file(&own.root)
        {
            let _ = std::fs::remove_file(file);
        }
    }

    fn refusal(&self) -> IdeError {
        IdeError::unavailable(format!(
            "{} on this computer runs the factory of this project (its record is in {}). Open the project there, or turn its \
             factory off there first.",
            self.name,
            self.data.display()
        ))
    }
}

pub struct FactoryService {
    host: OnceLock<Weak<Host>>,
    /// The host goes on with the work by itself; a command line that only asks doesn't.
    started: AtomicBool,
    stopped: AtomicBool,
    /// The factories that were active at the start have been opened.
    looked: AtomicBool,
    live: Mutex<HashMap<PathBuf, Arc<Running>>>,
    /// Opens one at a time.
    opening: tokio::sync::Mutex<()>,
    discovery: Discovery,
}

impl Default for FactoryService {
    fn default() -> Self {
        Self {
            host: OnceLock::new(),
            started: AtomicBool::new(false),
            stopped: AtomicBool::new(false),
            looked: AtomicBool::new(false),
            live: Mutex::default(),
            opening: tokio::sync::Mutex::default(),
            discovery: Discovery::new(ide_factory::kinds::built_in, ide_factory::files::preview),
        }
    }
}

/// The project a window is about: its main checkout, also when it shows a worktree of it.
fn home(project: &Project) -> PathBuf {
    let root = project.agents.project_root();
    let root = ide_vcs::ref_state::linked_worktree_main(root).unwrap_or_else(|| root.to_path_buf());
    ide_core::canonicalize(&root).unwrap_or(root)
}

/// Every window of the project hears where the person's changes in a copy are now.
fn tell_saved(host: &Host, root: &Path, saved: &[saved::Saved]) {
    if saved.is_empty() {
        return;
    }
    let body = saved.iter().map(|s| format!("{}.", s.said())).collect::<Vec<_>>().join(" ");
    for project in host.projects().iter().filter(|p| !p.light && home(p) == root) {
        project.sink.emit(IdeEvent::Notify {
            level: NotifyLevel::Info,
            title: "Your changes were saved".into(),
            body: Some(body.clone()),
        });
    }
}

fn store(host: &Host) -> PathBuf {
    host.data_dir.join("factory")
}

const TRIAL: &str = "try-";

fn trial_folder(task: u32, letter: &str) -> String {
    format!("{TRIAL}{task}-{letter}")
}

fn paths_of(host: &Host, root: &Path) -> FactoryPaths {
    FactoryPaths { root: root.to_path_buf(), data: store(host).join(project_key(root)) }
}

fn places_of(host: &Host, paths: &FactoryPaths) -> Places {
    Places {
        // As its agents have it: a session is only taken into a folder in there.
        worktrees: agent_worktrees_dir(&paths.root, || {
            let home = dirs::home_dir().unwrap_or_else(|| host.data_dir.clone());
            home.join(".openidea").join("worktrees").join(project_key(&paths.root))
        }),
        root: paths.root.clone(),
        data: paths.data.clone(),
    }
}

impl FactoryService {
    pub fn discovery(&self) -> &Discovery {
        &self.discovery
    }

    pub fn paths(&self, host: &Host, window: &str) -> IdeResult<FactoryPaths> {
        let project = host.project(window)?;
        if project.light {
            return Err(IdeError::unavailable("Open a project folder to use a factory"));
        }
        let own = paths_of(host, &home(&project));
        match Owner::of(&own) {
            None => Ok(own),
            // A command line is no factory of its own: it works on the record that is there.
            Some(owner) if !self.started.load(Ordering::Acquire) => Ok(FactoryPaths { data: owner.data, ..own }),
            Some(owner) => Err(owner.refusal()),
        }
    }

    /// The factory of the window's project, opened on first use; `None` when it has none.
    pub async fn of(&self, host: &Host, window: &str) -> IdeResult<Option<Factory>> {
        if host.project(window)?.light {
            return Ok(None);
        }
        let paths = self.paths(host, window)?;
        Ok(self.open(host, paths).await?.map(|r| r.factory.clone()))
    }

    /// Where a candidate is checked out for the person to try: a copy of its own, so neither the
    /// Builder's workspace nor the Tester's copy is touched. [`Self::try_candidate`] makes it.
    pub async fn trial(&self, host: &Host, window: &str, task: u32, letter: &str) -> IdeResult<PathBuf> {
        let (running, _) = self.candidate(host, window, task, letter).await?;
        let root = running.places.root.clone();
        let folder = blocking(move || git::project_folder(&root)).await?;
        Ok(running.places.worktrees.join(trial_folder(task, letter)).join(folder))
    }

    /// Checks a candidate's exact commit out to be tried. Copies of others that `in_use` doesn't
    /// name are removed, so one is left at most.
    pub async fn try_candidate(
        &self,
        host: &Host,
        window: &str,
        task: u32,
        letter: &str,
        in_use: impl Fn(&Path) -> bool + Send + 'static,
    ) -> IdeResult<()> {
        let (running, commit) = self.candidate(host, window, task, letter).await?;
        let (root, worktrees) = (running.places.root.clone(), running.places.worktrees.clone());
        let data = running.places.data.clone();
        let known = running.factory.read(undo_start::known).await?;
        let at = worktrees.join(trial_folder(task, letter));
        let saved = blocking(move || {
            let mut saved = Vec::new();
            for old in std::fs::read_dir(&worktrees).into_iter().flatten().flatten().map(|e| e.path()) {
                let name = old.file_name().unwrap_or_default().to_string_lossy();
                if name.starts_with(TRIAL) && old != at && !in_use(&old) {
                    // What the person changed while they tried it is theirs.
                    let gone = saved::keep(&data, &old, &known, saved::Kind::Task).and_then(|kept| {
                        saved.extend(kept);
                        git::drop_checkout(&root, &old)
                    });
                    if let Err(e) = gone {
                        tracing::warn!("factory: removing a copy to try: {}", e.message);
                    }
                }
            }
            saved.extend(saved::keep(&data, &at, &known, saved::Kind::Task)?);
            made::copy(&data, &at, true)?;
            git::detached(&root, &at, &commit)?;
            Ok(saved)
        })
        .await?;
        tell_saved(host, &running.places.root, &saved);
        Ok(())
    }

    async fn candidate(&self, host: &Host, window: &str, task: u32, letter: &str) -> IdeResult<(Arc<Running>, String)> {
        let paths = self.paths(host, window)?;
        let running =
            self.open(host, paths).await?.ok_or_else(|| IdeError::unavailable("This project has no factory"))?;
        let wanted = letter.to_owned();
        let commit = running
            .factory
            .read(move |s| {
                let all = s.tasks.get(&task).map(|t| t.candidates.as_slice()).unwrap_or_default();
                all.iter().find(|c| c.letter == wanted).map(|c| c.commit.clone())
            })
            .await?
            .ok_or_else(|| IdeError::not_found(format!("#{task} has no candidate {letter}.")))?;
        Ok((running, commit))
    }

    pub async fn required(&self, host: &Host, window: &str) -> IdeResult<Factory> {
        self.of(host, window).await?.ok_or_else(|| IdeError::unavailable("This project has no factory"))
    }

    /// How the last look at Jira and the pull requests went.
    pub fn outside(&self, root: &Path) -> Option<OutsideReading> {
        self.running(root)?.outside()
    }

    /// Jira and the pull requests are read again at once instead of when it is their time.
    pub fn read_outside(&self, root: &Path) {
        if let Some(running) = self.running(root) {
            running.read_outside_now();
        }
    }

    pub(crate) fn running(&self, root: &Path) -> Option<Arc<Running>> {
        self.live.lock().get(root).filter(|r| !r.is_stopped()).cloned()
    }

    /// Lets a start that waits at a limit go past it, this once.
    pub async fn start_now(&self, host: &Host, window: &str, id: &str) -> IdeResult<()> {
        let paths = self.paths(host, window)?;
        let running = self.running(&paths.root).ok_or_else(|| IdeError::unavailable("This project has no factory"))?;
        gate::start_now(&running, id).await
    }

    async fn open(&self, host: &Host, paths: FactoryPaths) -> IdeResult<Option<Arc<Running>>> {
        if let Some(running) = self.running(&paths.root) {
            return Ok(Some(running));
        }
        let _one = self.opening.lock().await;
        if let Some(running) = self.running(&paths.root) {
            return Ok(Some(running));
        }
        if self.stopped.load(Ordering::Acquire) {
            return Err(IdeError::unavailable("OpenIDEA is closing"));
        }
        let at = paths.clone();
        // Looking must not leave a folder behind in a project without a factory.
        if !blocking(move || Ok(at.data.is_dir() && !discovery::is_off(&at))).await? {
            return Ok(None);
        }
        if let Some(owner) = Owner::of(&paths).filter(|_| self.started.load(Ordering::Acquire)) {
            return Err(owner.refusal());
        }
        let shared = host.this.upgrade().ok_or_else(|| IdeError::unavailable("The host is closing"))?;
        if undo_start::finish_cut_off(&shared, &paths).await? {
            return Ok(None);
        }
        let Some(factory) = Factory::open(paths.clone()).await? else { return Ok(None) };
        discovery::finish_site(&paths, &factory).await;
        self.adopt(host, paths, factory).map(Some)
    }

    fn adopt(&self, host: &Host, paths: FactoryPaths, factory: Factory) -> IdeResult<Arc<Running>> {
        let host = host.this.upgrade().ok_or_else(|| IdeError::unavailable("The host is closing"))?;
        let places = places_of(&host, &paths);
        let own = FactoryPaths { root: places.root.clone(), data: places.data.clone() };
        if own.data.starts_with(store(&host))
            && let Err(e) = Owner::claim(&host, &own)
        {
            tracing::warn!("factory: saying who runs {}: {}", own.root.display(), e.message);
        }
        let key = project_key(&paths.root);
        let running = Running::start(&host, factory, places, key, self.started.load(Ordering::Acquire));
        self.live.lock().insert(paths.root, running.clone());
        Ok(running)
    }

    /// Accepts the open review and starts the factory.
    pub async fn activate(&self, host: &Arc<Host>, window: &str, revision: u32) -> IdeResult<()> {
        let paths = self.paths(host, window)?;
        {
            let _one = self.opening.lock().await;
            if self.running(&paths.root).is_some() {
                return Err(IdeError::invalid("This project already has a factory"));
            }
            undo_start::finish_cut_off(host, &paths).await?;
            Owner::claim(host, &paths)?;
            let factory = match self.discovery.accept(host, window, &paths, revision).await {
                Ok(factory) => factory,
                Err(e) => {
                    Owner::give_up(&paths);
                    return Err(e);
                }
            };
            let own_files = factory.read(|s| s.delegation.own_files).await?;
            // What an undo has to know was noted before anything of the start was there.
            if own_files == OwnFiles::KeptOut {
                own_files_changed(&paths, own_files).await;
            }
            self.adopt(host, paths, factory)?;
        }
        Self::sync_boot(host).await
    }

    /// Resumes every active factory of this host and keeps them running.
    pub fn start(self: &Arc<Self>, host: &Arc<Host>) {
        let _ = self.host.set(Arc::downgrade(host));
        if self.started.swap(true, Ordering::AcqRel) {
            return;
        }
        let (service, weak) = (self.clone(), Arc::downgrade(host));
        spawn(&host.runtime, async move {
            loop {
                let Some(host) = weak.upgrade() else { return };
                if service.stopped.load(Ordering::Acquire) {
                    return;
                }
                for listed in service.listed(&host).into_iter().filter(|l| l.active) {
                    let paths = paths_of(&host, &listed.root);
                    if service.running(&paths.root).is_some() || !listed.root.is_dir() || !trusted(&host, &paths.root) {
                        continue;
                    }
                    if Self::is_wanted(&host, &paths.data) {
                        continue;
                    }
                    if let Err(e) = service.open(&host, paths).await {
                        tracing::warn!("factory: {}: {}", listed.root.display(), e.message);
                    }
                }
                drop(host);
                service.looked.store(true, Ordering::Release);
                tokio::time::sleep(LOOK_AGAIN).await;
            }
        });
    }

    /// The host is closing. The members end with their agents; the record is complete at any time.
    pub fn stop(&self) {
        self.stopped.store(true, Ordering::Release);
        let live: Vec<Arc<Running>> = self.live.lock().drain().map(|(_, running)| running).collect();
        let Some(runtime) = live.first().map(|r| r.runtime().clone()) else { return };
        live.iter().for_each(|r| r.halt());
        let last_words = async move {
            for running in live {
                let _ = tokio::time::timeout(Duration::from_secs(1), running.factory.close()).await;
            }
        };
        // Otherwise the next start would report a crash. A runtime of one thread can't be waited for.
        if runtime.runtime_flavor() == tokio::runtime::RuntimeFlavor::MultiThread {
            let _ = std::thread::spawn(move || runtime.block_on(erase(last_words))).join();
        } else {
            spawn(&runtime, last_words);
        }
    }

    /// A scheduler without windows has this factory; the app that shows it takes over.
    pub(super) fn ask_for(host: &Host, data: &Path) {
        if !host.automations.is_headless_worker()
            && let Err(e) = std::fs::write(data.join(WANTED), b"")
        {
            tracing::warn!("factory: asking for {}: {e}", data.display());
        }
    }

    /// Whether an app with windows waits for the factory with this folder.
    pub(super) fn is_wanted(host: &Host, data: &Path) -> bool {
        let asked = std::fs::metadata(data.join(WANTED)).and_then(|m| m.modified());
        host.automations.is_headless_worker()
            && asked.is_ok_and(|at| at.elapsed().unwrap_or_default() < Duration::from_secs(60))
    }

    fn stand_by(host: &Host, data: &Path) {
        if host.automations.is_headless_worker()
            && let Err(e) = std::fs::write(data.join(STANDBY), std::process::id().to_string())
        {
            tracing::warn!("factory: following {}: {e}", data.display());
        }
    }

    /// Takes back what [`Self::ask_for`] left, once this app has the factory: a scheduler that is
    /// started later must not read it as a new request.
    pub(super) fn has_it(host: &Host, data: &Path) {
        if !host.automations.is_headless_worker() {
            let _ = std::fs::remove_file(data.join(WANTED));
        }
    }

    /// Whether this scheduler has a factory, or will get one from the app that started it.
    pub(crate) fn holds(&self) -> bool {
        if !self.looked.load(Ordering::Acquire) {
            return self.at_work();
        }
        self.live
            .lock()
            .values()
            .any(|r| !r.is_stopped() && (r.is_busy() || is_fresh(&r.places.data.join(KEEP), TO_BE_NEEDED)))
    }

    /// Lets the factory go on after this app has quit. A scheduler starts now and follows it: this
    /// app stays the only writer until its process ends, and the scheduler takes over the moment
    /// the system frees the record. The next app with windows takes it back the same way
    /// ([`Self::ask_for`]). An error means nothing was started and quitting would stop the work.
    pub async fn keep_running(&self, host: &Arc<Host>, window: &str) -> IdeResult<FactoryHost> {
        let paths = self.paths(host, window)?;
        let factory = self.required(host, window).await?;
        let listed = factory.read(|s| Listed::of(&paths.root, s)).await?;
        if listed.paused {
            return Err(IdeError::unavailable("The factory is paused, so there is nothing to keep running"));
        }
        if !listed.active {
            return Err(IdeError::unavailable("No task can go on now, so there is nothing to keep running"));
        }
        let mut here = discovery::of_project(host, &paths.root);
        if !host.local_desktop {
            // The server that has the factory is not this app: it stays by itself.
            if !host.global_settings.effective().agents.automations.keep_remote_daemon_alive {
                return Err(IdeError::unavailable(
                    "The server ends when you disconnect, because it is set not to stay on for automations",
                ));
            }
            here.note = Some("The server goes on when you disconnect.".into());
            return Ok(here);
        }
        here.note =
            Some("Goes on in the background until you open OpenIDEA again, log out or restart the computer.".into());
        let standby = paths.data.join(STANDBY);
        std::fs::write(paths.data.join(KEEP), b"")?;
        let asked = std::time::SystemTime::now();
        // Written after it was asked, by a scheduler that is still there.
        let follows = |by: Option<u32>| {
            let after = std::fs::metadata(&standby).and_then(|m| m.modified()).is_ok_and(|at| at > asked);
            let pid = std::fs::read_to_string(&standby).ok().and_then(|p| p.trim().parse::<u32>().ok());
            after && pid.is_some_and(|pid| by.is_none_or(|by| by == pid) && ide_core::process::process_alive(pid))
        };
        if is_fresh(&standby, STANDS_BY) {
            let began = std::time::Instant::now();
            while began.elapsed() < STANDS_BY {
                if follows(None) {
                    return Ok(here);
                }
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        }
        let at = host.clone();
        let mut child = host
            .blocking(move || {
                let base = at.data_dir.parent().unwrap_or(&at.data_dir);
                at.automations.boot.run_detached(base)
            })
            .await?;
        let began = std::time::Instant::now();
        loop {
            if follows(Some(child.id())) {
                return Ok(here);
            }
            if let Some(status) = child.try_wait()? {
                return Err(IdeError::unavailable(format!(
                    "OpenIDEA did not start in the background ({status}). The factory stops when you quit."
                )));
            }
            if began.elapsed() > TO_STAND_BY {
                ide_core::process::kill_tree(&mut child);
                return Err(IdeError::unavailable(
                    "OpenIDEA started in the background but did not take on this factory. The factory stops when you quit.",
                ));
            }
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
    }

    pub async fn cleanup_preview(&self, host: &Arc<Host>, window: &str) -> IdeResult<CleanupReceipt> {
        let paths = self.paths(host, window)?;
        let state = self.required(host, window).await?.read(State::clone).await?;
        let places = self
            .running(&paths.root)
            .map(|r| r.places.clone())
            .ok_or_else(|| IdeError::unavailable("The factory is closing"))?;
        let open: Vec<PathBuf> =
            host.projects().iter().map(|p| p.root.clone()).filter(|r| !versions::same(r, &places.root)).collect();
        host.blocking(move || resources::cleanup_preview(&places, &state, None, &open)).await
    }

    /// Turns the project's factory off: its members stop as at a pause, its record stays.
    pub async fn turn_off(&self, host: &Arc<Host>, window: &str) -> IdeResult<()> {
        let paths = self.paths(host, window)?;
        // Opened first when it isn't, so that work under way is paused and not refused.
        self.of(host, window).await?;
        let _one = self.opening.lock().await;
        let running = self.running(&paths.root);
        if let Some(running) = running {
            let id = uuid::Uuid::new_v4().simple().to_string();
            let paused = running.factory.read(|s| s.paused).await?;
            if !paused {
                let action = FactoryAction::Pause { reason: Some(TURNED_OFF.into()) };
                running.factory.act(Actor::Person, FactoryRequest { id, action }).await?;
            }
            running.shut().await;
            self.forget(&paths.root);
            // The record is free when the last of its work has let go.
            let gone = Arc::downgrade(&running);
            drop(running);
            let until = std::time::Instant::now() + Duration::from_secs(10);
            while gone.strong_count() > 0 && std::time::Instant::now() < until {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        }
        let root = paths.root.clone();
        Factory::turn_off(paths).await?;
        for project in host.projects().iter().filter(|p| !p.light && home(p) == root) {
            project.sink.emit(IdeEvent::FactoryChanged { revision: 0, tasks: Vec::new() });
        }
        Self::sync_boot(host).await
    }

    async fn sync_boot(host: &Arc<Host>) -> IdeResult<()> {
        let at = host.clone();
        host.blocking(move || {
            at.automations.sync_boot_service(&at);
            Ok(())
        })
        .await
    }

    /// Goes on with the record of a factory that was turned off, or sets it aside so that the
    /// project can be set up again.
    pub async fn turn_on(&self, host: &Arc<Host>, window: &str, fresh: bool) -> IdeResult<()> {
        let paths = self.paths(host, window)?;
        let _one = self.opening.lock().await;
        undo_start::finish_cut_off(host, &paths).await?;
        if fresh {
            return self.start_over(host, &paths).await;
        }
        Owner::claim(host, &paths)?;
        let factory = Factory::turn_on(paths.clone()).await?;
        // Turning off paused it; a pause from before that stays.
        let ours = factory.read(|s| s.paused && s.paused_reason.as_deref() == Some(TURNED_OFF)).await?;
        if ours {
            let id = uuid::Uuid::new_v4().simple().to_string();
            factory.act(Actor::Person, FactoryRequest { id, action: FactoryAction::Resume }).await?;
        }
        discovery::finish_site(&paths, &factory).await;
        self.adopt(host, paths, factory)?;
        Self::sync_boot(host).await
    }

    /// The record, the versions, the branches and the sessions of the old factory go aside together:
    /// a new one counts from one again and must not find them.
    async fn start_over(&self, host: &Arc<Host>, paths: &FactoryPaths) -> IdeResult<()> {
        Factory::start_over(paths).await?;
        let key = project_key(&paths.root);
        if let Ok(agents) = host.automations.factory_agents(host, &paths.root) {
            for task in agents.factory_members() {
                let Some(seat) = task.factory.as_deref().filter(|f| f.project == key) else { continue };
                let before = ide_agent::AgentTaskFactory { project: format!("{key}-before"), ..seat.clone() };
                agents.reseat(&task.id, before)?;
                agents.archive(&task.id)?;
            }
        }
        let (root, data) = (paths.root.clone(), paths.data.clone());
        host.blocking(move || {
            versions::set_aside(&root, now_ms() as u64)?;
            // The next factory makes its own.
            match std::fs::remove_file(data.join(made::FILE)) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
                _ => Ok(()),
            }
        })
        .await
    }

    pub(super) fn forget(&self, root: &Path) {
        self.live.lock().remove(root);
    }

    /// The factories of this host, by title.
    pub fn listed(&self, host: &Host) -> Vec<Listed> {
        let Ok(folders) = std::fs::read_dir(store(host)) else { return Vec::new() };
        let mut all: Vec<Listed> = folders
            .flatten()
            .map(|f| f.path())
            .filter_map(|data| {
                let listed = Listed::read(&data)?;
                let off = discovery::is_off(&FactoryPaths { root: listed.root.clone(), data });
                (!off).then_some(listed)
            })
            .collect();
        all.sort_by(|a, b| a.title.cmp(&b.title));
        all
    }

    fn host(&self) -> Option<Arc<Host>> {
        self.host.get()?.upgrade()
    }

    /// Whether a factory of this host has work to go on with, so the host has to stay. Always
    /// `false` in a host that doesn't run factories.
    pub fn at_work(&self) -> bool {
        self.host().is_some_and(|host| self.listed(&host).iter().any(|l| l.active && trusted(&host, &l.root)))
    }

    /// Whether `project` is the main checkout of a factory that is on: its window asks what happens
    /// to the work when it closes, and pauses it, so it is not closed for being out of sight.
    pub fn runs_from(&self, project: &Project) -> bool {
        let at = home(project);
        ide_core::canonicalize(&project.root).is_ok_and(|root| root == at)
            && self.running(&at).is_some()
            && self.host().and_then(|host| Listed::read(&paths_of(&host, &at).data)).is_some_and(|l| !l.paused)
    }

    /// Whether the factory of `root` has its members in `agents`.
    pub fn uses(&self, root: &Path, agents: &Arc<ide_agent::AgentManager>) -> bool {
        let at = ide_core::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
        self.running(&at).is_some_and(|r| r.uses(agents))
    }

    pub fn at_work_for(&self, root: &Path) -> bool {
        self.host().is_some_and(|host| {
            let at = ide_core::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
            Listed::read(&paths_of(&host, &at).data).is_some_and(|l| l.active) && self.running(&at).is_some()
        })
    }
}

/// Agents only run in a project the person trusts.
fn trusted(host: &Host, root: &Path) -> bool {
    host.trust.window_trusted(root).unwrap_or(false)
}

/// Keeps a file the person added, as the kind its name says it is.
pub async fn attach(factory: &Factory, title: String, bytes: Vec<u8>) -> IdeResult<Proof> {
    let mime = checks::mime_of(Path::new(&title));
    let kind = tools::kind_of(mime);
    let size = bytes.len() as f64;
    let digest = factory.keep_proof(bytes, mime).await?;
    let detail = Some("Added by you".into());
    Ok(Proof { digest, kind, title, detail, moment_ms: None, bytes: size, available: true })
}

fn is_fresh(file: &Path, within: Duration) -> bool {
    std::fs::metadata(file).and_then(|m| m.modified()).is_ok_and(|at| at.elapsed().unwrap_or_default() < within)
}

pub fn is_design(action: &FactoryAction) -> bool {
    use FactoryAction as A;
    matches!(
        action,
        A::DesignFrameSave { .. }
            | A::DesignFrameMove { .. }
            | A::DesignFrameRemove { .. }
            | A::DesignHold { .. }
            | A::DesignPageAdd { .. }
            | A::DesignComment { .. }
            | A::DesignReply { .. }
            | A::DesignResolve { .. }
            | A::DesignChoose { .. }
            | A::DesignMix { .. }
            | A::DesignOffer { .. }
            | A::DesignCompare { .. }
            | A::DesignAccept { .. }
            | A::DesignEntrySave { .. }
            | A::DesignAdd { .. }
    )
}

/// Brings the book's files in line. The change itself is on record, so a failure is only told.
pub async fn design_changed(factory: &Factory, paths: &FactoryPaths) {
    if let Err(e) = design::sync(factory, paths).await {
        tracing::warn!("factory: writing the design book: {}", e.message);
    }
}

/// Git shows or hides the factory's own files as the person has just chosen. A failure only leaves
/// them shown as before.
pub(crate) async fn own_files_changed(paths: &FactoryPaths, own: OwnFiles) {
    let root = paths.root.clone();
    if let Err(e) = blocking(move || landing::keep_own_files(&root, own)).await {
        tracing::warn!("factory: the factory's own files: {}", e.message);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_factory_goes_on_while_a_pull_request_is_in_review() {
        let mut s = State::new("p", "Shop", "web");
        let active = |s: &State| Listed::of(Path::new("/shop"), s).active;
        assert!(!active(&s), "there is nothing to do yet");
        s.tasks.insert(1, ide_factory::state::TaskRecord::new(1, "Pay", 0.0));
        for (state, goes_on) in [(TaskState::Review, true), (TaskState::NeedsYou, false), (TaskState::Done, false)] {
            s.tasks.get_mut(&1).unwrap().card.state = state;
            assert_eq!(active(&s), goes_on, "{state:?}");
        }
        s.tasks.get_mut(&1).unwrap().card.state = TaskState::Review;
        s.paused = true;
        assert!(!active(&s), "a paused factory stays off");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn opening_writes_the_site_a_cut_off_start_noted_and_only_once() {
        let p = versions::tests::project();
        let base = p.dir.path().join("host");
        std::fs::create_dir_all(&base).unwrap();
        let host = Host::new(crate::HostConfig::for_test(&base)).shared();
        let paths = FactoryPaths { root: p.root.clone(), data: p.dir.path().join("data") };
        let file = p.root.join(ide_workspace::workflow::FILE);
        let text = || std::fs::read_to_string(&file).unwrap();
        let own = "# Ours\nversion = 1\n";
        let wanted = format!("{own}\n[jira]\nbase_url = \"https://jira.example.org\"\nproject = \"CRT\"\n");
        std::fs::write(&file, own).unwrap();

        // The start noted the site and began the record. Then the app ended.
        std::fs::create_dir_all(&paths.data).unwrap();
        made::tests::note(&paths.data, Some(own), &wanted);
        made::copy(&paths.data, &p.worktrees.join("check-1"), false).unwrap();
        let noted = made::read(&paths.data).unwrap();
        let waits = paths.data.join("site-waits");
        std::fs::write(&waits, "").unwrap();
        Factory::activate(paths.clone(), on_word::tests::setup()).await.unwrap().close().await.unwrap();
        assert_eq!(text(), own);

        let open_and_close = async || {
            let running = host.factory.open(&host, paths.clone()).await.unwrap().expect("there is a factory");
            assert!(running.factory.is_writer().await);
            let seen = text();
            running.shut().await;
            host.factory.forget(&paths.root);
            let gone = Arc::downgrade(&running);
            drop(running);
            for _ in 0..500 {
                if gone.strong_count() == 0 {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            assert_eq!(gone.strong_count(), 0, "it still has the record");
            seen
        };
        assert_eq!(open_and_close().await, wanted, "it is there before the work begins");
        assert!(!waits.exists());
        let site = made::read(&paths.data).unwrap().site.unwrap();
        assert_eq!(site.now(&paths.root).unwrap(), made::SiteNow::Ours, "an undo takes it out");
        assert_eq!(open_and_close().await, wanted);

        // Taken out by hand, it does not come back.
        std::fs::write(&file, own).unwrap();
        assert_eq!(open_and_close().await, own);
        assert_eq!(made::read(&paths.data).unwrap(), noted, "opening begins no new list");
    }

    #[tokio::test]
    async fn the_choice_about_the_own_files_shows_at_once() {
        use versions::tests::{git_in, project};
        let p = project();
        git_in(&p.root, &["rm", "-r", "-q", "--cached", ".openidea/factory"]);
        git_in(&p.root, &["commit", "-q", "-m", "without an agreement"]);
        let paths = FactoryPaths { root: p.root.clone(), data: p.dir.path().join("data") };
        let shown = || git_in(&p.root, &["status", "--porcelain", "--untracked-files=all"]);
        let there = shown();
        assert!(there.contains(".openidea/factory/plan.md"), "{there}");
        for _ in 0..2 {
            own_files_changed(&paths, OwnFiles::KeptOut).await;
            assert_eq!(shown(), "");
        }
        own_files_changed(&paths, OwnFiles::InHistory).await;
        assert_eq!(shown(), there);
        // Where there is no repository it is only logged.
        let bare = tempfile::tempdir().unwrap();
        let paths = FactoryPaths { root: bare.path().to_path_buf(), ..paths };
        own_files_changed(&paths, OwnFiles::KeptOut).await;
    }
}
