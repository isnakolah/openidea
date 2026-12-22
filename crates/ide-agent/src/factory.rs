//! Sessions that are members of a software factory. The host attaches [`FactorySeats`], which
//! answers their board tools and decides what a call may touch. Two private loopback endpoints
//! serve them: the board, which the agent sees, and the gate, which only the `PreToolUse` hook
//! asks. The caller is always derived from the credential of its live session.

use crate::{AgentManager, AgentPrompt, AgentTask, McpNonceOwner, McpSessionNonceGuard, NewAgentTask, Task};
use ide_core::sandbox::Sandbox;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_jsonrpc::Peer;
use ide_mcp::{McpServer, SessionTools, Tool, ToolCallError};
use parking_lot::{Mutex, RwLock};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use specta::Type;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock, Weak};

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

    /// Sessions that hold a seat, newest first.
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
        let sent = self.read_entries(id, None, |entries| {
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
