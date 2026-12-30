//! Runs the software factories of this host's projects: opens them, does the work their changes
//! cause ([`runner`]), gives members their board tools ([`tools`]) and serves the command line
//! ([`cli`]). Works the same in the desktop app, the remote daemon and without any window.
//!
//! One process works on a factory: the one that holds its record. Others follow it and take over
//! when it ends; a scheduler without windows gives it up when an app with windows wants it.

mod brief;
mod by_hand;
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
pub(crate) mod landing;
mod looks;
mod machine;
mod made;
pub(crate) mod mirror;
pub mod models;
mod moved;
mod names;
mod notify;
pub(crate) mod on_word;
mod permit;
mod prompts;
pub mod push_check;
mod quick;
pub mod reading;
pub mod repositories;
pub mod resources;
pub(crate) mod review;
pub(crate) mod reviewing;
mod runner;
mod saved;
mod serving;
pub mod skills;
pub mod steps;
mod sub_tasks;
mod tools;
pub(crate) mod undo_start;
mod usage;
pub mod versions;
mod window;
pub mod work_history;
mod worked;
mod workspace;

use crate::Host;
use crate::project::{Project, agent_worktrees_dir, project_key};
use discovery::Discovery;
use ide_core::event::{IdeEvent, NotifyLevel};
use ide_core::{IdeError, IdeResult, IpcPath};
use ide_factory::repositories::elsewhere;
use ide_factory::{
    Actor, CleanupReceipt, Factory, FactoryAction, FactoryHost, FactoryPaths, FactoryRequest, FactorySnapshot,
    OutsideReading, OwnFiles, Proof, State, TaskState,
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
pub(crate) use workspace::{has_branch, work_branches};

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
    /// Who is at work on this computer, over all factories that are open here.
    pub(super) machine: Arc<machine::Machine>,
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
            machine: Arc::default(),
        }
    }
}

/// The folder a factory belongs to when `root` is its project or a worktree of it.
pub(crate) fn main_checkout(root: &Path) -> PathBuf {
    let root = ide_vcs::ref_state::linked_worktree_main(root).unwrap_or_else(|| root.to_path_buf());
    ide_core::canonicalize(&root).unwrap_or(root)
}

/// Every window of the project hears where the person's changes in a copy are now.
fn tell_saved(host: &Host, root: &Path, saved: &[saved::Saved]) {
    if saved.is_empty() {
        return;
    }
    let body = saved.iter().map(|s| format!("{}.", s.said())).collect::<Vec<_>>().join(" ");
    for project in host.projects().iter().filter(|p| !p.light && host.factory.home(p) == root) {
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

fn paths_of(host: &Host, root: &Path) -> FactoryPaths {
    FactoryPaths { root: root.to_path_buf(), data: store(host).join(project_key(root)) }
}

pub(crate) fn places_of(host: &Host, paths: &FactoryPaths) -> Places {
    Places {
        // As its agents have it: a session is only taken into a folder in there.
        worktrees: agent_worktrees_dir(&paths.root, || {
            let home = dirs::home_dir().unwrap_or_else(|| host.data_dir.clone());
            home.join(".openidea").join("worktrees").join(project_key(&paths.root))
        }),
        root: paths.root.clone(),
        data: paths.data.clone(),
        tag: String::new(),
    }
}

/// The versions a factory that starts over made in other repositories go under another name, as
/// [`versions::set_aside`] does it at home: the next one counts from one again. The record that names the
/// repositories is gone by now, so they are found by what the factory noted there.
fn set_aside_elsewhere(home: &Places, stamp: u64) -> IdeResult<()> {
    let made = made::read(&home.data)?;
    let there = made.branches.iter().filter(|b| b.repository.is_some()).map(|b| &b.path);
    let there = there.chain(made.copies.iter().filter(|c| c.repository.is_some()).map(|c| &c.path));
    let root_of = |path: &PathBuf| {
        let worktrees = path.parent()?;
        let name = worktrees.file_name()?.to_str()?.strip_suffix(".worktrees")?;
        Some(worktrees.with_file_name(name))
    };
    let roots: std::collections::BTreeSet<PathBuf> = there.filter_map(root_of).collect();
    let tag = names::tag_of(&home.root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
    for root in roots.into_iter().filter(|root| root.is_dir()) {
        let refs = names::refs(&Places { root: root.clone(), tag: tag.clone(), ..home.clone() });
        for name in git::text(&root, &["for-each-ref", "--format=%(refname)", &format!("{refs}/")])?.lines() {
            let rest = name.strip_prefix(refs.as_str()).unwrap_or(name);
            let object = git::text(&root, &["rev-parse", name])?;
            // It has its new name before the old one goes.
            git::text(&root, &["update-ref", &format!("{refs}-before/{stamp}{rest}"), &object])?;
            git::text(&root, &["update-ref", "-d", name, &object])?;
        }
    }
    Ok(())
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
        let own = paths_of(host, &self.home(&project));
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
        let places = running.places_of(task).await?;
        let at = places.worktrees.join(names::try_folder(&places, task, letter));
        let folder = blocking(move || git::project_folder(&places.root)).await?;
        Ok(git::in_checkout(&at, &folder))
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
        let places = running.places_of(task).await?;
        let read = move |s: &State| (undo_start::known(s), s.tasks.get(&task).and_then(|t| t.card.repository.clone()));
        let (known, repository) = running.factory.read(read).await?;
        let at = places.worktrees.join(names::try_folder(&places, task, letter));
        let saved = blocking(move || {
            let Places { root, data, worktrees, .. } = &places;
            let mut saved = Vec::new();
            for old in std::fs::read_dir(worktrees).into_iter().flatten().flatten().map(|e| e.path()) {
                let name = old.file_name().unwrap_or_default().to_string_lossy();
                if names::is_try(&places, &name) && old != at && !in_use(&old) {
                    // What the person changed while they tried it is theirs.
                    let gone = saved::keep(data, &old, &known, saved::Kind::Task).and_then(|kept| {
                        saved.extend(kept);
                        git::drop_checkout(root, &old)
                    });
                    if let Err(e) = gone {
                        tracing::warn!("factory: removing a copy to try: {}", e.message);
                    }
                }
            }
            saved.extend(saved::keep(data, &at, &known, saved::Kind::Task)?);
            made::copy_in(data, &at, true, repository.as_deref())?;
            git::detached(root, &at, &commit)?;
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

    /// Reads the record of the factory at `root` ([`main_checkout`]) without opening it: from the one
    /// that runs here, else as it is stored. `None` when the project has none or it is off.
    pub(crate) async fn glance<R: Send>(
        &self,
        host: &Host,
        root: &Path,
        f: impl FnOnce(&State) -> R + Send,
    ) -> IdeResult<Option<R>> {
        if let Some(running) = self.running(root) {
            return running.factory.read(f).await.map(Some);
        }
        Ok(Factory::look(&paths_of(host, root)).await?.map(|state| f(&state)))
    }

    /// The factory at `root` ([`main_checkout`]) for something the person asks of it from outside
    /// its project. It opens as at the start of the host, which needs no window but their trust.
    pub(crate) async fn without_window(&self, host: &Arc<Host>, root: PathBuf) -> IdeResult<(FactoryPaths, Factory)> {
        let (at, folder) = (host.clone(), root.clone());
        if !blocking(move || at.trust.window_trusted(&folder)).await? {
            return Err(IdeError::new(ide_core::error::ErrorKind::PermissionDenied, crate::project::RESTRICTED_MODE));
        }
        let paths = paths_of(host, &root);
        let running = self
            .open(host, paths.clone())
            .await?
            .ok_or_else(|| IdeError::unavailable("This project has no factory"))?;
        Ok((paths, running.factory.clone()))
    }

    pub async fn required(&self, host: &Host, window: &str) -> IdeResult<Factory> {
        self.of(host, window).await?.ok_or_else(|| IdeError::unavailable("This project has no factory"))
    }

    /// How the last look at Jira and the pull requests went.
    pub fn outside(&self, root: &Path) -> Option<OutsideReading> {
        self.running(root)?.outside()
    }

    /// The places of the window's factory in its own project; [`Places::of`] has the others.
    pub(crate) fn places(&self, host: &Host, window: &str) -> IdeResult<Places> {
        Ok(places_of(host, &self.paths(host, window)?))
    }

    /// Where each repository of a snapshot has its folders on this computer.
    pub(crate) async fn place_repositories(
        &self,
        host: &Host,
        window: &str,
        factory: &Factory,
        snapshot: &mut FactorySnapshot,
    ) -> IdeResult<()> {
        if snapshot.repositories.is_empty() {
            return Ok(());
        }
        let home = self.places(host, window)?;
        let all = factory.read(|s| home.all(s)).await?;
        for repository in &mut snapshot.repositories {
            let id = elsewhere(Some(&repository.id));
            let found = all.iter().find(|(of, _)| of.as_deref() == id).map(|(_, at)| at);
            repository.root = found.map(|at| IpcPath(at.root.clone()));
            repository.worktrees = found.map(|at| IpcPath(at.worktrees.clone()));
        }
        // Home's commands are in its files, not in the record.
        let root = home.root.clone();
        let own = blocking(move || Ok(ide_factory::files::commands(&root))).await?;
        if let Some(first) = snapshot.repositories.iter_mut().find(|r| r.home) {
            first.terms.build = own.build;
            first.terms.tests = own.tests;
        }
        Ok(())
    }

    /// Jira and the pull requests are read again at once instead of when it is their time.
    pub fn read_outside(&self, root: &Path) {
        if let Some(running) = self.running(root) {
            running.read_outside_now();
        }
    }

    /// Something changed under the design book's folder of the project at `root`, or in its `.git`.
    pub(crate) fn design_on_disk(&self, root: &Path) {
        if let Some(running) = self.running(root) {
            design::on_disk(&running);
        }
    }

    pub(crate) fn running(&self, root: &Path) -> Option<Arc<Running>> {
        self.live.lock().get(root).filter(|r| !r.is_stopped()).cloned()
    }

    /// The person saved these files in a window on `project`. A save has worked whatever becomes of this.
    pub(crate) async fn person_saved(&self, project: &Arc<Project>, paths: Vec<PathBuf>) {
        if paths.is_empty() || project.light || self.live.lock().is_empty() {
            return;
        }
        let at = project.clone();
        let Some(host) = self.host() else { return };
        let Ok(root) = blocking(move || Ok(host.factory.home(&at))).await else { return };
        let Some(running) = self.running(&root) else { return };
        // A buffer without a file has nothing to note.
        for path in paths.into_iter().filter(|p| p.is_file()) {
            if let Err(e) = running.person_saved(&path).await {
                tracing::warn!("factory: noting that the person saved {}: {}", path.display(), e.message);
            }
        }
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

    /// Accepts the open review and starts the factory; `without_tasks`, nothing begins before the person
    /// chooses or creates a task.
    pub async fn activate(&self, host: &Arc<Host>, window: &str, revision: u32, without_tasks: bool) -> IdeResult<()> {
        let paths = self.paths(host, window)?;
        {
            let _one = self.opening.lock().await;
            if self.running(&paths.root).is_some() {
                return Err(IdeError::invalid("This project already has a factory"));
            }
            undo_start::finish_cut_off(host, &paths).await?;
            Owner::claim(host, &paths)?;
            let factory = match self.discovery.accept(host, window, &paths, revision, without_tasks).await {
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
        host.factory.tell_without(host, &root);
        host.factory.left(host, &root);
        // They are made again when it reads the next time.
        reading::copies::clean(host, &root, &[]).await;
        Self::sync_boot(host).await
    }

    /// Tells the windows of a project without a factory that something of it is another one now.
    pub(crate) fn tell_without(&self, host: &Host, root: &Path) {
        for project in host.projects().iter().filter(|p| !p.light && self.home(p) == root) {
            project.sink.emit(IdeEvent::FactoryChanged { revision: 0, tasks: Vec::new(), network: false });
        }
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
        let (places, data) = (places_of(host, paths), paths.data.clone());
        host.blocking(move || {
            let stamp = now_ms() as u64;
            versions::set_aside(&places.root, stamp)?;
            set_aside_elsewhere(&places, stamp)?;
            by_hand::forget(&data)?;
            looks::forget(&data)?;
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
        let at = self.home(project);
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
        A::DesignPageAdd { .. }
            | A::DesignBuiltBySet { .. }
            | A::DesignSampleAdd { .. }
            | A::DesignPageChange { .. }
            | A::DesignPageRemove { .. }
            | A::DesignPagesOrder { .. }
            | A::DesignGroups { .. }
            | A::DesignFramesMove { .. }
            | A::DesignFrameChange { .. }
            | A::DesignFrameRemove { .. }
            | A::DesignPutBack { .. }
            | A::DesignDraw { .. }
            | A::DesignMakeTask { .. }
            | A::DesignStory { .. }
            | A::DesignApprove { .. }
            | A::DesignTakeBack { .. }
            | A::DesignHold { .. }
            | A::DesignComment { .. }
            | A::DesignReply { .. }
            | A::DesignResolve { .. }
            | A::DesignChoose { .. }
            | A::DesignMix { .. }
            | A::DesignOffer { .. }
            | A::DesignCompare { .. }
            | A::DesignAccept { .. }
            | A::DesignEntrySave { .. }
            | A::DesignEntryFrom { .. }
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

/// A running factory for tests of what is around it.
#[cfg(test)]
#[cfg_attr(not(unix), allow(dead_code))]
pub(crate) mod testing {
    use super::*;
    use ide_factory::state::{Lease, TaskRecord};
    use ide_factory::{MemberState, Role, WaitingStart};

    /// Gives the project at `root` a factory that runs in `host`, which is [`Host::shared`]. It
    /// answers and records, and starts nothing by itself.
    pub(crate) async fn running(host: &Host, root: &Path) -> Arc<Running> {
        let paths = paths_of(host, root);
        let factory = Factory::activate(paths.clone(), on_word::tests::setup()).await.unwrap();
        host.factory.adopt(host, paths, factory).unwrap()
    }

    /// Leaves a factory of the project at `root` in the store of `host` that nobody has open, its
    /// record as `f` makes it. Answers with the file of the record.
    pub(crate) async fn stored(host: &Host, root: &Path, f: impl FnOnce(&mut State) + Send) -> PathBuf {
        let paths = paths_of(host, root);
        let factory = Factory::activate(paths.clone(), on_word::tests::setup()).await.unwrap();
        let made = factory.record(|c| {
            f(c.state);
            Ok(())
        });
        made.await.unwrap();
        factory.close().await.unwrap();
        drop(factory);
        // The connection ends on a thread of its own, and only then is the file whole.
        let journal = paths.data.join(format!("{}-wal", ide_factory::store::DATABASE));
        for _ in 0..500 {
            if !journal.exists() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(!journal.exists(), "the record is still open");
        paths.data.join(ide_factory::store::DATABASE)
    }

    /// The machine was looked at, and all the cores the limits allow are in use.
    pub(crate) async fn fill(running: &Running) {
        let filled = running.factory.record(|c| {
            c.state.limits.cpu_cores = Some(1);
            c.state.usage.cpu_cores.used = 4.0;
            Ok(())
        });
        filled.await.unwrap();
        running.gate.looked(running.gate.look());
    }

    /// The starts that wait, as the window shows them.
    pub(crate) async fn queue(running: &Running) -> Vec<WaitingStart> {
        running.factory.read(|s| s.usage.queue.clone()).await.unwrap()
    }

    /// Has the Builder work on `task` in the agent session `session`, and on nothing else. Answers
    /// with its name.
    pub(crate) async fn at_work(running: &Running, session: &str, task: u32) -> String {
        let session = session.to_owned();
        let at_work = running.factory.record(move |c| {
            let builder = c.state.members.iter_mut().find(|m| m.role == Role::Builder).unwrap();
            (builder.session, builder.task) = (Some(session), Some(task));
            let name = builder.name.clone();
            for left in c.state.tasks.values_mut() {
                (left.lease, left.card.state) = (None, TaskState::NeedsYou);
            }
            let mut record = TaskRecord::new(task, "Refuse late orders", c.now_ms);
            record.card.state = TaskState::Building;
            let until_ms = c.now_ms + 3_600_000.0;
            record.lease = Some(Lease { member: name.clone(), generation: 1, until_ms });
            c.state.tasks.insert(task, record);
            c.touch(task);
            Ok(name)
        });
        at_work.await.unwrap()
    }

    /// An agent session of `member` that works on `task` in `folder`. It is idle: no agent starts.
    /// Answers with its id.
    pub(crate) async fn seated(host: &Host, running: &Arc<Running>, member: &str, task: u32, folder: &Path) -> String {
        let agents = host.automations.factory_agents(host, &running.places.root).unwrap();
        agents.attach_factory(Arc::new(tools::Seats(Arc::downgrade(running))));
        let seat = ide_agent::AgentTaskFactory {
            project: "orders".into(),
            member: member.to_owned(),
            role: "builder".into(),
            task: Some(task),
            candidate: None,
            rules: None,
        };
        let request = ide_agent::NewAgentTask {
            project_root: Some(ide_core::IpcPath(folder.to_path_buf())),
            prompt: ide_agent::AgentPrompt { text: "Refuse late orders".into(), ..Default::default() },
            provider: "claude".into(),
            isolation: ide_agent::Isolation::Local,
            idle: true,
            ..Default::default()
        };
        agents.create_member(request, "Builder".into(), seat, String::new()).await.unwrap().id
    }

    /// `member` is not on the team any more.
    pub(crate) async fn gone(running: &Running, member: &str) {
        let member = member.to_owned();
        let left = running.factory.record(move |c| {
            c.state.members.iter_mut().find(|m| m.name == member).unwrap().state = MemberState::Gone;
            Ok(())
        });
        left.await.unwrap();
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
        let wanted = format!("{own}\n[jira]\nbase_url = \"https://jira.example.org\"\nproject = \"ORD\"\n");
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

    /// A window on the project, which has a factory with task 1 and the workspaces beside it.
    async fn opened(p: &versions::tests::Project) -> (Arc<Host>, Arc<Running>) {
        let base = p.dir.path().join("host");
        std::fs::create_dir_all(&base).unwrap();
        let host = Host::new(crate::HostConfig::for_test(&base)).shared();
        host.open_project("main", &p.root).unwrap();
        let _ = host.factory.host.set(Arc::downgrade(&host));
        let paths = host.factory.paths(&host, "main").unwrap();
        let factory = Factory::activate(paths.clone(), on_word::tests::setup()).await.unwrap();
        let task = ide_factory::state::TaskRecord::new(1, "Refuse late orders", 0.0);
        let added = factory.record(move |c| {
            c.state.tasks.insert(1, task);
            Ok(())
        });
        added.await.unwrap();
        let places =
            Places { root: paths.root.clone(), data: paths.data, worktrees: p.worktrees.clone(), tag: String::new() };
        let running = Running::start(&host, factory, places, "orders".into(), false);
        host.factory.live.lock().insert(paths.root, running.clone());
        (host, running)
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn what_the_person_changed_while_they_tried_a_candidate_is_saved_as_theirs() {
        let p = versions::tests::project();
        let first = versions::tests::git_in(&p.root, &["rev-parse", "HEAD"]);
        std::fs::write(p.root.join("a.txt"), "two\n").unwrap();
        let second = versions::tests::commit(&p.root, "Refuse late orders");
        let (host, running) = opened(&p).await;
        let candidates: Vec<ide_factory::Candidate> = [("A", first), ("B", second)]
            .into_iter()
            .map(|(letter, commit)| ide_factory::Candidate {
                letter: letter.into(),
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
            })
            .collect();
        let added = running.factory.record(move |c| {
            c.state.tasks.get_mut(&1).unwrap().candidates = candidates;
            Ok(())
        });
        added.await.unwrap();

        host.factory.try_candidate(&host, "main", 1, "A", |_| false).await.unwrap();
        let tried = host.factory.trial(&host, "main", 1, "A").await.unwrap();
        assert_eq!(std::fs::read_to_string(tried.join("a.txt")).unwrap(), "one\n");
        std::fs::write(tried.join("a.txt"), "mine\n").unwrap();
        std::fs::write(tried.join("notes.txt"), "mine too\n").unwrap();
        host.factory.try_candidate(&host, "main", 1, "B", |_| false).await.unwrap();
        assert!(!tried.exists(), "one copy is left at most");
        let next = host.factory.trial(&host, "main", 1, "B").await.unwrap();
        assert_eq!(std::fs::read_to_string(next.join("a.txt")).unwrap(), "two\n");

        let saved: Vec<PathBuf> = std::fs::read_dir(running.places.data.join(saved::FOLDER))
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .filter(|folder| !folder.file_name().unwrap().to_string_lossy().starts_with('.'))
            .collect();
        assert_eq!(saved.len(), 1, "{saved:?}");
        assert_eq!(saved::Kind::of(&saved[0]), Some(saved::Kind::Task), "no clean-up takes it by itself");
        for (file, text) in [("a.txt", "mine\n"), ("notes.txt", "mine too\n")] {
            assert_eq!(std::fs::read_to_string(saved[0].join("files").join(file)).unwrap(), text);
        }
        running.halt();
        host.close_project("main");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_save_in_the_editor_makes_the_file_the_persons() {
        use crate::ops::doc;
        let p = versions::tests::project();
        let at = p.worktrees.join("factory-1");
        versions::tests::git_in(&p.root, &["worktree", "add", "-q", "-b", "factory/1", at.to_str().unwrap(), "main"]);
        let (host, running) = opened(&p).await;
        let folder = at.clone();
        let has = running.factory.record(move |c| {
            c.state.tasks.get_mut(&1).unwrap().workspace.path = Some(ide_core::IpcPath(folder));
            Ok(())
        });
        has.await.unwrap();
        let theirs = async || {
            let running = running.clone();
            blocking(move || Ok(versions::by_hand(&running, 1))).await.unwrap().into_iter().collect::<Vec<_>>()
        };
        let edit = async |file: &str| {
            let info = doc::doc_open(&host, "main", at.join(file)).await.unwrap();
            let change = ide_core::TextChange { from: 0, to: 0, insert: "mine ".into() };
            let changes = ide_core::ChangeSet { changes: vec![change] };
            doc::doc_edit(&host, "main", info.id, info.version, changes).await.unwrap();
            info.id
        };

        // Saving what the person did not change says nothing about whose it is.
        let opened = doc::doc_open(&host, "main", at.join("own.txt")).await.unwrap();
        doc::doc_save(&host, "main", opened.id).await.unwrap();
        assert!(theirs().await.is_empty());

        let id = edit("a.txt").await;
        assert!(theirs().await.is_empty(), "it is not saved yet");
        doc::doc_save(&host, "main", id).await.unwrap();
        assert_eq!(theirs().await, ["a.txt"]);
        let id = edit("own.txt").await;
        assert!(doc::doc_autosave(&host, "main", id).await.unwrap());
        assert_eq!(theirs().await, ["a.txt", "own.txt"]);
        running.halt();
        host.close_project("main");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn turning_on_writes_the_site_a_cut_off_start_noted() {
        let p = versions::tests::project();
        let base = p.dir.path().join("host");
        std::fs::create_dir_all(&base).unwrap();
        let host = Host::new(crate::HostConfig::for_test(&base)).shared();
        host.open_project("main", &p.root).unwrap();
        let paths = host.factory.paths(&host, "main").unwrap();
        let file = p.root.join(ide_workspace::workflow::FILE);
        let own = "# Ours\nversion = 1\n";
        let wanted = format!("{own}\n[jira]\nbase_url = \"https://jira.example.org\"\nproject = \"ORD\"\n");
        std::fs::write(&file, own).unwrap();

        // The start was cut off after it began the record, and then the factory was turned off.
        std::fs::create_dir_all(&paths.data).unwrap();
        made::tests::note(&paths.data, Some(own), &wanted);
        let waits = paths.data.join("site-waits");
        std::fs::write(&waits, "").unwrap();
        Factory::activate(paths.clone(), on_word::tests::setup()).await.unwrap().close().await.unwrap();
        Factory::turn_off(paths.clone()).await.unwrap();
        assert!(host.factory.of(&host, "main").await.unwrap().is_none());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), own, "one that is off writes nothing");

        host.factory.turn_on(&host, "main", false).await.unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), wanted);
        assert!(!waits.exists());
        let running = host.factory.running(&paths.root).expect("it runs");
        running.shut().await;
        host.close_project("main");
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

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_candidate_is_tried_beside_its_own_repository() {
        use resources::tests::{called, whole, works_in};
        let (p, there) = (versions::tests::project(), called("payments"));
        let commit = versions::tests::git_in(&there.root, &["rev-parse", "HEAD"]);
        let (host, running) = opened(&p).await;
        let root = there.root.clone();
        let added = running.factory.record(move |c| {
            works_in(c.state, "payments", &root);
            let task = c.state.tasks.get_mut(&1).unwrap();
            // It is under way: one that has not begun would ask for the first work there.
            task.card.state = ide_factory::TaskState::NeedsYou;
            task.card.repository = Some("payments".into());
            task.candidates = vec![ide_factory::Candidate {
                letter: "A".into(),
                round: 1,
                commit,
                base: "main".into(),
                branch: "factory/shop-1".into(),
                by: "Builder".into(),
                at_ms: 1.0,
                files: 1,
                added: 1,
                removed: 0,
                state: ide_factory::CandidateState::Passed,
                note: None,
            }];
            Ok(())
        });
        added.await.unwrap();
        let before = whole(&p);
        // Another factory has a copy to try there, and so does the person.
        let others = ["try-menu-1-A", "try-1-A"].map(|name| there.worktrees.join(name));
        others.iter().for_each(|at| std::fs::create_dir_all(at).unwrap());

        host.factory.try_candidate(&host, "main", 1, "A", |_| false).await.unwrap();
        let tried = host.factory.trial(&host, "main", 1, "A").await.unwrap();
        assert_eq!(tried, there.worktrees.join("try-shop-1-A"));
        assert!(tried.join("a.txt").exists() && others.iter().all(|at| at.is_dir()));
        assert_eq!(whole(&p), before);
        let noted = made::read(&running.places.data).unwrap().copies;
        assert_eq!(noted[0].repository.as_deref(), Some("payments"));

        // The window knows where each of them is.
        let factory = host.factory.required(&host, "main").await.unwrap();
        let mut snapshot = factory.snapshot(discovery::of_project(&host, &p.root)).await.unwrap();
        host.factory.place_repositories(&host, "main", &factory, &mut snapshot).await.unwrap();
        let at: Vec<_> = snapshot.repositories.iter().map(|r| (r.id.as_str(), r.root.clone().unwrap().0)).collect();
        assert_eq!(at, [("home", p.root.clone()), ("payments", there.root.clone())]);
        let own = ide_factory::files::commands(&p.root);
        let terms = &snapshot.repositories[0].terms;
        assert_eq!((&terms.build, &terms.tests), (&own.build, &own.tests));

        // It shows what is in there, though it is none of its own.
        let project = host.project("main").unwrap();
        for _ in 0..500 {
            if project.factory_repository_of(&there.root).is_some() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(project.factory_repository_of(&there.root), Some(there.root.clone()));
        // Tasks under way go on where new work was stopped, so it is still shown.
        let (notify, set) = (called("notify"), async |work: ide_factory::RepositoryWork, more: Option<PathBuf>| {
            let set = running.factory.record(move |c| {
                c.state.repositories[0].work = work;
                if let Some(root) = more {
                    works_in(c.state, "notify", &root);
                }
                Ok(())
            });
            set.await.unwrap();
        });
        set(ide_factory::RepositoryWork::Stopped, Some(notify.root.clone())).await;
        for _ in 0..500 {
            if project.factory_repository_of(&notify.root).is_some() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(project.factory_repository_of(&notify.root), Some(notify.root.clone()), "the change was heard");
        assert_eq!(project.factory_repository_of(&there.root), Some(there.root.clone()));
        set(ide_factory::RepositoryWork::ReadOnly, None).await;
        for _ in 0..500 {
            if project.factory_repository_of(&there.root).is_none() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(project.factory_repository_of(&there.root), None);
        running.halt();
        host.close_project("main");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_candidate_is_read_in_the_repository_of_its_task() {
        use resources::tests::{called, works_in};
        let (p, there) = (versions::tests::project(), called("payments"));
        let base = versions::tests::git_in(&there.root, &["rev-parse", "HEAD"]);
        versions::tests::git_in(&there.root, &["switch", "-q", "-c", "factory/shop-1"]);
        std::fs::write(there.root.join("refund.txt"), "twice\n").unwrap();
        let commit = versions::tests::commit(&there.root, "Refund twice");
        let (host, running) = opened(&p).await;
        let root = there.root.clone();
        let added = running.factory.record(move |c| {
            works_in(c.state, "payments", &root);
            let task = c.state.tasks.get_mut(&1).unwrap();
            task.card.repository = Some("payments".into());
            task.candidates = vec![ide_factory::Candidate {
                letter: "A".into(),
                round: 1,
                commit,
                base,
                branch: "factory/shop-1".into(),
                by: "Builder".into(),
                at_ms: 1.0,
                files: 1,
                added: 1,
                removed: 0,
                state: ide_factory::CandidateState::Passed,
                note: None,
            }];
            Ok(())
        });
        added.await.unwrap();
        use crate::ops::factory::{factory_candidate_diff, factory_coverage};
        let diff = factory_candidate_diff(&host, "main", 1, "A".into(), None).await.unwrap();
        assert!(diff.contains("refund.txt"), "{diff}");
        assert!(factory_coverage(&host, "main", 1, "A".into()).await.unwrap().is_none());
        running.halt();
        host.close_project("main");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_repository_is_added_with_what_is_in_it_and_nothing_there_is_run() {
        use crate::ops::factory::{factory_act, factory_repository_look, factory_repository_try};
        use ide_factory::{RepositorySource, RepositoryWork};
        use resources::tests::{called, whole};
        let (p, there) = (versions::tests::project(), called("payments"));
        versions::tests::git_in(&there.root, &["remote", "add", "origin", "https://git.example.com/acme/payments.git"]);
        let ran = there.dir.path().join("ran");
        let build = format!("touch '{}'", ran.display());
        let agreement = there.root.join(ide_factory::policy::AGREEMENT);
        std::fs::write(agreement.join("factory.toml"), format!("build = \"{build}\"\n")).unwrap();
        let (host, running) = opened(&p).await;
        let before = whole(&there);
        let folder = |path: &Path| RepositorySource::Folder { path: IpcPath(path.to_path_buf()) };
        let add = async |source| {
            let request = FactoryRequest {
                id: uuid::Uuid::new_v4().simple().to_string(),
                action: FactoryAction::AddRepository { source, name: None },
            };
            factory_act(&host, "main", request).await
        };

        let own = add(folder(&p.root)).await.unwrap_err();
        assert!(own.message.contains("own project"), "{own:?}");
        let found = factory_repository_look(&host, "main", ide_core::RequestId(71), folder(&there.root)).await.unwrap();
        assert_eq!((found.name.as_str(), found.branch.as_deref()), ("payments", Some("main")));
        assert_eq!(found.build.as_deref(), Some(build.as_str()));
        assert!(found.landing.is_some());

        // A folder inside names the whole of it.
        assert_eq!(add(folder(&agreement)).await.unwrap().made.as_deref(), Some("payments"));
        let known = running.factory.read(|s| s.repositories.clone()).await.unwrap();
        assert_eq!(known.len(), 1);
        let r = &known[0];
        assert_eq!(
            (r.root.clone(), r.work, r.approved_ms),
            (Some(IpcPath(there.root.clone())), RepositoryWork::ReadOnly, None)
        );
        assert_eq!(r.remote.as_deref(), Some("https://git.example.com/acme/payments.git"));
        assert_eq!((r.terms.branch.as_str(), r.terms.build.as_deref()), ("main", Some(build.as_str())));
        assert_eq!(r.trouble, found.landing);

        let id = ide_core::RequestId(72);
        let refused =
            factory_repository_try(&host, "main", id, "payments".into(), Some(build), None).await.unwrap_err();
        assert!(refused.message.contains("not trusted"), "{refused:?}");
        assert!(!ran.exists() && !there.worktrees.exists());
        assert!(!host.trust.trusted(&there.root).unwrap(), "only the approval records trust");
        assert_eq!(whole(&there), before);

        // The person moved it to where work can land, and is shown the question again.
        let azure = "https://dev.azure.com/acme/shop/_git/payments";
        versions::tests::git_in(&there.root, &["remote", "set-url", "origin", azure]);
        let newer = factory_repository_look(&host, "main", ide_core::RequestId(73), folder(&there.root)).await.unwrap();
        assert_eq!((newer.known.as_deref(), newer.landing), (Some("payments"), None));
        let (now, landing) = running
            .factory
            .read(|s| (s.repositories[0].clone(), s.book.landing.get("payments").cloned()))
            .await
            .unwrap();
        assert_eq!((now.trouble, now.remote.as_deref()), (None, Some(azure)));
        assert_eq!(landing, Some(ide_factory::RepositoryLanding::PullRequest { provider: "azureDevOps".into() }));
        running.halt();
        host.close_project("main");
    }

    #[test]
    fn starting_over_leaves_no_version_of_the_old_factory_in_another_repository() {
        use resources::tests::called;
        use versions::tests::git_in;
        let (p, there) = (versions::tests::project(), called("payments"));
        let home = Places {
            root: p.root.clone(),
            data: p.dir.path().join("data"),
            worktrees: p.worktrees.clone(),
            tag: String::new(),
        };
        std::fs::create_dir_all(&home.data).unwrap();
        let commit = git_in(&there.root, &["rev-parse", "HEAD"]);
        for name in ["refs/openidea/factory-shop/v1", "refs/openidea/factory-menu/v1", "refs/openidea/factory/v1"] {
            git_in(&there.root, &["update-ref", name, &commit]);
        }
        made::copy_in(&home.data, &there.worktrees.join("check-shop-1"), false, Some("payments")).unwrap();
        set_aside_elsewhere(&home, 7).unwrap();
        let refs = git_in(&there.root, &["for-each-ref", "--format=%(refname)", "refs/openidea/"]);
        assert_eq!(
            refs.lines().collect::<Vec<_>>(),
            ["refs/openidea/factory-menu/v1", "refs/openidea/factory-shop-before/7/v1", "refs/openidea/factory/v1"]
        );
    }
}
