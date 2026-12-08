//! Detection, the layer under [`super::git_guard`]: around every command an agent that works
//! through the IDE runs, the project's repositories (HEAD, local branches, tags, remote-tracking
//! branches) and Claude Code's own configuration files are read before and compared while it
//! runs and once it ended. What changed outside the Commit window is told three ways: the agent's
//! next tool result says it plainly (its timeline marks that call), and the window gets
//! [`IdeEvent::AgentOutsideCommit`] for a notification. Nothing is reverted.
//!
//! The user's own changes through the IDE (a commit in the Commit window, a pull, a push, a
//! checkout) run through [`crate::Project::with_disk_sync`], which reports what came before them
//! and takes their changes into the baseline, so they are never counted as the agent's. Changes
//! made outside the IDE (the user's terminal) while an agent command runs are counted.

use super::git_guard::session_roots;
use crate::Project;
use crate::mcp::tool::Call;
use ide_core::event::{AgentGitChange, OUTSIDE_COMMIT_MARKER};
use ide_core::{IdeEvent, IdeResult};
use parking_lot::Mutex;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// How often a running command's changes are looked for.
const POLL: Duration = Duration::from_secs(3);
/// Commits whose time is this much before the baseline still count as made during it (clock
/// steps, second resolution).
const SLACK_SECS: i64 = 5;
/// Claude Code's own configuration, relative to a project root (files under `.claude/hooks` too).
const CONFIG_FILES: [&str; 3] = [".claude/settings.json", ".claude/settings.local.json", ".mcp.json"];
const CONFIG_DIR: &str = ".claude/hooks";

/// What a snapshot records, one value each.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Key {
    /// The commit HEAD of a working tree points at.
    Head(PathBuf),
    /// The branch HEAD of a working tree is on.
    HeadBranch(PathBuf),
    /// A ref of a repository (by common directory).
    Ref(PathBuf, String),
    /// A configuration file's content (a hash).
    File(PathBuf),
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Snapshot {
    values: BTreeMap<Key, String>,
    /// A working tree of each repository (by common directory), to read commits in.
    trees: BTreeMap<PathBuf, PathBuf>,
}

fn now_secs() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

fn hash(bytes: &[u8]) -> String {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    bytes.hash(&mut h);
    format!("{:016x}:{}", h.finish(), bytes.len())
}

fn config_files(root: &Path, out: &mut Vec<PathBuf>) {
    out.extend(CONFIG_FILES.iter().map(|f| root.join(f)));
    let mut stack = vec![(root.join(CONFIG_DIR), 0)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            match entry.file_type() {
                Ok(t) if t.is_dir() && depth < 4 => stack.push((path, depth + 1)),
                Ok(t) if !t.is_dir() => out.push(path),
                _ => {}
            }
        }
    }
}

impl Snapshot {
    /// The repositories `roots` and `vcs_roots` are in, and the configuration under `roots`.
    pub(crate) fn take(roots: &[PathBuf], vcs_roots: &[PathBuf]) -> Self {
        let mut snap = Self::default();
        let mut seen = BTreeSet::new();
        for dir in roots.iter().chain(vcs_roots) {
            let Ok(Some(state)) = ide_vcs::ref_state::ref_state(dir) else { continue };
            if !seen.insert(state.toplevel.clone()) {
                continue;
            }
            if let Some(head) = state.head {
                snap.values.insert(Key::Head(state.toplevel.clone()), head);
            }
            if let Some(branch) = state.head_branch {
                snap.values.insert(Key::HeadBranch(state.toplevel.clone()), branch);
            }
            for (name, id) in state.refs {
                snap.values.insert(Key::Ref(state.common_dir.clone(), name), id);
            }
            snap.trees.entry(state.common_dir).or_insert(state.toplevel);
        }
        let mut files = Vec::new();
        for root in roots {
            config_files(root, &mut files);
        }
        for file in files {
            if let Ok(bytes) = std::fs::read(&file) {
                snap.values.insert(Key::File(file), hash(&bytes));
            }
        }
        snap
    }

    fn tree_of<'a>(&'a self, key: &'a Key) -> Option<&'a Path> {
        match key {
            Key::Head(tree) | Key::HeadBranch(tree) => Some(tree),
            Key::Ref(common, _) => self.trees.get(common).map(PathBuf::as_path),
            Key::File(_) => None,
        }
    }

    /// Sets every value that changed from `before` to `after` to its `after` value.
    fn absorb(&mut self, before: &Snapshot, after: &Snapshot) {
        let keys: BTreeSet<&Key> = before.values.keys().chain(after.values.keys()).collect();
        for key in keys {
            let (old, new) = (before.values.get(key), after.values.get(key));
            if old == new {
                continue;
            }
            match new {
                Some(value) => self.values.insert(key.clone(), value.clone()),
                None => self.values.remove(key),
            };
        }
        for (common, tree) in &after.trees {
            self.trees.entry(common.clone()).or_insert_with(|| tree.clone());
        }
    }
}

fn made_since(dir: Option<&Path>, id: &str, since: i64) -> bool {
    dir.and_then(|d| ide_vcs::ref_state::commit_time(d, id)).is_some_and(|t| t >= since)
}

/// What changed from `before` to `after` that the agent isn't allowed to change; `since` is when
/// the watch began (seconds since the epoch).
fn changes(before: &Snapshot, after: &Snapshot, since: i64) -> Vec<AgentGitChange> {
    let keys: BTreeSet<&Key> = before.values.keys().chain(after.values.keys()).collect();
    let local: BTreeSet<&String> = after
        .values
        .iter()
        .filter(|(k, _)| matches!(k, Key::Head(_)) || matches!(k, Key::Ref(_, r) if r.starts_with("refs/heads/")))
        .map(|(_, v)| v)
        .collect();
    let known: BTreeSet<&String> = before.values.values().collect();
    let mut out = Vec::new();
    for key in keys {
        let (old, new) = (before.values.get(key), after.values.get(key));
        if old == new {
            continue;
        }
        let tree = after.tree_of(key).or_else(|| before.tree_of(key));
        let repo = || tree.map(|t| t.to_path_buf().into()).unwrap_or_else(|| PathBuf::new().into());
        match key {
            Key::Ref(_, name) if name.starts_with("refs/heads/") => out.push(AgentGitChange::Branch {
                repo: repo(),
                name: name["refs/heads/".len()..].to_owned(),
                from: old.cloned(),
                to: new.cloned(),
            }),
            Key::Ref(_, name) if name.starts_with("refs/tags/") => {
                // Tags a fetch brings point at commits made before; one made here at a new one.
                if new.is_none_or(|id| made_since(tree, id, since)) {
                    out.push(AgentGitChange::Tag {
                        repo: repo(),
                        name: name["refs/tags/".len()..].to_owned(),
                        to: new.cloned(),
                    });
                }
            }
            Key::Ref(_, name) if name.starts_with("refs/remotes/") => {
                if let Some(id) = new.filter(|id| local.contains(id)) {
                    out.push(AgentGitChange::Push {
                        repo: repo(),
                        remote_ref: name["refs/remotes/".len()..].to_owned(),
                        commit: id.clone(),
                    });
                }
            }
            Key::Head(tree_dir) => {
                let detached = !after.values.contains_key(&Key::HeadBranch(tree_dir.clone()));
                if let Some(id) = new.filter(|id| detached && !known.contains(id) && made_since(tree, id, since)) {
                    out.push(AgentGitChange::Commit { repo: repo(), commit: id.clone() });
                }
            }
            Key::File(path) => out.push(AgentGitChange::Config { path: path.clone().into() }),
            Key::Ref(..) | Key::HeadBranch(_) => {}
        }
    }
    out
}

fn short(id: &str) -> &str {
    &id[..id.len().min(7)]
}

/// The paragraph that tells the agent what it changed, in its tool result.
fn told(changes: &[AgentGitChange], root: &Path) -> String {
    let shown = |p: &Path| match p.strip_prefix(root) {
        Ok(rel) if rel.as_os_str().is_empty() => "the project's repository".to_owned(),
        Ok(rel) => format!("the repository {}", rel.display()),
        Err(_) => format!("the repository {}", p.display()),
    };
    let lines: Vec<String> = changes
        .iter()
        .map(|c| match c {
            AgentGitChange::Branch { repo, name, from: None, to: Some(to) } => {
                format!("created branch {name} at {} in {}", short(to), shown(&repo.0))
            }
            AgentGitChange::Branch { repo, name, to: None, .. } => {
                format!("deleted branch {name} in {}", shown(&repo.0))
            }
            AgentGitChange::Branch { repo, name, to: Some(to), .. } => {
                format!("moved branch {name} to {} in {}", short(to), shown(&repo.0))
            }
            AgentGitChange::Commit { repo, commit } => {
                format!("made commit {} on a detached HEAD in {}", short(commit), shown(&repo.0))
            }
            AgentGitChange::Tag { repo, name, to: Some(to) } => {
                format!("set tag {name} to {} in {}", short(to), shown(&repo.0))
            }
            AgentGitChange::Tag { repo, name, to: None } => format!("deleted tag {name} in {}", shown(&repo.0)),
            AgentGitChange::Push { repo, remote_ref, commit } => {
                format!("pushed {} to {remote_ref} from {}", short(commit), shown(&repo.0))
            }
            AgentGitChange::Config { path } => format!(
                "changed {}, Claude Code's own configuration",
                path.0.strip_prefix(root).unwrap_or(&path.0).display()
            ),
        })
        .collect();
    format!(
        "{OUTSIDE_COMMIT_MARKER}: a command you ran {}. That is not allowed: commits, branches, tags and pushes are the \
         user's (call prepare_commit and let the user commit and push), and so is Claude Code's own configuration. \
         Nothing was reverted. Tell the user what happened, and don't do it again.",
        lines.join("; ")
    )
}

struct Open {
    id: u64,
    task: String,
    provider: String,
    /// Whether the command still runs; `None` while it starts.
    alive: Option<Box<dyn Fn() -> bool + Send + Sync>>,
}

struct State {
    baseline: Snapshot,
    since: i64,
    roots: Vec<PathBuf>,
    vcs_roots: Vec<PathBuf>,
    open: Vec<Open>,
    /// The task whose command was watched last, for changes found after every command ended.
    last: (String, String),
    /// Which poller looks at this watch (a later watch has its own).
    poller: u64,
}

/// The watch of one project: present while a command an agent started may still run.
#[derive(Default)]
pub(crate) struct Watch {
    state: Mutex<Option<State>>,
    /// What each task (by id) is told with its next tool result.
    pending: Mutex<HashMap<String, Vec<String>>>,
    next_id: std::sync::atomic::AtomicU64,
    /// One check at a time, so a change is reported once.
    checking: Mutex<()>,
    /// Changes the IDE makes for the user in progress: no check counts them meanwhile.
    ide_changes: std::sync::atomic::AtomicUsize,
}

impl Watch {
    fn active(&self) -> bool {
        self.state.lock().is_some()
    }

    /// Compares the project with the baseline: reports what changed (to the tasks whose commands
    /// may have done it) and makes the present state the baseline. Forgets the commands that
    /// ended before it looked, and the baseline once none is left. Returns the state it read.
    pub(crate) fn check(&self, project: &Project) -> Option<Snapshot> {
        let _one = self.checking.lock();
        if self.ide_changes.load(std::sync::atomic::Ordering::SeqCst) > 0 {
            return None;
        }
        let (baseline, since, roots, vcs_roots, ended) = {
            let mut guard = self.state.lock();
            let state = guard.as_mut()?;
            // Asked before reading, so a command that ends meanwhile is looked at once more.
            let ended: Vec<u64> =
                state.open.iter().filter(|o| o.alive.as_ref().is_some_and(|f| !f())).map(|o| o.id).collect();
            (state.baseline.clone(), state.since, state.roots.clone(), state.vcs_roots.clone(), ended)
        };
        let now = Snapshot::take(&roots, &vcs_roots);
        let found = changes(&baseline, &now, since);
        let mut guard = self.state.lock();
        let state = guard.as_mut()?;
        if !found.is_empty() {
            let mut tasks: Vec<(String, String)> =
                state.open.iter().map(|o| (o.task.clone(), o.provider.clone())).collect();
            tasks.sort();
            tasks.dedup();
            if tasks.is_empty() {
                tasks.push(state.last.clone());
            }
            let text = told(&found, &project.root);
            let mut pending = self.pending.lock();
            for (task, provider) in tasks {
                pending.entry(task.clone()).or_default().push(text.clone());
                project.sink.emit(IdeEvent::AgentOutsideCommit { task_id: task, provider, changes: found.clone() });
            }
        }
        state.baseline.absorb(&baseline, &now);
        state.open.retain(|o| !ended.contains(&o.id));
        if state.open.is_empty() {
            *guard = None;
        }
        Some(now)
    }

    /// Before the IDE changes the repositories for the user: reports what agent commands changed
    /// so far and returns the state to compare the user's change with ([`Self::after_ide_change`]).
    pub(crate) fn before_ide_change(&self, project: &Project) -> Option<Snapshot> {
        if !self.active() {
            return None;
        }
        let before = self.check(project)?;
        self.ide_changes.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Some(before)
    }

    /// After the IDE changed the repositories for the user: takes those changes into the baseline.
    pub(crate) fn after_ide_change(&self, before: Snapshot) {
        let roots = self.state.lock().as_ref().map(|s| (s.roots.clone(), s.vcs_roots.clone()));
        if let Some((roots, vcs_roots)) = roots {
            let after = Snapshot::take(&roots, &vcs_roots);
            let _one = self.checking.lock();
            if let Some(state) = self.state.lock().as_mut() {
                state.baseline.absorb(&before, &after);
            }
        }
        self.ide_changes.fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
    }

    /// What `task` has not been told yet, once.
    fn take_pending(&self, task: &str) -> Vec<String> {
        self.pending.lock().remove(task).unwrap_or_default()
    }
}

/// A command about to start, watched until [`Watching::running`]'s check says it ended. Dropped
/// without that (the command didn't start), it is forgotten.
pub(crate) struct Watching {
    project: Arc<Project>,
    id: u64,
    started: bool,
}

impl Watching {
    /// The command started; `alive` says whether it still runs.
    pub(crate) fn running(mut self, alive: impl Fn() -> bool + Send + Sync + 'static) {
        self.started = true;
        if let Some(state) = self.project.agent_git_watch.state.lock().as_mut()
            && let Some(open) = state.open.iter_mut().find(|o| o.id == self.id)
        {
            open.alive = Some(Box::new(alive));
        }
    }
}

impl Drop for Watching {
    fn drop(&mut self) {
        if self.started {
            return;
        }
        let mut guard = self.project.agent_git_watch.state.lock();
        if let Some(state) = guard.as_mut() {
            state.open.retain(|o| o.id != self.id);
            if state.open.is_empty() {
                *guard = None;
            }
        }
    }
}

/// Starts watching a command `call` is about to start, when its caller works through the IDE:
/// reads the baseline if no other command is watched, and looks again every few seconds until
/// the commands ended.
pub(crate) async fn begin(call: &Call) -> IdeResult<Option<Watching>> {
    let Some(session) = call.caller_session.as_ref().filter(|c| c.workbench) else { return Ok(None) };
    let project = call.project().clone();
    let watch = &project.agent_git_watch;
    let fresh = !watch.active();
    let baseline = if fresh {
        let (roots, vcs_roots) = session_roots(call);
        let (r, v) = (roots.clone(), vcs_roots.clone());
        Some((call.host().blocking(move || Ok(Snapshot::take(&r, &v))).await?, roots, vcs_roots))
    } else {
        None
    };
    let id = watch.next_id.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let task = (session.task_id.clone(), session.provider.clone());
    let added = {
        let mut guard = watch.state.lock();
        let poller = match (guard.is_none(), baseline) {
            (true, Some((baseline, roots, vcs_roots))) => {
                *guard = Some(State {
                    baseline,
                    since: now_secs() - SLACK_SECS,
                    roots,
                    vcs_roots,
                    open: Vec::new(),
                    last: task.clone(),
                    poller: id,
                });
                Some(id)
            }
            // Another check ended the watch meanwhile: the baseline is read again.
            (true, None) => None,
            (false, _) => None,
        };
        match guard.as_mut() {
            Some(state) => {
                state.last = task.clone();
                state.open.push(Open { id, task: task.0, provider: task.1, alive: None });
                Some(poller)
            }
            None => None,
        }
    };
    let Some(poller) = added else { return Box::pin(begin(call)).await };
    if let Some(poller) = poller {
        let project = project.clone();
        tokio::spawn(async move {
            let mine = move |p: &Project| p.agent_git_watch.state.lock().as_ref().is_some_and(|s| s.poller == poller);
            while mine(&project) {
                tokio::time::sleep(POLL).await;
                let p = project.clone();
                if tokio::task::spawn_blocking(move || mine(&p).then(|| p.agent_git_watch.check(&p))).await.is_err() {
                    break;
                }
            }
        });
    }
    Ok(Some(Watching { project, id, started: false }))
}

/// The result of a tool call by an agent that works through the IDE (task `task`), with what its
/// commands changed outside the Commit window since it was last told, after one more look.
pub(crate) fn tell(project: &Project, task: &str, result: Result<String, String>) -> Result<String, String> {
    if project.agent_git_watch.active() {
        project.agent_git_watch.check(project);
    }
    let told = project.agent_git_watch.take_pending(task);
    if told.is_empty() {
        return result;
    }
    let told = told.join("\n\n");
    match result {
        Ok(out) => Ok(match serde_json::from_str::<serde_json::Value>(&out) {
            Ok(serde_json::Value::Object(mut map)) => {
                map.insert("outsideCommitWindow".into(), told.into());
                serde_json::Value::Object(map).to_string()
            }
            _ => format!("{out}\n\n{told}"),
        }),
        Err(e) => Err(format!("{e}\n\n{told}")),
    }
}
