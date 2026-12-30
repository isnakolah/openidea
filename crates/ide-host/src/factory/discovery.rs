//! Reads a project's history for the one review before its factory starts.
//!
//! Reading happens on this machine, source by source, and can be stopped; what was read is kept
//! in the host's private folder and continued after a restart. Until the review is accepted
//! nothing is written into the project. A project that Quipu runs is only shown ([`quipu`]).

pub(super) mod files;
mod history;
pub(crate) mod look;
mod quipu;
pub(crate) mod repository;
mod sessions;
pub(crate) mod talk;
#[cfg(test)]
mod tests;
mod trackers;
pub(crate) mod trying;

pub(super) use trackers::{MOST_OWN_PULLS, unanswered};

use super::made::{self, Made, MadeSite};
use super::resources::Places;
use super::{blocking, git};
use crate::Host;
use crate::ops::jira::SiteSource;
use crate::project::Project;
use ide_agent::{AgentConfigChoice, AgentEntry, AgentPrompt, AgentStatus, Isolation, NewAgentTask, SessionScope};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeEvent, IdeResult};
use ide_factory::setup::{
    ADDED, DocFact, Evidence, FIRST_QUESTION, LEFT_OUT, Machine, NoteFact, OFFERED, Review, Rules, TEAM_AGENT,
    TicketFact, added_path, is_left_out, is_secret_file, leaves_out, source, ticket_changes, understand,
    understanding_prompt,
};
use ide_factory::{
    BriefLine, ExternalMode, Factory, FactoryHost, FactoryKind, FactoryPaths, FactorySnapshot, FollowedFile, GitState,
    HostKind, Message, MessageKind, Setup, SetupBranch, SetupCommand, SetupEdit, SetupFile, SetupStart, SkillSource,
    Source, SourceState, engine,
};
use ide_workspace::workflow;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use trackers::Read;

const REVIEW: &str = "setup.json";
/// The setup as it was before cards were taken off its board.
const BEFORE: &str = "setup-before-cards-left.json";
const SOURCES: &str = "sources.json";
/// Present from the note of the Jira site in the list of what the factory made until the site is written.
const SITE_WAITS: &str = "site-waits";
/// Present while the factory of a project is turned off.
const OFF: &str = "off";
const UNDERSTANDING: Duration = Duration::from_secs(180);
/// The board of another tool is read again after this long.
const FRESH_MS: f64 = 60_000.0;
const MOST_CHANGES: usize = 50;

/// Prepares the setups of this host's projects.
pub struct Discovery {
    kinds: fn() -> Vec<FactoryKind>,
    /// The exact files accepting a setup writes.
    files: fn(&Path, &Setup) -> Vec<SetupFile>,
    open: Mutex<HashMap<PathBuf, Arc<Open>>>,
    boards: tokio::sync::Mutex<HashMap<PathBuf, FactorySnapshot>>,
}

/// One project's review.
struct Open {
    /// Commits of the branches whose change is finished as another commit, see [`history::copies`].
    copies: Mutex<HashSet<String>>,
    file: PathBuf,
    root: PathBuf,
    paths: FactoryPaths,
    kinds: Vec<FactoryKind>,
    files: fn(&Path, &Setup) -> Vec<SetupFile>,
    review: Mutex<Option<Review>>,
    reading: Mutex<Option<CancellationToken>>,
    /// Held while a reading is begun: a second start then finds the first one's.
    starting: tokio::sync::Mutex<()>,
    /// Stops the build and the tests that run on their own, not as part of a reading.
    trying: Mutex<CancellationToken>,
    /// Held while the copy of the project is there: there is one at a time.
    copy: tokio::sync::Mutex<()>,
    /// Stops the Lead's answers.
    answering: Mutex<CancellationToken>,
    /// Held while an answer is written, so that they come in the order of the questions.
    answer: tokio::sync::Mutex<()>,
}

/// The steps of a reading, in order.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Step {
    Branches,
    Files,
    PullRequests,
    Tickets,
    Conversations,
    Finished,
    Building,
    Testing,
}

impl Step {
    /// How much of the whole is read when `part` of this step is.
    fn share(self, part: f64) -> f64 {
        // One more than there are, so that the line is full only at the end.
        (f64::from(self as u8) + 1.0 + part.clamp(0.0, 1.0)) / 9.0
    }
}

impl Open {
    fn load(discovery: &Discovery, paths: &FactoryPaths) -> IdeResult<Self> {
        let file = paths.data.join(REVIEW);
        trying::clear_left_over(paths);
        let mut kinds = (discovery.kinds)();
        // The project's own kinds.
        for kind in ide_factory::kinds::all(&paths.root) {
            if !kinds.iter().any(|k| k.id == kind.id) {
                kinds.push(kind);
            }
        }
        let open = Self {
            copies: Mutex::default(),
            review: Mutex::new(Review::load(&file)?),
            file,
            root: paths.root.clone(),
            paths: paths.clone(),
            kinds,
            files: discovery.files,
            reading: Mutex::new(None),
            starting: tokio::sync::Mutex::default(),
            trying: Mutex::default(),
            copy: tokio::sync::Mutex::default(),
            answering: Mutex::default(),
            answer: tokio::sync::Mutex::default(),
        };
        open.settle();
        Ok(open)
    }

    /// Takes other people's tickets off the board of an older version, see [`Review::settle`]. A copy
    /// of the setup is written first, once: where it stands, nothing is taken off again, so that
    /// putting it back brings the cards back. The file is left alone when nothing has to go.
    fn settle(&self) {
        let copy = self.file.with_file_name(BEFORE);
        let kept = self.review.lock().clone().filter(Review::is_unsettled);
        let Some(mut next) = kept.filter(|_| copy.symlink_metadata().is_err()) else { return };
        let elsewhere = look::other_repositories(&self.root);
        let went =
            next.settle(&Rules { kinds: &self.kinds, files: &|setup: &Setup| self.setup_files(setup) }, &elsewhere);
        if went == 0 {
            return;
        }
        talk::left(&mut next, went, &copy);
        let copied = std::fs::read(&self.file)
            .map_err(IdeError::from)
            .and_then(|text| ide_vfs::write_atomic_private(&copy, &text).map(|_| ()));
        if let Err(e) = copied {
            tracing::warn!("setup: no copy, so nothing is taken off the board: {}", e.message);
            return;
        }
        match next.save(&self.file) {
            Ok(()) => *self.review.lock() = Some(next),
            Err(e) => {
                tracing::warn!("setup: taking cards off the board: {}", e.message);
                // Nothing went, so the next opening may try again.
                let _ = std::fs::remove_file(&copy);
            }
        }
    }

    /// The review, also after the factory started from it.
    fn setup(&self) -> Option<Setup> {
        self.review.lock().as_ref().map(|r| r.setup.clone())
    }

    /// The review as long as nothing was started from it.
    fn unaccepted(&self) -> IdeResult<Setup> {
        let setup = self.setup().ok_or_else(|| IdeError::not_found("No setup is open for this project"))?;
        if setup.accepted_ms.is_some() {
            return Err(IdeError::new(ErrorKind::OutOfSync, "The factory was already started from this review"));
        }
        Ok(setup)
    }

    /// Who the person is on GitHub, once that was read.
    fn login(&self) -> Option<String> {
        self.review.lock().as_ref().and_then(|r| r.evidence.login.clone())
    }

    fn named_tickets(&self) -> Vec<String> {
        self.review.lock().as_ref().map(|r| named_tickets(&r.evidence)).unwrap_or_default()
    }

    /// The branch the factory works from; `None` before the branches are read.
    fn branch(&self) -> Option<String> {
        let review = self.review.lock();
        let review = review.as_ref().filter(|r| !r.evidence.project.branch.is_empty())?;
        Some(review.setup.delegation.branch.clone())
    }

    /// What the branches are measured by in the reading that is under way; `None` without a commit.
    fn bases(&self) -> Option<Vec<String>> {
        let review = self.review.lock();
        let project = &review.as_ref()?.evidence.project;
        (!project.branch.is_empty()).then(|| history::bases(&project.branch, &project.here))
    }

    /// Stops everything that is under way for the review.
    fn stop(&self) {
        if let Some(cancel) = self.reading.lock().as_ref() {
            cancel.cancel();
        }
        self.trying.lock().cancel();
        self.answering.lock().cancel();
    }

    /// Changes what is shown and does not keep it: a restart begins that part again.
    fn show(&self, f: impl FnOnce(&mut Review)) {
        if let Some(review) = self.review.lock().as_mut() {
            f(review);
        }
    }

    /// Says how far the reading is.
    fn step(&self, step: Step, part: f64, words: impl Into<String>) {
        self.show(|r| {
            if r.setup.reading {
                r.setup.progress = Some(words.into());
                r.setup.share = Some(step.share(part));
                talk::doing(r, step);
            }
        });
    }

    /// The exact files accepting `setup` would write.
    fn setup_files(&self, setup: &Setup) -> Vec<SetupFile> {
        let mut files = (self.files)(&self.root, setup);
        files.extend(trackers::site_change(&self.root, setup).map(trackers::workflow_file));
        files
    }

    /// Changes the review with the rules for concluding from it, and keeps it.
    fn change<R>(&self, f: impl FnOnce(&mut Review, &Rules<'_>) -> IdeResult<R>) -> IdeResult<R> {
        let files = |setup: &Setup| self.setup_files(setup);
        let mut slot = self.review.lock();
        let mut next = slot.clone().ok_or_else(|| IdeError::not_found("No setup is open for this project"))?;
        let made = f(&mut next, &Rules { kinds: &self.kinds, files: &files })?;
        next.save(&self.file)?;
        *slot = Some(next);
        Ok(made)
    }

    /// Notes how reading a source goes. Not kept: a restart reads the source again.
    fn progress(&self, id: &str, read: u32, total: Option<u32>) {
        if let Some(s) = self.review.lock().as_mut().and_then(|r| r.source(id)) {
            s.state = SourceState::Reading;
            s.read = read;
            s.total = total;
        }
    }

    /// Whether the source still has to be read. One that failed is tried again.
    fn wanted(&self, id: &str) -> bool {
        let mut review = self.review.lock();
        review.as_mut().and_then(|r| r.source(id)).is_some_and(|s| {
            matches!(
                s.state,
                SourceState::Waiting | SourceState::Reading | SourceState::Failed | SourceState::NotSignedIn
            )
        })
    }

    fn end(
        &self,
        id: &str,
        state: SourceState,
        detail: String,
        read: u32,
        found: impl FnOnce(&mut Review),
    ) -> IdeResult<()> {
        self.change(|r, rules| {
            // Left out by the person while it was read.
            if !r.source(id).is_some_and(|s| s.state != SourceState::Skipped) {
                return Ok(());
            }
            if let Some(s) = r.source(id) {
                s.state = state;
                s.detail = detail;
                s.read = read;
                s.total = None;
                s.last_ms = Some(now_ms());
            }
            found(r);
            r.conclude(rules);
            talk::write(r);
            Ok(())
        })
    }

    /// Reads a folder or file the person added.
    fn read_added(&self, id: &str, cancel: &CancellationToken) -> IdeResult<()> {
        if !self.wanted(id) {
            return Ok(());
        }
        self.progress(id, 0, None);
        match read_text(&self.root, id, cancel) {
            Ok(text) => self.end(id, SourceState::Done, text.detail(), text.count(), |r| {
                text.put(&mut r.evidence, id);
            }),
            Err(e) => {
                if e.kind == ErrorKind::Cancelled
                    && let Some(s) = self.review.lock().as_mut().and_then(|r| r.source(id))
                {
                    s.state = SourceState::Waiting;
                }
                self.failed(id, e)
            }
        }
    }

    fn failed(&self, id: &str, e: IdeError) -> IdeResult<()> {
        if e.kind == ErrorKind::Cancelled {
            return Err(e);
        }
        self.end(id, SourceState::Failed, e.message, 0, |_| {})
    }
}

pub(super) fn now_ms() -> f64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0.0, |d| d.as_millis() as f64)
}

fn many(n: usize, one: &str, more: &str) -> String {
    if n == 1 { format!("1 {one}") } else { format!("{n} {more}") }
}

/// The machine this host runs on.
pub fn this_host(host: &Host) -> FactoryHost {
    let name = {
        #[cfg(unix)]
        {
            rustix::system::uname().nodename().to_string_lossy().split('.').next().unwrap_or_default().to_owned()
        }
        #[cfg(not(unix))]
        {
            std::env::var("COMPUTERNAME").unwrap_or_default()
        }
    };
    let here = host.local_desktop;
    FactoryHost {
        kind: if here { HostKind::ThisComputer } else { HostKind::Server },
        name: if name.is_empty() { if here { "This computer" } else { "Server" }.into() } else { name },
        connected: true,
        as_of_ms: now_ms(),
        // Limits hold every new start of the factory; no process that runs is capped.
        enforces_limits: false,
        note: None,
        uncontained: None,
        machine: None,
    }
}

/// [`this_host`] as a project finds it.
pub fn of_project(host: &Host, root: &Path) -> FactoryHost {
    FactoryHost {
        uncontained: super::confine::missing(root),
        machine: Some(super::resources::machine(root)),
        ..this_host(host)
    }
}

/// What the project and its trackers say may have changed since a review was left, so it is read
/// again. What could not be used then (no tracker, no Git, no agent) may be there now. The
/// conversations and the agent's answer stay as they are, and what the person left out stays out.
fn read_again(sources: &mut [Source], external: ExternalMode, now_ms: f64) {
    const CHANGES: [&str; 8] = [
        source::COMMITS,
        source::WORKTREES,
        source::DOCS,
        source::CHECKS,
        source::NOTES,
        source::GITHUB,
        source::JIRA,
        source::AZURE,
    ];
    if external != ExternalMode::None {
        return;
    }
    for s in sources {
        let again = match s.state {
            SourceState::Done => {
                CHANGES.contains(&s.id.as_str()) && s.last_ms.is_none_or(|read| now_ms - read > FRESH_MS)
            }
            SourceState::Skipped => !is_left_out(s),
            _ => false,
        };
        if again {
            s.state = SourceState::Waiting;
        }
    }
}

/// Has the team of the review keep to the models the account has, once that is known.
fn fit_models(host: &Arc<Host>, project: &Arc<Project>, open: Arc<Open>) {
    let (agents, sink) = (project.agents.clone(), project.sink.clone());
    super::spawn(&host.runtime.clone(), async move {
        let offer = super::models::offered(&agents, TEAM_AGENT, false).await;
        let ids = offer.models.into_iter().map(|m| m.id).collect();
        if open.unaccepted().is_err() {
            return;
        }
        let fitted = open.change(|r, rules| {
            let news = r.know_models(ids);
            if news {
                r.conclude(rules);
                talk::write(r);
            }
            Ok(news)
        });
        match fitted {
            Ok(true) => told(&sink),
            Ok(false) => {}
            Err(e) => tracing::warn!("the models of the team: {}", e.message),
        }
    });
}

impl Discovery {
    pub fn new(kinds: fn() -> Vec<FactoryKind>, files: fn(&Path, &Setup) -> Vec<SetupFile>) -> Self {
        Self { kinds, files, open: Mutex::default(), boards: tokio::sync::Mutex::default() }
    }

    fn open(&self, paths: &FactoryPaths) -> IdeResult<Arc<Open>> {
        let mut all = self.open.lock();
        if let Some(open) = all.get(&paths.root) {
            return Ok(open.clone());
        }
        let open = Arc::new(Open::load(self, paths)?);
        all.insert(paths.root.clone(), open.clone());
        Ok(open)
    }

    /// The review, continued after a restart; `None` when there is none. One that was accepted says when.
    pub fn current(&self, paths: &FactoryPaths) -> IdeResult<Option<Setup>> {
        Ok(self.open(paths)?.setup())
    }

    /// Starts reading, or goes on where an open review stopped. A new idea starts a new review.
    pub async fn start(
        &self,
        host: &Arc<Host>,
        window: &str,
        paths: &FactoryPaths,
        start: SetupStart,
    ) -> IdeResult<Setup> {
        let project = host.project(window)?;
        let elsewhere = start.host.as_deref().map(str::trim).filter(|h| !h.is_empty() && *h != this_host(host).name);
        if let Some(name) = elsewhere {
            return Err(IdeError::unavailable(format!(
                "The factory lives where the project is. Open the project on {name} to set it up there."
            )));
        }
        let machine = machine(host, window).await;
        let open = self.open(paths)?;
        let _one = open.starting.lock().await;
        if open.reading.lock().as_ref().is_some_and(|reading| reading.is_cancelled()) {
            look::until_free(|| open.reading.lock().is_some()).await?;
        }
        if open.reading.lock().is_some()
            && let Some(setup) = open.setup()
        {
            return Ok(setup);
        }
        let idea = start.idea.as_deref().map(str::trim).filter(|i| !i.is_empty());
        let goes_on = open.unaccepted().is_ok_and(|s| s.idea.is_none() && idea.is_none());
        if !goes_on {
            let mut review = Review::new(&start, of_project(host, &paths.root), machine, &open.kinds)?;
            if idea.is_none() && quipu::find(&paths.root).is_some() {
                review.setup.external = ExternalMode::Inspect;
                for s in &mut review.setup.sources {
                    s.state = SourceState::Skipped;
                    s.detail = "Quipu manages this project".into();
                }
            }
            review.save(&open.file)?;
            *open.review.lock() = Some(review);
        }
        open.change(|r, rules| {
            r.machine = machine;
            r.setup.error = None;
            // With an idea only the agent that works out what the person wants has anything to do.
            let asks = r.setup.sources.iter().any(|s| s.state == SourceState::Waiting);
            r.setup.reading = r.setup.external == ExternalMode::None && (r.setup.idea.is_none() || asks);
            r.setup.stopped = false;
            if goes_on {
                read_again(&mut r.setup.sources, r.setup.external, now_ms());
            }
            r.conclude(rules);
            talk::write(r);
            Ok(())
        })?;
        let setup = open.setup().ok_or_else(|| IdeError::internal("the setup is gone"))?;
        if setup.external == ExternalMode::None {
            fit_models(host, &project, open.clone());
        }
        if setup.reading {
            let cancel = CancellationToken::new();
            *open.reading.lock() = Some(cancel.clone());
            let (host, window, open) = (host.clone(), window.to_owned(), open.clone());
            let sink = project.sink.clone();
            super::spawn(&host.runtime.clone(), async move {
                let ended = read(&host, &window, &project, &open, &cancel).await;
                if let Err(e) = open.ended(ended) {
                    tracing::warn!("keeping the setup: {e}");
                }
                *open.reading.lock() = None;
                told(&sink);
            });
        } else {
            told(&project.sink);
        }
        Ok(setup)
    }

    /// One correction by the person. One that names what it is about counts at any revision.
    pub fn edit(&self, paths: &FactoryPaths, revision: u32, edit: SetupEdit) -> IdeResult<Setup> {
        let open = self.open(paths)?;
        open.unaccepted()?;
        let mut edit = edit;
        if let SetupEdit::AddSource { path } = &mut edit {
            *path = path.trim().trim_end_matches(['/', '\\']).to_owned();
            // Refused before it stands in the review.
            added_place(&open.root, path)?;
        }
        if let SetupEdit::SetBranch { branch } = &mut edit {
            *branch = branch.trim().to_owned();
            if git::commit_of(&open.root, &git::branch_ref(branch))?.is_none() {
                return Err(IdeError::not_found(format!("There is no branch {branch} here")));
            }
            // What is tried now would say something about the branch before.
            if open.branch().as_ref() != Some(branch) && open.setup().is_some_and(|s| !s.reading) {
                open.trying.lock().cancel();
            }
        }
        let added = match &edit {
            SetupEdit::AddSource { path } => Some(format!("{ADDED}{path}")),
            _ => None,
        };
        let setup = open.change(|r, rules| {
            edited(r, revision, edit, rules, &open.root)?;
            talk::write(r);
            Ok(r.setup.clone())
        })?;
        let Some(id) = added else { return Ok(setup) };
        // Beside a reading that is under way it stops with that one.
        let cancel = open.reading.lock().clone().unwrap_or_default();
        match open.read_added(&id, &cancel) {
            Err(e) if e.kind != ErrorKind::Cancelled => return Err(e),
            _ => {}
        }
        open.setup().ok_or_else(|| IdeError::not_found("No setup is open for this project"))
    }

    /// Stops reading, building and testing. What was read stays for the next time. The review says
    /// so at once; what was under way may take a moment to end.
    pub fn cancel(&self, paths: &FactoryPaths) -> IdeResult<()> {
        let open = self.open(paths)?;
        open.stop();
        open.show(|r| {
            // One that has just ended is whole.
            if r.setup.reading {
                r.setup.reading = false;
                r.setup.stopped = r.setup.idea.is_none();
                r.setup.progress = None;
                r.setup.share = None;
                talk::write(r);
            }
        });
        Ok(())
    }

    /// The start was undone: the review it was made from is open again, as it was.
    pub(crate) fn taken_back(&self, paths: &FactoryPaths) -> IdeResult<()> {
        let open = self.open(paths)?;
        if open.setup().is_none() {
            return Ok(());
        }
        open.change(|r, rules| {
            r.accept(None);
            r.conclude(rules);
            talk::write(r);
            Ok(())
        })
    }

    /// Accepts the review as it was read at `revision`, as a whole: the project's files and the
    /// record are written by [`Factory::activate`]. `without_tasks`: nothing is started.
    pub async fn accept(
        &self,
        host: &Arc<Host>,
        window: &str,
        paths: &FactoryPaths,
        revision: u32,
        without_tasks: bool,
    ) -> IdeResult<Factory> {
        let open = self.open(paths)?;
        let mut review = {
            let slot = open.review.lock();
            let review = slot.as_ref().ok_or_else(|| IdeError::not_found("No setup is open for this project"))?;
            if without_tasks {
                review.acceptable_without_tasks(revision)?;
            } else {
                review.acceptable(revision)?;
            }
            review.clone()
        };
        // An idea gets its repository from the start itself.
        if review.setup.idea.is_none() {
            let root = paths.root.clone();
            host.blocking(move || can_be_copied(&root)).await?;
        }
        // From here on the team builds and answers.
        open.stop();
        // The copy and the folder made for it are gone before the start notes what is there. One that
        // takes longer doesn't hold up the start, which then takes over the folder ([`note_start`]).
        let _copy = tokio::time::timeout(look::STOPPING, open.copy.lock()).await.ok();
        nothing_goes_on(&mut review);
        if review.setup.idea.is_some() {
            begin(host, paths, &review.setup).await?;
        }
        let factory = activated(paths, super::places_of(host, paths), review.setup, without_tasks).await?;
        let _ = std::fs::remove_file(paths.data.join(OFF));
        keep_sources(paths, &review.evidence.tickets)?;
        open.change(|r, _| {
            r.accept(Some(now_ms()));
            nothing_goes_on(r);
            Ok(())
        })?;
        if let Ok(project) = host.project(window) {
            told(&project.sink);
        }
        Ok(factory)
    }

    /// The board of a project another tool runs; `None` when no such tool does. `again` reads it
    /// now instead of showing a copy that is up to a minute old.
    pub async fn inspect(
        &self,
        host: &Arc<Host>,
        paths: &FactoryPaths,
        again: bool,
    ) -> IdeResult<Option<FactorySnapshot>> {
        let Some(project) = quipu::find(&paths.root) else { return Ok(None) };
        let mut boards = self.boards.lock().await;
        if let Some(known) = boards.get(&paths.root)
            && !again
            && now_ms() - known.host.as_of_ms < FRESH_MS
        {
            return Ok(Some(known.clone()));
        }
        let kind = (self.kinds)().into_iter().next().ok_or_else(|| IdeError::internal("no kinds"))?;
        let (at, root) = (this_host(host), paths.root.clone());
        let read = host
            .blocking(move || {
                let issues = quipu::read(&root, &project, &CancellationToken::new())?;
                Ok(quipu::snapshot(&project, &issues, kind, at, now_ms()))
            })
            .await;
        match read {
            Ok(board) => {
                boards.insert(paths.root.clone(), board.clone());
                Ok(Some(board))
            }
            // An older copy says from when it is.
            Err(e) => match boards.get_mut(&paths.root) {
                Some(known) => {
                    known.host.connected = false;
                    known.host.note = Some(e.message);
                    Ok(Some(known.clone()))
                }
                None => Err(e),
            },
        }
    }

    /// Reads the connected sources again. Nothing is written to them.
    pub async fn refresh(
        &self,
        host: &Arc<Host>,
        window: &str,
        paths: &FactoryPaths,
        factory: &Factory,
    ) -> IdeResult<()> {
        self.refresh_source(host, window, paths, factory, None).await
    }

    /// Reads the source `only` again, or without it every one the person did not leave out.
    pub async fn refresh_source(
        &self,
        host: &Arc<Host>,
        window: &str,
        paths: &FactoryPaths,
        factory: &Factory,
        only: Option<&str>,
    ) -> IdeResult<()> {
        const AGAIN: &[&str] =
            &[source::COMMITS, source::GITHUB, source::JIRA, source::AZURE, source::DOCS, source::NOTES];
        let known = factory.read(|s| s.sources.clone()).await?;
        let wanted: Vec<String> = match only {
            Some(id) if leaves_out(&known, id) => return Err(IdeError::unavailable(LEFT_OUT)),
            Some(id) if AGAIN.contains(&id) || known.iter().any(|s| s.id == id && added_path(id).is_some()) => {
                vec![id.into()]
            }
            Some(id) => {
                return Err(match known.iter().find(|s| s.id == id) {
                    Some(s) => IdeError::unavailable(format!("{} is only read while the factory is set up", s.title)),
                    None => IdeError::not_found(format!("There is no source {id}")),
                });
            }
            None => {
                let added = known.iter().map(|s| s.id.as_str()).filter(|id| added_path(id).is_some());
                AGAIN.iter().copied().chain(added).filter(|id| !leaves_out(&known, id)).map(str::to_owned).collect()
            }
        };
        let wants = |id: &str| wanted.iter().any(|w| w == id);
        self.refresh_local(host, paths, factory, &wanted).await?;
        if ![source::COMMITS, source::GITHUB, source::JIRA, source::AZURE].into_iter().any(wants) {
            return Ok(());
        }

        let project = host.project(window)?;
        let cancel = CancellationToken::new();
        let before = kept_sources(paths)?;
        let (root, git) = (project.root.clone(), project.git_executable());
        let stop = cancel.clone();
        let works_from = factory.read(|s| s.delegation.branch.clone()).await?;
        let (with_commits, with_github) = (wants(source::COMMITS), wants(source::GITHUB));
        let (commits, github) = host
            .blocking(move || {
                let commits = with_commits.then(|| -> IdeResult<_> {
                    let is_there = git::commit_of(&root, &git::branch_ref(&works_from))?.is_some();
                    Ok(match is_there.then_some(works_from) {
                        Some(main) => {
                            let here = history::here(&root, git.as_deref(), &main, &stop)?;
                            let bases = history::bases(&main, &here);
                            history::commits(&root, git.as_deref(), &bases, &HashSet::new(), None, &stop)?.0
                        }
                        None => Vec::new(),
                    })
                });
                let github = with_github.then(|| trackers::github(&root, &stop).map(|(read, _)| read));
                Ok((commits.map(|c| c.map_err(|e| e.message)), github))
            })
            .await?;
        let failed = |e: IdeError| Read::Failed(e.message);
        let github = github.map(|read| read.unwrap_or_else(failed));
        let jira = match wants(source::JIRA) {
            true => {
                let known = before.tickets.iter().filter(|t| t.provider == "Jira").map(|t| t.label.clone());
                let mut keys: Vec<String> = known.collect();
                let root = paths.root.clone();
                keys.extend(host.blocking(move || Ok(look::named_in_git(&root))).await?);
                Some(trackers::jira(host, window, &paths.root, &keys, false, &cancel).await.unwrap_or_else(failed))
            }
            false => None,
        };
        let azure = match wants(source::AZURE) {
            true => Some(trackers::azure(host, window, &paths.root, &cancel).await.unwrap_or_else(failed)),
            false => None,
        };

        let now = now_ms();
        let mut tickets = before.tickets.clone();
        let mut outcome = Vec::new();
        for (id, provider, read) in
            [(source::GITHUB, "GitHub", github), (source::JIRA, "Jira", jira), (source::AZURE, "Azure DevOps", azure)]
        {
            let Some(read) = read else { continue };
            let (state, detail, count) = match read {
                Read::Tickets { tickets: new, cut, .. } => {
                    let count = new.len();
                    // A shorter answer doesn't mean the older tickets are gone.
                    tickets.retain(|t| t.provider != provider || (cut && !new.iter().any(|n| n.label == t.label)));
                    tickets.extend(new);
                    (SourceState::Done, tickets_line(count, cut), count)
                }
                Read::NotUsed(why) => (SourceState::Skipped, why, 0),
                Read::NotSignedIn(why) => (SourceState::NotSignedIn, why, 0),
                Read::Failed(why) => (SourceState::Failed, why, 0),
            };
            outcome.push((id, provider, state, detail, count as u32));
        }
        let old_commit = before.newest_commit_ms;
        let first = before.read_ms.is_none();
        factory
            .record(|c| {
                let linked: Vec<(u32, String)> = c
                    .state
                    .tasks
                    .values()
                    .filter_map(|t| Some((t.card.id, t.card.external.as_ref()?.label.clone())))
                    .collect();
                for (id, provider, state, detail, count) in outcome {
                    // Left out by the person while it was read.
                    if leaves_out(&c.state.sources, id) {
                        continue;
                    }
                    let of =
                        |all: &[TicketFact]| all.iter().filter(|t| t.provider == provider).cloned().collect::<Vec<_>>();
                    // The first reading has nothing to compare with.
                    let changes = if first || state != SourceState::Done {
                        Vec::new()
                    } else {
                        ticket_changes(&of(&before.tickets), &of(&tickets), &linked, now)
                    };
                    set_source(&mut c.state.sources, id, state, detail, count, now, changes);
                }
                match &commits {
                    None => {}
                    Some(Ok(commits)) => {
                        let new = commits.iter().filter(|c| c.at_ms > old_commit).count();
                        let changes = if first || new == 0 {
                            Vec::new()
                        } else {
                            let text = many(new, "new commit", "new commits");
                            vec![BriefLine { text, task: None, message: None, at_ms: Some(now) }]
                        };
                        let detail = many(commits.len(), "commit", "commits");
                        set_source(
                            &mut c.state.sources,
                            source::COMMITS,
                            SourceState::Done,
                            detail,
                            commits.len() as u32,
                            now,
                            changes,
                        );
                    }
                    Some(Err(why)) => {
                        set_source(
                            &mut c.state.sources,
                            source::COMMITS,
                            SourceState::Failed,
                            why.clone(),
                            0,
                            now,
                            Vec::new(),
                        );
                    }
                }
                // The card shows the ticket's own state; where the card stands is the factory's.
                let mut touched = Vec::new();
                for task in c.state.tasks.values_mut() {
                    let Some(external) = &mut task.card.external else { continue };
                    if let Some(t) =
                        tickets.iter().find(|t| t.provider == external.provider && t.label == external.label)
                        && external.state.as_ref() != Some(&t.state)
                    {
                        external.state = Some(t.state.clone());
                        task.card.revision += 1;
                        touched.push(task.card.id);
                    }
                }
                touched.into_iter().for_each(|id| c.touch(id));
                Ok(())
            })
            .await?;
        let newest = commits.and_then(Result::ok).into_iter().flatten().map(|c| c.at_ms).fold(old_commit, f64::max);
        write_sources(paths, &Kept { tickets, newest_commit_ms: newest, read_ms: Some(now) })
    }

    /// Leaves the tracker `id` out of the factory that runs, or with `out` false has it read again.
    /// Reads nothing itself.
    pub async fn leave_out_source(&self, factory: &Factory, id: String, out: bool) -> IdeResult<()> {
        factory.record(move |c| engine::sources::set_left_out(c, &id, out)).await
    }

    /// The documents, the notes in the code and what the person added, compared with what was read before.
    async fn refresh_local(
        &self,
        host: &Arc<Host>,
        paths: &FactoryPaths,
        factory: &Factory,
        wanted: &[String],
    ) -> IdeResult<()> {
        let ids: Vec<String> = wanted
            .iter()
            .filter(|id| [source::DOCS, source::NOTES].contains(&id.as_str()) || added_path(id).is_some())
            .cloned()
            .collect();
        if ids.is_empty() {
            return Ok(());
        }
        let open = self.open(paths)?;
        let before = open.review.lock().as_ref().map(|r| r.evidence.clone());
        let root = paths.root.clone();
        let read = host
            .blocking(move || {
                let cancel = CancellationToken::new();
                Ok(ids
                    .into_iter()
                    .map(|id| {
                        let read = read_text(&root, &id, &cancel);
                        (id, read)
                    })
                    .collect::<Vec<_>>())
            })
            .await?;
        let now = now_ms();
        let mut after = before.clone().unwrap_or_default();
        let mut outcome = Vec::new();
        for (id, read) in read {
            match read {
                Ok(text) => {
                    let line = |text: String| BriefLine { text, task: None, message: None, at_ms: Some(now) };
                    // Without an earlier reading everything would look new.
                    let changes =
                        before.as_ref().map(|b| text.new_since(b)).unwrap_or_default().into_iter().map(line).collect();
                    outcome.push((id.clone(), SourceState::Done, text.detail(), text.count(), changes));
                    text.put(&mut after, &id);
                }
                Err(e) => outcome.push((id, SourceState::Failed, e.message, 0, Vec::new())),
            }
        }
        factory
            .record(|c| {
                for (id, state, detail, count, changes) in outcome {
                    set_source(&mut c.state.sources, &id, state, detail, count, now, changes);
                }
                Ok(())
            })
            .await?;
        if before.is_some() {
            open.change(|r, _| {
                r.evidence = after;
                Ok(())
            })?;
        }
        Ok(())
    }
}

impl Open {
    /// The reading is over, as far as it came.
    fn ended(&self, ended: IdeResult<()>) -> IdeResult<()> {
        self.change(|r, rules| {
            r.setup.reading = false;
            r.setup.progress = None;
            r.setup.share = None;
            // One that was asked for on its own goes on.
            if self.copy.try_lock().is_ok() {
                r.facts().nothing_runs();
            }
            for s in r.setup.sources.iter_mut().filter(|s| s.state == SourceState::Reading) {
                s.state = SourceState::Waiting;
            }
            match ended {
                // Also when the person stopped it too late.
                Ok(()) => r.setup.stopped = false,
                Err(e) => {
                    // Half of it is no plan to start from.
                    r.setup.stopped = r.setup.idea.is_none();
                    if e.kind != ErrorKind::Cancelled {
                        r.setup.error = Some(e.message);
                    }
                }
            }
            r.conclude(rules);
            talk::write(r);
            Ok(())
        })
    }
}

/// Every task begins with a copy of a commit, so without one the team could not begin.
fn can_be_copied(root: &Path) -> IdeResult<()> {
    let commit = history::main_branch(root, None, &CancellationToken::new())?.is_some();
    match look::git_state(root, commit) {
        GitState::Ready => Ok(()),
        GitState::NoRepository => {
            Err(IdeError::unavailable("The project is not in Git yet. Create a repository first."))
        }
        GitState::NoCommit => Err(IdeError::unavailable("Nothing is committed yet. Make the first commit first.")),
    }
}

/// The factory starts: no command is running and no answer is being written for the review any more.
fn nothing_goes_on(r: &mut Review) {
    r.setup.talk.retain(|l| !l.pending);
    if let Some(facts) = &mut r.setup.facts {
        facts.nothing_runs();
    }
}

/// Makes one correction with what the host knows about it: a followed file's lines, and the talk
/// that goes with the answer to the Lead's question.
fn edited(r: &mut Review, revision: u32, mut edit: SetupEdit, rules: &Rules<'_>, root: &Path) -> IdeResult<()> {
    let mut followed = None;
    if let SetupEdit::Follow { path, on: true } = &mut edit {
        *path = path.trim().trim_end_matches(['/', '\\']).to_owned();
        // A skill the person takes back has no path in the project.
        let back = r.edits.iter().any(|e| matches!(e, SetupEdit::Follow { path: p, on: false } if p == path));
        if !back {
            let real = added_place(root, path)?;
            // The team works in copies of the project and finds only what is in it.
            if !ide_core::canonicalize(root).is_ok_and(|root| real.starts_with(root)) {
                return Err(IdeError::invalid("The team can only follow what is in the project"));
            }
            let found = files::followed(root, path);
            followed =
                Some(found.ok_or_else(|| IdeError::invalid(format!("{path} is not a text file and not a folder")))?);
        }
    }
    let answer = match &edit {
        SetupEdit::AnswerQuestion { line, text } => {
            let asks = |l: &&ide_factory::SetupLine| l.id == *line && l.question.as_deref() == Some(FIRST_QUESTION);
            r.setup.talk.iter().find(asks).map(|_| text.trim().to_owned())
        }
        SetupEdit::Answer { question, option } if question == FIRST_QUESTION => {
            let asked = r.setup.questions.iter().find(|q| q.id == *question);
            asked.and_then(|q| q.options.get(*option as usize)).cloned()
        }
        _ => None,
    };
    r.edit(revision, edit, rules)?;
    if let Some(file) = followed {
        r.facts().follow(file);
    }
    if let Some(answer) = answer {
        talk::answered(r, &answer);
    }
    Ok(())
}

/// Starts the factory. The Jira site goes into the workflow file in two steps: what will be written
/// and what the file held is noted first, so that undoing the start takes out exactly that, also
/// when the app ends between the two. [`finish_site`] does the second step, then or at the next open.
async fn activated(paths: &FactoryPaths, places: Places, mut setup: Setup, without_tasks: bool) -> IdeResult<Factory> {
    let read = setup.clone();
    let (site, held) = blocking(move || {
        let site = trackers::site_change(&places.root, &read);
        let held = note_start(&places, site.clone())?;
        Ok((site, held))
    })
    .await?;
    // The file may have changed since the review was read.
    setup.files.retain(|f| f.path != workflow::FILE);
    setup.files.extend(site.map(trackers::workflow_file));
    let started = if without_tasks {
        Factory::activate_without_tasks(paths.clone(), setup).await
    } else {
        Factory::activate(paths.clone(), setup).await
    };
    match &started {
        Ok(factory) => finish_site(paths, factory).await,
        // Then the list is that of the factory that is there.
        Err(e) if e.kind == ErrorKind::AlreadyExists => {
            let data = paths.data.clone();
            if let Err(e) = blocking(move || put_back(&data, held)).await {
                tracing::warn!("factory: the list of what the factory made: {}", e.message);
            }
        }
        Err(_) => {}
    }
    started
}

/// What was there before a start noted anything.
struct Held {
    list: Option<Vec<u8>>,
    waits: bool,
}

/// Notes what undoing the start has to know, before anything of the start is there.
fn note_start(places: &Places, site: Option<MadeSite>) -> IdeResult<Held> {
    std::fs::create_dir_all(&places.data)?;
    let held = note_site(&places.data, site)?;
    made::begin(places)?;
    // The setup's copy that is still there made the folder of the copies: it goes with an undo.
    if trying::made_folder(&places.data) {
        write_list(&places.data, &Made { folder: true, ..made::read(&places.data)? })?;
    }
    Ok(held)
}

/// Notes `site` in the list of what the factory makes, and that it still has to be written.
fn note_site(data: &Path, site: Option<MadeSite>) -> IdeResult<Held> {
    let list = data.join(made::FILE);
    let text = match std::fs::read(&list) {
        Ok(text) => Some(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(e.into()),
    };
    let held = Held { list: text, waits: data.join(SITE_WAITS).exists() };
    let waits = site.is_some();
    if waits || held.list.is_some() {
        // The start begins a new list, whatever an earlier factory left.
        std::fs::create_dir_all(data)?;
        write_list(data, &Made { site, ..made::read(data).unwrap_or_default() })?;
    }
    site_waits(data, waits)?;
    Ok(held)
}

fn write_list(data: &Path, made: &Made) -> IdeResult<()> {
    let text = serde_json::to_vec_pretty(made).map_err(|e| IdeError::internal(e.to_string()))?;
    ide_vfs::write_atomic_private(&data.join(made::FILE), &text).map(drop)
}

fn put_back(data: &Path, held: Held) -> IdeResult<()> {
    let list = data.join(made::FILE);
    match held.list {
        Some(text) => ide_vfs::write_atomic_private(&list, &text).map(drop)?,
        None => gone(&list)?,
    }
    site_waits(data, held.waits)
}

fn site_waits(data: &Path, waits: bool) -> IdeResult<()> {
    let mark = data.join(SITE_WAITS);
    if waits { ide_vfs::write_atomic_private(&mark, b"").map(drop) } else { gone(&mark) }
}

fn gone(file: &Path) -> IdeResult<()> {
    match std::fs::remove_file(file) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// Writes the Jira site a start noted and did not come to write, before the factory's work begins.
/// A workflow file that changed since the note stays, and the person is told once what to add.
/// What fails is tried again at the next open.
pub(super) async fn finish_site(paths: &FactoryPaths, factory: &Factory) {
    // Another process that has the factory does it.
    if !paths.data.join(SITE_WAITS).exists() || !factory.is_writer().await {
        return;
    }
    let done = async {
        let at = paths.clone();
        if let Some(text) = blocking(move || write_site(&at.root, &at.data)).await? {
            factory
                .record(move |c| {
                    if c.state.book.said.insert(SITE_WAITS.into(), String::new()).is_none() {
                        let notice = notice(&text, c.now_ms);
                        c.state.messages.push(notice);
                    }
                    Ok(())
                })
                .await?;
        }
        let data = paths.data.clone();
        blocking(move || site_waits(&data, false)).await
    };
    let done: IdeResult<()> = done.await;
    if let Err(e) = done {
        tracing::warn!("factory: the Jira site in the workflow file: {}", e.message);
    }
}

/// Writes what was noted when the file still holds what it held then, and below what the person
/// wrote. Otherwise it answers what the person has to know, if anything.
fn write_site(root: &Path, data: &Path) -> IdeResult<Option<String>> {
    let Some(site) = made::read(data)?.site else { return Ok(None) };
    // One that can't be read as text is not as it was.
    let now = match made::workflow_file(root) {
        Err(e) if e.kind != ErrorKind::InvalidInput => return Err(e),
        now => now.ok(),
    };
    let path = root.join(workflow::FILE);
    if now.as_ref() == Some(&site.before) {
        if let Some(folder) = path.parent() {
            std::fs::create_dir_all(folder)?;
        }
        return ide_vfs::write_atomic(&path, site.text.as_bytes()).map(|_| None);
    }
    let named = |text: &str| workflow::Workflow::parse(text).is_ok_and(|w| w.jira.is_some());
    if now.as_ref().and_then(Option::as_deref).is_some_and(named) {
        return Ok(None);
    }
    let Some((_, lines)) = site.text.rsplit_once("\n[jira]\n") else { return Ok(None) };
    let start = if now == Some(None) { format!("version = {}\n\n", workflow::VERSION) } else { String::new() };
    Ok(Some(format!(
        "The Jira site was not added to {}, because the file changed before that was done. Until it is \
         there, the board reads no tickets from Jira. Add this at the end of the file:\n\n```toml\n{start}[jira]\n{}\n```",
        workflow::FILE,
        lines.trim_end()
    )))
}

/// A message of the factory in the talk with the Lead that asks nobody for anything.
fn notice(text: &str, at_ms: f64) -> Message {
    Message {
        id: uuid::Uuid::new_v4().simple().to_string(),
        task: None,
        kind: MessageKind::Notice,
        author: "Factory".into(),
        text: text.into(),
        at_ms,
        edited_ms: None,
        earlier: Vec::new(),
        reply_to: None,
        round: None,
        candidate: None,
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

/// The Jira tickets that the commits and branches read so far name. What only a conversation names
/// may be other work of the person's.
fn named_tickets(e: &Evidence) -> Vec<String> {
    let mut keys: Vec<String> = e.commits.iter().flat_map(|c| &c.refs).cloned().collect();
    let branches = e.branches.iter().map(|b| &b.name).chain(e.tickets.iter().filter_map(|t| t.branch.as_ref()));
    keys.extend(branches.flat_map(|name| trackers::branch_keys(name)));
    keys.retain(|key| ide_jira::is_issue_key(key));
    keys
}

fn told(sink: &ide_core::SharedSink) {
    sink.emit(IdeEvent::FactoryChanged { revision: 0, tasks: Vec::new(), network: false });
}

#[allow(clippy::too_many_arguments)]
fn set_source(
    all: &mut Vec<ide_factory::Source>,
    id: &str,
    state: SourceState,
    detail: String,
    read: u32,
    now: f64,
    mut changes: Vec<BriefLine>,
) {
    let at = all.iter().position(|s| s.id == id).unwrap_or_else(|| {
        all.push(ide_factory::setup::waiting(id));
        all.len() - 1
    });
    let s = &mut all[at];
    s.state = state;
    s.detail = detail;
    s.read = read;
    s.total = None;
    // A failed try doesn't count as reading it.
    if state == SourceState::Done {
        s.last_ms = Some(now);
    }
    changes.append(&mut s.changes);
    changes.truncate(MOST_CHANGES);
    s.changes = changes;
}

// ---------------------------------------------------------------------------------------------
// Turning it off

/// Whether the project's factory was turned off here ([`Factory::turn_off`]).
pub fn is_off(paths: &FactoryPaths) -> bool {
    paths.data.join(OFF).exists()
}

// ---------------------------------------------------------------------------------------------
// What the last reading saw

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Kept {
    tickets: Vec<TicketFact>,
    newest_commit_ms: f64,
    read_ms: Option<f64>,
}

fn kept_sources(paths: &FactoryPaths) -> IdeResult<Kept> {
    match std::fs::read(paths.data.join(SOURCES)) {
        // Only what changed since can't be said then.
        Ok(text) => Ok(serde_json::from_slice(&text).unwrap_or_default()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Kept::default()),
        Err(e) => Err(e.into()),
    }
}

fn write_sources(paths: &FactoryPaths, kept: &Kept) -> IdeResult<()> {
    let text = serde_json::to_vec(kept).map_err(|e| IdeError::internal(e.to_string()))?;
    std::fs::create_dir_all(&paths.data)?;
    ide_vfs::write_atomic_private(&paths.data.join(SOURCES), &text).map(|_| ())
}

fn keep_sources(paths: &FactoryPaths, tickets: &[TicketFact]) -> IdeResult<()> {
    write_sources(paths, &Kept { tickets: tickets.to_vec(), newest_commit_ms: now_ms(), read_ms: Some(now_ms()) })
}

// ---------------------------------------------------------------------------------------------
// Reading

async fn machine(host: &Arc<Host>, window: &str) -> Machine {
    const GB: f64 = 1_073_741_824.0;
    let metrics = crate::ops::host_metrics::host_metrics(host, window, false).await.ok();
    Machine {
        cores: metrics.as_ref().map(|m| m.cpu_cores).filter(|c| *c > 0),
        memory_gb: metrics.as_ref().and_then(|m| m.memory_total_bytes).map(|b| b as f64 / GB),
        free_disk_gb: metrics.as_ref().and_then(|m| m.disk_available_bytes).map(|b| b as f64 / GB),
        now_ms: now_ms(),
    }
}

/// Reads every wanted source, then builds and tests a copy. A source that fails says so and the
/// others go on.
async fn read(
    host: &Arc<Host>,
    window: &str,
    project: &Arc<Project>,
    open: &Arc<Open>,
    cancel: &CancellationToken,
) -> IdeResult<()> {
    if open.setup().is_some_and(|s| s.idea.is_some()) {
        return understanding(project, open, cancel).await;
    }
    let git = project.git_executable();
    let trackers = {
        let (o, stop, git, sink) = (open.clone(), cancel.clone(), git.clone(), project.sink.clone());
        let (at, window) = (host.clone(), window.to_owned());
        host.blocking(move || {
            let tell = || told(&sink);
            read_branches(&o, git.as_deref(), &stop, &tell)?;
            read_files(&o, &stop, &tell)?;
            run_configurations(&o, &at, &window)?;
            tell();
            Ok(look::trackers(&o.root))
        })
        .await?
    };
    let uses = |name: &str| trackers.iter().any(|t| t == name);

    if open.wanted(source::GITHUB) {
        if uses("GitHub") {
            open.step(Step::PullRequests, 0.0, "Issues and pull requests on GitHub");
        }
        open.progress(source::GITHUB, 0, None);
        told(&project.sink);
        let (root, stop) = (open.root.clone(), cancel.clone());
        let (read, login) = match host.blocking(move || trackers::github(&root, &stop)).await {
            Ok((read, login)) => (Ok(read), login),
            Err(e) => (Err(e), None),
        };
        took(open, source::GITHUB, read)?;
        if login.is_some() {
            open.change(|r, _| {
                // Left out by the person while it was read.
                if r.source(source::GITHUB).is_some_and(|s| s.state != SourceState::Skipped) {
                    r.evidence.login = login;
                }
                Ok(())
            })?;
        }
        told(&project.sink);
    }
    if open.wanted(source::AZURE) {
        if uses("Azure DevOps") {
            open.step(Step::PullRequests, 0.5, "Pull requests in Azure DevOps");
        }
        open.progress(source::AZURE, 0, None);
        told(&project.sink);
        took(open, source::AZURE, trackers::azure(host, window, &open.root, cancel).await)?;
        told(&project.sink);
    }
    // The person's own site says nothing about this project until a branch or a commit names a
    // ticket, and the commits are read last.
    let site = trackers::jira_site(host, window).await.ok().flatten();
    let later = site == Some(SiteSource::Saved) && open.named_tickets().is_empty();
    if !later {
        read_jira(host, window, project, open, site.is_some(), cancel).await?;
    }
    {
        let (o, stop, sink) = (open.clone(), cancel.clone(), project.sink.clone());
        let (agents, homes) = (project.agents.clone(), sessions::Homes::find(dirs::home_dir()));
        host.blocking(move || {
            let tell = || told(&sink);
            read_sessions(&o, git.as_deref(), &homes, &stop, &tell, || own_and_external(&agents))?;
            read_finished(&o, git.as_deref(), &stop, &tell)
        })
        .await?;
    }
    if later {
        read_jira(host, window, project, open, false, cancel).await?;
    }
    let tell = || told(&project.sink);
    let tried = async {
        let tried = trying::while_reading(open, cancel, &tell).await;
        // The agent may still be at it.
        open.step(Step::Testing, 0.5, "Writing the plan");
        tell();
        tried
    };
    let (tried, understood) = tokio::join!(tried, understanding(project, open, cancel));
    tried.and(understood)
}

/// `steps`: whether the line of the reading says so.
async fn read_jira(
    host: &Arc<Host>,
    window: &str,
    project: &Arc<Project>,
    open: &Open,
    steps: bool,
    cancel: &CancellationToken,
) -> IdeResult<()> {
    if !open.wanted(source::JIRA) {
        return Ok(());
    }
    if steps {
        open.step(Step::Tickets, 0.0, "Jira tickets");
    }
    open.progress(source::JIRA, 0, None);
    told(&project.sink);
    let mut keys = open.named_tickets();
    let added = {
        let review = open.review.lock();
        let review = review.as_ref().filter(|r| r.has_added(source::JIRA));
        if let Some(r) = review.filter(|_| keys.is_empty()) {
            // The person added it, so what they spoke of here says which of its projects.
            keys.extend(r.evidence.sessions.iter().flat_map(|s| &s.refs).cloned());
            keys.retain(|key| ide_jira::is_issue_key(key));
        }
        review.is_some()
    };
    let read = trackers::jira(host, window, &open.root, &keys, added, cancel).await;
    if let Ok(Read::Tickets { tickets, total: Some(total), .. }) = &read
        && steps
    {
        let shown = tickets.iter().filter(|t| t.open).count() as u32;
        open.step(Step::Tickets, 1.0, format!("Jira tickets, {shown} of {}", (*total).max(shown)));
    }
    took(open, source::JIRA, read)?;
    told(&project.sink);
    Ok(())
}

/// Lets an agent say what the findings mean.
async fn understanding(project: &Arc<Project>, open: &Arc<Open>, cancel: &CancellationToken) -> IdeResult<()> {
    if !open.wanted(source::AGENT) {
        return Ok(());
    }
    open.progress(source::AGENT, 0, None);
    told(&project.sink);
    let prompt = {
        let review = open.review.lock();
        review.as_ref().map(|r| understanding_prompt(r, &open.kinds)).unwrap_or_default()
    };
    match ask_agent(project, &open.root, prompt, cancel).await {
        Ok((name, answer)) => open.change(|r, rules| {
            let (state, detail) = match understand(&answer, &r.evidence, &r.setup.found) {
                Ok(understood) => {
                    r.understood = understood;
                    (SourceState::Done, format!("{name} read the findings. Only what they back up is used."))
                }
                Err(_) => (
                    SourceState::Failed,
                    format!("{name}'s answer could not be used. The cards come from the records alone."),
                ),
            };
            if let Some(s) = r.source(source::AGENT) {
                s.state = state;
                s.detail = detail;
                s.last_ms = Some(now_ms());
            }
            r.conclude(rules);
            Ok(())
        }),
        Err(e) if e.kind == ErrorKind::Cancelled => Err(e),
        Err(e) => open.end(
            source::AGENT,
            // Both are tried again with the next start.
            if e.kind == ErrorKind::NotFound { SourceState::Skipped } else { SourceState::Failed },
            format!(
                "{}. {}",
                e.message.trim_end_matches('.'),
                if open.setup().is_some_and(|s| s.idea.is_some()) {
                    "The goal is your sentence as it is. Edit the plan to say it in more lines."
                } else {
                    "Titles come from commits and tickets as they are, and who uses it is not worked out."
                }
            ),
            0,
            |_| {},
        ),
    }
}

fn tickets_line(count: usize, cut: bool) -> String {
    let line = many(count, "ticket", "tickets");
    if cut { format!("{line}, the newest ones. Older ones were not read.") } else { line }
}

/// What the tickets of a tracker say they come from.
fn provider(id: &str) -> &'static str {
    match id {
        source::GITHUB => "GitHub",
        source::JIRA => "Jira",
        _ => "Azure DevOps",
    }
}

/// Those of `before` that are on the board and may still be there after a cut answer `now`: it
/// does not name them. With no answer for a tracker at all, that is every one of them.
fn left_over(before: &[TicketFact], provider: &str, now: &[TicketFact]) -> Vec<TicketFact> {
    let is_left = |t: &&TicketFact| {
        let read = |n: &&TicketFact| n.repository() == t.repository();
        t.provider == provider
            && t.is_shown()
            && (now.is_empty() || now.iter().any(|n| read(&n)))
            && !now.iter().any(|n| read(&n) && n.label == t.label)
    };
    before.iter().filter(is_left).cloned().collect()
}

fn took(open: &Open, id: &str, read: IdeResult<Read>) -> IdeResult<()> {
    match read {
        Ok(Read::Tickets { tickets, cut, total }) => {
            open.end(id, SourceState::Done, tickets_line(tickets.len(), cut), tickets.len() as u32, |r| {
                // What a cut answer leaves out may still be there.
                let left: Vec<TicketFact> =
                    if cut { left_over(&r.evidence.tickets, provider(id), &tickets) } else { Vec::new() };
                r.evidence.forget(id);
                r.evidence.tickets.extend(tickets);
                r.evidence.tickets.extend(left);
                count(r, id, total);
            })
        }
        Ok(Read::NotUsed(why)) => {
            // An earlier reading may have taken tickets of other work from it.
            let foreign = why == OFFERED;
            open.end(id, SourceState::Skipped, why, 0, |r| {
                if foreign {
                    r.forget(id);
                }
            })
        }
        Ok(Read::NotSignedIn(why)) => open.end(id, SourceState::NotSignedIn, why, 0, |_| {}),
        Ok(Read::Failed(why)) => open.end(id, SourceState::Failed, why, 0, |_| {}),
        Err(e) => open.failed(id, e),
    }
}

/// Counts the tickets of the source `id`, the person's and those of others. `total`: all open ones
/// the tracker has for the project.
fn count(r: &mut Review, id: &str, total: Option<u32>) {
    let tickets = std::mem::take(&mut r.evidence.tickets);
    r.facts().count_tickets(provider(id), &tickets, total);
    r.evidence.tickets = tickets;
}

/// Folders that hold keys and sign-ins, whatever their files are called.
const SECRET_FOLDERS: &[&str] =
    &[".ssh", ".gnupg", ".aws", ".azure", ".kube", ".docker", ".password-store", "Keychains"];

/// Where an added source is: in the project, or anywhere on this machine that holds no secrets.
fn added_place(root: &Path, path: &str) -> IdeResult<PathBuf> {
    let home = dirs::home_dir();
    let given = match (path.strip_prefix("~/"), &home) {
        (Some(rest), Some(home)) => home.join(rest),
        _ => root.join(path),
    };
    let real =
        ide_core::canonicalize(&given).map_err(|e| IdeError::not_found(format!("{path} can't be opened: {e}")))?;
    let secret = real.components().any(|c| SECRET_FOLDERS.iter().any(|s| c.as_os_str() == *s));
    if secret || is_secret_file(&real.to_string_lossy()) {
        return Err(IdeError::invalid(format!("{path} may hold secrets, so it is not read")));
    }
    let whole = |of: &Path| of == real.as_path();
    if real.parent().is_none() || home.and_then(|h| ide_core::canonicalize(&h).ok()).is_some_and(|h| whole(&h)) {
        return Err(IdeError::invalid("Pick a folder inside it. All of it is too much to read"));
    }
    if ide_core::canonicalize(root).is_ok_and(|r| whole(&r)) {
        return Err(IdeError::invalid("The project itself is read already"));
    }
    Ok(real)
}

/// Documents and notes of one source.
#[derive(Default)]
struct TextRead {
    docs: Vec<DocFact>,
    notes: Vec<NoteFact>,
    /// Files that were not read, and why.
    left: Vec<String>,
}

impl TextRead {
    fn count(&self) -> u32 {
        (self.docs.len() + self.notes.len()) as u32
    }

    fn detail(&self) -> String {
        let mut out =
            format!("{}, {}", many(self.docs.len(), "document", "documents"), many(self.notes.len(), "note", "notes"));
        for left in &self.left {
            out.push_str(&format!(". {left}"));
        }
        out
    }

    /// Open items and notes that `before` did not have.
    fn new_since(&self, before: &Evidence) -> Vec<String> {
        let mut out = Vec::new();
        for d in &self.docs {
            let old = before.docs.iter().find(|o| o.path == d.path && o.from == d.from);
            let new = d.open.iter().filter(|item| old.is_none_or(|o| !o.open.contains(item)));
            out.extend(new.map(|item| format!("{} now lists: {item}", d.path)));
            let done = old.into_iter().flat_map(|o| &o.open).filter(|item| d.done.contains(item));
            out.extend(done.map(|item| format!("{} now says it is done: {item}", d.path)));
        }
        let new = self
            .notes
            .iter()
            .filter(|n| !before.notes.iter().any(|o| o.path == n.path && o.text == n.text && o.from == n.from));
        out.extend(new.map(|n| format!("New note in {}: {}", n.path, n.text)));
        out
    }

    fn put(self, e: &mut Evidence, id: &str) {
        e.forget(id);
        e.docs.extend(self.docs);
        e.notes.extend(self.notes);
    }
}

/// Reads the documents or notes of `id`; an added source has both. Nothing is written anywhere.
fn read_text(root: &Path, id: &str, cancel: &CancellationToken) -> IdeResult<TextRead> {
    let mut out = TextRead::default();
    let (root, listing) = match added_path(id) {
        Some(path) => {
            let place = added_place(root, path)?;
            if place.is_dir() {
                let listing = files::list(&place, cancel)?;
                (place, listing)
            } else {
                let name = place.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                let folder = place.parent().map(Path::to_path_buf).unwrap_or_default();
                (folder, files::Listing { paths: vec![name], ..Default::default() })
            }
        }
        None => (root.to_path_buf(), files::list(root, cancel)?),
    };
    if id != source::NOTES {
        let (docs, left) = files::docs(&root, &listing, cancel)?;
        out.docs = docs;
        if left > 0 {
            out.left.push(format!("{left} more documents were not read"));
        }
    }
    if id != source::DOCS {
        let (notes, unread) = files::notes(&root, &listing, |_, _| {}, cancel)?;
        out.notes = notes;
        if unread > 0 || listing.cut {
            out.left.push(format!("{} not read because of size", many(unread, "file was", "files were")));
        }
    }
    if listing.secrets > 0 {
        out.left.push(format!("{} with secrets left closed", many(listing.secrets, "file", "files")));
    }
    if added_path(id).is_some() {
        out.docs.iter_mut().for_each(|d| d.from = id.into());
        out.notes.iter_mut().for_each(|n| n.from = id.into());
    }
    Ok(out)
}

/// The main branch, the one the person works on, and every local one, the newest first.
pub fn local_branches(root: &Path) -> IdeResult<(Option<String>, Option<String>, Vec<String>)> {
    let cancel = CancellationToken::new();
    let main = history::main_branch(root, None, &cancel)?;
    let here = history::here(root, None, "", &cancel)?;
    let all = history::git(
        root,
        None,
        &["for-each-ref", "--sort=-committerdate", "--format=%(refname:lstrip=2)", "refs/heads/"],
        &cancel,
    )?;
    let all: Vec<String> = all.lines().map(str::to_owned).collect();
    // The main one can be on the remote only.
    let (main, here) = (main.filter(|b| all.contains(b)), Some(here).filter(|b| all.contains(b)));
    Ok((main, here, all))
}

/// The branches and the checkouts: what is under way.
fn read_branches(open: &Open, git: Option<&Path>, cancel: &CancellationToken, tell: &dyn Fn()) -> IdeResult<()> {
    let root = open.root.as_path();
    open.step(Step::Branches, 0.0, "Branches and worktrees");
    tell();
    // What was chosen, or read before, stays; only a first reading proposes. It may be gone, though.
    let kept = open.review.lock().as_ref().and_then(|r| {
        let read = Some(r.evidence.project.branch.as_str()).filter(|b| !b.is_empty());
        r.chosen_branch().or(read).map(str::to_owned)
    });
    let kept = match kept {
        Some(name) => git::commit_of(root, &git::branch_ref(&name))?.map(|_| name),
        None => None,
    };
    let branch = match kept {
        Some(name) => Some(name),
        None => history::proposed_branch(root, git, cancel)?,
    };
    let state = look::git_state(root, branch.is_some());
    let here = match &branch {
        Some(main) => history::here(root, git, main, cancel)?,
        None => String::new(),
    };
    let known = match (&branch, history::main_branch(root, git, cancel)?) {
        (Some(branch), Some(main)) => {
            let than = if here == *branch { &main } else { branch };
            let ahead = history::ahead(root, git, than, &here, cancel)?;
            Some(SetupBranch { main, here: here.clone(), ahead })
        }
        _ => None,
    };
    let branches = match &branch {
        Some(main) if open.wanted(source::COMMITS) => {
            let bases = history::bases(main, &here);
            let copies = history::copies(root, git, &bases, cancel)?;
            let read = history::branches(root, git, &bases, &copies, open.login().as_deref(), cancel)?;
            *open.copies.lock() = copies;
            Some(read)
        }
        _ => None,
    };
    open.change(|r, rules| {
        r.facts().git = state;
        r.facts().branch = known;
        r.evidence.project.branch = branch.clone().unwrap_or_default();
        r.evidence.project.here = here;
        if let Some(branches) = branches {
            r.evidence.branches = branches;
        }
        r.conclude(rules);
        Ok(())
    })?;
    if open.wanted(source::WORKTREES) {
        match history::worktrees(root, git, cancel) {
            Ok((trees, unread)) => {
                let dirty = trees.iter().filter(|t| !t.dirty.is_empty()).count();
                let mut detail = many(trees.len(), "checkout", "checkouts");
                if dirty > 0 {
                    detail.push_str(&format!(", {dirty} with work that is not committed"));
                }
                if !unread.is_empty() {
                    detail.push_str(&format!(". Not readable: {}", unread.join(", ")));
                }
                open.end(source::WORKTREES, SourceState::Done, detail, trees.len() as u32, |r| {
                    r.facts().left_alone(&trees);
                    r.evidence.worktrees = trees;
                })?;
            }
            Err(e) if branch.is_none() && e.kind != ErrorKind::Cancelled => {
                open.end(source::WORKTREES, SourceState::Skipped, "The project is not in Git yet".into(), 0, |_| {})?;
            }
            Err(e) => open.failed(source::WORKTREES, e)?,
        }
    }
    tell();
    Ok(())
}

/// The project's own files: how it is built, what is written down and what the person added.
fn read_files(open: &Open, cancel: &CancellationToken, tell: &dyn Fn()) -> IdeResult<()> {
    const WORDS: &str = "Build files, documents and skills";
    let root = open.root.as_path();
    open.step(Step::Files, 0.0, WORDS);
    tell();
    let listing = files::list(root, cancel)?;
    let facts = files::facts(root, &listing);
    let (build, tests) = (super::checks::build_command(root), super::checks::test_command(root));
    let follows = files::follows(root);
    // Shown once with the review; a skill that can't be read says why itself.
    let skills = super::skills::for_review(&open.paths, dirs::home_dir().as_deref(), now_ms())?;
    open.change(|r, rules| {
        // What the person left out stays out.
        let skipped = r.source(source::CHECKS).is_none_or(|s| s.state == SourceState::Skipped);
        let before = std::mem::replace(&mut r.evidence.project, facts.clone());
        r.evidence.project.branch = before.branch;
        r.evidence.project.here = before.here;
        if skipped {
            r.evidence.forget(source::CHECKS);
        }
        for (which, found) in [(SetupCommand::Build, build), (SetupCommand::Tests, tests)] {
            // The person's own command stays, with its result.
            let own = r.edits.iter().any(|e| matches!(e, SetupEdit::Command { which: w, .. } if *w == which));
            if !skipped && !own {
                let (command, from) = found.map(|f| (f.command, f.from)).unzip();
                r.facts().found_command(which, command, from);
            }
        }
        let known = r.facts();
        known.follows.retain(|f| !f.skill && root.join(&f.path).exists());
        follows.into_iter().for_each(|f| known.follow(f));
        for skill in skills.iter().filter(|s| s.source == SkillSource::Project) {
            known.follow(FollowedFile { path: skill.name.clone(), lines: None, items: None, skill: true });
        }
        r.setup.skills = skills;
        r.conclude(rules);
        Ok(())
    })?;
    tell();
    if open.wanted(source::DOCS) {
        let (docs, left) = files::docs(root, &listing, cancel)?;
        let mut detail = many(docs.len(), "document", "documents");
        if left > 0 {
            detail.push_str(&format!(". {left} more were not read"));
        }
        open.end(source::DOCS, SourceState::Done, detail, docs.len() as u32, |r| {
            r.evidence.forget(source::DOCS);
            r.evidence.docs.extend(docs);
        })?;
        tell();
    }
    if open.wanted(source::CHECKS) {
        let read = facts.tests.len() + facts.ci.len();
        let detail = if read == 0 {
            "No test command and no automatic build were found".to_owned()
        } else {
            format!(
                "{}, {}",
                many(facts.tests.len(), "command", "commands"),
                many(facts.ci.len(), "automatic build", "automatic builds")
            )
        };
        open.end(source::CHECKS, SourceState::Done, detail, read as u32, |_| {})?;
        tell();
    }
    if open.wanted(source::NOTES) {
        let progress = |read: u32, total: u32| {
            open.progress(source::NOTES, read, Some(total));
            open.step(Step::Files, f64::from(read) / f64::from(total.max(1)), WORDS);
            tell();
        };
        let (notes, unread) = files::notes(root, &listing, progress, cancel)?;
        let mut detail = many(notes.len(), "note", "notes");
        if unread > 0 || listing.cut {
            detail.push_str(&format!(". {} not read because of size", many(unread, "file was", "files were")));
        }
        if listing.secrets > 0 {
            detail.push_str(&format!(". {} with secrets left closed", many(listing.secrets, "file", "files")));
        }
        open.end(source::NOTES, SourceState::Done, detail, notes.len() as u32, |r| {
            r.evidence.forget(source::NOTES);
            r.evidence.notes.extend(notes);
        })?;
        tell();
    }
    let added: Vec<String> = open
        .setup()
        .map(|s| s.sources.into_iter().map(|s| s.id).filter(|id| added_path(id).is_some()).collect())
        .unwrap_or_default();
    for id in added.iter().filter(|id| open.wanted(id)) {
        open.read_added(id, cancel)?;
        tell();
    }
    Ok(())
}

/// The names of what the person can run. Their own configurations stand for the found ones.
fn run_configurations(open: &Open, host: &Host, window: &str) -> IdeResult<()> {
    const MOST: usize = 20;
    // A project whose configurations can't be read is still read.
    let all = crate::ops::run::configs(host, window).unwrap_or_else(|e| {
        tracing::info!("setup: reading the run configurations: {}", e.message);
        Vec::new()
    });
    let own = all.iter().any(|c| !c.detected && !c.is_test);
    let names = all.into_iter().filter(|c| !c.is_test && c.detected != own).map(|c| c.name).take(MOST).collect();
    open.change(|r, _| {
        r.facts().runs = names;
        Ok(())
    })
}

/// What is finished already: the commits.
fn read_finished(open: &Open, git: Option<&Path>, cancel: &CancellationToken, tell: &dyn Fn()) -> IdeResult<()> {
    if !open.wanted(source::COMMITS) {
        return Ok(());
    }
    open.step(Step::Finished, 0.0, "Finished work");
    open.progress(source::COMMITS, 0, None);
    tell();
    let root = open.root.as_path();
    let login = open.login();
    let bases = open.bases();
    let copies = open.copies.lock().clone();
    // Read again: only since GitHub answered is it known who the person is there.
    let branches = match &bases {
        Some(bases) => Some(history::branches(root, git, bases, &copies, login.as_deref(), cancel)?),
        None => None,
    };
    match bases.map(|bases| history::commits(root, git, &bases, &copies, login.as_deref(), cancel)) {
        None => open.end(source::COMMITS, SourceState::Skipped, "There are no commits yet".into(), 0, |_| {})?,
        Some(Ok((commits, left))) => {
            let count = many(commits.len(), "commit", "commits");
            open.step(Step::Finished, 1.0, format!("Finished work, {count}"));
            let detail = if left > 0 { format!("{count}. {left} older ones were not read") } else { count };
            let read = commits.len() as u32;
            open.end(source::COMMITS, SourceState::Done, detail, read, |r| {
                r.facts().commits_read = read;
                r.evidence.commits = commits;
                r.evidence.branches = branches.unwrap_or_default();
                files::areas_from_history(&mut r.evidence);
            })?;
        }
        Some(Err(e)) => open.failed(source::COMMITS, e)?,
    }
    tell();
    Ok(())
}

fn read_sessions(
    open: &Open,
    git: Option<&Path>,
    homes: &sessions::Homes,
    cancel: &CancellationToken,
    tell: &dyn Fn(),
    find: impl FnOnce() -> Vec<ide_agent::ExternalSession>,
) -> IdeResult<()> {
    if !open.wanted(source::SESSIONS) {
        return Ok(());
    }
    open.step(Step::Conversations, 0.0, "Conversations with agents");
    open.progress(source::SESSIONS, 0, None);
    tell();
    let found = find();
    let mut checkouts = vec![open.root.clone()];
    if let Ok((trees, _)) = history::worktrees(&open.root, git, cancel) {
        checkouts.extend(trees.into_iter().map(|t| PathBuf::from(t.path)));
    }
    let progress = |read: u32, total: u32| {
        open.progress(source::SESSIONS, read, Some(total));
        let part = f64::from(read) / f64::from(total.max(1));
        open.step(Step::Conversations, part, format!("Conversations with agents, {} of {total}", read + 1));
        if read.is_multiple_of(10) {
            tell();
        }
    };
    let read = sessions::read(&found, homes, &checkouts, progress, cancel)?;
    let dated = read.iter().filter(|s| !s.transcript).count();
    let mut detail = many(read.len(), "session", "sessions");
    if dated > 0 {
        detail.push_str(&format!(". {dated} without a readable transcript, so only the dates are known"));
    }
    open.end(source::SESSIONS, SourceState::Done, detail, read.len() as u32, |r| r.evidence.sessions = read)?;
    tell();
    Ok(())
}

/// Sessions of this project: the ones OpenIDEA keeps and the agents' own.
fn own_and_external(agents: &ide_agent::AgentManager) -> Vec<ide_agent::ExternalSession> {
    let mut all = agents.external_sessions(SessionScope::Project).unwrap_or_default();
    all.extend(own_tasks(agents).into_iter().filter_map(|t| {
        Some(ide_agent::ExternalSession {
            provider: agents.base_provider_id(&t.provider),
            session_id: agents.session_id(&t.id).ok().flatten()?,
            title: t.title,
            cwd: Some(t.cwd.0.to_string_lossy().into_owned()),
            updated_ms: t.updated_ms,
            created_ms: Some(t.created_ms),
            in_use: false,
            forkable: false,
            worktree: None,
        })
    }));
    all.sort_by(|a, b| b.updated_ms.total_cmp(&a.updated_ms));
    all
}

pub(super) fn own_tasks(agents: &ide_agent::AgentManager) -> Vec<ide_agent::AgentTask> {
    let name = format!("factory-setup-{}", uuid::Uuid::new_v4());
    let all = agents.subscribe_as(&name, Arc::new(|_| {}));
    agents.unsubscribe(&name);
    all
}

/// The installed agent that can be asked without giving it tools. Only Claude Code can be held to
/// that in a way that is checked.
async fn reader(project: &Arc<Project>) -> IdeResult<ide_agent::AgentProvider> {
    let agents = project.agents.clone();
    crate::ops::blocking(move || Ok(agents.providers().into_iter().find(|p| p.id == "claude" && p.installed)))
        .await?
        .ok_or_else(|| IdeError::not_found("No agent that can read this without tools is installed here"))
}

/// One question to an installed agent that may use no tools. Its name and its answer.
async fn ask_agent(
    project: &Arc<Project>,
    root: &Path,
    prompt: String,
    cancel: &CancellationToken,
) -> IdeResult<(String, String)> {
    let agents = project.agents.clone();
    let claude = reader(project).await?;
    let choice = |id: &str, value: &str| AgentConfigChoice { id: id.into(), value: value.into() };
    let task = agents
        .create(NewAgentTask {
            project_root: Some(root.to_path_buf().into()),
            prompt: AgentPrompt { text: prompt, ..Default::default() },
            provider: claude.id,
            config: vec![choice("model", "sonnet"), choice("mode", "plan")],
            isolation: Isolation::Local,
            ephemeral: true,
            prompt_optimization: true,
            ..Default::default()
        })
        .await?;
    let answer = answer_of(&agents, &task.id, cancel).await;
    if answer.is_err() {
        let _ = agents.cancel(&task.id, None);
    }
    if let Err(e) = agents.delete(&task.id, false, true).await {
        tracing::warn!("removing the setup's question: {e}");
    }
    answer.map(|text| (claude.name, text))
}

async fn answer_of(agents: &ide_agent::AgentManager, id: &str, cancel: &CancellationToken) -> IdeResult<String> {
    let until = tokio::time::Instant::now() + UNDERSTANDING;
    loop {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        if tokio::time::Instant::now() > until {
            return Err(IdeError::unavailable("The agent took too long"));
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
        let task = agents.task_snapshot(id);
        match task.as_ref().map(|t| t.status) {
            Some(AgentStatus::Starting | AgentStatus::Running) => {}
            Some(AgentStatus::Ready) => break,
            Some(AgentStatus::Limited) => return Err(IdeError::unavailable("The agent's usage limit is reached")),
            Some(AgentStatus::NeedsInput) => {
                return Err(IdeError::unavailable("The agent asked for more than it may do"));
            }
            _ => {
                let why = task
                    .and_then(|t| t.error)
                    .map(|why| ide_factory::setup::short(why.trim(), 200))
                    .filter(|why| !why.is_empty());
                return Err(IdeError::unavailable(match why {
                    Some(why) => format!("The agent could not answer: {why}"),
                    None => "The agent could not answer".to_owned(),
                }));
            }
        }
    }
    let text: Vec<String> = agents
        .entries(id, None)?
        .into_iter()
        .filter_map(|e| match e {
            AgentEntry::Agent { text, .. } => Some(text),
            _ => None,
        })
        .collect();
    if text.is_empty() { Err(IdeError::unavailable("The agent gave no answer")) } else { Ok(text.join("\n")) }
}

// ---------------------------------------------------------------------------------------------
// A new project

/// Gives a new project what the first task starts from: the files of the kind's template, when it
/// has one that needs no download and the folder is still empty, and a first commit.
async fn begin(host: &Arc<Host>, paths: &FactoryPaths, setup: &Setup) -> IdeResult<()> {
    let generator = (setup.kind.id == "web").then_some("html");
    let (root, branch) = (paths.root.clone(), setup.delegation.branch.clone());
    host.blocking(move || begin_at(&root, generator, &branch)).await
}

/// The repository and the first commit of a new project, made before a window has it open. One that
/// has a commit stays as it is, so it can be asked again after a failure.
pub(crate) async fn begin_new(host: &Arc<Host>, root: PathBuf) -> IdeResult<()> {
    let at = host.clone();
    host.blocking(move || {
        // `scaffold_create` trusts the folder it makes.
        if !super::trusted(&at, &root) {
            return Err(IdeError::new(ErrorKind::PermissionDenied, "The folder is not trusted"));
        }
        begin_empty(&root)
    })
    .await
}

fn begin_empty(root: &Path) -> IdeResult<()> {
    // A repository around the folder is not the project's own.
    if root.join(".git").symlink_metadata().is_err() {
        ide_vcs::init(root)?;
    }
    begin_at(root, None, "main")
}

/// Whether all the history there is, is the empty commit of [`begin_empty`].
fn only_begun(root: &Path) -> IdeResult<bool> {
    Ok(root.join(".git").is_dir()
        && git::text(root, &["ls-tree", "HEAD"])?.is_empty()
        && git::text(root, &["rev-list", "--count", "HEAD"])? == "1")
}

fn begin_at(root: &Path, generator: Option<&str>, branch: &str) -> IdeResult<()> {
    if ide_vcs::Repo::discover(root)?.is_none() {
        ide_vcs::init(root)?;
    }
    let begun = git::commit_of(root, "HEAD")?.is_some();
    if begun && !only_begun(root)? {
        return Ok(());
    }
    // The project may be a folder in a repository that isn't its own.
    let own = root.join(".git");
    if !own.is_dir() {
        return Ok(());
    }
    let mut starter: Vec<String> = Vec::new();
    // The IDE's own folder is there as soon as a window has the project open.
    let empty = std::fs::read_dir(root)?
        .flatten()
        .all(|e| e.file_name() == ".git" || e.file_name() == ide_core::project_dir::DIR);
    if let Some(generator) = generator.filter(|_| empty) {
        let request = ide_scaffold::CreateRequest {
            generator: generator.into(),
            location: own.clone().into(),
            name: ide_scaffold::free_name(&own, "openidea-starter"),
            git: false,
            values: ide_scaffold::Values::default(),
        };
        let made = ide_scaffold::create(&request, None, &CancellationToken::new(), &|_| {})?;
        for entry in std::fs::read_dir(&made)? {
            let entry = entry?;
            std::fs::rename(entry.path(), root.join(entry.file_name()))?;
            starter.push(entry.file_name().to_string_lossy().into_owned());
        }
        std::fs::remove_dir(&made)?;
    }
    if !begun {
        git::text(root, &["symbolic-ref", "HEAD", &git::branch_ref(branch)])?;
    } else {
        // The person may have named another branch in the review.
        if git::commit_of(root, &git::branch_ref(branch))?.is_none() {
            git::text(root, &["branch", "-m", branch])?;
        }
        if starter.is_empty() {
            return Ok(());
        }
    }
    if !starter.is_empty() {
        let names = starter.iter().map(String::as_str);
        git::text(root, &["add", "--"].into_iter().chain(names).collect::<Vec<_>>())?;
    }
    // Files the person already has there stay theirs to commit.
    let identity = git::identity(root)?;
    let mut args: Vec<&str> = identity.iter().map(String::as_str).collect();
    args.extend(["commit", "--quiet", "--no-verify", "--allow-empty", "-m", "Start the project"]);
    git::text(root, &args).map(|_| ())
}
