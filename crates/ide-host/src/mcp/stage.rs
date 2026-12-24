//! What happens in `Registry::call_from` between an agent session's IDE tool call that changes
//! or runs something and its handler: Pause and Step hold it while the user has paused the
//! session, and stage before execute lets a window that follows the session reveal where an
//! edit lands before it lands. Both read the tool's descriptor, never the tool itself, so every
//! tool that edits or runs is covered as it is added. Read-only calls pass straight through.

use super::tool::Call;
use crate::{Host, Project};
use ide_command::command;
use ide_core::event::{AgentHeldCall, AgentPauseState, McpUiRequest};
use ide_core::{CancellationToken, IdeEvent, IdeResult, IpcPath};
use ide_mcp::descriptors::{ToolDescriptor, ToolKind};
use parking_lot::Mutex;
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Weak};
use std::time::Duration;
use tokio::sync::watch;

/// How long an edit waits for a following window to reveal where it lands.
const REVEAL_WAIT: Duration = Duration::from_millis(250);
/// How long a call is held before the tool answers that the session is paused: below Claude
/// Code's MCP tool timeout (over 200 s measured, see `commit.rs`), so the agent hears it from
/// the tool rather than from a timeout; the release then comes as its next message.
const HOLD_LIMIT: Duration = Duration::from_secs(120);

/// Whether a call changes or runs something (held while paused): a tool that isn't read-only,
/// unless its descriptor says it reads or searches. A tool without a descriptor (a plugin's)
/// goes by its read-only flag alone.
pub(crate) fn acts(descriptor: Option<&ToolDescriptor>, writes: bool) -> bool {
    writes && !matches!(descriptor.map(|d| d.kind), Some(ToolKind::Read | ToolKind::Search))
}

/// Whether a following window reveals where the call lands before it runs: an edit's file.
pub(crate) fn reveals(descriptor: &ToolDescriptor) -> bool {
    matches!(descriptor.kind, ToolKind::Edit | ToolKind::Delete | ToolKind::Move)
}

/// What came of holding a call.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Hold {
    /// Not paused, or released: run it.
    Go,
    /// The user stopped the task: don't run it.
    Stopped,
    /// The caller went away.
    Cancelled,
    /// Answer this instead of running it: held past [`HOLD_LIMIT`], or it edits a file the user
    /// is working in and the agent hasn't heard so yet.
    Answer(String),
}

/// A call as the pause shows it.
#[derive(Clone, Debug)]
pub(crate) struct Pending {
    pub call: AgentHeldCall,
    /// The files the call writes, moves or deletes: it waits while the user works in one.
    paths: Vec<PathBuf>,
}

impl Pending {
    pub fn new(
        name: &str,
        descriptor: Option<&ToolDescriptor>,
        args: &Value,
        root: &Path,
        tool_use_id: Option<&str>,
    ) -> Self {
        Self {
            call: AgentHeldCall {
                tool: name.to_owned(),
                title: descriptor.map_or_else(|| name.to_owned(), |d| title_of(d, args, root)),
                tool_use_id: tool_use_id.map(str::to_owned),
                surface: descriptor.map_or("none", |d| d.surface.as_str()).to_owned(),
                expired: false,
                yours: None,
            },
            paths: descriptor.filter(|d| reveals(d)).map(|d| written_paths(d, args, root)).unwrap_or_default(),
        }
    }
}

/// The files an edit, move or delete call names: its path argument, what a move takes away, and
/// the files of a patch.
fn written_paths(descriptor: &ToolDescriptor, args: &Value, root: &Path) -> Vec<PathBuf> {
    let mut out: Vec<String> = Vec::new();
    for key in descriptor.path_arg.into_iter().chain(["from", "to"]) {
        match args.get(key) {
            Some(Value::String(s)) if !s.is_empty() => out.push(s.clone()),
            Some(Value::Array(items)) => out.extend(items.iter().filter_map(Value::as_str).map(str::to_owned)),
            _ => {}
        }
    }
    if descriptor.path_arg.is_none() {
        let texts = args.as_object().into_iter().flat_map(|o| o.values()).filter_map(Value::as_str);
        out.extend(texts.flat_map(str::lines).filter_map(patched_file).map(str::to_owned));
    }
    out.into_iter().map(PathBuf::from).map(|p| if p.is_absolute() { p } else { root.join(p) }).collect()
}

/// The file a patch line names (`*** Update File: a.rs`, `+++ b/a.rs`), if it does.
fn patched_file(line: &str) -> Option<&str> {
    let file = ["*** Update File: ", "*** Add File: ", "*** Delete File: ", "*** Move to: "]
        .iter()
        .find_map(|p| line.strip_prefix(p))
        .or_else(|| {
            let path = line.strip_prefix("+++ ").or_else(|| line.strip_prefix("--- "))?;
            Some(path.strip_prefix("a/").or_else(|| path.strip_prefix("b/")).unwrap_or(path))
        })?
        .trim();
    (!file.is_empty() && file != "/dev/null").then_some(file)
}

struct Held {
    id: u64,
    call: AgentHeldCall,
}

struct TaskStage {
    root: PathBuf,
    agents: Weak<ide_agent::AgentManager>,
    paused: bool,
    queue: VecDeque<Held>,
    /// Held calls Step let through, not yet seen by their holders.
    released: HashSet<u64>,
    /// Calls Step lets through before they are held: the call an agent makes again after its
    /// hold expired, or the next one when nothing was held.
    credits: u32,
    /// Bumped when the task is stopped: holders from before stop.
    stops: u64,
    /// Files the user works in: calls that write them wait until the user gives them back.
    yours: Vec<PathBuf>,
    /// Those of `yours` the agent was told about, so it could go on with other work first.
    told: HashSet<PathBuf>,
    /// What the agent hears with its next call's result.
    notes: Vec<String>,
    changed: watch::Sender<u64>,
}

impl TaskStage {
    fn new(root: PathBuf) -> Self {
        Self {
            root,
            agents: Weak::new(),
            paused: false,
            queue: VecDeque::new(),
            released: HashSet::new(),
            credits: 0,
            stops: 0,
            yours: Vec::new(),
            told: HashSet::new(),
            notes: Vec::new(),
            changed: watch::channel(0).0,
        }
    }
    fn wake(&self) {
        self.changed.send_modify(|n| *n += 1);
    }
    /// The first of `paths` the user works in.
    fn blocking(&self, paths: &[PathBuf]) -> Option<PathBuf> {
        paths.iter().find(|p| self.yours.contains(p)).cloned()
    }
    fn state(&self, task: &str) -> AgentPauseState {
        AgentPauseState {
            task_id: task.to_owned(),
            paused: self.paused,
            held: self.queue.front().map(|h| h.call.clone()),
        }
    }
    fn remove(&mut self, id: u64) -> bool {
        let before = self.queue.len();
        self.queue.retain(|h| h.id != id);
        self.queue.len() != before
    }
}

/// The sessions' pauses and the windows that follow them, by task id.
#[derive(Default)]
pub struct Stage {
    tasks: Mutex<HashMap<String, TaskStage>>,
    /// The task each window follows and reveals the edits of.
    revealing: Mutex<HashMap<String, String>>,
    next: AtomicU64,
}

impl Stage {
    /// Holds a call of `task` while the session is paused, until Step lets it through, Resume,
    /// the task stops, the caller goes away, or [`HOLD_LIMIT`].
    pub(crate) async fn hold(
        &self,
        host: &Host,
        project: &Arc<Project>,
        task: &str,
        pending: Pending,
        cancel: &CancellationToken,
    ) -> Hold {
        self.hold_within(host, project, task, pending, cancel, HOLD_LIMIT).await
    }

    async fn hold_within(
        &self,
        host: &Host,
        project: &Arc<Project>,
        task: &str,
        pending: Pending,
        cancel: &CancellationToken,
        limit: Duration,
    ) -> Hold {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let deadline = tokio::time::Instant::now() + limit;
        let mut stops = None;
        loop {
            let (mut changed, shown) = {
                let mut tasks = self.tasks.lock();
                let Some(t) = tasks.get_mut(task) else { return Hold::Go };
                let at_start = *stops.get_or_insert(t.stops);
                if t.stops != at_start {
                    return Hold::Stopped;
                }
                if t.released.remove(&id) {
                    return Hold::Go;
                }
                let yours = t.blocking(&pending.paths);
                if !t.paused {
                    match &yours {
                        None => return Hold::Go,
                        // Heard for the first time: the agent goes on with other work, and a
                        // second try waits.
                        Some(path) if t.told.insert(path.clone()) => {
                            let removed = t.remove(id).then(|| (t.root.clone(), t.state(task)));
                            let answer = yours_answer(&pending.call, &t.root, path);
                            drop(tasks);
                            if let Some((root, state)) = removed {
                                emit(host, &root, state);
                            }
                            return Hold::Answer(answer);
                        }
                        Some(_) => {}
                    }
                }
                let mut shown = None;
                let yours = yours.map(IpcPath);
                if let Some(held) = t.queue.iter_mut().find(|h| h.id == id) {
                    if held.call.yours != yours {
                        held.call.yours = yours;
                        shown = Some((t.root.clone(), t.state(task)));
                    }
                } else {
                    if t.paused && t.credits > 0 {
                        t.credits -= 1;
                        return Hold::Go;
                    }
                    t.agents = Arc::downgrade(&project.agents);
                    // The agent moved on from a call whose hold expired: that one is gone.
                    t.queue.retain(|h| !h.call.expired);
                    t.queue.push_back(Held { id, call: AgentHeldCall { yours, ..pending.call.clone() } });
                    shown = Some((t.root.clone(), t.state(task)));
                }
                (t.changed.subscribe(), shown)
            };
            if let Some((root, state)) = shown {
                emit(host, &root, state);
            }
            tokio::select! {
                _ = changed.changed() => {}
                _ = cancel.cancelled() => {
                    self.drop_held(host, task, id);
                    return Hold::Cancelled;
                }
                _ = tokio::time::sleep_until(deadline) => {
                    let shown = {
                        let mut tasks = self.tasks.lock();
                        let Some(t) = tasks.get_mut(task) else { return Hold::Go };
                        if t.released.remove(&id) || (!t.paused && t.blocking(&pending.paths).is_none()) {
                            None
                        } else {
                            t.queue.iter_mut().filter(|h| h.id == id).for_each(|h| h.call.expired = true);
                            // While paused, the pause is what the agent hears about.
                            let yours = t.blocking(&pending.paths).filter(|_| !t.paused).map(IpcPath);
                            let call = AgentHeldCall { yours, ..pending.call.clone() };
                            Some((t.root.clone(), t.state(task), expired_answer(&call)))
                        }
                    };
                    let Some((root, state, answer)) = shown else { return Hold::Go };
                    emit(host, &root, state);
                    return Hold::Answer(answer);
                }
            }
        }
    }

    fn drop_held(&self, host: &Host, task: &str, id: u64) {
        let shown = {
            let mut tasks = self.tasks.lock();
            let Some(t) = tasks.get_mut(task) else { return };
            t.released.remove(&id);
            t.remove(id).then(|| (t.root.clone(), t.state(task)))
        };
        if let Some((root, state)) = shown {
            emit(host, &root, state);
        }
    }

    /// Pauses or resumes `task`. Resume lets every held call run; a call whose hold expired is
    /// made again by the agent, which hears of the resume as its next message. `note`: what the
    /// user did and wrote while they had the lead; the agent hears it with its next result.
    pub(crate) fn set_paused(&self, host: &Host, root: &Path, task: &str, paused: bool, note: Option<String>) {
        let (state, retry) = {
            let mut tasks = self.tasks.lock();
            let t = tasks.entry(task.to_owned()).or_insert_with(|| TaskStage::new(root.to_owned()));
            if t.paused == paused {
                return;
            }
            t.paused = paused;
            t.credits = 0;
            let mut retry = None;
            if !paused {
                let expired: Vec<_> = t.queue.drain(..).filter(|h| h.call.expired).map(|h| h.call).collect();
                retry = expired.into_iter().next().map(|call| (t.agents.clone(), call));
                t.notes.extend(note.filter(|n| !n.trim().is_empty()));
            }
            t.wake();
            (t.state(task), retry)
        };
        emit(host, root, state);
        if let Some((agents, call)) = retry {
            tell_agent(host, agents, task, release_text(&call, false));
        }
    }

    /// The files the user works in now, for `task`: its calls that write one wait. One given back
    /// lets the call that waited for it run, or is told to the agent with its next result.
    pub(crate) fn set_yours(&self, host: &Host, root: &Path, task: &str, paths: Vec<PathBuf>) {
        let (state, retry) = {
            let mut tasks = self.tasks.lock();
            if paths.is_empty() && !tasks.contains_key(task) {
                return;
            }
            let t = tasks.entry(task.to_owned()).or_insert_with(|| TaskStage::new(root.to_owned()));
            if t.yours == paths {
                return;
            }
            let back: Vec<PathBuf> = std::mem::replace(&mut t.yours, paths)
                .into_iter()
                .filter(|p| !t.yours.contains(p) && t.told.remove(p))
                .collect();
            let mut retry = None;
            let (yours, paused) = (&t.yours, t.paused);
            let free = |h: &Held| h.call.yours.as_ref().is_some_and(|p| !yours.contains(&p.0)) && !paused;
            if let Some(at) = t.queue.iter().position(|h| h.call.expired && free(h)) {
                retry = t.queue.remove(at).map(|h| (t.agents.clone(), h.call));
            }
            t.queue.retain(|h| !free(h));
            for path in &back {
                // The call that waited for this file runs now: nothing else to say.
                if retry.is_none() {
                    t.notes.push(format!(
                        "The user gave {} back: you can edit it again. Read it first, they changed it.",
                        relative(path, &t.root)
                    ));
                }
            }
            t.wake();
            (t.state(task), retry)
        };
        emit(host, root, state);
        if let Some((agents, call)) = retry {
            tell_agent(host, agents, task, given_back_text(&call));
        }
    }

    /// Adds what the user wants the agent to know to the result of the call it just made.
    pub(crate) fn tell(&self, task: &str, result: Result<String, String>) -> Result<String, String> {
        let notes = match self.tasks.lock().get_mut(task) {
            Some(t) if !t.notes.is_empty() => std::mem::take(&mut t.notes).join("\n\n"),
            _ => return result,
        };
        match result {
            Ok(out) => Ok(match serde_json::from_str::<Value>(&out) {
                Ok(Value::Object(mut map)) => {
                    map.insert("fromTheUser".into(), notes.into());
                    Value::Object(map).to_string()
                }
                _ => format!("{out}\n\n{notes}"),
            }),
            Err(e) => Err(format!("{e}\n\n{notes}")),
        }
    }

    /// Step: lets the first held call of `task` run, or the next one when none is held, and
    /// stays paused.
    pub(crate) fn step(&self, host: &Host, task: &str) {
        let (root, state, retry) = {
            let mut tasks = self.tasks.lock();
            let Some(t) = tasks.get_mut(task).filter(|t| t.paused) else { return };
            let mut retry = None;
            match t.queue.pop_front() {
                Some(h) if h.call.expired => {
                    t.credits += 1;
                    retry = Some((t.agents.clone(), h.call));
                }
                Some(h) => {
                    t.released.insert(h.id);
                }
                None => t.credits = 1,
            }
            t.wake();
            (t.root.clone(), t.state(task), retry)
        };
        emit(host, &root, state);
        if let Some((agents, call)) = retry {
            tell_agent(host, agents, task, release_text(&call, true));
        }
    }

    /// The user stopped `task`: its held calls don't run, and it is no longer paused.
    pub(crate) fn stopped(&self, host: &Host, task: &str) {
        let shown = {
            let mut tasks = self.tasks.lock();
            let Some(t) = tasks.get_mut(task) else { return };
            let was = t.paused || !t.queue.is_empty();
            t.stops += 1;
            t.paused = false;
            t.queue.clear();
            t.released.clear();
            t.credits = 0;
            t.yours.clear();
            t.told.clear();
            t.notes.clear();
            t.wake();
            was.then(|| (t.root.clone(), t.state(task)))
        };
        if let Some((root, state)) = shown {
            emit(host, &root, state);
        }
    }

    /// The paused sessions of the project at `root`, for a window that (re)loads.
    pub(crate) fn states(&self, root: &Path) -> Vec<AgentPauseState> {
        let tasks = self.tasks.lock();
        let mut out: Vec<_> = tasks
            .iter()
            .filter(|(_, t)| t.root == root && (t.paused || !t.queue.is_empty()))
            .map(|(id, t)| t.state(id))
            .collect();
        out.sort_by(|a, b| a.task_id.cmp(&b.task_id));
        out
    }

    /// `window` follows `task` in the editor (none: no task): its edits are revealed first.
    pub(crate) fn set_revealing(&self, window: &str, task: Option<String>) {
        let mut revealing = self.revealing.lock();
        match task {
            Some(task) => revealing.insert(window.to_owned(), task),
            None => revealing.remove(window),
        };
    }

    fn revealed_in(&self, window: &str, task: &str) -> bool {
        self.revealing.lock().get(window).is_some_and(|t| t == task)
    }

    /// Stage before execute: the window of `call`, when it follows `task` in the editor, reveals
    /// where the edit lands; the edit runs once it did, or after [`REVEAL_WAIT`] regardless.
    /// No wait for a window that doesn't follow the task, a background project or a closed window.
    pub(crate) async fn reveal(&self, call: &Call, task: &str, descriptor: &ToolDescriptor, tool_use_id: Option<&str>) {
        if !reveals(descriptor) || !self.revealed_in(call.window(), task) || !call.has_window() {
            return;
        }
        let path = descriptor.path_arg.and_then(|arg| first_str(call.args.get(arg))).map(|p| {
            let p = PathBuf::from(p);
            IpcPath(if p.is_absolute() { p } else { call.root().join(p) })
        });
        let line = descriptor
            .line_arg
            .and_then(|arg| call.args.get(arg))
            .and_then(Value::as_u64)
            .filter(|l| *l > 0)
            .and_then(|l| u32::try_from(l).ok());
        let request = McpUiRequest::StageCall {
            task_id: task.to_owned(),
            tool_use_id: tool_use_id.map(str::to_owned),
            tool: descriptor.name.to_owned(),
            kind: descriptor.kind.as_str().to_owned(),
            surface: descriptor.surface.as_str().to_owned(),
            title: title_of(descriptor, &call.args, call.root()),
            path,
            line,
        };
        // A refusal or no answer in time changes nothing: the edit goes ahead.
        let _ = call.host.mcp_requests.ask_value_within(call, request, REVEAL_WAIT).await;
    }
}

fn emit(host: &Host, root: &Path, state: AgentPauseState) {
    for window in host.windows_for_root(root) {
        host.window_sink(&window).emit(IdeEvent::AgentPause { state: state.clone() });
    }
}

/// Sends `text` to `task` as its next message (queued behind a turn that still runs).
fn tell_agent(host: &Host, agents: Weak<ide_agent::AgentManager>, task: &str, text: String) {
    let Some(agents) = agents.upgrade() else { return };
    let task = task.to_owned();
    host.runtime.spawn(async move {
        let prompt = ide_agent::AgentPrompt { text, ..Default::default() };
        if let Err(e) = agents.prompt(&task, prompt, false).await {
            tracing::warn!("agent session {task}: cannot tell it the user resumed: {}", e.message);
        }
    });
}

fn relative(path: &Path, root: &Path) -> String {
    path.strip_prefix(root).unwrap_or(path).to_string_lossy().replace('\\', "/")
}

/// What the tool answers the first time a call writes a file the user is working in.
fn yours_answer(call: &AgentHeldCall, root: &Path, path: &Path) -> String {
    let file = relative(path, root);
    json!({
        "outcome": "userIsEditing",
        "tool": call.tool,
        "file": file,
        "note": format!(
            "The user is working in {file}, so this call did not run. Go on with work that doesn't need this file. \
             When nothing else is left, make this call again: it waits until the user gives the file back. Read the \
             file again then, the user is changing it."
        ),
    })
    .to_string()
}

/// The next message of an agent whose call waited too long for a file, once the user gives it back.
fn given_back_text(call: &AgentHeldCall) -> String {
    format!(
        "The user gave the file back. Your call to {} ({}) did not run while they worked in it: read the file again, \
         then make the call again if it still applies, and go on.",
        call.tool, call.title
    )
}

/// What the tool answers for a call held past [`HOLD_LIMIT`].
fn expired_answer(call: &AgentHeldCall) -> String {
    if call.yours.is_some() {
        return json!({
            "outcome": "userIsEditing",
            "tool": call.tool,
            "note": "The user still works in the file this call writes, and it did not run. Stop here and say what is \
                     left: your next message says when the file is yours again.",
        })
        .to_string();
    }
    json!({
        "outcome": "paused",
        "tool": call.tool,
        "note": "The user paused this session in the IDE before this call ran, and it did not run. Stop here and \
                 wait: your next message says when to go on, and then you make this call again.",
    })
    .to_string()
}

/// The next message of an agent whose held call expired, once the user lets it go on.
fn release_text(call: &AgentHeldCall, step: bool) -> String {
    let (tool, title) = (&call.tool, &call.title);
    if step {
        format!(
            "The user let one call through (Step); the session stays paused. Your call to {tool} ({title}) did not run \
             while it was held: make it again now. The IDE holds the call after it until the user steps or resumes."
        )
    } else {
        format!(
            "The user resumed the session. Your call to {tool} ({title}) did not run while the session was paused: \
             make it again, then go on."
        )
    }
}

/// The descriptor's title with the call's arguments filled in; a path argument relative to `root`.
fn title_of(descriptor: &ToolDescriptor, args: &Value, root: &Path) -> String {
    let mut out = String::new();
    let mut rest = descriptor.title;
    while let Some(open) = rest.find('{') {
        let Some(len) = rest[open..].find('}') else { break };
        let arg = &rest[open + 1..open + len];
        let value = first_str(args.get(arg)).map(|v| {
            if Some(arg) == descriptor.path_arg {
                let path = Path::new(&v);
                path.strip_prefix(root).map_or_else(|_| v.clone(), |r| r.to_string_lossy().replace('\\', "/"))
            } else {
                let line = v.lines().next().unwrap_or_default();
                if v.contains('\n') { format!("{line} …") } else { line.to_owned() }
            }
        });
        match value {
            Some(v) => {
                out.push_str(&rest[..open]);
                out.push_str(&v);
                rest = &rest[open + len + 1..];
            }
            None => {
                out.push_str(rest[..open].trim_end_matches([' ', '"', '/']));
                rest = rest[open + len + 1..].trim_start_matches(['"', '/']);
            }
        }
    }
    out.push_str(rest);
    let out = out.trim().to_owned();
    if out.is_empty() { descriptor.name.to_owned() } else { out }
}

/// A string argument, or the first string of a list one.
fn first_str(v: Option<&Value>) -> Option<String> {
    match v? {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        Value::Array(items) => items.iter().find_map(Value::as_str).filter(|s| !s.is_empty()).map(str::to_owned),
        _ => None,
    }
}

/// Pauses (or resumes) agent session `task`: while paused, its next IDE tool call that changes or
/// runs something waits before it runs, shown as "Paused before: …" with Step and Resume. `note`
/// goes with a resume: the agent hears it with its next result.
#[command(trust = trusted)]
pub fn agent_set_paused(host: &Host, window: &str, task: String, paused: bool, note: Option<String>) -> IdeResult<()> {
    let project = host.project(window)?;
    host.mcp_stage.set_paused(host, &project.root, &task, paused, note);
    Ok(())
}

/// The files the user works in while agent session `task` works: its edits of them wait until
/// the user gives them back (they leave the list).
#[command(trust = trusted)]
pub fn agent_set_yours(host: &Host, window: &str, task: String, paths: Vec<IpcPath>) -> IdeResult<()> {
    let project = host.project(window)?;
    host.mcp_stage.set_yours(host, &project.root, &task, paths.into_iter().map(|p| p.0).collect());
    Ok(())
}

/// Step: lets one held call of the paused agent session `task` run; the session stays paused.
#[command(trust = trusted)]
pub fn agent_step(host: &Host, window: &str, task: String) -> IdeResult<()> {
    host.project(window)?;
    host.mcp_stage.step(host, &task);
    Ok(())
}

/// The paused agent sessions of the window's project and the calls they hold.
#[command(trust = trusted)]
pub fn agent_pause_states(host: &Host, window: &str) -> IdeResult<Vec<AgentPauseState>> {
    let project = host.project(window)?;
    Ok(host.mcp_stage.states(&project.root))
}

/// The agent session this window follows in the editor (none: none): the window reveals where its
/// edits land before they land.
#[command(trust = trusted)]
pub fn agent_reveal_edits(host: &Host, window: &str, task: Option<String>) -> IdeResult<()> {
    host.project(window)?;
    host.mcp_stage.set_revealing(window, task);
    Ok(())
}

ide_command::domain!(
    mcp_stage:
    agent_pause_states,
    agent_reveal_edits,
    agent_set_paused,
    agent_set_yours,
    agent_step,
);

#[cfg(test)]
mod tests {
    use super::*;
    use crate::HostConfig;
    use futures::FutureExt;
    use ide_mcp::descriptors::descriptor;

    type Events = Arc<Mutex<Vec<(String, IdeEvent)>>>;

    struct Fixture {
        host: Arc<Host>,
        root: PathBuf,
        events: Events,
        _temp: tempfile::TempDir,
    }

    impl Fixture {
        async fn new() -> Self {
            let temp = tempfile::tempdir().unwrap();
            let base = dunce::canonicalize(temp.path()).unwrap();
            let root = base.join("project");
            std::fs::create_dir_all(&root).unwrap();
            let events = Events::default();
            let sink = events.clone();
            let host = Arc::new(Host::new(HostConfig {
                local_data_dir: base.join("local"),
                sink_for: Box::new(move |window| {
                    let (window, events) = (window.to_owned(), sink.clone());
                    Arc::new(move |e| events.lock().push((window.clone(), e)))
                }),
                ..HostConfig::for_test(&base)
            }));
            host.open_project("main", &root).unwrap();
            host.set_project_trust(&root, true, false).await.unwrap();
            host.mcp_requests.set_ready("main", true);
            Self { host, root, events, _temp: temp }
        }

        fn project(&self) -> Arc<Project> {
            self.host.project("main").unwrap()
        }

        fn pending(&self, tool: &str, args: Value, id: &str) -> Pending {
            Pending::new(tool, descriptor(tool), &args, &self.root, Some(id))
        }

        /// The pause states shown in `main`, in order.
        fn shown(&self) -> Vec<AgentPauseState> {
            let events = self.events.lock();
            events
                .iter()
                .filter_map(|(w, e)| match e {
                    IdeEvent::AgentPause { state } if w == "main" => Some(state.clone()),
                    _ => None,
                })
                .collect()
        }

        async fn until_held(&self, task: &str) -> AgentHeldCall {
            for _ in 0..200 {
                if let Some(held) =
                    self.host.mcp_stage.states(&self.root).into_iter().find(|s| s.task_id == task).and_then(|s| s.held)
                {
                    return held;
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
            panic!("nothing held");
        }
    }

    /// openidea-server (not the local desktop) serves sessions on a remote host: every tool a
    /// session that works through the IDE edits, runs and commits with is there too.
    #[test]
    fn a_session_on_a_remote_host_has_every_tool_it_works_with() {
        let served: Vec<String> = crate::mcp::tools(false).into_iter().map(|t| t.metadata.name).collect();
        let missing: Vec<&str> = ide_mcp::descriptors::DESCRIPTORS
            .iter()
            .filter(|d| d.core)
            .map(|d| d.name)
            .filter(|name| !served.iter().any(|s| s == name))
            .collect();
        assert!(missing.is_empty(), "not served on a remote host: {missing:?}");
    }

    #[test]
    fn calls_that_change_or_run_something_are_held_and_edits_are_revealed() {
        let held = |name: &str, writes: bool| acts(descriptor(name), writes);
        assert!(held("replace_in_file", true) && held("run_command", true) && held("build_project", true));
        assert!(held("prepare_commit", true), "a step the user watches too");
        assert!(!held("read_file", false) && !held("search_text", false) && !held("get_run_configurations", false));
        // A descriptor that says it reads wins over a tool marked as writing, and a read-only tool
        // is never held whatever its kind.
        assert!(!held("search_regex", true));
        assert!(!held("wait_for_run", false));
        // A plugin's tool: its read-only flag.
        assert!(acts(None, true) && !acts(None, false));
        assert!(reveals(descriptor("replace_in_file").unwrap()) && reveals(descriptor("create_new_file").unwrap()));
        assert!(!reveals(descriptor("run_command").unwrap()));
    }

    #[test]
    fn a_held_call_is_titled_from_its_descriptor() {
        let root = Path::new("/p");
        let p = Pending::new(
            "run_command",
            descriptor("run_command"),
            &json!({ "command": "dotnet ef database update\nmore" }),
            root,
            Some("toolu_1"),
        );
        assert_eq!(p.call.title, "Run dotnet ef database update …");
        assert_eq!((p.call.surface.as_str(), p.call.tool_use_id.as_deref()), ("run", Some("toolu_1")));
        let p = Pending::new(
            "replace_in_file",
            descriptor("replace_in_file"),
            &json!({ "file_path": "/p/src/a.rs" }),
            root,
            None,
        );
        assert_eq!(p.call.title, "Edit src/a.rs");
        assert_eq!(Pending::new("plugin_tool", None, &json!({}), root, None).call.title, "plugin_tool");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_unpaused_session_runs_at_once() {
        let f = Fixture::new().await;
        let pending = f.pending("run_command", json!({ "command": "ls" }), "toolu_1");
        let (project, cancel) = (f.project(), CancellationToken::new());
        let hold = f.host.mcp_stage.hold(&f.host, &project, "t1", pending, &cancel);
        assert_eq!(hold.now_or_never(), Some(Hold::Go));
        assert!(f.shown().is_empty());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn step_lets_one_call_through_and_resume_the_rest() {
        let f = Fixture::new().await;
        let stage = &f.host.mcp_stage;
        stage.set_paused(&f.host, &f.root, "t1", true, None);
        let (host, project) = (f.host.clone(), f.project());
        let first = tokio::spawn({
            let (host, project) = (host.clone(), project.clone());
            let pending = f.pending("run_command", json!({ "command": "make" }), "toolu_1");
            async move { host.mcp_stage.hold(&host, &project, "t1", pending, &CancellationToken::new()).await }
        });
        let held = f.until_held("t1").await;
        assert_eq!((held.title.as_str(), held.tool_use_id.as_deref()), ("Run make", Some("toolu_1")));
        let second = tokio::spawn({
            let pending = f.pending("replace_in_file", json!({ "file_path": "a.txt" }), "toolu_2");
            async move { host.mcp_stage.hold(&host, &project, "t1", pending, &CancellationToken::new()).await }
        });
        tokio::time::sleep(Duration::from_millis(50)).await;
        stage.step(&f.host, "t1");
        assert_eq!(first.await.unwrap(), Hold::Go);
        // Still paused: the second call is held now, and shown.
        assert_eq!(f.until_held("t1").await.tool_use_id.as_deref(), Some("toolu_2"));
        assert!(!second.is_finished());
        stage.set_paused(&f.host, &f.root, "t1", false, None);
        assert_eq!(second.await.unwrap(), Hold::Go);
        let last = f.shown().pop().unwrap();
        assert_eq!((last.paused, last.held), (false, None));
        assert!(stage.states(&f.root).is_empty());
    }

    #[test]
    fn a_call_names_the_files_it_writes() {
        let root = Path::new("/p");
        let of = |tool: &str, args: Value| Pending::new(tool, descriptor(tool), &args, root, None).paths;
        assert_eq!(of("replace_in_file", json!({ "file_path": "a.rs" })), [PathBuf::from("/p/a.rs")]);
        assert_eq!(
            of("move_file", json!({ "from": "a.rs", "to": "b.rs" })),
            [PathBuf::from("/p/b.rs"), PathBuf::from("/p/a.rs"), PathBuf::from("/p/b.rs")]
        );
        let patch = "*** Begin Patch\n*** Update File: src/a.rs\n@@\n-x\n+y\n*** End Patch";
        assert_eq!(of("apply_patch", json!({ "input": patch })), [PathBuf::from("/p/src/a.rs")]);
        let diff = "--- a/src/a.rs\n+++ b/src/a.rs\n@@ -1 +1 @@\n-x\n+y";
        assert!(of("apply_patch", json!({ "input": diff })).contains(&PathBuf::from("/p/src/a.rs")));
        assert!(of("run_command", json!({ "command": "ls" })).is_empty());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_file_the_user_works_in_is_left_alone_until_they_give_it_back() {
        let f = Fixture::new().await;
        let stage = &f.host.mcp_stage;
        let (host, project) = (f.host.clone(), f.project());
        let edit = |file: &str| f.pending("replace_in_file", json!({ "file_path": file }), "toolu_1");
        let hold = |pending: Pending| {
            let (host, project) = (host.clone(), project.clone());
            async move { host.mcp_stage.hold(&host, &project, "t1", pending, &CancellationToken::new()).await }
        };
        stage.set_yours(&f.host, &f.root, "t1", vec![f.root.join("a.txt")]);
        // Another file is not affected; the first try of this one answers at once.
        assert_eq!(hold(edit("b.txt")).await, Hold::Go);
        let Hold::Answer(answer) = hold(edit("a.txt")).await else { panic!("not answered") };
        assert!(answer.contains("userIsEditing") && answer.contains("a.txt"), "{answer}");
        // The second one waits, and says what for.
        let waiting = tokio::spawn(hold(edit("a.txt")));
        let held = f.until_held("t1").await;
        assert_eq!(held.yours.map(|p| p.0), Some(f.root.join("a.txt")));
        stage.set_yours(&f.host, &f.root, "t1", Vec::new());
        assert_eq!(waiting.await.unwrap(), Hold::Go);
        assert!(stage.states(&f.root).is_empty());
        // Told once with the next result, which stays JSON.
        let told = stage.tell("t1", Ok("{\"ok\":true}".into())).unwrap();
        assert!(told.contains("fromTheUser") && told.contains("a.txt"), "{told}");
        assert_eq!(stage.tell("t1", Ok("x".into())), Ok("x".into()));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn handing_back_tells_the_agent_what_the_user_did() {
        let f = Fixture::new().await;
        let stage = &f.host.mcp_stage;
        stage.set_paused(&f.host, &f.root, "t1", true, None);
        stage.set_paused(&f.host, &f.root, "t1", false, Some("They edited a.txt.".into()));
        assert_eq!(stage.tell("t1", Err("failed".into())), Err("failed\n\nThey edited a.txt.".into()));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn stopping_the_task_releases_the_hold_without_running_it() {
        let f = Fixture::new().await;
        f.host.mcp_stage.set_paused(&f.host, &f.root, "t1", true, None);
        let (host, project) = (f.host.clone(), f.project());
        let pending = f.pending("run_command", json!({ "command": "make" }), "toolu_1");
        let held = tokio::spawn(async move {
            host.mcp_stage.hold(&host, &project, "t1", pending, &CancellationToken::new()).await
        });
        f.until_held("t1").await;
        f.host.mcp_stage.stopped(&f.host, "t1");
        assert_eq!(held.await.unwrap(), Hold::Stopped);
        assert!(f.host.mcp_stage.states(&f.root).is_empty(), "no longer paused");
        // A caller that goes away leaves nothing held either.
        f.host.mcp_stage.set_paused(&f.host, &f.root, "t1", true, None);
        let cancel = CancellationToken::new();
        let (host, project, c) = (f.host.clone(), f.project(), cancel.clone());
        let pending = f.pending("run_command", json!({ "command": "make" }), "toolu_2");
        let held = tokio::spawn(async move { host.mcp_stage.hold(&host, &project, "t1", pending, &c).await });
        f.until_held("t1").await;
        cancel.cancel();
        assert_eq!(held.await.unwrap(), Hold::Cancelled);
        assert_eq!(f.host.mcp_stage.states(&f.root)[0].held, None);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_hold_answers_before_the_agents_tool_timeout_and_the_release_lets_the_retry_through() {
        let f = Fixture::new().await;
        let stage = &f.host.mcp_stage;
        stage.set_paused(&f.host, &f.root, "t1", true, None);
        let pending = f.pending("run_command", json!({ "command": "make" }), "toolu_1");
        let answer = stage
            .hold_within(&f.host, &f.project(), "t1", pending, &CancellationToken::new(), Duration::from_millis(50))
            .await;
        let Hold::Answer(text) = answer else { panic!("{answer:?}") };
        let value: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(value["outcome"], "paused");
        assert!(value["note"].as_str().unwrap().contains("wait"));
        // Still shown, as expired, until the user acts.
        let held = stage.states(&f.root)[0].held.clone().unwrap();
        assert!(held.expired);
        // Step: the agent is told to call again (no agent manager knows `t1` here, so nothing is
        // sent), and that call goes through while the session stays paused.
        stage.step(&f.host, "t1");
        assert_eq!(stage.states(&f.root)[0].held, None);
        let retry = f.pending("run_command", json!({ "command": "make" }), "toolu_2");
        let (project, cancel) = (f.project(), CancellationToken::new());
        let go = stage.hold(&f.host, &project, "t1", retry, &cancel);
        assert_eq!(go.now_or_never(), Some(Hold::Go));
        assert!(stage.states(&f.root)[0].paused);
    }

    #[test]
    fn the_release_message_tells_the_agent_to_make_the_call_again() {
        let call = AgentHeldCall {
            tool: "run_command".into(),
            title: "Run make".into(),
            tool_use_id: None,
            surface: "run".into(),
            expired: true,
            yours: None,
        };
        assert!(release_text(&call, false).contains("resumed") && release_text(&call, false).contains("run_command"));
        assert!(release_text(&call, true).contains("Step") && release_text(&call, true).contains("again"));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn only_a_window_that_follows_the_session_is_asked_to_reveal_an_edit() {
        let f = Fixture::new().await;
        let call = |args: Value| Call {
            client: "claude-code".into(),
            caller_session: None,
            tool: "replace_in_file".into(),
            host: f.host.clone(),
            root: f.project().root.clone(),
            project: f.project(),
            window: "main".into(),
            args,
            cancel: CancellationToken::new(),
            confirm_wait_ms: Default::default(),
        };
        let edit = descriptor("replace_in_file").unwrap();
        let asked = || {
            let events = f.events.lock();
            events
                .iter()
                .filter_map(|(_, e)| match e {
                    IdeEvent::McpRequest { request: r @ McpUiRequest::StageCall { .. }, .. } => Some(r.clone()),
                    _ => None,
                })
                .collect::<Vec<_>>()
        };
        let args = json!({ "file_path": "src/a.rs", "old_string": "a", "new_string": "b" });
        // Not followed: no request, no wait.
        f.host.mcp_stage.reveal(&call(args.clone()), "t1", edit, Some("toolu_1")).now_or_never().expect("no wait");
        assert!(asked().is_empty());
        // Followed: asked, and the edit goes ahead after the short wait without an answer.
        f.host.mcp_stage.set_revealing("main", Some("t1".into()));
        let started = std::time::Instant::now();
        f.host.mcp_stage.reveal(&call(args.clone()), "t1", edit, Some("toolu_1")).await;
        assert!(started.elapsed() < Duration::from_secs(2));
        let [McpUiRequest::StageCall { task_id, tool_use_id, path, title, surface, .. }] = &asked()[..] else {
            panic!("{:?}", asked())
        };
        assert_eq!((task_id.as_str(), tool_use_id.as_deref()), ("t1", Some("toolu_1")));
        assert_eq!(path.as_ref().map(|p| p.0.clone()), Some(f.root.join("src/a.rs")));
        assert_eq!((title.as_str(), surface.as_str()), ("Edit src/a.rs", "editor"));
        // Another task: not revealed.
        f.host.mcp_stage.reveal(&call(args), "t2", edit, None).now_or_never().expect("no wait");
        assert_eq!(asked().len(), 1);
        // A command is not staged.
        f.host
            .mcp_stage
            .reveal(&call(json!({ "command": "ls" })), "t1", descriptor("run_command").unwrap(), None)
            .now_or_never()
            .expect("no wait");
        assert_eq!(asked().len(), 1);
    }
}
