//! The repositories beside the factory's own project, on this computer: what is known of one before the
//! person decides, and the folder the team works from once they agreed.
//!
//! Before that nothing there is run and nothing is written. A folder of the person is never moved to
//! another branch, and only what this factory was cloning when it was cut off is ever removed.

use super::discovery::trying::{Report, try_in};
use super::resources::Places;
use super::runner::{Running, Stopped, committers_word};
use super::{blocking, checks, confine, git, review};
use crate::Host;
use crate::project::agent_worktrees_dir;
use futures::FutureExt as _;
use futures::future::BoxFuture;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult, IpcPath};
use ide_factory::engine::repositories::{Looked, began, lands, looked};
use ide_factory::repositories::{elsewhere, remote_key, without_credentials};
use ide_factory::state::EffectOutcome;
use ide_factory::{
    Factory, FactoryAction, HOME, Message, PrepareStep, RepositoryId, RepositoryLanding, RepositoryRecord,
    RepositorySource, RepositoryWork, State, Terms, TriedCommand, TryState, files, secrets,
};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// In the folder a clone is made in, from before Git begins until the clone has its place.
const MARKER: &str = "openidea-factory-clone.json";
/// In the `.git` folder of a finished clone: which factory made it.
const MADE: &str = "openidea-factory-clone.json";
/// A remote that has not answered by then doesn't.
const ANSWERS: Duration = Duration::from_secs(30);
/// Folders beside home that are looked at.
const MOST_BESIDE: usize = 1000;
/// Branches finished work usually goes to, for a remote that names none.
const MAIN: [&str; 4] = ["main", "master", "trunk", "develop"];
const NOT_ON_AZURE: &str = "Finished work can't land there: its remote is not on Azure DevOps, where pull requests \
                            are opened. It can be read.";

/// What a look at a folder or an address found, before anything is added.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryFound {
    pub name: String,
    /// Without a user name or a token.
    pub remote: Option<String>,
    /// The one finished work goes to.
    pub branch: Option<String>,
    pub build: Option<String>,
    pub tests: Option<String>,
    pub reviewers: Vec<String>,
    /// The person's own checkout of it on this computer.
    pub folder: Option<IpcPath>,
    /// Its id, when the factory knows it already.
    pub known: Option<RepositoryId>,
    /// Why finished work can't land there.
    pub landing: Option<String>,
}

/// A repository the factory knows, for finding it again.
struct Known {
    id: RepositoryId,
    remote: Option<String>,
    root: Option<PathBuf>,
}

// ---------------------------------------------------------------------------------------------
// Looking

/// What is known of the repository at `source`. Runs nothing of it and changes nothing.
pub async fn look(
    host: &Arc<Host>,
    home: &Places,
    factory: &Factory,
    source: RepositorySource,
    cancel: &CancellationToken,
) -> IdeResult<RepositoryFound> {
    let known = factory
        .read(|s| {
            let known = |r: &RepositoryRecord| Known {
                id: r.id.clone(),
                remote: r.remote.clone(),
                root: r.root.as_ref().map(|root| root.0.clone()),
            };
            s.repositories.iter().map(known).collect::<Vec<_>>()
        })
        .await?;
    let (config, home, stop) = (host.config_dir.clone(), home.root.clone(), cancel.clone());
    let mut found = blocking(move || look_at(&home, &known, &recent(&config), &source, &stop)).await?;
    if let Some(remote) = found.remote.clone() {
        found.reviewers = super::reading::githost::reviewers(host, &remote, found.branch.as_deref(), cancel).await;
    }
    Ok(found)
}

/// The projects this IDE had open, the newest first.
fn recent(config: &Path) -> Vec<PathBuf> {
    ide_workspace::RecentProjects::load(config).paths()
}

fn look_at(
    home: &Path,
    known: &[Known],
    recent: &[PathBuf],
    source: &RepositorySource,
    cancel: &CancellationToken,
) -> IdeResult<RepositoryFound> {
    go_on(cancel)?;
    let mut found = match source {
        RepositorySource::Folder { path } => in_folder(&main_folder(&path.0)?)?,
        RepositorySource::Address { url } => {
            let (url, key) = address(url)?;
            match folders_of(&key, home, recent, cancel)?.into_iter().next() {
                Some(folder) => in_folder(&folder)?,
                None if has_remote(home, &key)? => in_folder(home)?,
                None => RepositoryFound {
                    name: name_of(&url),
                    branch: default_branch(&url, cancel)?,
                    landing: cannot_land(Some(&url)),
                    remote: Some(url),
                    build: None,
                    tests: None,
                    reviewers: Vec::new(),
                    folder: None,
                    known: None,
                },
            }
        }
    };
    go_on(cancel)?;
    let folder = found.folder.as_ref().map(|f| f.0.as_path());
    let key = found.remote.as_deref().and_then(remote_key);
    let is_home = folder.is_some_and(|f| super::versions::same(f, home))
        || key.as_deref().map(|key| has_remote(home, key)).transpose()?.unwrap_or_default();
    let same = |k: &&Known| {
        key.is_some() && k.remote.as_deref().and_then(remote_key) == key
            || folder.zip(k.root.as_deref()).is_some_and(|(a, b)| super::versions::same(a, b))
    };
    found.known = if is_home { Some(HOME.to_owned()) } else { known.iter().find(same).map(|k| k.id.clone()) };
    Ok(found)
}

fn go_on(cancel: &CancellationToken) -> IdeResult<()> {
    if cancel.is_cancelled() { Err(IdeError::cancelled()) } else { Ok(()) }
}

/// The address as it is stored, and its key.
fn address(url: &str) -> IdeResult<(String, String)> {
    let url = without_credentials(url);
    // Git would take these for an option or for a program to run.
    let key = remote_key(&url).filter(|_| !url.starts_with('-') && !url.contains("::"));
    let key = key.ok_or_else(|| IdeError::invalid(format!("“{url}” is not the address of a repository.")))?;
    Ok((url, key))
}

/// The last part of an address, as the Git host writes it.
fn name_of(url: &str) -> String {
    let plain = url.split(['?', '#']).next().unwrap_or(url).trim_end_matches(['/', '\\']);
    let plain = plain.strip_suffix(".git").unwrap_or(plain);
    plain.rsplit(['/', '\\', ':']).next().unwrap_or(plain).replace("%20", " ")
}

/// Why finished work can't land in the repository with this remote.
fn cannot_land(remote: Option<&str>) -> Option<String> {
    remote.and_then(ide_azure_devops::parse_remote).is_none().then(|| NOT_ON_AZURE.to_owned())
}

fn landing_of(remote: Option<&str>) -> RepositoryLanding {
    match cannot_land(remote) {
        Some(why) => RepositoryLanding::Nowhere { why },
        // As in `PullRequest::provider`.
        None => RepositoryLanding::PullRequest { provider: "azureDevOps".into() },
    }
}

/// The main checkout of the repository `path` is in.
fn main_folder(path: &Path) -> IdeResult<PathBuf> {
    if !path.is_dir() {
        return Err(IdeError::not_found(format!("There is no folder {}", path.display())));
    }
    let top =
        git::top(path).map_err(|_| IdeError::invalid(format!("{} is not in a Git repository", path.display())))?;
    Ok(super::main_checkout(&top))
}

fn in_folder(root: &Path) -> IdeResult<RepositoryFound> {
    let (name, remote) = remote_of(root)?;
    let own = files::commands(root);
    let folder = || root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(RepositoryFound {
        name: remote.as_deref().map_or_else(folder, name_of),
        branch: main_branch(root, &name)?,
        build: own.build.or_else(|| checks::build_command(root).map(|c| c.command)),
        tests: own.tests.or_else(|| checks::test_command(root).map(|c| c.command)),
        reviewers: Vec::new(),
        folder: Some(IpcPath(root.to_path_buf())),
        known: None,
        landing: cannot_land(remote.as_deref()),
        remote,
    })
}

/// The remote a repository is worked with: its name, and its address as it is stored.
fn remote_of(root: &Path) -> IdeResult<(String, Option<String>)> {
    let name = review::remote(root);
    let repo = ide_vcs::Repo::discover(root)?;
    let all = repo.map_or_else(|| Ok(Vec::new()), |r| r.remotes())?;
    let found = all.into_iter().find(|r| r.name == name);
    Ok((name, found.map(|r| without_credentials(r.resolved_url.as_deref().unwrap_or(&r.url)))))
}

/// Whether the remote of the checkout at `root` is the one with `key`, as it is written there or as the
/// person's settings of Git lead it elsewhere.
fn has_remote(root: &Path, key: &str) -> IdeResult<bool> {
    let (name, remote) = remote_of(root)?;
    if remote.as_deref().and_then(remote_key).as_deref() == Some(key) {
        return Ok(true);
    }
    let written = git::run(root, &["config", "--get", &format!("remote.{name}.url")])?;
    Ok(written.ok && remote_key(written.stdout.trim()).as_deref() == Some(key))
}

/// The branch finished work goes to, as the remote had it when it was last asked.
fn main_branch(root: &Path, remote: &str) -> IdeResult<Option<String>> {
    let named = git::run(root, &["symbolic-ref", "--quiet", "--short", &format!("refs/remotes/{remote}/HEAD")])?;
    if let Some(name) = named.stdout.trim().strip_prefix(&format!("{remote}/")).filter(|n| named.ok && !n.is_empty()) {
        return Ok(Some(name.to_owned()));
    }
    for place in [format!("refs/remotes/{remote}/"), "refs/heads/".to_owned()] {
        for name in MAIN {
            if git::commit_of(root, &format!("{place}{name}"))?.is_some() {
                return Ok(Some(name.to_owned()));
            }
        }
    }
    let head = git::run(root, &["symbolic-ref", "--quiet", "--short", "HEAD"])?;
    Ok(Some(head.stdout.trim().to_owned()).filter(|n| head.ok && !n.is_empty()))
}

/// The main checkouts on this computer of the repository with `key`: those the person opened, the newest
/// first, then the folders beside home. Never home itself.
fn folders_of(key: &str, home: &Path, recent: &[PathBuf], cancel: &CancellationToken) -> IdeResult<Vec<PathBuf>> {
    let beside = home.parent().and_then(|parent| std::fs::read_dir(parent).ok()).into_iter().flatten().flatten();
    let mut beside: Vec<PathBuf> = beside.take(MOST_BESIDE).map(|entry| entry.path()).collect();
    beside.sort();
    let mut out: Vec<PathBuf> = Vec::new();
    for folder in recent.iter().chain(&beside) {
        go_on(cancel)?;
        // In a linked worktree it is a file.
        if !folder.join(".git").is_dir() {
            continue;
        }
        let Ok(folder) = ide_core::canonicalize(folder) else { continue };
        if super::versions::same(&folder, home) || out.contains(&folder) {
            continue;
        }
        match has_remote(&folder, key) {
            Ok(true) => out.push(folder),
            Ok(false) => {}
            // It can't be the one to work in either.
            Err(e) => tracing::debug!("factory: the remote of {}: {}", folder.display(), e.message),
        }
    }
    Ok(out)
}

/// Asks the remote for its default branch, without asking the person for a password. An error when it
/// can't be reached.
fn default_branch(url: &str, cancel: &CancellationToken) -> IdeResult<Option<String>> {
    // No repository's settings apply there.
    let empty = tempfile::tempdir()?;
    let program = ide_vcs::detected_git_executable().unwrap_or_else(|| PathBuf::from("git"));
    let mut cmd = Command::new(program);
    cmd.current_dir(empty.path())
        .args(["-c", "core.askPass=", "ls-remote", "--symref", "--", url, "HEAD"])
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .env("SSH_ASKPASS_REQUIRE", "never")
        .env("LC_ALL", "C")
        .env_remove("GIT_ASKPASS")
        .env_remove("SSH_ASKPASS")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    ide_core::process::prepare(&mut cmd);
    let mut child = cmd.spawn()?;
    let (said, heard) = std::sync::mpsc::channel();
    // Each on its own thread: a helper of Git may keep a pipe open longer than Git lives.
    let pipes: [Option<Box<dyn std::io::Read + Send>>; 2] =
        [child.stdout.take().map(|p| Box::new(p) as _), child.stderr.take().map(|p| Box::new(p) as _)];
    for (which, pipe) in pipes.into_iter().enumerate() {
        let (Some(mut pipe), said) = (pipe, said.clone()) else { continue };
        std::thread::spawn(move || {
            let mut text = Vec::new();
            let _ = pipe.read_to_end(&mut text);
            let _ = said.send((which, String::from_utf8_lossy(&text).into_owned()));
        });
    }
    drop(said);
    let until = Instant::now() + ANSWERS;
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        let over = Instant::now() > until;
        if over || cancel.is_cancelled() {
            let _ = child.kill();
            let _ = child.wait();
            go_on(cancel)?;
            return Err(IdeError::unavailable(format!("{} does not answer.", name_of(url))));
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let mut texts = [String::new(), String::new()];
    while let Ok((which, text)) = heard.recv_timeout(Duration::from_secs(1)) {
        texts[which] = text;
    }
    let [out, errors] = texts;
    if !status.success() {
        let why = secrets::mask(errors.trim());
        let why = why.lines().find(|l| l.contains("fatal:")).or(why.lines().last()).unwrap_or_default();
        let why = why.trim_start_matches("fatal:").trim();
        return Err(IdeError::unavailable(format!("{} can't be read from this computer: {why}", name_of(url))));
    }
    let head = out.lines().find_map(|l| l.strip_prefix("ref: refs/heads/")?.split_once('\t'));
    Ok(head.map(|(branch, _)| branch.to_owned()))
}

// ---------------------------------------------------------------------------------------------
// Adding one, and trying its commands before the question

/// Looks at what the person adds, before it is: home and what can't be found are refused. A folder is
/// added as the main checkout it belongs to, and a repository by the name its Git host has for it.
pub async fn before_adding(
    host: &Arc<Host>,
    home: &Places,
    factory: &Factory,
    action: &mut FactoryAction,
) -> IdeResult<Option<RepositoryFound>> {
    let FactoryAction::AddRepository { source, name } = action else { return Ok(None) };
    let found = look(host, home, factory, source.clone(), &CancellationToken::new()).await?;
    if found.known.as_deref() == Some(HOME) {
        return Err(IdeError::invalid(format!("{} is the factory's own project.", found.name)));
    }
    if let (RepositorySource::Folder { path }, Some(folder)) = (&mut *source, &found.folder) {
        *path = folder.clone();
    }
    if name.as_deref().is_none_or(|n| n.trim().is_empty()) {
        *name = Some(found.name.clone());
    }
    Ok(Some(found))
}

/// Records whether finished work can land in a repository that was looked at, when the factory knows it.
pub async fn note_look(factory: &Factory, found: &RepositoryFound) -> IdeResult<()> {
    let Some(id) = elsewhere(found.known.as_deref()).map(str::to_owned) else { return Ok(()) };
    let (remote, landing) = (found.remote.clone(), landing_of(found.remote.as_deref()));
    factory.record(move |c| lands(c, &id, remote, landing).map(drop)).await
}

/// Records what was found in the repository `id`, and tries its commands where that is allowed already.
pub async fn added(
    host: &Arc<Host>,
    home: &Places,
    factory: &Factory,
    id: &str,
    found: RepositoryFound,
) -> IdeResult<()> {
    let known = id.to_owned();
    let facts = Looked {
        landing: landing_of(found.remote.as_deref()),
        remote: found.remote,
        root: found.folder,
        branch: found.branch,
        build: found.build,
        tests: found.tests,
        reviewers: found.reviewers,
        tried: Vec::new(),
    };
    let id = factory.record(move |c| looked(c, &known, facts)).await?;
    let terms = factory.read(|s| s.terms(Some(&id))).await?;
    if terms.build.is_none() && terms.tests.is_none() {
        return Ok(());
    }
    let (at, home, factory) = (host.clone(), home.clone(), factory.clone());
    super::spawn(&host.runtime, async move {
        let cancel = CancellationToken::new();
        let tried = try_known(&at, &home, &factory, &id, terms.build.as_deref(), terms.tests.as_deref(), &cancel);
        if let Err(e) = super::erase(tried).await {
            tracing::info!("factory: the commands of {id} are tried later: {}", e.message);
        }
    });
    Ok(())
}

/// Tries the commands of a repository before the person agreed to the work there: only where they trust
/// its folder, and only in a sandbox. What came out is recorded.
pub async fn try_known(
    host: &Arc<Host>,
    home: &Places,
    factory: &Factory,
    id: &str,
    build: Option<&str>,
    tests: Option<&str>,
    cancel: &CancellationToken,
) -> IdeResult<Vec<TriedCommand>> {
    let Some(id) = elsewhere(Some(id)) else {
        return Err(IdeError::invalid("The commands of the factory's own project are tried in its setup."));
    };
    let read = |s: &State| -> IdeResult<_> {
        Ok((home.of(s, Some(id))?, s.terms(Some(id)).branch, s.repository_name(Some(id))))
    };
    let (places, branch, name) = factory.read(read).await??;
    let (at, root) = (host.clone(), places.root.clone());
    if !blocking(move || Ok(super::trusted(&at, &root))).await? {
        return Err(IdeError::unavailable(format!(
            "{name} is not trusted on this computer yet. Its commands are tried when you approve."
        )));
    }
    if let Some(why) = confine::missing(&places.root) {
        return Err(IdeError::unavailable(format!("The commands are tried when you approve. {why}")));
    }
    let tried = try_in(host, &places, &branch, build, tests, false, None, cancel).await?;
    keep_tried(factory, id, tried.clone()).await?;
    Ok(tried)
}

async fn keep_tried(factory: &Factory, id: &str, tried: Vec<TriedCommand>) -> IdeResult<()> {
    let id = id.to_owned();
    let kept = factory.record(move |c| {
        let Some(known) = c.state.repository(Some(&id)) else { return Ok(()) };
        let facts = Looked { reviewers: known.reviewers.clone(), tried, ..Looked::default() };
        looked(c, &id, facts).map(drop)
    });
    kept.await
}

// ---------------------------------------------------------------------------------------------
// Making one ready

/// A folder the team can work from.
#[derive(Debug, PartialEq)]
struct Ready {
    root: PathBuf,
    /// This factory made it, now or in an earlier try.
    cloned: bool,
    /// What an earlier clone left and nobody may remove.
    left: Option<PathBuf>,
}

/// Tells the factory's record.
pub(super) struct OfFactory {
    pub factory: Factory,
    pub id: RepositoryId,
}

impl Report for OfFactory {
    fn began(&self, step: PrepareStep) -> BoxFuture<'_, IdeResult<bool>> {
        self.factory.record(move |c| began(c, &self.id, step)).boxed()
    }

    fn tried(&self, result: TriedCommand) -> BoxFuture<'_, IdeResult<()>> {
        keep_tried(&self.factory, &self.id, vec![result]).boxed()
    }
}

/// What the search for the folder has to tell before it goes on.
enum Now {
    /// Finished work can't land there, so it is refused.
    Nowhere(RepositoryLanding),
    /// Nobody has it on this computer: a clone is about to be made.
    Cloning,
}

/// An error ends the search there.
type Tell<'a> = &'a dyn Fn(Now) -> Result<(), Stopped>;

/// Not for good: when the person agrees again before this is known, the next try goes on.
fn called_off(name: &str) -> Stopped {
    Stopped { message: format!("The work in {name} was stopped"), for_good: false }
}

async fn still(report: &dyn Report, name: &str, step: PrepareStep) -> Result<(), Stopped> {
    if report.began(step).await? { Ok(()) } else { Err(called_off(name)) }
}

pub(super) async fn prepare(running: &Arc<Running>, id: &str) -> Result<EffectOutcome, Stopped> {
    let report = OfFactory { factory: running.factory.clone(), id: id.to_owned() };
    super::erase(prepare_with(running, id, Arc::new(report))).await
}

/// Makes the repository ready the person agreed to: its folder found or cloned, trusted, up to date, and
/// its commands tried. The only place where the factory records trust. Repeated, it finds what is there.
pub(super) async fn prepare_with(
    running: &Arc<Running>,
    id: &str,
    report: Arc<dyn Report>,
) -> Result<EffectOutcome, Stopped> {
    let host = running.host()?;
    let known = running.factory.read(|s| s.repository(Some(id)).cloned()).await?;
    let known = known.ok_or_else(|| Stopped::because(format!("This factory does not know the repository {id}")))?;
    let name = known.name.clone();
    if known.work != RepositoryWork::Preparing {
        // Nobody comes back to what a clone that was cut off left.
        if let Some(remote) = known.remote.clone() {
            let home = running.places.clone();
            if let Some(left) = blocking(move || left_over(&home, &remote, None)).await? {
                tell_left(&running.factory, &name, left).await?;
            }
        }
        return Err(Stopped::because(format!("The work in {name} was stopped")));
    }
    let submodules = host.global_settings.effective().vcs.git.clone_submodules;
    let ready = {
        let (home, config, stop) = (running.places.clone(), host.config_dir.clone(), running.stop.clone());
        let (name, remote, root) = (name.clone(), known.remote.clone(), known.root.clone().map(|r| r.0));
        let (runtime, factory, report) = (host.runtime.clone(), running.factory.clone(), report.clone());
        let id = id.to_owned();
        step(move || {
            // On a blocking thread.
            let tell = |now: Now| match now {
                Now::Cloning => runtime.block_on(still(&*report, &name, PrepareStep::Cloning)),
                Now::Nowhere(landing) => {
                    Ok(runtime.block_on(factory.record(|c| lands(c, &id, None, landing).map(drop)))?)
                }
            };
            folder_for(&home, &name, remote, root, &recent(&config), submodules, &tell, &stop)
        })
        .await?
    };
    // Known from now on, also when the person stops it here.
    note_folder(&running.factory, id, &ready).await?;
    if let Some(left) = ready.left.clone() {
        tell_left(&running.factory, &name, left).await?;
    }
    let worktrees = agent_worktrees_dir(&ready.root, PathBuf::new);
    if worktrees.as_os_str().is_empty() {
        return Err(Stopped::because(format!("There is no room beside the folder of {name} for worktrees")));
    }
    let home = running.places.root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let places = Places {
        root: ready.root.clone(),
        data: running.places.data.clone(),
        worktrees,
        tag: super::names::tag_of(&home),
    };
    still(&*report, &name, PrepareStep::Fetching).await?;
    {
        let (host, at) = (host.clone(), places.clone());
        blocking(move || {
            host.trust.decide(&at.root, true, false)?;
            Ok(std::fs::create_dir_all(&at.worktrees)?)
        })
        .await?;
    }
    let mut now = known;
    let tried = loop {
        let terms = now.terms.clone();
        let (at, called, branch, stop) =
            (places.root.clone(), name.clone(), terms.branch.clone(), running.stop.clone());
        step(move || up_to_date(&at, &called, &branch, &stop)).await?;
        let tried = if are_tried(&now) {
            now.tried.clone()
        } else {
            let (build, tests) = (terms.build.as_deref(), terms.tests.as_deref());
            match try_in(&host, &places, &terms.branch, build, tests, true, Some(&*report), &running.stop).await {
                Ok(tried) => tried,
                Err(e) => {
                    let work = running.factory.read(|s| s.repository(Some(id)).map(|r| r.work)).await?;
                    let wanted = work == Some(RepositoryWork::Preparing);
                    return Err(if wanted { e.into() } else { called_off(&name) });
                }
            }
        };
        let after = running.factory.read(|s| s.repository(Some(id)).cloned()).await?;
        // Stopped and approved anew meanwhile, on other terms: those are what the team will work by.
        if let Some(after) = after.filter(|r| r.work == RepositoryWork::Preparing) {
            let what = |t: &Terms| (t.branch.clone(), t.build.clone(), t.tests.clone());
            if what(&after.terms) != what(&terms) {
                now = after;
                still(&*report, &name, PrepareStep::Fetching).await?;
                continue;
            }
        }
        let build = tried.iter().find(|t| t.command.is_some() && t.command == terms.build);
        if let Some(build) = build.filter(|t| t.state != TryState::Passed) {
            return Err(Stopped::because(not_built(&name, build)));
        }
        break tried;
    };
    Ok(EffectOutcome::RepositoryReady {
        repository: id.to_owned(),
        root: IpcPath(ready.root),
        cloned: ready.cloned,
        tried,
    })
}

/// Records which folder it is as soon as there is one, so that no clone is without an owner.
async fn note_folder(factory: &Factory, id: &str, ready: &Ready) -> IdeResult<()> {
    let (id, root, cloned) = (id.to_owned(), IpcPath(ready.root.clone()), ready.cloned);
    let noted = factory.record(move |c| {
        if let Some(r) = c.state.repositories.iter_mut().find(|r| r.id == id) {
            (r.root, r.cloned) = (Some(root), cloned);
        }
        Ok(())
    });
    noted.await
}

/// Says once that a folder of an earlier clone stays, and where it is.
async fn tell_left(factory: &Factory, name: &str, left: PathBuf) -> IdeResult<()> {
    let left = left.display();
    let text = format!(
        "An earlier folder for {name} was left as it is, because it may hold something the factory did not put there: {left}"
    );
    let told = factory.record(move |c| {
        if !c.state.messages.iter().any(|m| m.text == text) {
            let word = committers_word(c.state, 0, &text, c.now_ms);
            c.state.messages.push(Message { task: None, author: "Factory".into(), ..word });
        }
        Ok(())
    });
    told.await
}

/// Whether what the terms say was tried already. A build that did not pass is tried again.
fn are_tried(r: &RepositoryRecord) -> bool {
    let known = |line: &Option<String>, builds: bool| {
        line.is_none()
            || r.tried
                .iter()
                .any(|t| t.command == *line && (t.state == TryState::Passed || !builds && t.state == TryState::Failed))
    };
    known(&r.terms.build, true) && known(&r.terms.tests, false)
}

async fn step<T: Send + 'static>(f: impl FnOnce() -> Result<T, Stopped> + Send + 'static) -> Result<T, Stopped> {
    blocking(move || Ok(f())).await?
}

fn not_built(name: &str, build: &TriedCommand) -> String {
    let command = build.command.as_deref().unwrap_or_default();
    let why = build.missing.as_ref().map(|m| m.said.as_str()).or(build.note.as_deref()).unwrap_or_default().trim();
    let said = match build.state {
        TryState::Failed => format!("{name} does not build with `{command}`"),
        _ => format!("`{command}` can't run for {name} on this computer"),
    };
    if why.is_empty() { said } else { format!("{said}: {why}") }
}

/// Fetches, and refuses for good when the remote has no such branch. The checkout stays as it is.
fn up_to_date(root: &Path, name: &str, branch: &str, cancel: &CancellationToken) -> Result<(), Stopped> {
    let remote = review::remote(root);
    let repo = ide_vcs::Repo::discover(root)?
        .ok_or_else(|| Stopped::because(format!("The folder of {name} is in no Git repository")))?;
    repo.set_execution_allowed(true);
    repo.fetch_remote(&remote, cancel, &|line| tracing::debug!("factory: fetch: {line}"))?;
    if git::commit_of(root, &format!("refs/remotes/{remote}/{branch}"))?.is_none() {
        return Err(Stopped::because(format!("{name} has no branch {branch}. Choose another one.")));
    }
    Ok(())
}

/// The folder to work in `name` from: the one that is known, else one the person has, else a new clone.
#[allow(clippy::too_many_arguments)]
fn folder_for(
    home: &Places,
    name: &str,
    remote: Option<String>,
    root: Option<PathBuf>,
    recent: &[PathBuf],
    submodules: bool,
    tell: Tell<'_>,
    cancel: &CancellationToken,
) -> Result<Ready, Stopped> {
    let root = root.filter(|r| r.is_dir()).map(|r| main_folder(&r)).transpose()?;
    let remote = match (remote, &root) {
        (Some(remote), _) => Some(remote),
        (None, Some(root)) => remote_of(root)?.1,
        (None, None) => None,
    };
    if let Some(why) = cannot_land(remote.as_deref()) {
        tell(Now::Nowhere(landing_of(remote.as_deref())))?;
        return Err(Stopped::because(if remote.is_none() { format!("{name} has no remote. {why}") } else { why }));
    }
    found_or_cloned(home, name, &remote.unwrap_or_default(), root, recent, submodules, tell, cancel)
}

#[allow(clippy::too_many_arguments)]
fn found_or_cloned(
    home: &Places,
    name: &str,
    remote: &str,
    root: Option<PathBuf>,
    recent: &[PathBuf],
    submodules: bool,
    tell: Tell<'_>,
    cancel: &CancellationToken,
) -> Result<Ready, Stopped> {
    let (url, key) = address(remote).map_err(|e| Stopped::because(e.message))?;
    if has_remote(&home.root, &key)? {
        return Err(Stopped::because(format!("{name} is the factory's own project.")));
    }
    if let Some(root) = root {
        if !has_remote(&root, &key)? {
            return Err(Stopped::because(format!("{} is a checkout of another repository now.", root.display())));
        }
        return found(home, &url, root);
    }
    if let Some(root) = folders_of(&key, &home.root, recent, cancel)?.into_iter().next() {
        return found(home, &url, root);
    }
    let root = clone(home, &url, &key, submodules, tell, cancel)?;
    found(home, &url, root)
}

fn found(home: &Places, url: &str, root: PathBuf) -> Result<Ready, Stopped> {
    let left = left_over(home, url, Some(&root))?;
    Ok(Ready { cloned: is_ours(&root, home), left, root })
}

/// The names a clone may get beside home: a third folder of one repository helps nobody.
fn names_for(url: &str) -> [String; 2] {
    let name = folder_name(url);
    let second = format!("{name}-2");
    [name, second]
}

/// Removes what clones of this factory left that were cut off. Answers with the first folder that stays:
/// one of ours that can't go, or the one that `root` had to take another name for.
fn left_over(home: &Places, url: &str, root: Option<&Path>) -> IdeResult<Option<PathBuf>> {
    let (Some(beside), Some(key)) = (home.root.parent(), remote_key(url)) else { return Ok(None) };
    let names = names_for(url);
    let second = root.is_some_and(|r| is_ours(r, home) && r.file_name().is_some_and(|n| *n == *names[1]));
    for (at, folder) in names.iter().enumerate() {
        let part = beside.join(format!("{folder}.part"));
        if !is_taken(&part)? {
            continue;
        }
        let ours = Marker::read(&part.join(MARKER)).is_some_and(|m| m.factory == home.data && m.remote == key);
        let gone = clear_part(&part, folder, home, &key).unwrap_or_else(|e| {
            tracing::warn!("factory: {} stays: {}", part.display(), e.message);
            false
        });
        if !gone && (ours || at == 0 && second) {
            return Ok(Some(part));
        }
    }
    Ok(None)
}

/// Who makes a clone, for whoever finds what is left of it.
#[derive(Debug, PartialEq, Serialize, Deserialize)]
struct Marker {
    /// The private folder of the factory.
    factory: PathBuf,
    /// [`remote_key`] of what is cloned.
    remote: String,
    process: u32,
}

impl Marker {
    fn read(at: &Path) -> Option<Self> {
        serde_json::from_slice(&std::fs::read(at).ok()?).ok()
    }

    fn write(&self, at: &Path) -> IdeResult<()> {
        let text = serde_json::to_vec(self).map_err(|e| IdeError::internal(e.to_string()))?;
        Ok(std::fs::write(at, text)?)
    }
}

/// Whether the factory of `home` cloned the checkout at `root`.
fn is_ours(root: &Path, home: &Places) -> bool {
    Marker::read(&root.join(".git").join(MADE)).is_some_and(|m| m.factory == home.data)
}

/// A name every file system takes.
fn folder_name(url: &str) -> String {
    let plain = |c: char| if c.is_alphanumeric() || matches!(c, '.' | '_' | '-') { c } else { '-' };
    let name: String = name_of(url).chars().map(plain).take(80).collect();
    let name = name.trim_matches(['.', '-']);
    if name.is_empty() { "repository".into() } else { name.to_owned() }
}

/// Whether anything has that name. Not being able to tell is an error.
fn is_taken(path: &Path) -> IdeResult<bool> {
    match std::fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e.into()),
    }
}

/// Clones into `<name>.part` beside home, and gives it its place when it is whole. Where its name
/// is taken it gets a second one, and where that is taken too the person is asked.
fn clone(
    home: &Places,
    url: &str,
    key: &str,
    submodules: bool,
    tell: Tell<'_>,
    cancel: &CancellationToken,
) -> Result<PathBuf, Stopped> {
    let beside = home.root.parent().ok_or_else(|| Stopped::because("There is no room beside the project"))?;
    let mut taken = Vec::new();
    for folder in names_for(url) {
        let (place, part) = (beside.join(&folder), beside.join(format!("{folder}.part")));
        if is_taken(&place)? {
            taken.push(place.display().to_string());
            continue;
        }
        if is_taken(&part)? && !clear_part(&part, &folder, home, key)? {
            taken.push(part.display().to_string());
            continue;
        }
        tell(Now::Cloning)?;
        std::fs::create_dir(&part).map_err(IdeError::from)?;
        let marker = Marker { factory: home.data.clone(), remote: key.to_owned(), process: std::process::id() };
        marker.write(&part.join(MARKER))?;
        let into = part.join(&folder);
        let cloned = ide_vcs::clone(url, &into, None, submodules, None, cancel, &|line| {
            tracing::debug!("factory: clone: {}", secrets::mask(&line));
        });
        let done = cloned.and_then(|()| {
            if !has_remote(&into, key)? {
                return Err(IdeError::internal("the clone has another remote"));
            }
            marker.write(&into.join(".git").join(MADE))?;
            if is_taken(&place)? {
                return Err(IdeError::unavailable(format!("{} was made meanwhile", place.display())));
            }
            Ok(std::fs::rename(&into, &place)?)
        });
        if let Err(e) = done {
            if !clear_part(&part, &folder, home, key).unwrap_or(false) {
                tracing::warn!("factory: {} stays", part.display());
            }
            let message = match e.kind {
                ErrorKind::Cancelled => e.message,
                _ => format!("Cloning {} failed: {}", name_of(url), secrets::mask(&e.message)),
            };
            return Err(IdeError { message, ..e }.into());
        }
        // Only what is ours and empty now.
        if let Err(e) = std::fs::remove_file(part.join(MARKER)).and_then(|()| std::fs::remove_dir(&part)) {
            tracing::warn!("factory: {} stays: {e}", part.display());
        }
        return Ok(ide_core::canonicalize(&place).unwrap_or(place));
    }
    Err(Stopped::because(format!(
        "There is no free place for {} beside the project. Move or rename one of these folders, then approve again: {}",
        name_of(url),
        taken.join(", ")
    )))
}

/// Removes what a clone of this factory left at `part` when it was cut off. `false`, and nothing is
/// touched, when it is not known to be only that.
fn clear_part(part: &Path, folder: &str, home: &Places, key: &str) -> IdeResult<bool> {
    if !std::fs::symlink_metadata(part)?.is_dir() {
        return Ok(false);
    }
    let Some(marker) = Marker::read(&part.join(MARKER)) else { return Ok(false) };
    let another = marker.process != std::process::id() && ide_core::process::process_alive(marker.process);
    if marker.factory != home.data || marker.remote != key || another {
        return Ok(false);
    }
    for entry in std::fs::read_dir(part)? {
        let name = entry?.file_name();
        if name != MARKER && name != folder {
            return Ok(false);
        }
    }
    if has_work(&part.join(folder))? {
        return Ok(false);
    }
    std::fs::remove_dir_all(part)?;
    Ok(true)
}

/// Whether a clone that was cut off has something its remote does not.
fn has_work(checkout: &Path) -> IdeResult<bool> {
    if !is_taken(checkout)? {
        return Ok(false);
    }
    // Without it Git would answer about a repository further up.
    if !checkout.join(".git").join("HEAD").is_file() {
        return Ok(std::fs::read_dir(checkout)?.any(|e| e.map_or(true, |e| e.file_name() != ".git")));
    }
    let own = git::text(checkout, &["rev-list", "--max-count=1", "--branches", "--not", "--remotes"])?;
    Ok(!own.trim().is_empty())
}

#[cfg(test)]
mod tests {
    use super::super::resources::tests::{called, whole};
    use super::super::versions::tests::{Project, commit, git_in, project};
    use super::*;

    fn places(p: &Project) -> Places {
        let data = p.dir.path().join("data");
        std::fs::create_dir_all(&data).unwrap();
        Places { root: p.root.clone(), data, worktrees: p.worktrees.clone(), tag: String::new() }
    }

    /// A bare `payments` with one commit on `develop`, its default branch; answers its address.
    fn remote(name: &str) -> (Project, String) {
        let source = called(name);
        git_in(&source.root, &["branch", "-q", "-m", "develop"]);
        let bare = source.dir.path().join("hub").join(format!("{name}.git"));
        let bare = bare.to_str().unwrap().to_owned();
        git_in(&source.root, &["clone", "-q", "--bare", ".", &bare]);
        (source, ide_core::canonicalize(&bare).unwrap().to_string_lossy().into_owned())
    }

    /// The person's own checkout of `url` in the folder `name` beside the project, on a branch of theirs.
    fn checkout(p: &Project, url: &str, name: &str) -> PathBuf {
        let at = p.root.with_file_name(name);
        git_in(&p.root, &["clone", "-q", url, at.to_str().unwrap()]);
        git_in(&at, &["checkout", "-q", "-b", "mine"]);
        std::fs::write(at.join("notes.txt"), "mine\n").unwrap();
        at
    }

    fn beside(p: &Project) -> Vec<String> {
        let all = std::fs::read_dir(p.root.parent().unwrap()).unwrap();
        let mut all: Vec<String> = all.map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        all.sort();
        all
    }

    fn get(p: &Project, url: &str, recent: &[PathBuf]) -> Result<Ready, Stopped> {
        found_or_cloned(&places(p), "payments", url, None, recent, false, &|_| Ok(()), &CancellationToken::new())
    }

    fn part(p: &Project, url: &str, factory: &Path) -> PathBuf {
        let part = p.root.with_file_name("payments.part");
        std::fs::create_dir_all(part.join("payments/.git")).unwrap();
        // No process has this number.
        let marker = Marker { factory: factory.into(), remote: remote_key(url).unwrap(), process: u32::MAX - 1 };
        marker.write(&part.join(MARKER)).unwrap();
        part
    }

    #[test]
    fn a_clone_is_made_beside_home_and_found_again() {
        let (p, (_source, url)) = (project(), remote("payments"));
        let before = whole(&p);
        let ready = get(&p, &url, &[]).unwrap();
        assert_eq!(ready, Ready { root: p.root.with_file_name("payments"), cloned: true, left: None });
        assert_eq!(git_in(&ready.root, &["rev-parse", "--abbrev-ref", "HEAD"]), "develop");
        assert_eq!(git_in(&ready.root, &["status", "--porcelain"]), "", "the marker is no file of the person");
        assert!(!p.root.with_file_name("payments.part").exists());
        assert_eq!(whole(&p), before);
        // After a cut-off, before anybody knew of it.
        let names = beside(&p);
        assert_eq!(get(&p, &url, &[]).unwrap(), ready);
        assert_eq!(beside(&p), names);
        // For another factory it is somebody's folder.
        let other = Places { data: p.dir.path().join("other"), ..places(&p) };
        assert!(!is_ours(&ready.root, &other));
    }

    #[test]
    fn the_persons_folder_is_found_by_its_remote_and_left_as_it_is() {
        let (p, (_source, url)) = (project(), remote("payments"));
        let theirs = checkout(&p, &url, "pay");
        let state = || (git_in(&theirs, &["status", "--porcelain", "-b"]), git_in(&theirs, &["for-each-ref"]));
        let before = state();
        assert_eq!(get(&p, &url, &[]).unwrap(), Ready { root: theirs.clone(), cloned: false, left: None });
        assert_eq!(state(), before);

        // The one they opened comes first, wherever it is; a linked worktree is none.
        let far = tempfile::tempdir().unwrap();
        let opened = far.path().join("payments");
        git_in(&p.root, &["clone", "-q", &url, opened.to_str().unwrap()]);
        let linked = far.path().join("linked");
        git_in(&opened, &["worktree", "add", "-q", "-b", "try", linked.to_str().unwrap()]);
        let found = get(&p, &url, &[linked, opened.clone()]).unwrap();
        assert_eq!(found.root, ide_core::canonicalize(&opened).unwrap());
    }

    #[test]
    fn a_folder_with_another_remote_is_never_used() {
        let (p, (_source, url), (_other, elsewhere)) = (project(), remote("payments"), remote("notify"));
        let theirs = checkout(&p, &elsewhere, "payments");
        assert_eq!(get(&p, &url, &[]).unwrap().root, p.root.with_file_name("payments-2"));
        assert_eq!(std::fs::read_to_string(theirs.join("notes.txt")).unwrap(), "mine\n");

        let stop = CancellationToken::new();
        let chosen =
            found_or_cloned(&places(&p), "payments", &url, Some(theirs), &[], false, &|_| Ok(()), &stop).unwrap_err();
        assert!(chosen.for_good && chosen.message.contains("another repository"), "{chosen:?}");
        // Home is no second repository.
        git_in(&p.root, &["remote", "add", "origin", &url]);
        assert!(get(&p, &url, &[]).unwrap_err().message.contains("own project"));
    }

    #[test]
    fn what_a_cut_off_clone_left_is_removed_and_nothing_else() {
        let (p, (_source, url)) = (project(), remote("payments"));
        let data = places(&p).data;
        let left = part(&p, &url, &data);
        assert_eq!(get(&p, &url, &[]).unwrap().root, p.root.with_file_name("payments"));
        assert!(!left.exists());

        type Change = fn(&Path);
        let kept: [(&str, Change); 4] = [
            ("without our marker", |at| std::fs::remove_file(at.join(MARKER)).unwrap()),
            ("a marker nobody can read", |at| std::fs::write(at.join(MARKER), "x").unwrap()),
            ("a file of the person", |at| std::fs::write(at.join("notes.txt"), "mine\n").unwrap()),
            ("a file in the clone", |at| std::fs::write(at.join("payments/notes.txt"), "mine\n").unwrap()),
        ];
        for (why, change) in kept {
            let p = project();
            let left = part(&p, &url, &places(&p).data);
            change(&left);
            let ready = get(&p, &url, &[]).unwrap();
            assert_eq!(ready.root, p.root.with_file_name("payments-2"), "{why}");
            assert_eq!(ready.left.as_ref(), Some(&left), "{why}");
            assert!(left.is_dir(), "{why}");
            // Also when nobody heard it the first time.
            assert_eq!(get(&p, &url, &[]).unwrap(), ready, "{why}");
        }
        let p = project();
        let left = part(&p, &url, Path::new("/another/factory"));
        assert_eq!(get(&p, &url, &[]).unwrap().root, p.root.with_file_name("payments-2"));
        assert!(left.is_dir());
    }

    #[test]
    fn it_says_that_it_clones_only_when_it_does_and_can_be_told_not_to() {
        let (p, (_source, url)) = (project(), remote("payments"));
        let stop = CancellationToken::new();
        let get = |tell: Tell<'_>| found_or_cloned(&places(&p), "payments", &url, None, &[], false, tell, &stop);
        places(&p);
        let before = beside(&p);
        let refused = get(&|_| Err(called_off("payments"))).unwrap_err();
        assert!(!refused.for_good && refused.message.contains("was stopped"), "{refused:?}");
        assert_eq!(beside(&p), before, "not even half a clone");

        let told = std::cell::Cell::new(0);
        let tell = |now: Now| {
            assert!(matches!(now, Now::Cloning));
            assert_eq!(beside(&p), before, "it is said before anything is made");
            told.set(told.get() + 1);
            Ok(())
        };
        let ready = get(&tell).unwrap();
        assert_eq!(told.get(), 1);
        // It is there now.
        assert_eq!(get(&|_| panic!("nothing is cloned")).unwrap(), ready);
    }

    #[test]
    fn a_third_folder_is_never_made() {
        let (p, (_source, url)) = (project(), remote("payments"));
        let left = part(&p, &url, &places(&p).data);
        std::fs::write(left.join("notes.txt"), "mine\n").unwrap();
        let second = p.root.with_file_name("payments-2");
        std::fs::create_dir(&second).unwrap();
        let before = beside(&p);
        let refused = get(&p, &url, &[]).unwrap_err();
        assert!(refused.for_good, "the person is asked at once");
        for folder in [&left, &second] {
            assert!(refused.message.contains(folder.to_str().unwrap()), "{refused:?}");
        }
        assert_eq!(beside(&p), before);
    }

    #[test]
    fn what_is_left_goes_when_nobody_clones_again() {
        let (p, (_source, url)) = (project(), remote("payments"));
        let home = places(&p);
        let left = part(&p, &url, &home.data);
        std::fs::write(left.join("notes.txt"), "mine\n").unwrap();
        assert_eq!(left_over(&home, &url, None).unwrap().as_ref(), Some(&left));
        std::fs::remove_file(left.join("notes.txt")).unwrap();
        assert_eq!(left_over(&home, &url, None).unwrap(), None);
        assert!(!left.exists());

        // One that is not ours is nobody's business here.
        let other = part(&p, &url, Path::new("/another/factory"));
        assert_eq!(left_over(&home, &url, None).unwrap(), None);
        assert!(other.is_dir());
    }

    #[test]
    fn a_commit_in_what_is_left_of_a_clone_keeps_it() {
        let (p, (_source, url)) = (project(), remote("payments"));
        let left = part(&p, &url, &places(&p).data);
        let at = left.join("payments");
        std::fs::remove_dir_all(&at).unwrap();
        git_in(&p.root, &["clone", "-q", &url, at.to_str().unwrap()]);
        for (key, value) in [("user.name", "Test"), ("user.email", "test@example.invalid")] {
            git_in(&at, &["config", key, value]);
        }
        assert!(!has_work(&at).unwrap());
        std::fs::write(at.join("a.txt"), "mine\n").unwrap();
        commit(&at, "Mine");
        assert!(!clear_part(&left, "payments", &places(&p), &remote_key(&url).unwrap()).unwrap());
        assert!(at.join("a.txt").exists());
    }

    #[test]
    fn a_clone_that_fails_or_is_stopped_leaves_nothing() {
        let (p, (_source, url)) = (project(), remote("payments"));
        let before = beside(&p);
        let gone = format!("{url}-gone");
        let failed = get(&p, &gone, &[]).unwrap_err();
        assert!(!failed.for_good && failed.message.starts_with("Cloning "), "{failed:?}");
        let stop = CancellationToken::new();
        stop.cancel();
        found_or_cloned(&places(&p), "payments", &url, None, &[], false, &|_| Ok(()), &stop).unwrap_err();
        let key = remote_key(&url).unwrap();
        clone(&places(&p), &url, &key, false, &|_| Ok(()), &stop).unwrap_err();
        let after: Vec<String> = beside(&p).into_iter().filter(|n| n != "data").collect();
        assert_eq!(after, before);
    }

    #[test]
    fn work_that_can_not_land_is_refused_with_the_reason() {
        let (p, (_source, url)) = (project(), remote("payments"));
        let before = beside(&p);
        for remote in [Some(url.clone()), Some("https://git.example.com/acme/payments".into()), None] {
            let stop = CancellationToken::new();
            let told = std::cell::Cell::new(0);
            let tell = |now: Now| {
                assert!(matches!(now, Now::Nowhere(RepositoryLanding::Nowhere { .. })), "nothing is cloned");
                told.set(told.get() + 1);
                Ok(())
            };
            let refused = folder_for(&places(&p), "payments", remote, None, &[], false, &tell, &stop).unwrap_err();
            assert_eq!(told.get(), 1);
            assert!(refused.for_good && refused.message.contains("not on Azure DevOps"), "{refused:?}");
        }
        let after: Vec<String> = beside(&p).into_iter().filter(|n| n != "data").collect();
        assert_eq!(after, before, "nothing was cloned");
        let azure = "https://dev.azure.com/acme/shop/_git/payments";
        assert_eq!(landing_of(Some(azure)), RepositoryLanding::PullRequest { provider: "azureDevOps".into() });
        assert_eq!(cannot_land(Some("https://dev.azure.com/acme/shop/_git/payments")), None);
    }

    fn see(p: &Project, known: &[Known], source: RepositorySource) -> IdeResult<RepositoryFound> {
        look_at(&p.root, known, &[], &source, &CancellationToken::new())
    }

    fn at(url: &str) -> RepositorySource {
        RepositorySource::Address { url: url.into() }
    }

    #[test]
    fn a_look_tells_what_is_there_and_changes_nothing() {
        let (p, (_source, url)) = (project(), remote("payments"));
        let before = beside(&p);
        let found = see(&p, &[], at(&url)).unwrap();
        assert_eq!((found.name.as_str(), found.branch.as_deref()), ("payments", Some("develop")));
        assert_eq!((found.folder.clone(), found.known.clone()), (None, None));
        assert_eq!(found.landing.as_deref(), Some(NOT_ON_AZURE));
        assert_eq!(beside(&p), before);

        let theirs = checkout(&p, &url, "pay");
        std::fs::write(theirs.join("Cargo.toml"), "").unwrap();
        std::fs::create_dir_all(theirs.join("src")).unwrap();
        let here = see(&p, &[], at(&url)).unwrap();
        assert_eq!(here.folder, Some(IpcPath(theirs.clone())));
        assert_eq!(here.branch.as_deref(), Some("develop"), "not the one the person is on");
        assert_eq!(here.build.as_deref(), Some("cargo build --workspace"));
        assert_eq!(here.tests.as_deref(), Some("cargo test --workspace"));
        // Any folder in it names it.
        let inside = RepositorySource::Folder { path: IpcPath(theirs.join("src")) };
        assert_eq!(see(&p, &[], inside).unwrap(), here);
        let known = [Known { id: "payments".into(), remote: Some(url.clone()), root: None }];
        assert_eq!(see(&p, &known, at(&url)).unwrap().known.as_deref(), Some("payments"));
        let home = RepositorySource::Folder { path: IpcPath(p.root.clone()) };
        assert_eq!(see(&p, &known, home).unwrap().known.as_deref(), Some("home"));
    }

    #[cfg(debug_assertions)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_look_names_whom_the_branch_asks_for_a_review() {
        use super::super::review::stand_in::{Pr, StandIn};
        let there = StandIn::start("look-reviewers");
        let mut pr = Pr::new(1, "feature/a", "c1");
        pr.reviewers.push(serde_json::json!({
            "id": "team", "displayName": "[shop]\\Payments Team", "isContainer": true
        }));
        there.add("payments", pr);
        there.require("payments", &["team"]);

        let p = project();
        let host = Host::new(crate::HostConfig::for_test(&p.dir.path().join("host"))).shared();
        let running = super::super::testing::running(&host, &p.root).await;
        let theirs = called("payments");
        let url = "https://dev.azure.com/look-reviewers/shop/_git/payments";
        git_in(&theirs.root, &["remote", "add", "origin", url]);
        let source = RepositorySource::Folder { path: IpcPath(theirs.root.clone()) };
        let stop = CancellationToken::new();
        let found = look(&host, &running.places, &running.factory, source.clone(), &stop).await.unwrap();
        assert_eq!(
            (found.remote.as_deref(), found.reviewers.as_slice()),
            (Some(url), &["Payments Team".to_owned()][..])
        );

        // A host that says nothing keeps nobody from adding it.
        there.refuse("payments");
        let found = look(&host, &running.places, &running.factory, source, &stop).await.unwrap();
        assert!(found.reviewers.is_empty());
        running.halt();
    }

    #[test]
    fn a_look_at_nothing_says_so() {
        let p = project();
        let bare = tempfile::tempdir().unwrap();
        let folder = |path: PathBuf| RepositorySource::Folder { path: IpcPath(path) };
        assert_eq!(see(&p, &[], folder(p.root.join("gone"))).unwrap_err().kind, ErrorKind::NotFound);
        assert!(see(&p, &[], folder(bare.path().into())).unwrap_err().message.contains("not in a Git repository"));
        for wrong in ["", "payments", "--upload-pack=x", "ext::sh -c x"] {
            assert!(see(&p, &[], at(wrong)).unwrap_err().message.contains("not the address"), "{wrong}");
        }
        let gone = bare.path().join("payments.git");
        let refused = see(&p, &[], at(gone.to_str().unwrap())).unwrap_err();
        assert!(refused.message.starts_with("payments can't be read from this computer"), "{refused:?}");
    }

    #[test]
    fn a_look_can_be_cancelled() {
        let (p, (_source, url)) = (project(), remote("payments"));
        let stop = CancellationToken::new();
        stop.cancel();
        for source in [at(&url), RepositorySource::Folder { path: IpcPath(p.root.clone()) }] {
            assert_eq!(look_at(&p.root, &[], &[], &source, &stop).unwrap_err().kind, ErrorKind::Cancelled);
        }
        assert_eq!(default_branch(&url, &stop).unwrap_err().kind, ErrorKind::Cancelled);
    }

    #[test]
    fn a_folder_gets_a_plain_name() {
        for (url, name) in [
            ("https://dev.azure.com/acme/shop/_git/Payments%20API", "Payments-API"),
            ("git@ssh.dev.azure.com:v3/acme/shop/payments", "payments"),
            ("https://git.example.com/acme/payments.git/", "payments"),
            ("https://git.example.com/acme/..", "repository"),
        ] {
            assert_eq!(folder_name(url), name, "{url}");
        }
    }

    #[test]
    fn a_branch_the_remote_does_not_have_is_refused() {
        let (p, (_source, url)) = (project(), remote("payments"));
        let theirs = checkout(&p, &url, "pay");
        let stop = CancellationToken::new();
        up_to_date(&theirs, "payments", "develop", &stop).unwrap();
        // One only the person has.
        let why = up_to_date(&theirs, "payments", "mine", &stop).unwrap_err();
        assert!(why.for_good && why.message.contains("no branch mine"), "{why:?}");
        assert_eq!(git_in(&theirs, &["rev-parse", "--abbrev-ref", "HEAD"]), "mine");
    }
}
