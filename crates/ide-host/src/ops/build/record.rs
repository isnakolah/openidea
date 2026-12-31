//! How the last build of the project's folder and of each of its worktrees went, who made it and
//! whether a file changed since. Kept for the repository as a whole, so a window on a worktree
//! knows what a window on the project knows, and written down, so a restart forgets nothing.

use super::{load, with_maven_sync_options};
use crate::ops::blocking_value;
use crate::project::project_key;
use crate::requests::Requests;
use crate::{Host, Project};
use ide_build::compile::{self, BuildMessage, BuildResult};
use ide_core::error::ErrorKind;
use ide_core::ipc_path::to_ipc;
use ide_core::settings::Settings;
use ide_core::{CancellationToken, IdeError, IdeEvent, IdeResult, Severity, SharedSink};
use ide_run::RunOwner;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::Notify;

/// Folders remembered at most; the one built longest ago is forgotten first.
const MAX_MARKS: usize = 50;
/// Problems kept of one build at most.
const MAX_PROBLEMS: usize = 20;
/// A folder is searched for changes at most this often.
const LOOK_EVERY: Duration = Duration::from_secs(5);
/// A file dated later than this from now has a wrong date: it would count as changed after every build.
const CLOCK_SLACK_MS: f64 = 2_000.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum BuildResultKind {
    Passed,
    Failed,
    Stopped,
}

/// An error of a build, in IDE coordinates (0-based line, UTF-16 column).
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BuildProblem {
    /// Relative to the folder that was built; absolute for a file outside it.
    pub file: Option<String>,
    pub line: Option<u32>,
    pub column: Option<u32>,
    pub message: String,
}

/// What is known about the last build of one folder: the project's or a worktree's.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BuildMark {
    pub root: String,
    pub running: bool,
    /// How far the running build is, 0 to 1, when its tool says so.
    pub share: Option<f64>,
    pub result: Option<BuildResultKind>,
    pub ended_ms: Option<f64>,
    pub by: Option<RunOwner>,
    /// The errors of a failed build, at most 20. Empty for a command an agent ran.
    pub problems: Vec<BuildProblem>,
    /// Errors left out of `problems`.
    pub more: u32,
    /// The name of a file that changed after the build ended.
    pub changed_since: Option<String>,
    /// `false`: there is no record of a build.
    pub known: bool,
}

impl BuildMark {
    /// A mark as it was written down, what is missing in it filled in. Not `#[serde(default)]`,
    /// which would make every field optional for the UI.
    fn read(kept: serde_json::Value) -> Option<Self> {
        let mut mark = serde_json::to_value(Self::default()).ok()?;
        mark.as_object_mut()?.extend(kept.as_object()?.clone());
        serde_json::from_value(mark).ok()
    }
}

/// How a build ended, as far as the whole folder is concerned.
enum Ended {
    Passed,
    Failed {
        problems: Vec<BuildProblem>,
        more: u32,
    },
    Stopped,
    /// It says nothing about the folder: the mark from before it stands again.
    Nothing,
}

struct Turn {
    id: u64,
    /// The IDE builds, so the next build waits. A command of an agent keeps nobody waiting.
    exclusive: bool,
    before: Option<BuildMark>,
}

struct Held {
    mark: BuildMark,
    /// The build that runs.
    turn: Option<Turn>,
}

#[derive(Default)]
struct Marks {
    /// The one whose build started last is last.
    held: Vec<Held>,
    turns: u64,
}

impl Marks {
    fn at(&mut self, root: &str) -> Option<&mut Held> {
        self.held.iter_mut().find(|h| h.mark.root == root)
    }
}

/// When a folder was last searched. Held during the search, so a second question waits for it.
type Look = Arc<Mutex<Option<Instant>>>;

/// The marks of one repository's folders.
pub(crate) struct Records {
    file: PathBuf,
    marks: Mutex<Marks>,
    /// A build ended: the next one of its folder may start.
    freed: Notify,
    looks: Mutex<HashMap<String, Look>>,
}

/// The records in use, each belonging to one host for as long as that lives.
static OPEN: Mutex<Vec<(Weak<Requests>, Arc<Records>)>> = Mutex::new(Vec::new());

fn now_ms() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64() * 1000.0)
}

/// The folder in the main checkout that `root` is a checkout of; `root` itself outside a repository.
/// Reads files only.
fn identity(root: &Path) -> PathBuf {
    let Some(top) = root.ancestors().find(|dir| dir.join(".git").exists()) else { return root.to_path_buf() };
    let main = ide_vcs::ref_state::linked_worktree_main(top);
    match (main, root.strip_prefix(top)) {
        (Some(main), Ok(rel)) if rel.as_os_str().is_empty() => main,
        (Some(main), Ok(rel)) => main.join(rel),
        _ => root.to_path_buf(),
    }
}

/// `place` as a folder of this project to build in: its own root, or the same folder in a worktree
/// of its repository.
pub(crate) fn place_of(project_root: &Path, place: &Path) -> IdeResult<PathBuf> {
    let own = ide_core::canonicalize(project_root).unwrap_or_else(|_| project_root.to_path_buf());
    match ide_core::canonicalize(place) {
        Ok(place) if place == own => Ok(project_root.to_path_buf()),
        Ok(place) if place.is_dir() && identity(&place) == identity(&own) => Ok(place),
        _ => Err(IdeError::invalid(format!("{} is not a worktree of this project", to_ipc(place)))),
    }
}

/// The windows that show a checkout of the repository `root` is in, or whose factory works there.
fn sinks(host: &Host, root: &Path) -> Vec<SharedSink> {
    let id = identity(root);
    let shows = |p: &Project| identity(&p.root) == id || p.factory_repositories().contains(&id);
    host.projects().iter().filter(|p| !p.light && shows(p)).map(|p| p.sink.clone()).collect()
}

fn tell(sinks: &[SharedSink], root: &str) {
    for sink in sinks {
        sink.emit(IdeEvent::BuildsChanged { root: root.to_owned() });
    }
}

impl Records {
    pub(crate) fn of(host: &Host, root: &Path) -> Arc<Self> {
        let file = host.data_dir.join("builds").join(format!("{}.json", project_key(&identity(root))));
        let mut open = OPEN.lock();
        open.retain(|(owner, _)| owner.strong_count() > 0);
        let ours = |owner: &Weak<Requests>| std::ptr::eq(owner.as_ptr(), Arc::as_ptr(&host.requests));
        if let Some((_, records)) = open.iter().find(|(owner, r)| ours(owner) && r.file == file) {
            return records.clone();
        }
        let records = Arc::new(Self::load(file));
        open.push((Arc::downgrade(&host.requests), records.clone()));
        records
    }

    fn load(file: PathBuf) -> Self {
        let marks: Vec<serde_json::Value> = match std::fs::read(&file) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|e| {
                tracing::warn!(file = %file.display(), %e, "cannot read the record of the last builds");
                Vec::new()
            }),
            Err(_) => Vec::new(),
        };
        let held = marks.into_iter().filter_map(BuildMark::read).map(|mark| {
            // Nobody saw how a build went that the IDE's end cut off.
            let mark = if mark.running {
                let result = Some(BuildResultKind::Stopped);
                BuildMark { running: false, share: None, result, ended_ms: None, ..mark }
            } else {
                mark
            };
            Held { mark: BuildMark { known: true, ..mark }, turn: None }
        });
        let marks = Marks { held: held.collect(), turns: 0 };
        Self { file, marks: Mutex::new(marks), freed: Notify::new(), looks: Mutex::default() }
    }

    fn save(&self, marks: &Marks) {
        let write = || -> IdeResult<()> {
            if let Some(dir) = self.file.parent() {
                std::fs::create_dir_all(dir)?;
            }
            let marks: Vec<&BuildMark> = marks.held.iter().map(|h| &h.mark).collect();
            let bytes = serde_json::to_vec(&marks).map_err(|e| IdeError::internal(e.to_string()))?;
            ide_vfs::write_atomic_strict(&self.file, &bytes)?;
            Ok(())
        };
        if let Err(e) = write() {
            tracing::warn!(file = %self.file.display(), %e, "cannot keep the record of the last builds");
        }
    }

    /// Marks `root` as being built; `None` while the IDE builds it already.
    fn start(&self, root: &str, by: &RunOwner, exclusive: bool) -> Option<u64> {
        let mut marks = self.marks.lock();
        let at = marks.held.iter().position(|h| h.mark.root == root);
        if at.is_some_and(|at| marks.held[at].turn.as_ref().is_some_and(|t| t.exclusive)) {
            return None;
        }
        let before = at.map(|at| marks.held.remove(at)).and_then(|held| match held.turn {
            Some(turn) => turn.before,
            None => Some(held.mark),
        });
        marks.turns += 1;
        let id = marks.turns;
        let mark =
            BuildMark { root: root.to_owned(), running: true, by: Some(by.clone()), known: true, ..Default::default() };
        marks.held.push(Held { mark, turn: Some(Turn { id, exclusive, before }) });
        while marks.held.len() > MAX_MARKS
            && let Some(oldest) = marks.held.iter().position(|h| h.turn.is_none())
        {
            marks.held.remove(oldest);
        }
        self.save(&marks);
        self.looks.lock().remove(root);
        Some(id)
    }

    /// Ends the build `id` of `root`; `false` when another took its place meanwhile.
    fn end(&self, root: &str, id: u64, ended: Ended) -> bool {
        let mut marks = self.marks.lock();
        let Some(held) = marks.at(root) else { return false };
        let Some(turn) = held.turn.take_if(|t| t.id == id) else { return false };
        let (result, problems, more) = match ended {
            Ended::Passed => (BuildResultKind::Passed, Vec::new(), 0),
            Ended::Failed { problems, more } => (BuildResultKind::Failed, problems, more),
            Ended::Stopped => (BuildResultKind::Stopped, Vec::new(), 0),
            Ended::Nothing => {
                match turn.before {
                    Some(before) => held.mark = before,
                    None => marks.held.retain(|h| h.mark.root != root),
                }
                self.save(&marks);
                drop(marks);
                self.freed.notify_waiters();
                return true;
            }
        };
        let mark = &mut held.mark;
        (mark.running, mark.share, mark.ended_ms) = (false, None, Some(now_ms().ceil()));
        (mark.result, mark.problems, mark.more) = (Some(result), problems, more);
        self.save(&marks);
        drop(marks);
        self.freed.notify_waiters();
        true
    }

    fn share(&self, root: &str, id: u64, share: f64) {
        if let Some(held) = self.marks.lock().at(root)
            && held.turn.as_ref().is_some_and(|t| t.id == id)
        {
            held.mark.share = Some(share.clamp(0.0, 1.0));
        }
    }

    /// When the last build of `root` ended, while no change after it is known.
    fn unchanged_since(&self, root: &str) -> Option<f64> {
        let mut marks = self.marks.lock();
        let held = marks.at(root)?;
        held.mark.ended_ms.filter(|_| held.turn.is_none() && held.mark.changed_since.is_none())
    }

    /// Notes that `file` changed after the build that ended at `ended`; `false` when that is no
    /// longer the last one, or a change was known.
    fn changed(&self, root: &str, ended: f64, file: String) -> bool {
        let mut marks = self.marks.lock();
        let Some(held) = marks.at(root) else { return false };
        if held.turn.is_some() || held.mark.ended_ms != Some(ended) || held.mark.changed_since.is_some() {
            return false;
        }
        held.mark.changed_since = Some(file);
        self.save(&marks);
        true
    }

    /// Searches `root` for a change after its last build, unless that was just done. Whether one
    /// was found.
    fn look(&self, root: &str, up_to_date: impl FnOnce() -> bool) -> bool {
        if self.unchanged_since(root).is_none() {
            return false;
        }
        let look = self.looks.lock().entry(root.to_owned()).or_default().clone();
        let mut last = look.lock();
        if last.is_some_and(|at| at.elapsed() < LOOK_EVERY) {
            return false;
        }
        *last = Some(Instant::now());
        let Some(ended) = self.unchanged_since(root) else { return false };
        let Some(file) = newest_change(Path::new(root), ended) else { return false };
        !up_to_date() && self.changed(root, ended, file)
    }

    /// Forgets the folders that are gone.
    fn forget_missing(&self) {
        let mut marks = self.marks.lock();
        let known = marks.held.len();
        marks.held.retain(|h| h.turn.is_some() || Path::new(&h.mark.root).is_dir());
        if marks.held.len() != known {
            self.save(&marks);
        }
    }

    fn all(&self) -> Vec<BuildMark> {
        self.marks.lock().held.iter().map(|h| h.mark.clone()).collect()
    }
}

/// A build under way, which its folder's mark shows. Dropped without an end, it was stopped.
pub(crate) struct Building {
    records: Arc<Records>,
    root: PathBuf,
    key: String,
    turn: u64,
    /// It builds the folder as a whole, not one module or project of it.
    whole: bool,
    sinks: Vec<SharedSink>,
    ended: Ended,
}

impl Building {
    fn started(host: &Host, records: Arc<Records>, root: &Path, turn: u64, whole: bool) -> Self {
        let (key, sinks) = (to_ipc(root), sinks(host, root));
        tell(&sinks, &key);
        let ended = if whole { Ended::Stopped } else { Ended::Nothing };
        Self { records, root: root.to_path_buf(), key, turn, whole, sinks, ended }
    }

    /// Starts a build of `root` by the IDE. One folder is built once at a time: waits for the build
    /// that runs there, saying so with `on_wait`.
    pub(crate) async fn begin(
        host: &Host,
        root: &Path,
        by: &RunOwner,
        whole: bool,
        cancel: &CancellationToken,
        on_wait: impl FnOnce(),
    ) -> IdeResult<Self> {
        let records = Records::of(host, root);
        let key = to_ipc(root);
        let mut on_wait = Some(on_wait);
        loop {
            if cancel.is_cancelled() {
                return Err(IdeError::cancelled());
            }
            let freed = records.freed.notified();
            tokio::pin!(freed);
            // From here on an end is noticed.
            freed.as_mut().enable();
            if let Some(turn) = records.start(&key, by, true) {
                return Ok(Self::started(host, records.clone(), root, turn, whole));
            }
            if let Some(say) = on_wait.take() {
                say();
            }
            tokio::select! {
                _ = freed => {}
                _ = cancel.cancelled() => {}
            }
        }
    }

    /// Whether a build of any folder runs in `host`.
    pub(crate) fn any(host: &Host) -> bool {
        let ours = |owner: &Weak<Requests>| std::ptr::eq(owner.as_ptr(), Arc::as_ptr(&host.requests));
        let records: Vec<_> = OPEN.lock().iter().filter(|(owner, _)| ours(owner)).map(|(_, r)| r.clone()).collect();
        records.iter().any(|r| r.marks.lock().held.iter().any(|h| h.turn.is_some()))
    }

    /// Follows a build command an agent runs in `root` itself; `None` while the IDE builds there.
    pub(crate) fn command(host: &Host, root: &Path, by: &RunOwner) -> Option<Self> {
        let records = Records::of(host, root);
        let turn = records.start(&to_ipc(root), by, false)?;
        Some(Self::started(host, records, root, turn, true))
    }

    /// Tells how far the build is, from the thread it runs on.
    pub(crate) fn progress(&self) -> impl Fn(f32) + Send + Sync + 'static + use<> {
        let (records, key, turn) = (self.records.clone(), self.key.clone(), self.turn);
        move |share| records.share(&key, turn, f64::from(share))
    }

    pub(crate) fn finish(mut self, host: &Host, result: &IdeResult<BuildResult>, cancelled: bool) {
        let stopped = cancelled || result.as_ref().is_err_and(|e| e.kind == ErrorKind::Cancelled);
        self.ended = match result {
            Ok(built) if built.success && self.whole => Ended::Passed,
            // The rest of the folder may be broken all the same.
            Ok(built) if built.success => Ended::Nothing,
            _ if stopped => return self.close(host),
            Ok(built) => {
                let (problems, more) = problems(&built.messages, &self.root);
                Ended::Failed { problems, more }
            }
            // Nothing there to build.
            Err(e) if e.kind == ErrorKind::NotFound => Ended::Nothing,
            Err(e) => {
                let problem = BuildProblem { message: e.message.clone(), ..Default::default() };
                Ended::Failed { problems: vec![problem], more: 0 }
            }
        };
        self.close(host);
    }

    /// The command ended with `code`; without one it was stopped.
    pub(crate) fn exited(mut self, host: &Host, code: Option<i32>) {
        self.ended = match code {
            Some(0) => Ended::Passed,
            Some(_) => Ended::Failed { problems: Vec::new(), more: 0 },
            None => Ended::Stopped,
        };
        self.close(host);
    }

    /// A window opened during the build hears of its end too.
    fn close(mut self, host: &Host) {
        self.sinks = sinks(host, &self.root);
    }
}

impl Drop for Building {
    fn drop(&mut self) {
        let ended = std::mem::replace(&mut self.ended, Ended::Nothing);
        if self.records.end(&self.key, self.turn, ended) {
            tell(&self.sinks, &self.key);
        }
    }
}

/// The first errors of a build of `root`, and how many more it has.
fn problems(messages: &[BuildMessage], root: &Path) -> (Vec<BuildProblem>, u32) {
    let errors = || messages.iter().filter(|m| m.severity == Severity::Error);
    let listed = errors().take(MAX_PROBLEMS).map(|m| BuildProblem {
        file: m.path.as_ref().map(|path| to_ipc(path.strip_prefix(root).unwrap_or(path))),
        line: m.range.map(|r| r.start.line),
        column: m.range.map(|r| r.start.col),
        message: m.text.clone(),
    });
    let more = errors().count().saturating_sub(MAX_PROBLEMS);
    (listed.collect(), u32::try_from(more).unwrap_or(u32::MAX))
}

/// When `path` changed, if that was after `ended`.
fn changed_after(path: &Path, ended: f64) -> Option<f64> {
    let at = std::fs::symlink_metadata(path).ok()?.modified().ok()?;
    let at = at.duration_since(UNIX_EPOCH).ok()?.as_secs_f64() * 1000.0;
    (at > ended && at <= now_ms() + CLOCK_SLACK_MS).then_some(at)
}

/// Whether the missing `path` was removed after `ended`: the folder that held it changed then.
fn removed_after(path: &Path, ended: f64) -> bool {
    path.ancestors().skip(1).find(|dir| dir.is_dir()).is_some_and(|dir| changed_after(dir, ended).is_some())
}

/// Whether a build of `root` can depend on `path`: not on what the IDE or Git keeps there.
fn counts(root: &Path, path: &Path) -> bool {
    path.strip_prefix(root).is_ok_and(|rel| {
        rel.components().next().is_some_and(|first| {
            let first = first.as_os_str();
            first != ide_core::project_dir::DIR && first != ".git"
        })
    })
}

/// Whether `path` belongs to another checkout inside `root`.
fn nested(root: &Path, path: &Path) -> bool {
    path.ancestors().skip(1).take_while(|dir| *dir != root).any(|dir| dir.join(".git").exists())
}

fn name_of(path: &Path) -> Option<String> {
    path.file_name().map(|name| name.to_string_lossy().into_owned())
}

/// The files of `root` that Git tracks or would add; `None` outside a repository.
fn listed_files(root: &Path) -> Option<Vec<PathBuf>> {
    let program = ide_vcs::detected_git_executable().unwrap_or_else(|| PathBuf::from("git"));
    let mut git = Command::new(program);
    git.current_dir(root)
        .args(["-c", "core.fsmonitor=false", "ls-files", "-z", "--cached", "--others", "--exclude-standard"])
        .env("GIT_OPTIONAL_LOCKS", "0")
        .stdin(Stdio::null());
    ide_core::process::prepare(&mut git);
    let out = git.output().ok().filter(|out| out.status.success())?;
    let names = out.stdout.split(|byte| *byte == 0).filter(|name| !name.is_empty());
    Some(names.map(|name| root.join(String::from_utf8_lossy(name).as_ref())).collect())
}

/// The name of the file of `root` that changed last, if that was after `ended`.
fn newest_change(root: &Path, ended: f64) -> Option<String> {
    let mut newest: Option<(f64, PathBuf)> = None;
    let mut removed = None;
    for path in listed_files(root)? {
        // A folder is a repository inside this one.
        if path.is_dir() || !counts(root, &path) {
            continue;
        }
        if let Some(at) = changed_after(&path, ended) {
            if newest.as_ref().is_none_or(|(last, _)| at > *last) {
                newest = Some((at, path));
            }
        } else if removed.is_none() && std::fs::symlink_metadata(&path).is_err() && removed_after(&path, ended) {
            removed = Some(path);
        }
    }
    newest.map(|(_, path)| path).or(removed).and_then(|path| name_of(&path))
}

/// Whether Maven would find nothing to do in `root`, which it knows from what the files contain.
fn maven_up_to_date(root: &Path, cache: &Path, settings: &Settings) -> bool {
    if !root.join("pom.xml").is_file() || !matches!(ide_workspace::workspace::Workspace::load(root), Ok(None)) {
        return false;
    }
    let model = with_maven_sync_options(
        load(&super::workspace::Scope::alone(root.to_path_buf(), cache.to_path_buf(), settings.clone())),
        cache,
    );
    compile::menu_up_to_date(cache, root, &model, None, &CancellationToken::new())
}

/// Where the builds of `root` keep what they know: the folder a window on it would use.
pub(super) fn cache_of(host: &Host, root: &Path) -> PathBuf {
    host.local_data_dir.join("cache").join(project_key(root)).join("build")
}

/// The marks of the project's folder, known or not, and of what was built of its worktrees and in
/// the other repositories its factory works in.
pub(super) async fn marks(host: &Host, project: &Project) -> IdeResult<Vec<BuildMark>> {
    if project.light {
        return Ok(Vec::new());
    }
    let elsewhere = project.factory_repositories();
    let repositories = std::iter::once(&project.root).chain(&elsewhere);
    let all: Vec<Arc<Records>> = repositories.map(|root| Records::of(host, root)).collect();
    let present = all.clone();
    blocking_value(move || present.iter().for_each(|records| records.forget_missing())).await?;
    let settings = Arc::new(project.settings.effective());
    let built = all.iter().flat_map(|records| records.all().into_iter().map(move |mark| (records, mark)));
    let looks = built.map(|(records, mark)| {
        let (records, settings) = (records.clone(), settings.clone());
        let cache = cache_of(host, Path::new(&mark.root));
        blocking_value(move || {
            let root = mark.root;
            records.look(&root, || maven_up_to_date(Path::new(&root), &cache, &settings)).then_some(root)
        })
    });
    let found = futures::future::join_all(looks).await;
    for root in found {
        if let Some(root) = root? {
            tell(&sinks(host, Path::new(&root)), &root);
        }
    }
    let mut marks: Vec<BuildMark> = all.iter().flat_map(|records| records.all()).collect();
    let own = to_ipc(&project.root);
    if !marks.iter().any(|m| m.root == own) {
        marks.push(BuildMark { root: own, ..Default::default() });
    }
    Ok(marks)
}

/// Files of the open project at `root` changed on disk, ignored ones left out: the first after its
/// last build is noted.
pub(super) fn files_changed(host: &Host, root: &Path, changed: &[PathBuf], removed: &[PathBuf]) {
    let records = Records::of(host, root);
    let key = to_ipc(root);
    let Some(ended) = records.unchanged_since(&key) else { return };
    let ours = |path: &Path| counts(root, path) && !nested(root, path);
    let file = changed
        .iter()
        .find(|path| ours(path) && !path.is_dir() && changed_after(path, ended).is_some())
        .or_else(|| removed.iter().find(|path| ours(path) && !path.exists() && removed_after(path, ended)));
    let Some(file) = file.and_then(|path| name_of(path)) else { return };
    let sinks = sinks(host, root);
    if !root.join("pom.xml").is_file() {
        if records.changed(&key, ended, file) {
            tell(&sinks, &key);
        }
        return;
    }
    let Some(settings) = host.projects().iter().find(|p| p.root == root).map(|p| p.settings.effective()) else {
        return;
    };
    let (root, cache) = (root.to_path_buf(), cache_of(host, root));
    host.runtime.spawn_blocking(move || {
        if !maven_up_to_date(&root, &cache, &settings) && records.changed(&key, ended, file) {
            tell(&sinks, &key);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::HostConfig;
    use crate::ops::Channel;
    use crate::ops::build::{build_marks, build_run};
    use ide_build::compile::{BuildEvent, BuildKind, BuildSystem};
    use ide_core::{Pos, Range, RequestId};

    fn git(dir: &Path, args: &[&str]) {
        let out = Command::new("git")
            .current_dir(dir)
            .args(["-c", "user.name=Ida Holm", "-c", "user.email=ida@example.com", "-c", "commit.gpgSign=false"])
            .args(args)
            .output()
            .unwrap();
        assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
    }

    /// The project `orders` with a worktree beside it. Both build with Cargo.
    struct Orders {
        _temp: tempfile::TempDir,
        base: PathBuf,
        root: PathBuf,
        worktree: PathBuf,
        told: Arc<Mutex<Vec<String>>>,
    }

    impl Orders {
        fn new() -> Self {
            let temp = tempfile::tempdir().unwrap();
            let base = ide_core::canonicalize(temp.path()).unwrap();
            let (root, worktree) = (base.join("orders"), base.join("orders.worktrees").join("49"));
            std::fs::create_dir_all(root.join("src")).unwrap();
            let manifest = "[package]\nname = \"orders\"\nversion = \"0.1.0\"\nedition = \"2021\"\n\n[workspace]\n";
            std::fs::write(root.join("Cargo.toml"), manifest).unwrap();
            std::fs::write(root.join("src/lib.rs"), "pub fn tables() -> u32 {\n    12\n}\n").unwrap();
            std::fs::write(root.join(".gitignore"), "target/\nCargo.lock\n").unwrap();
            git(&root, &["init", "-q"]);
            git(&root, &["add", "."]);
            git(&root, &["commit", "-q", "-m", "Orders"]);
            git(&root, &["worktree", "add", "-q", "-b", "task-49", &worktree.to_string_lossy()]);
            Self { _temp: temp, base, root, worktree, told: Arc::default() }
        }

        fn host(&self) -> Arc<Host> {
            let told = self.told.clone();
            let host = Arc::new(Host::new(HostConfig {
                sink_for: Box::new(move |_| {
                    let told = told.clone();
                    Arc::new(move |event: IdeEvent| {
                        if let IdeEvent::BuildsChanged { root } = event {
                            told.lock().push(root);
                        }
                    })
                }),
                ..HostConfig::for_test(&self.base)
            }));
            host.trust.decide(&self.root, true, false).unwrap();
            host.open_project("main", &self.root).unwrap();
            host
        }

        async fn build(&self, host: &Host, place: Option<&Path>) -> IdeResult<BuildResult> {
            let (request, place) = (RequestId::next(), place.map(Path::to_path_buf));
            build_run(host, "main", BuildKind::Build, None, None, place, request, vec![], Channel::new(|_| {})).await
        }

        /// The mark of `root` after a fresh look at the files.
        async fn mark(&self, host: &Host, root: &Path) -> Option<BuildMark> {
            Records::of(host, &self.root).looks.lock().clear();
            let root = to_ipc(root);
            build_marks(host, "main").await.unwrap().into_iter().find(|m| m.root == root)
        }

        fn told(&self) -> Vec<String> {
            std::mem::take(&mut *self.told.lock())
        }
    }

    /// Longer than the clock of a file system may lag behind.
    async fn a_moment() {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_build_of_a_worktree_leaves_the_projects_mark_alone() {
        let orders = Orders::new();
        let host = orders.host();
        assert!(!orders.mark(&host, &orders.root).await.unwrap().known);
        assert!(orders.mark(&host, &orders.worktree).await.is_none());

        assert!(orders.build(&host, Some(&orders.worktree)).await.unwrap().success);
        let there = orders.mark(&host, &orders.worktree).await.unwrap();
        assert_eq!((there.result, there.running, there.known), (Some(BuildResultKind::Passed), false, true));
        assert_eq!((there.by, there.changed_since), (Some(RunOwner::person()), None));
        assert!(there.ended_ms.is_some());
        assert_eq!(orders.told(), [to_ipc(&orders.worktree), to_ipc(&orders.worktree)], "the start and the end");
        assert!(!orders.mark(&host, &orders.root).await.unwrap().known);
        assert!(!orders.root.join("target").exists());

        std::fs::write(orders.worktree.join("src/lib.rs"), "pub fn tables() -> u32 {\n    \"twelve\"\n}\n").unwrap();
        assert!(!orders.build(&host, Some(&orders.worktree)).await.unwrap().success);
        let there = orders.mark(&host, &orders.worktree).await.unwrap();
        assert_eq!((there.result, there.more), (Some(BuildResultKind::Failed), 0));
        assert_eq!((there.problems[0].file.as_deref(), there.problems[0].line), (Some("src/lib.rs"), Some(1)));

        // Without a place it is the project, as ever.
        assert!(orders.build(&host, None).await.unwrap().success);
        assert_eq!(orders.mark(&host, &orders.root).await.unwrap().result, Some(BuildResultKind::Passed));
        assert_eq!(orders.mark(&host, &orders.worktree).await.unwrap().result, Some(BuildResultKind::Failed));
        host.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn only_the_project_and_its_worktrees_are_places() {
        let orders = Orders::new();
        let host = orders.host();
        let other = orders.base.join("other");
        std::fs::create_dir(&other).unwrap();
        git(&other, &["init", "-q"]);
        for place in [other, orders.root.join("src"), orders.worktree.join("src"), orders.base.join("missing")] {
            let error = orders.build(&host, Some(&place)).await.unwrap_err();
            assert_eq!(error.kind, ErrorKind::InvalidInput, "{}", place.display());
        }
        assert_eq!(place_of(&orders.root, &orders.root).unwrap(), orders.root);
        assert_eq!(place_of(&orders.worktree, &orders.root).unwrap(), orders.root);
        assert!(orders.told().is_empty());
        host.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_task_in_another_repository_is_built_there_once_that_is_named_and_trusted() {
        let orders = Orders::new();
        let host = orders.host();
        let (payments, task) = (orders.base.join("payments"), orders.base.join("payments.worktrees").join("61"));
        std::fs::create_dir_all(payments.join("src")).unwrap();
        for file in ["Cargo.toml", "src/lib.rs", ".gitignore"] {
            std::fs::copy(orders.root.join(file), payments.join(file)).unwrap();
        }
        git(&payments, &["init", "-q"]);
        git(&payments, &["add", "."]);
        git(&payments, &["commit", "-q", "-m", "Payments"]);
        git(&payments, &["worktree", "add", "-q", "-b", "task-61", &task.to_string_lossy()]);
        let project = host.project("main").unwrap();

        host.trust.decide(&payments, true, false).unwrap();
        let unnamed = orders.build(&host, Some(&task)).await.unwrap_err();
        assert_eq!(unnamed.kind, ErrorKind::InvalidInput);
        host.trust.decide(&payments, false, false).unwrap();
        project.set_factory_repositories(vec![payments.clone()]);
        let untrusted = orders.build(&host, Some(&task)).await.unwrap_err().message;
        assert!(untrusted.starts_with("payments is not trusted"), "{untrusted}");
        assert!(!task.join("target").exists());
        assert!(orders.mark(&host, &task).await.is_none());

        host.trust.decide(&payments, true, false).unwrap();
        orders.told();
        assert!(orders.build(&host, Some(&task)).await.unwrap().success);
        assert!(task.join("target").exists() && !payments.join("target").exists());
        assert_eq!(orders.told(), [to_ipc(&task), to_ipc(&task)], "the start and the end");
        assert_eq!(orders.mark(&host, &task).await.unwrap().result, Some(BuildResultKind::Passed));
        assert!(!orders.mark(&host, &orders.root).await.unwrap().known);

        // An agent builds in the project alone.
        let by = RunOwner { kind: ide_run::RunOwnerKind::Member, ..RunOwner::person() };
        let order = crate::ops::build::BuildOrder {
            kind: BuildKind::Build,
            file: None,
            cmake: None,
            place: Some(task),
            by,
            clear: Some(Vec::new()),
        };
        let on_event = Channel::new(|_| {});
        let refused = crate::ops::build::build_order(&host, "main", order, RequestId::next(), on_event).await;
        assert_eq!(refused.unwrap_err().kind, ErrorKind::InvalidInput);
        host.shutdown().await;
    }

    #[test]
    fn a_project_inside_its_repository_is_built_in_the_same_folder_of_a_worktree() {
        let orders = Orders::new();
        let (api, there) = (orders.root.join("src"), orders.worktree.join("src"));
        assert_eq!(place_of(&api, &there).unwrap(), there);
        assert!(place_of(&api, &orders.worktree).is_err());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_change_after_a_build_names_the_file_and_an_ignored_one_does_not_count() {
        let orders = Orders::new();
        let host = orders.host();
        orders.build(&host, Some(&orders.worktree)).await.unwrap();
        orders.build(&host, None).await.unwrap();
        a_moment().await;
        orders.told();

        std::fs::create_dir_all(orders.worktree.join("target")).unwrap();
        std::fs::write(orders.worktree.join("target/notes.txt"), "x").unwrap();
        assert_eq!(orders.mark(&host, &orders.worktree).await.unwrap().changed_since, None);
        assert!(orders.told().is_empty());

        std::fs::write(orders.worktree.join("src/menu.rs"), "").unwrap();
        assert_eq!(orders.mark(&host, &orders.worktree).await.unwrap().changed_since.as_deref(), Some("menu.rs"));
        assert_eq!(orders.mark(&host, &orders.root).await.unwrap().changed_since, None);
        assert_eq!(orders.told(), [to_ipc(&orders.worktree)], "told once");

        // The next build takes the change in.
        orders.build(&host, Some(&orders.worktree)).await.unwrap();
        assert_eq!(orders.mark(&host, &orders.worktree).await.unwrap().changed_since, None);
        a_moment().await;
        std::fs::remove_file(orders.worktree.join("src/lib.rs")).unwrap();
        assert_eq!(orders.mark(&host, &orders.worktree).await.unwrap().changed_since.as_deref(), Some("lib.rs"));
        host.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_watcher_of_the_project_names_what_changed_after_the_end() {
        let orders = Orders::new();
        let host = orders.host();
        orders.build(&host, None).await.unwrap();
        orders.told();
        let lib = orders.root.join("src/lib.rs");
        // Written before the end and reported after it.
        crate::ops::build::files_changed(&host, &orders.root, std::slice::from_ref(&lib), &[]);
        assert!(orders.told().is_empty());

        a_moment().await;
        let own = orders.root.join(ide_core::project_dir::DIR).join("settings.toml");
        std::fs::create_dir_all(own.parent().unwrap()).unwrap();
        std::fs::write(&own, "").unwrap();
        crate::ops::build::files_changed(&host, &orders.root, &[own], &[]);
        assert!(orders.told().is_empty());

        std::fs::write(&lib, "pub fn tables() -> u32 {\n    14\n}\n").unwrap();
        for _ in 0..2 {
            crate::ops::build::files_changed(&host, &orders.root, std::slice::from_ref(&lib), &[]);
        }
        assert_eq!(orders.told(), [to_ipc(&orders.root)]);
        assert_eq!(orders.mark(&host, &orders.root).await.unwrap().changed_since.as_deref(), Some("lib.rs"));
        host.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_restart_keeps_the_marks_and_what_ran_was_stopped() {
        let orders = Orders::new();
        let first = orders.host();
        orders.build(&first, None).await.unwrap();
        let before = orders.mark(&first, &orders.root).await.unwrap();
        let token = CancellationToken::new();
        let person = RunOwner::person();
        let running = Building::begin(&first, &orders.worktree, &person, true, &token, || {}).await.unwrap();
        assert!(orders.mark(&first, &orders.worktree).await.unwrap().running);

        // The first host ends as in a crash: its build never does.
        first.close_project("main");
        first.shutdown().await;
        drop(first);
        let second = orders.host();
        assert_eq!(orders.mark(&second, &orders.root).await.unwrap(), before);
        let cut = orders.mark(&second, &orders.worktree).await.unwrap();
        assert_eq!((cut.running, cut.result, cut.ended_ms), (false, Some(BuildResultKind::Stopped), None));
        assert_eq!(cut.by, Some(person));
        second.shutdown().await;
        drop(running);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn one_folder_is_built_once_at_a_time_and_two_side_by_side() {
        let orders = Orders::new();
        let host = orders.host();
        let (token, person) = (CancellationToken::new(), RunOwner::person());
        let first = Building::begin(&host, &orders.root, &person, true, &token, || {}).await.unwrap();
        assert!(host.work_in_progress().builds);
        // The worktree is free.
        orders.build(&host, Some(&orders.worktree)).await.unwrap();

        let waits = Arc::new(Notify::new());
        let (said, at, root) = (waits.clone(), host.clone(), orders.root.clone());
        let second = tokio::spawn(async move {
            let (token, person) = (CancellationToken::new(), RunOwner::person());
            Building::begin(&at, &root, &person, true, &token, || said.notify_one()).await.map(drop)
        });
        waits.notified().await;
        assert!(!second.is_finished());
        drop(first);
        second.await.unwrap().unwrap();
        assert!(!host.work_in_progress().builds);

        let _held = Building::begin(&host, &orders.root, &person, true, &token, || {}).await.unwrap();
        let gone = CancellationToken::new();
        let stop = gone.clone();
        let refused = Building::begin(&host, &orders.root, &person, true, &gone, || stop.cancel()).await;
        assert_eq!(refused.err().unwrap().kind, ErrorKind::Cancelled);
        host.shutdown().await;
    }

    fn records(dir: &Path) -> Records {
        Records::load(dir.join("builds/orders.json"))
    }

    #[test]
    fn a_build_of_one_module_decides_only_when_it_fails() {
        let dir = tempfile::tempdir().unwrap();
        let (records, person) = (records(dir.path()), RunOwner::person());
        let result = || records.all().first().and_then(|m| m.result);
        let id = records.start("/orders", &person, true).unwrap();
        assert!(records.end("/orders", id, Ended::Nothing));
        assert!(records.all().is_empty());

        let id = records.start("/orders", &person, true).unwrap();
        records.share("/orders", id, 0.57);
        assert_eq!(records.all()[0].share, Some(0.57));
        assert!(records.end("/orders", id, Ended::Passed));
        let passed = records.all();
        assert_eq!((passed[0].result, passed[0].share), (Some(BuildResultKind::Passed), None));

        let id = records.start("/orders", &person, true).unwrap();
        assert_eq!(result(), None);
        records.end("/orders", id, Ended::Nothing);
        assert_eq!(records.all(), passed);

        let id = records.start("/orders", &person, true).unwrap();
        records.end("/orders", id, Ended::Failed { problems: vec![], more: 0 });
        assert_eq!(result(), Some(BuildResultKind::Failed));
    }

    #[test]
    fn an_agents_command_keeps_nobody_waiting_and_loses_its_place_to_the_ide() {
        let dir = tempfile::tempdir().unwrap();
        let (records, person) = (records(dir.path()), RunOwner::person());
        let command = records.start("/orders", &person, false).unwrap();
        let build = records.start("/orders", &person, true).unwrap();
        assert!(records.start("/orders", &person, false).is_none());
        assert!(!records.end("/orders", command, Ended::Passed));
        assert!(records.all()[0].running);
        assert!(records.end("/orders", build, Ended::Stopped));
        assert_eq!(records.all()[0].result, Some(BuildResultKind::Stopped));
    }

    #[test]
    fn the_folder_built_longest_ago_is_forgotten_first() {
        let dir = tempfile::tempdir().unwrap();
        let (kept, person) = (records(dir.path()), RunOwner::person());
        for n in 0..=MAX_MARKS {
            let root = format!("/orders.worktrees/{n}");
            let id = kept.start(&root, &person, true).unwrap();
            kept.end(&root, id, Ended::Passed);
        }
        let marks = records(dir.path()).all();
        assert_eq!((marks.len(), marks[0].root.as_str()), (MAX_MARKS, "/orders.worktrees/1"));
    }

    #[test]
    fn a_record_with_fewer_fields_loads() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("builds")).unwrap();
        std::fs::write(dir.path().join("builds/orders.json"), r#"[{"root":"/orders","result":"passed"}]"#).unwrap();
        let mark = records(dir.path()).all().remove(0);
        assert_eq!((mark.result, mark.known, mark.by), (Some(BuildResultKind::Passed), true, None));
    }

    #[test]
    fn a_failed_build_lists_its_first_errors_by_their_place_in_the_folder() {
        let root = Path::new("/orders");
        let message = |severity, n: u32| BuildMessage {
            severity,
            text: format!("m{n}"),
            path: Some(root.join("src/Shop.cs").into()),
            range: Some(Range { start: Pos { line: n, col: 4 }, end: Pos { line: n, col: 9 } }),
            code: None,
        };
        let mut messages = vec![message(Severity::Warning, 0)];
        messages.extend((1..=23).map(|n| message(Severity::Error, n)));
        let (listed, more) = problems(&messages, root);
        assert_eq!((listed.len(), more), (MAX_PROBLEMS, 3));
        let first =
            BuildProblem { file: Some("src/Shop.cs".into()), line: Some(1), column: Some(4), message: "m1".into() };
        assert_eq!(listed[0], first);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn what_was_reported_while_building_is_the_share() {
        let orders = Orders::new();
        let host = orders.host();
        let (token, person) = (CancellationToken::new(), RunOwner::person());
        let building = Building::begin(&host, &orders.root, &person, true, &token, || {}).await.unwrap();
        building.progress()(0.25);
        assert_eq!(orders.mark(&host, &orders.root).await.unwrap().share, Some(0.25));
        let result = BuildResult {
            system: BuildSystem::Cargo,
            title: "orders".into(),
            success: false,
            errors: 0,
            warnings: 0,
            duration_ms: 1.0,
            messages: Vec::new(),
            output_dirs: Vec::new(),
        };
        building.finish(&host, &Ok(result), true);
        let mark = orders.mark(&host, &orders.root).await.unwrap();
        assert_eq!((mark.result, mark.share), (Some(BuildResultKind::Stopped), None));
        let events: Channel<BuildEvent> = Channel::new(|_| {});
        let cancelled = RequestId::next();
        host.cancel_request(cancelled);
        let built = build_run(&host, "main", BuildKind::Build, None, None, None, cancelled, vec![], events).await;
        assert_eq!(built.unwrap_err().kind, ErrorKind::Cancelled);
        host.shutdown().await;
    }
}
