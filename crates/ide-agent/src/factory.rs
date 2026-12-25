//! Sessions that are members of a software factory. The host attaches [`FactorySeats`], which
//! answers their board tools and decides what a call may touch. Two private loopback endpoints
//! serve them: the board, which the agent sees, and the gate, which only the `PreToolUse` hook
//! asks. The caller is always derived from the credential of its live session.

use crate::{
    AgentEntry, AgentManager, AgentPrompt, AgentSubagentStatus, AgentTask, AgentToolStatus, McpNonceOwner,
    McpSessionNonceGuard, NewAgentTask, Session, Task, TaskObservabilitySnapshot, TaskState,
};
use ide_core::sandbox::Sandbox;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::secrets::{self, Hidden};
use ide_jsonrpc::Peer;
use ide_mcp::{McpServer, SessionTools, Tool, ToolCallError};
use parking_lot::{Mutex, RwLock};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use specta::Type;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock, Weak};
use std::time::{Duration, Instant};

/// The board's name in the agent's tool list.
pub const BOARD: &str = "OpenIDEAFactory";
/// Beginning of the names of the files with a session's MCP servers and their credentials, in the
/// temporary folder.
pub const MCP_CONFIG_PREFIX: &str = "openidea-mcp-";
const GATE: &str = "OpenIDEAFactoryGate";

/// The seat a session holds in a project's factory.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AgentTaskFactory {
    /// The project's key on this host.
    pub project: String,
    /// The member's name (`Builder-1`).
    pub member: String,
    /// `lead`, `builder`, `tester`…
    pub role: String,
    /// The card it works on; `None` for a member of the whole project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub task: Option<u32>,
    /// The candidate a Tester's checkout holds.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub candidate: Option<String>,
    /// Which instructions the session began with. One that began with others is not continued.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub rules: Option<String>,
}

/// A tool call a member is about to make.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct FactoryCall {
    /// The agent's name of the tool, when it gave one.
    pub tool: Option<String>,
    /// The ACP kind (`edit`, `execute`, `fetch`…), when the agent gave no name.
    pub kind: Option<String>,
    pub input: Value,
    /// Files the agent said it is about.
    pub paths: Vec<String>,
    pub cwd: PathBuf,
}

/// What the host's factory does for the sessions of its members. Called on blocking threads.
pub trait FactorySeats: Send + Sync + 'static {
    fn tools(&self) -> Vec<Tool>;
    fn call(
        &self,
        session: &str,
        seat: &AgentTaskFactory,
        name: &str,
        args: Value,
        cancel: CancellationToken,
    ) -> Result<String, String>;
    /// `Err` refuses the call with what the member can do instead.
    fn permit(&self, session: &str, seat: &AgentTaskFactory, call: &FactoryCall) -> Result<(), String>;
    /// What a member's agent gets in its environment. Doesn't block.
    fn env(&self) -> Vec<(String, String)> {
        Vec::new()
    }
    /// A member's agent runs as this process. Doesn't block.
    fn started(&self, _seat: &AgentTaskFactory, _pid: u32) {}
    /// The factory behind these seats has stopped. Doesn't block.
    fn over(&self) -> bool {
        false
    }
    /// Where a member that works in `cwd` may write; `None` where nothing holds it there.
    fn confine(&self, _seat: &AgentTaskFactory, _cwd: &std::path::Path) -> Option<Sandbox> {
        None
    }
    /// Whether [`FactorySeats::hide`] knows the values of the secret files in `cwd`, where `session`
    /// works. Asking begins to read them; doesn't block, and calls no manager. Until then no text
    /// of the session is shown at all. Once it is `true` it stays so for the session.
    fn knows(&self, _session: &str, _seat: &AgentTaskFactory, _cwd: &std::path::Path) -> bool {
        true
    }
    /// `text` of a member's conversation as people may read it, `None` when it can stay as it is.
    /// Called for every change of a conversation: doesn't block for long, and calls no window.
    /// Without an answer of its own it hides what looks like a secret, but knows no secret file.
    fn hide(&self, _seat: &AgentTaskFactory, text: &str) -> Option<String> {
        secrets::hide(text, &Hidden::default())
    }
}

#[derive(Default)]
pub(super) struct FactoryMcp {
    manager: OnceLock<Weak<AgentManager>>,
    /// The manager has shut down: whoever starts now would hold a credential nobody knows.
    shut: std::sync::atomic::AtomicBool,
    seats: RwLock<Option<Arc<dyn FactorySeats>>>,
    board: Mutex<Weak<McpServer>>,
    gate: Mutex<Weak<McpServer>>,
    /// Who may use the board, by credential.
    sessions: Arc<Mutex<HashMap<String, McpNonceOwner>>>,
    /// Who may ask the gate. The hook finds this one in its environment, which every program of
    /// this user can read, so it opens nothing else.
    gates: Arc<Mutex<HashMap<String, McpNonceOwner>>>,
}

impl FactoryMcp {
    pub(super) fn clear(&self) {
        self.shut.store(true, std::sync::atomic::Ordering::Release);
        self.sessions.lock().clear();
        self.gates.lock().clear();
        *self.board.lock() = Weak::new();
        *self.gate.lock() = Weak::new();
    }

    fn listener(&self, gate: bool, runtime: &tokio::runtime::Handle) -> IdeResult<Arc<McpServer>> {
        let mut listener = if gate { self.gate.lock() } else { self.board.lock() };
        if let Some(server) = listener.upgrade() {
            return Ok(server);
        }
        let manager = self.manager.get().ok_or_else(|| IdeError::unavailable("The factory is not running"))?;
        let endpoint = Arc::new(Endpoint { manager: manager.clone(), gate });
        let server =
            Arc::new(McpServer::start_private(endpoint, runtime).map_err(|e| IdeError::unavailable(e.to_string()))?);
        *listener = Arc::downgrade(&server);
        Ok(server)
    }
}

struct Endpoint {
    manager: Weak<AgentManager>,
    gate: bool,
}

type Seated = (Arc<dyn FactorySeats>, String, AgentTaskFactory, PathBuf);

impl Endpoint {
    fn seated(&self, token: &str) -> Option<Seated> {
        let manager = self.manager.upgrade()?;
        let mcp = &manager.shared.factory_mcp;
        let id = {
            let sessions = if self.gate { mcp.gates.lock() } else { mcp.sessions.lock() };
            let owner = sessions.get(token).filter(|owner| !owner.peer.is_closed())?;
            owner.task_id.clone()
        };
        let seats = mcp.seats.read().clone()?;
        let task = manager.task(&id).ok()?;
        let s = task.state.lock();
        Some((seats, id, s.task.factory.as_deref()?.clone(), s.task.cwd.0.clone()))
    }
}

impl SessionTools for Endpoint {
    fn name(&self) -> &'static str {
        if self.gate { GATE } else { BOARD }
    }

    fn accepts(&self, credential: &str) -> bool {
        self.seated(credential).is_some()
    }

    fn tools(&self) -> Vec<Tool> {
        if self.gate {
            return vec![Tool {
                name: ide_mcp::agent_hook::PERMIT_TOOL.into(),
                description: "Whether a member's tool call may run".into(),
                input_schema: json!({ "type": "object" }),
                output_schema: None,
                read_only: true,
                destructive: false,
            }];
        }
        let seats = self.manager.upgrade().and_then(|m| m.shared.factory_mcp.seats.read().clone());
        seats.map(|s| s.tools()).unwrap_or_default()
    }

    fn call(&self, token: &str, name: &str, args: Value, cancel: CancellationToken) -> Result<String, ToolCallError> {
        let (seats, id, seat, cwd) =
            self.seated(token).ok_or_else(|| ToolCallError::Failed("This seat in the factory has ended".into()))?;
        if !self.gate {
            return seats.call(&id, &seat, name, args, cancel).map_err(ToolCallError::Failed);
        }
        let call = FactoryCall {
            tool: args.get("tool_name").and_then(Value::as_str).map(str::to_owned),
            kind: None,
            input: args.get("tool_input").cloned().unwrap_or(Value::Null),
            paths: Vec::new(),
            cwd: args.get("cwd").and_then(Value::as_str).map(PathBuf::from).unwrap_or(cwd),
        };
        seats.permit(&id, &seat, &call).map(|()| String::new()).map_err(ToolCallError::Failed)
    }
}

/// Keeps a member's endpoints and credential while its session lives.
pub(super) struct FactorySession {
    _credentials: [Arc<McpSessionNonceGuard>; 2],
    _board: Arc<McpServer>,
    _gate: Arc<McpServer>,
}

/// The gate as the agent's process inherits it, made before the process starts.
pub(super) struct GateSeat {
    nonce: String,
    pub(super) sandbox: Option<Sandbox>,
    board: Arc<McpServer>,
    gate: Arc<McpServer>,
}

impl Task {
    /// Prepares the endpoints of a member's session and tells its process how the hook reaches
    /// the gate. Refuses a member whose factory doesn't run: it would work without any limits.
    pub(super) fn seat_member(&self, env: &mut Vec<(String, String)>) -> IdeResult<Option<GateSeat>> {
        let own = {
            let s = self.state.lock();
            s.task.factory.as_deref().cloned().map(|seat| (seat, s.task.cwd.0.clone()))
        };
        let Some((seat, cwd)) = own else { return Ok(None) };
        let mcp = &self.shared.factory_mcp;
        if mcp.shut.load(std::sync::atomic::Ordering::Acquire) {
            return Err(IdeError::unavailable(
                "The project's agents were shut down, so nobody would answer this session",
            ));
        }
        let Some(seats) = mcp.seats.read().clone() else {
            return Err(IdeError::unavailable("This session belongs to the project's factory, which is not running"));
        };
        for (name, value) in seats.env() {
            env.retain(|(known, _)| *known != name);
            env.push((name, value));
        }
        let gate = mcp.listener(true, &self.shared.runtime)?;
        let board = mcp.listener(false, &self.shared.runtime)?;
        let nonce = ide_mcp::mint_session_nonce().map_err(|e| IdeError::internal(e.to_string()))?;
        env.retain(|(key, _)| key != ide_mcp::agent_hook::GATE_PORT_ENV && key != ide_mcp::agent_hook::GATE_TOKEN_ENV);
        env.push((ide_mcp::agent_hook::GATE_PORT_ENV.into(), gate.port().to_string()));
        env.push((ide_mcp::agent_hook::GATE_TOKEN_ENV.into(), nonce.clone()));
        Ok(Some(GateSeat { nonce, sandbox: seats.confine(&seat, &cwd), board, gate }))
    }

    /// Ties the seat to the running agent and returns the board as its MCP server.
    pub(super) fn open_factory_mcp(
        &self,
        seat: GateSeat,
        peer: &Peer,
        init: &crate::acp::Negotiated,
        driver: crate::provider::Driver,
    ) -> IdeResult<(Value, FactorySession)> {
        let seats = self.shared.factory_mcp.seats.read().clone();
        let own = self.state.lock().task.factory.as_deref().cloned();
        if let (Some(seats), Some(own), Some(pid)) = (seats, own, peer.pid()) {
            seats.started(&own, pid);
        }
        let mcp = &self.shared.factory_mcp;
        let GateSeat { nonce: asks, board, gate, .. } = seat;
        let nonce = ide_mcp::mint_session_nonce().map_err(|e| IdeError::internal(e.to_string()))?;
        let [credential, asking] = [(&mcp.sessions, nonce), (&mcp.gates, asks)].map(|(nonces, nonce)| {
            nonces.lock().insert(nonce.clone(), McpNonceOwner { task_id: self.id.clone(), peer: peer.clone() });
            Arc::new(McpSessionNonceGuard { nonces: nonces.clone(), nonce })
        });
        let port = board.port();
        let entry = if init.mcp("http") || driver == crate::provider::Driver::Codex {
            json!({
                "type": "http", "name": BOARD, "url": format!("http://127.0.0.1:{port}/mcp"),
                "headers": [{ "name": "Authorization", "value": format!("Bearer {}", credential.nonce) }],
            })
        } else if init.mcp_stdio() {
            json!({
                "name": BOARD, "command": self.shared.own_executable()?, "args": [ide_mcp::SWARM_STDIO_FLAG],
                "env": [
                    { "name": ide_mcp::SWARM_PORT_ENV, "value": port.to_string() },
                    { "name": ide_mcp::SWARM_TOKEN_ENV, "value": credential.nonce },
                ],
            })
        } else {
            return Err(IdeError::unavailable("This agent needs MCP support to work in a factory"));
        };
        Ok((entry, FactorySession { _credentials: [credential, asking], _board: board, _gate: gate }))
    }

    /// The gate's answer to a permission request of a member; `None` for every other session.
    pub(super) fn factory_permit(&self, params: &Value) -> Option<Result<(), String>> {
        let (seat, cwd) = {
            let s = self.state.lock();
            (s.task.factory.as_deref()?.clone(), s.task.cwd.0.clone())
        };
        let Some(seats) = self.shared.factory_mcp.seats.read().clone() else {
            return Some(Err("The project's factory is not running".into()));
        };
        let tool = params.get("toolCall").or_else(|| params.pointer("/subject/toolCall")).cloned().unwrap_or_default();
        let call = FactoryCall {
            tool: tool.pointer("/_meta/claudeCode/toolName").and_then(Value::as_str).map(str::to_owned),
            kind: tool.get("kind").and_then(Value::as_str).map(str::to_owned),
            input: tool.get("rawInput").cloned().unwrap_or(Value::Null),
            paths: tool
                .get("locations")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|l| l.get("path").and_then(Value::as_str).map(str::to_owned))
                .collect(),
            cwd,
        };
        if crate::security::widens_access(params) {
            return Some(Err("Access beyond this command is not given in a factory; ask with board_access".into()));
        }
        Some(seats.permit(&self.id, &seat, &call))
    }
}

// ---------------------------------------------------------------------------------------------
// What people see of a member's conversation. The conversation itself, and what its agent is
// given, stay as they are.

/// Text that no longer grows by itself is shown to its end after this time.
const QUIET: Duration = Duration::from_millis(500);

/// What stands for a text that is not shown yet: the values to hide in it are still being read.
pub const WITHHELD: &str = "••••••••";

/// So long somebody who needs the texts of a session waits for its secret files.
const TO_KNOW: Duration = Duration::from_secs(10);

impl AgentEntry {
    /// Whether its texts are not shown yet. The same entry comes again with them.
    pub fn is_withheld(&self) -> bool {
        match self {
            Self::User { text, .. } | Self::Agent { text, .. } | Self::Thought { text, .. } => text == WITHHELD,
            Self::Tool { title, .. } => title == WITHHELD,
            Self::Plan { items, .. } => items.iter().any(|item| item.content == WITHHELD),
            _ => false,
        }
    }
}

/// Hides the secrets in what one member's session shows.
pub(super) struct Veil {
    seats: Option<Arc<dyn FactorySeats>>,
    seat: AgentTaskFactory,
    cwd: PathBuf,
    known: Known,
    /// The values of its secret files are known. Else every text is [`WITHHELD`].
    is_read: bool,
}

/// The secret files of a session whose factory doesn't run, and when they were read: nobody else
/// knows them then.
type Known = Arc<Mutex<Option<(Instant, Hidden)>>>;

/// So long they are not read again.
const KNOWN: Duration = Duration::from_secs(60);

impl Veil {
    fn hide(&self, text: &str) -> Option<String> {
        if !self.is_read {
            // Not by the patterns alone: a value that only its file tells would come through.
            return (!text.is_empty()).then(|| WITHHELD.to_owned());
        }
        if let Some(seats) = self.seats.as_ref().filter(|seats| !seats.over()) {
            let shown = seats.hide(&self.seat, text);
            // A factory that stops while it is asked says nothing about the text.
            if shown.is_some() || !seats.over() {
                return shown;
            }
        }
        let known = {
            let mut known = self.known.lock();
            match known.as_ref().filter(|(read, _)| read.elapsed() < KNOWN) {
                Some((_, hidden)) => hidden.clone(),
                None => known.insert((Instant::now(), Hidden::of_folder(&self.cwd))).1.clone(),
            }
        };
        secrets::hide(text, &known)
    }

    pub(super) fn clean(&self, text: &mut String) {
        if let Some(shown) = self.hide(text) {
            *text = shown;
        }
    }

    /// `task` as people may read it. Ids, settings and paths stay.
    pub(super) fn task(&self, mut task: AgentTask) -> AgentTask {
        self.clean(&mut task.title);
        let retry = task.retry.as_mut().and_then(|retry| retry.error.as_mut());
        for text in task.error.as_mut().into_iter().chain(retry) {
            self.clean(text);
        }
        for queued in task.queue.iter_mut().chain(&mut task.steering) {
            self.clean(&mut queued.prompt.text);
        }
        for running in task.background.iter_mut() {
            self.clean(&mut running.description);
        }
        for suggestion in task.prompt_suggestions.iter_mut() {
            self.clean(suggestion);
        }
        task
    }
}

/// The entries whose end is held back: it may be the first piece of a secret.
#[derive(Default)]
pub(super) struct Shown {
    /// Held while changes are read, hidden and sent, so that they are sent in order.
    order: Mutex<()>,
    /// When each of them grew last.
    ends: Mutex<BTreeMap<(Session, usize), Instant>>,
    /// Somebody looks at them again soon.
    waits: AtomicBool,
    /// Held while the task itself is read, hidden and sent, for the same reason as `order`.
    task: Mutex<()>,
    known: Known,
    /// Entries that were shown without their texts, and whether the task itself was. They are sent
    /// again when the secret files were read.
    blank: Mutex<BTreeSet<(Session, usize)>>,
    task_is_blank: AtomicBool,
}

/// Whether more may still be added to the text of an entry. `lately`: something just was.
fn grows(s: &TaskState, (session, index): &(Session, usize), lately: bool) -> bool {
    let conversation = &s.history.conversation;
    let Some(timeline) = conversation.timeline(session) else { return false };
    match timeline.entries.get(*index) {
        Some(AgentEntry::Tool { status, .. }) => matches!(status, AgentToolStatus::Pending | AgentToolStatus::Running),
        Some(AgentEntry::Agent { .. } | AgentEntry::Thought { .. }) if index + 1 == timeline.entries.len() => {
            let Some(own) = session.as_deref().filter(|_| !lately) else { return lately || s.busy };
            let others = conversation.subagent_entries().flat_map(|(_, entries)| entries);
            let status = conversation.main.entries.iter().chain(others).find_map(|entry| match entry {
                AgentEntry::Subagent { id, status, .. } if id == own => Some(*status),
                _ => None,
            });
            status.map_or(s.busy, |s| matches!(s, AgentSubagentStatus::Running | AgentSubagentStatus::NeedsInput))
        }
        _ => false,
    }
}

impl Task {
    /// `None` for a session that is not a member's: nothing is hidden there.
    pub(super) fn veil(&self) -> Option<Veil> {
        let (seat, cwd) = {
            let s = self.state.lock();
            (s.task.factory.as_deref()?.clone(), s.task.cwd.0.clone())
        };
        let seats = self.shared.factory_mcp.seats.read().clone();
        // Without a factory that runs, [`Veil::hide`] reads them itself.
        let is_read = seats.as_ref().is_none_or(|seats| seats.over() || seats.knows(&self.id, &seat, &cwd));
        Some(Veil { seats, seat, cwd, known: self.shown.known.clone(), is_read })
    }

    /// Sends what was shown without its texts again, once they can be shown.
    fn look_again(&self) {
        if self.shown.waits.swap(true, Ordering::AcqRel) {
            return;
        }
        let (shared, id) = (Arc::downgrade(&self.shared), self.id.clone());
        self.shared.runtime.spawn(async move {
            // A session that is just being made is not in the list yet.
            for _ in 0..20 {
                tokio::time::sleep(QUIET).await;
                let Some(all) = shared.upgrade().and_then(|shared| shared.all_tasks.get()?.upgrade()) else { return };
                let task = all.read().get(&id).cloned();
                if let Some(task) = task {
                    task.shown.waits.store(false, Ordering::Release);
                    task.flush();
                    return;
                }
            }
        });
    }

    /// The task as people may read it.
    pub(super) fn shown_task(&self) -> AgentTask {
        let task = self.state.lock().snapshot();
        let Some(veil) = self.veil() else { return task };
        if !veil.is_read {
            self.shown.task_is_blank.store(true, Ordering::Release);
            self.look_again();
        }
        veil.task(task)
    }

    pub(super) fn send_task(&self) {
        let _order = self.shown.task.lock();
        self.shared.emit(crate::AgentEvent::Task { task: Box::new(self.shown_task()) });
    }

    /// `snap` without secrets. Its figures stay, but for the size of an output whose tool nobody named.
    pub(super) fn shown_snapshot(&self, mut snap: TaskObservabilitySnapshot) -> TaskObservabilitySnapshot {
        let Some(veil) = self.veil() else { return snap };
        let entries = |session: Session, entries: &mut Vec<AgentEntry>| {
            for entry in entries.iter_mut() {
                if let AgentEntry::Tool { output: Some(output), attribution: Some(known), .. } = entry {
                    known.result_bytes.get_or_insert(u32::try_from(output.len()).unwrap_or(u32::MAX));
                }
            }
            *entries = self.shown_entries(&veil, session, std::mem::take(entries));
        };
        entries(None, &mut snap.entries);
        for (id, _, own) in &mut snap.subagents {
            entries(Some(id.clone()), own);
        }
        for error in snap.ide_mcp_invocations.iter_mut().filter_map(|call| call.error.as_mut()) {
            veil.clean(error);
        }
        snap.task = veil.task(snap.task);
        snap
    }

    /// Whether nothing is held back.
    #[cfg(test)]
    pub(super) fn shown_whole(&self) -> bool {
        let _sent = self.shown.order.lock();
        self.shown.ends.lock().is_empty() && self.shown.blank.lock().is_empty()
    }

    /// `entries` of this session, or of its subagent, as people may read them: cut where the
    /// events are cut, so that those go on from here.
    pub(super) fn shown_entries(&self, veil: &Veil, subagent: Session, entries: Vec<AgentEntry>) -> Vec<AgentEntry> {
        let Some(last) = entries.len().checked_sub(1) else { return entries };
        if !veil.is_read {
            self.shown.blank.lock().extend((0..=last).map(|index| (subagent.clone(), index)));
            self.look_again();
        }
        let end = (subagent, last);
        let lately =
            self.dirty.lock().contains(&end) || self.shown.ends.lock().get(&end).is_some_and(|at| at.elapsed() < QUIET);
        let end_grows = grows(&self.state.lock(), &end, lately);
        let shown = entries.into_iter().enumerate().map(|(i, entry)| {
            let grows = match &entry {
                AgentEntry::Tool { status, .. } => {
                    matches!(status, AgentToolStatus::Pending | AgentToolStatus::Running)
                }
                _ => i == last && end_grows,
            };
            crate::hidden(entry, grows, &|text| veil.hide(text)).0
        });
        shown.collect()
    }

    /// [`Task::flush`] for a member's session. Its texts are looked through without the lock on
    /// the state, always from their beginning: a secret can come in two pieces.
    pub(super) fn flush_shown(self: &Arc<Self>, veil: &Veil) {
        let order = self.shown.order.lock();
        let mut dirty = std::mem::take(&mut *self.dirty.lock());
        let owed = if veil.is_read { std::mem::take(&mut *self.shown.blank.lock()) } else { BTreeSet::new() };
        dirty.extend(owed.iter().cloned());
        let events = loop {
            let (cuts, entries) = {
                let s = self.state.lock();
                let mut ends = self.shown.ends.lock();
                let entry = |(session, index): &(Session, usize)| {
                    s.history.conversation.timeline(session).and_then(|t| t.entries.get(*index))
                };
                ends.retain(|key, _| entry(key).is_some());
                let lately = |key: &(Session, usize)| {
                    dirty.contains(key) || ends.get(key).is_some_and(|at| at.elapsed() < QUIET)
                };
                let mut changed = dirty.clone();
                changed.extend(ends.keys().filter(|key| !grows(&s, key, lately(key))).cloned());
                let entries: Vec<_> = changed
                    .into_iter()
                    .filter_map(|key| Some((entry(&key)?.clone(), grows(&s, &key, lately(&key)), key)))
                    .collect();
                (self.streamed.lock().cuts, entries)
            };
            let entries: Vec<_> = entries
                .into_iter()
                .map(|(entry, grows, key)| (crate::hidden(entry, grows, &|text| veil.hide(text)), key))
                .collect();
            let mut streamed = self.streamed.lock();
            if streamed.cuts != cuts {
                // The conversation was cut meanwhile: look again at what is left of it.
                continue;
            }
            let mut ends = self.shown.ends.lock();
            let mut events = Vec::new();
            for ((entry, held), key) in entries {
                if held {
                    ends.insert(key.clone(), Instant::now());
                } else {
                    ends.remove(&key);
                }
                if !veil.is_read {
                    self.shown.blank.lock().insert(key.clone());
                }
                let is_owed = owed.contains(&key);
                let (session, index) = key;
                if is_owed {
                    // Whoever read it without its texts has another one than was sent.
                    if streamed.messages.get(&session).is_some_and(|sent| sent.index == index) {
                        streamed.messages.remove(&session);
                    }
                    streamed.tools.remove(&(session.clone(), index));
                }
                // It grew by nothing that can be shown yet.
                let known = match &entry {
                    AgentEntry::Agent { text, .. } | AgentEntry::Thought { text, .. } => {
                        streamed.messages.get(&session).is_some_and(|sent| sent.index == index && sent.is(text))
                    }
                    _ => false,
                };
                if !known {
                    events.extend(crate::entry_event(&self.id, &mut streamed, session, index, &entry));
                }
            }
            break events;
        };
        for event in events {
            self.shared.emit(event);
        }
        drop(order);
        if veil.is_read && self.shown.task_is_blank.swap(false, Ordering::AcqRel) {
            self.send_task();
        }
        let waits = !self.shown.ends.lock().is_empty() || !self.shown.blank.lock().is_empty();
        if waits && !self.shown.waits.swap(true, Ordering::AcqRel) {
            let task = Arc::downgrade(self);
            self.shared.runtime.spawn(async move {
                tokio::time::sleep(QUIET).await;
                if let Some(task) = task.upgrade() {
                    task.shown.waits.store(false, Ordering::Release);
                    task.flush();
                }
            });
        }
    }
}

impl crate::Shared {
    /// The program that serves `--swarm-mcp-stdio` and `--agent-hook`.
    pub(super) fn own_executable(&self) -> IdeResult<String> {
        let hook = self.mcp_executable_hook.read().clone();
        match hook.and_then(|hook| hook()) {
            Some(exe) => Ok(exe.to_string_lossy().into_owned()),
            None => std::env::current_exe()
                .map(|exe| exe.to_string_lossy().into_owned())
                .map_err(|e| IdeError::internal(e.to_string())),
        }
    }
}

impl AgentManager {
    /// Serves the factory members of this project with `seats`. Members of a manager without
    /// them can't start.
    pub fn attach_factory(self: &Arc<Self>, seats: Arc<dyn FactorySeats>) {
        self.shared.factory_mcp.manager.get_or_init(|| Arc::downgrade(self));
        *self.shared.factory_mcp.seats.write() = Some(seats);
    }

    /// Waits until the texts of session `id` can be shown: at once, but for a member whose secret
    /// files are still being read. `false` when they are not read in time.
    pub async fn wait_to_show(&self, id: &str) -> bool {
        let Ok(task) = self.task(id) else { return false };
        let until = Instant::now() + TO_KNOW;
        while task.veil().is_some_and(|veil| !veil.is_read) {
            if Instant::now() >= until {
                return false;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        true
    }

    /// Lets go of a factory that has stopped. One that took its place meanwhile stays.
    pub fn detach_factory(&self) {
        let mut seats = self.shared.factory_mcp.seats.write();
        if seats.as_ref().is_some_and(|s| s.over()) {
            *seats = None;
        }
    }

    /// The manager was shut down: a factory takes another one.
    pub fn is_shut(&self) -> bool {
        self.shared.factory_mcp.shut.load(std::sync::atomic::Ordering::Acquire)
    }

    /// Whether the board and the gate still know the agent of session `id`. Without that every call it
    /// makes is refused.
    pub fn holds_seat(&self, id: &str) -> bool {
        let mcp = &self.shared.factory_mcp;
        let known = |nonces: &Mutex<HashMap<String, McpNonceOwner>>| {
            nonces.lock().values().any(|o| o.task_id == id && !o.peer.is_closed())
        };
        mcp.seats.read().is_some() && known(&mcp.sessions) && known(&mcp.gates)
    }

    /// Starts a session in `seat`; its agent reads `preface` before the first message. It never
    /// runs with approvals bypassed: what the agent asks, the factory answers.
    pub async fn create_member(
        &self,
        req: NewAgentTask,
        title: String,
        seat: AgentTaskFactory,
        preface: String,
    ) -> IdeResult<AgentTask> {
        if self.is_shut() || self.shared.factory_mcp.seats.read().is_none() {
            return Err(IdeError::unavailable("The project's factory is not running"));
        }
        self.create_with_meta(req, Some(title), None, None, Some((seat, preface))).await
    }

    /// The model and effort of a seat as session choices, by what the agent offered last.
    pub fn member_choices(
        &self,
        provider: &str,
        model: Option<&str>,
        effort: Option<&str>,
    ) -> Vec<crate::AgentConfigChoice> {
        let known = self.shared.known_config(provider);
        let mut choices = Vec::new();
        if let Some(model) = model.filter(|m| !m.trim().is_empty()) {
            let id = known.iter().find(|o| o.category.as_deref() == Some("model")).map_or("model", |o| o.id.as_str());
            choices.push(crate::AgentConfigChoice { id: id.to_owned(), value: model.to_owned() });
        }
        // Efforts are per model: look in the settings the chosen model brings.
        if let Some(effort) = effort.filter(|e| !e.trim().is_empty())
            && let Some(option) =
                self.shared.session_config(provider, &choices).iter().find(|o| crate::swarm::is_effort_option(o))
            && option.values.iter().any(|v| v.value == effort)
        {
            choices.push(crate::AgentConfigChoice { id: option.id.clone(), value: effort.to_owned() });
        }
        choices
    }

    /// Whether a session already works with a member's model and effort. An effort its model does
    /// not offer is no difference.
    pub fn works_as(task: &AgentTask, model: Option<&str>, effort: Option<&str>) -> bool {
        let same_model = task.model.is_none() || model.is_none() || task.model.as_deref() == model;
        let differs = |o: &crate::AgentConfigOption, effort: &str| {
            crate::swarm::is_effort_option(o)
                && o.current.as_deref() != Some(effort)
                && o.values.iter().any(|v| v.value == effort)
        };
        same_model && !effort.is_some_and(|e| task.config.iter().any(|o| differs(o, e)))
    }

    /// Sessions that hold a seat, newest first, with their texts as they are: for the factory, not
    /// for a window.
    pub fn factory_members(&self) -> Vec<AgentTask> {
        let mut out: Vec<AgentTask> = self
            .tasks
            .read()
            .values()
            .filter_map(|t| {
                let s = t.state.lock();
                s.task.factory.is_some().then(|| s.snapshot())
            })
            .collect();
        out.sort_by(|a, b| b.created_ms.total_cmp(&a.created_ms));
        out
    }

    /// Moves a member's session to another card or candidate, before its next message.
    pub fn reseat(&self, id: &str, seat: AgentTaskFactory) -> IdeResult<()> {
        let task = self.task(id)?;
        {
            let mut s = task.state.lock();
            if s.task.factory.is_none() {
                return Err(IdeError::invalid("the session is not a member of a factory"));
            }
            s.task.factory = Some(Box::new(seat));
        }
        task.persist();
        task.emit_task();
        Ok(())
    }

    /// Whether the message `marker` names reached the session: it is in the conversation, or it
    /// waits in the queue (`Some(false)`).
    pub fn message_reached(&self, id: &str, marker: &str) -> IdeResult<Option<bool>> {
        let sent = self.read_raw_entries(id, None, |entries| {
            entries.iter().any(|e| matches!(e, crate::AgentEntry::User { text, .. } if text.contains(marker)))
        })?;
        if sent {
            return Ok(Some(true));
        }
        let task = self.task(id)?;
        let s = task.state.lock();
        let holds = |prompt: &AgentPrompt| prompt.text.contains(marker);
        Ok((s.task.queue.iter().any(|q| holds(&q.prompt)) || s.pending_prompt.as_ref().is_some_and(holds))
            .then_some(false))
    }
}
