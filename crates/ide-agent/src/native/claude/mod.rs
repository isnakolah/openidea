//! Claude Code driven natively: `claude -p` in stream-json mode, the protocol the Claude
//! Agent SDK speaks to it, behind an in-process ACP endpoint.
//!
//! Each ACP session runs its own `claude` process, whose session id is the ACP one.
//! The CLI writes a session's transcript only once it has a message, so a fork or an
//! undo that has not been prompted yet is kept as a pending start (`claude/<id>.json` in this
//! user's temporary folder, `ide_core::private_temp`): loading that session, from this
//! connection or a fresh one, starts it that way.

pub(crate) mod cli;
pub(crate) mod history;
mod settings;
mod tools;
mod translate;

#[cfg(test)]
mod tests;

use cli::{Cli, Launch, OnStderr, Start};
use ide_core::CancellationToken;
use ide_core::sandbox::{Rule, Sandbox};
use ide_jsonrpc::{Handler, Peer, RpcError, codes};
use parking_lot::Mutex;
use serde_json::{Value, json};
use settings::Settings;
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock, Weak};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, oneshot};
use translate::{Translator, Update};

use crate::SESSION_STATE_UPDATE;
use crate::provider::ProviderSpec;
use crate::security;

/// How long the CLI gets to answer a control request.
const CONTROL_TIMEOUT: Duration = Duration::from_secs(60);
/// A side question is a whole model answer over the conversation so far.
const SIDE_QUESTION_TIMEOUT: Duration = Duration::from_secs(180);
/// How long command and model discovery may take. Claude Code loads its plugins, hooks and
/// settings before it answers `initialize`, which takes well over five seconds on some setups.
const DISCOVER_TIMEOUT: Duration = if cfg!(test) { Duration::from_secs(15) } else { Duration::from_secs(60) };
/// A stop that arrives this long before its prompt (the two race) still stops it.
const EARLY_CANCEL: Duration = Duration::from_secs(2);

/// Texts with which Claude Code reports a spent usage limit (the Agent SDK's
/// `USAGE_LIMIT_ERROR_PREFIXES`).
const USAGE_LIMIT_PREFIXES: &[&str] = &[
    "You've hit your",
    "You've reached your",
    "You're out of usage credits",
    "Your org is out of usage",
    "Your seat type doesn't include",
    "Your usage allocation has been disabled",
    "Your group's usage limit is set to $0",
    "You're out of extra usage",
];

pub(crate) fn connect(
    spec: &ProviderSpec,
    cwd: &Path,
    client: Arc<dyn Handler>,
    on_stderr: Box<dyn Fn(String) + Send + Sync>,
) -> std::io::Result<Peer> {
    let config = Config {
        program: spec.executable().to_owned(),
        args: spec.args.clone(),
        env: spec.env.clone(),
        config_dir: cli::config_dir(&spec.env),
        pending_dir: ide_core::private_temp::dir("claude")?,
        cwd: cwd.to_path_buf(),
        remote: false,
    };
    let shim = Shim::new(config, Arc::new(cli::Process), Arc::from(on_stderr));
    let pid = shim.pid.clone();
    Ok(super::serve_with_pid(shim, client, pid))
}

/// [`connect`] to `claude` on another machine, started in `cwd` there by `start`.
pub(crate) fn connect_remote(
    spec: &ProviderSpec,
    cwd: &str,
    client: Arc<dyn Handler>,
    on_stderr: Box<dyn Fn(String) + Send + Sync>,
    start: cli::StartRemote,
) -> std::io::Result<Peer> {
    let config = Config {
        program: spec.executable().to_owned(),
        args: spec.args.clone(),
        env: spec.env.clone(),
        // Its transcripts are on that machine.
        config_dir: None,
        pending_dir: ide_core::private_temp::dir("claude")?,
        cwd: PathBuf::from(cwd),
        remote: true,
    };
    let shim = Shim::new(config, Arc::new(cli::Remote(start)), Arc::from(on_stderr));
    Ok(super::serve(shim, client))
}

/// What discovery found: ACP `availableCommands`, `configOptions` for the configured model,
/// and each model's settings (effort, ultracode) by model value.
pub(crate) struct Discovered {
    pub commands: Vec<Value>,
    pub options: Value,
    pub settings: Vec<(String, Vec<Value>)>,
}

/// Discover the slash commands and the model, mode, effort and ultracode options without a
/// prompt, ACP session, or pending session file.
pub(crate) async fn discover(spec: ProviderSpec, cwd: PathBuf) -> Result<Discovered, String> {
    tokio::time::timeout(DISCOVER_TIMEOUT, async move {
        let spec = tokio::task::spawn_blocking(move || {
            let spec = spec.resolve_for_launch(&cwd).prepare_node(&cwd)?;
            Ok::<_, ide_core::IdeError>((spec, cwd))
        });
        let (spec, cwd) = spec.await.map_err(|e| e.to_string())?.map_err(|e| e.message)?;
        let mut args = spec.args;
        args.extend(Start::New { id: uuid::Uuid::new_v4().to_string() }.args());
        // Metadata discovery must not launch project-configured MCP servers.
        args.extend(["--strict-mcp-config".into(), "--mcp-config".into(), "{\"mcpServers\":{}}".into()]);
        let mut launch = Launch { program: spec.command, args, cwd, env: spec.env };
        let mut no_bypass = false;
        let (init, mut stdin, _stop, mut reader, mut line_buf) = loop {
            let output = Arc::new(Mutex::new(VecDeque::new()));
            let on_stderr: OnStderr = {
                let output = output.clone();
                Arc::new(move |line: String| keep_output(&output, &line))
            };
            let mut io = cli::Process.launch(&launch, on_stderr.clone()).map_err(|e| e.to_string())?;
            let stop = io.kill.clone().drop_guard();
            let mut reader = BufReader::new(io.stdout);
            let mut line_buf = Vec::new();
            let init = control(
                &mut io.stdin,
                &mut reader,
                &mut line_buf,
                "commands",
                json!({ "subtype": "initialize", "perTaskStopAffordance": true }),
                Some(&on_stderr),
            )
            .await;
            match init {
                Err(_) if !no_bypass && refused_root(&output).await => {
                    no_bypass = true;
                    launch.args.retain(|a| a != cli::ALLOW_BYPASS);
                }
                init => {
                    let init = init?.ok_or("Claude Code did not initialize")?;
                    break (init, io.stdin, stop, reader, line_buf);
                }
            }
        };
        // The effort and model the user configured; without them the options show the defaults.
        let applied = tokio::time::timeout(
            Duration::from_secs(2),
            control(&mut stdin, &mut reader, &mut line_buf, "settings", json!({ "subtype": "get_settings" }), None),
        )
        .await
        .ok()
        .and_then(Result::ok)
        .flatten()
        .unwrap_or_default();
        let mut settings = Settings::from_cli(&init, &applied);
        settings.no_bypass = no_bypass;
        Ok(Discovered {
            commands: settings.commands.clone(),
            options: settings.options(),
            settings: settings.settings_by_model(),
        })
    })
    .await
    .map_err(|_| "Claude Code command discovery timed out".to_owned())?
}

/// Sends one control request and waits for its response; `None` when the CLI answered with an error.
async fn control<R: AsyncRead + Unpin>(
    stdin: &mut (impl AsyncWriteExt + Unpin),
    reader: &mut BufReader<R>,
    line_buf: &mut Vec<u8>,
    id: &str,
    request: Value,
    log: Option<&OnStderr>,
) -> Result<Option<Value>, String> {
    let line = json!({ "type": "control_request", "request_id": id, "request": request });
    stdin.write_all(format!("{line}\n").as_bytes()).await.map_err(|e| e.to_string())?;
    stdin.flush().await.map_err(|e| e.to_string())?;
    while read_stdout_line(reader, line_buf).await {
        let Ok(msg) = serde_json::from_slice::<Value>(line_buf) else {
            if let Some(on_stderr) = log {
                emit_stdout_diagnostic(line_buf, on_stderr);
            }
            continue;
        };
        if msg["type"] == "control_response" && msg["response"]["request_id"] == id {
            let response = &msg["response"];
            return Ok((response["subtype"] == "success").then(|| response["response"].clone()));
        }
    }
    Err("Claude Code exited".into())
}

/// Arguments before the claude entry script when the program is `node`.
fn node_version_prefix(program: &str, args: &[String]) -> Vec<String> {
    if Path::new(program).file_stem().is_some_and(|stem| stem.eq_ignore_ascii_case("node")) {
        let prefix_len = args.iter().take_while(|arg| arg.starts_with('-')).count();
        args.get(..=prefix_len).map(<[String]>::to_vec).unwrap_or_default()
    } else {
        Vec::new()
    }
}

fn version_probe_env(cwd: &Path, extra: &[(String, String)]) -> Vec<(String, String)> {
    let mut env: HashMap<String, String> = ide_core::process::shell_env_in(cwd)
        .map(|(k, v)| (k.to_string_lossy().into_owned(), v.to_string_lossy().into_owned()))
        .collect();
    for (k, v) in extra {
        env.insert(k.clone(), v.clone());
    }
    let mut pairs: Vec<_> = env.into_iter().collect();
    pairs.sort();
    pairs
}

struct Config {
    pub program: String,
    /// Extra arguments (a custom agent's), before the session's own.
    pub args: Vec<String>,
    pub env: Vec<(String, String)>,
    /// Claude Code's configuration directory, where transcripts live.
    pub config_dir: Option<PathBuf>,
    /// Pending starts of sessions not written yet.
    pub pending_dir: PathBuf,
    pub cwd: PathBuf,
    /// `true` when the CLI runs on another machine ([`connect_remote`]).
    pub remote: bool,
}

pub(super) struct Shim {
    me: Weak<Shim>,
    /// Notifications arrive on a thread of their own, outside the runtime.
    rt: tokio::runtime::Handle,
    config: Config,
    cli: Arc<dyn Cli>,
    on_stderr: OnStderr,
    client: OnceLock<Peer>,
    /// Live local OS PID of the active `claude` CLI process (`0` = none / remote).
    pid: Arc<AtomicU32>,
    sessions: Mutex<HashMap<String, Arc<Session>>>,
    /// The client shows subagents as sessions (`clientCapabilities.subagents`).
    subagents: AtomicBool,
    closed: AtomicBool,
    /// Claude Code refused `--allow-dangerously-skip-permissions` (it runs as root): later
    /// processes start without it.
    no_bypass: AtomicBool,
}

struct Session {
    id: String,
    cwd: PathBuf,
    mcp_config: Option<tempfile::TempPath>,
    /// MCP servers switched off for this session (`--disallowedTools`), its own config's too.
    mcp_off: Vec<String>,
    /// The staged skills folder passed as `--add-dir` (its `.claude/skills` holds the copies).
    skills_add_dir: Option<PathBuf>,
    /// The workspace's other roots, each passed as `--add-dir`.
    additional_dirs: Vec<String>,
    /// Combined `--settings` JSON (`skillOverrides`, `autoMemoryEnabled`).
    cli_settings: Option<String>,
    /// `_meta.openidea.ephemeral`: `--no-session-persistence`, nothing saved under `~/.claude`.
    ephemeral: bool,
    /// The built-in MCP server is on: [`IDE_PROMPT`] goes into the system prompt.
    ide_prompt: bool,
    /// `_meta.openidea.toolProfile` is `workbench` and the built-in server is on: Claude Code
    /// keeps its read tools only ([`cli::WORKBENCH_TOOLS`]) and edits, runs and commits through
    /// the IDE's ([`WORKBENCH_PROMPT`]).
    workbench: bool,
    /// A member of a software factory. It works with the project's settings and the servers it is
    /// given; the person's plugins, connectors, hooks and output style are for the person.
    member: bool,
    /// Where a member and everything it runs may write.
    sandbox: Option<Sandbox>,
    /// Added to the process's environment.
    env: Vec<(String, String)>,
    /// `_meta.openidea.noTools`: it answers from the prompt alone, without a tool or MCP server.
    no_tools: bool,
    /// The project's `.openidea/workflow.toml`, when the built-in server is on. Checked at each
    /// process start, so a file that arrives mid-session (a worktree filled in later) counts:
    /// [`WORKFLOW_PROMPT`] goes into the system prompt while it exists.
    workflow_file: Option<PathBuf>,
    shim: Weak<Shim>,
    st: Mutex<State>,
    /// Serializes (re)starting the process.
    starting: tokio::sync::Mutex<()>,
}

struct State {
    proc: Option<Arc<Proc>>,
    /// How the process starts next time.
    start: Start,
    /// `start` is saved as a pending start.
    pending: bool,
    settings: Settings,
    /// The user's choices, re-applied when the process restarts.
    chosen: Vec<(String, String)>,
    tr: Translator,
    turn: Option<Turn>,
    /// Claude is working without a client prompt to own the turn.
    autonomous: bool,
    /// A stop that came while no turn ran.
    cancel_at: Option<Instant>,
    /// When the usage limit the CLI last reported as reached resets.
    limit_resets_ms: Option<f64>,
    subscription: Option<String>,
    terminal_only: Vec<String>,
    /// Why the session refuses to run: its process still offered a tool it must not have.
    refused: Option<String>,
    titled: bool,
    /// A title is being read or generated.
    titling: bool,
    /// The CLI reports when a queued message starts (`msg_lifecycle_v1`).
    tracks_steers: bool,
    /// The CLI runs a queued message at once when asked (`interrupt_send_now_v1`).
    sends_now: bool,
}

struct Turn {
    /// The uuids of its messages: the prompt, then steers.
    uuids: Vec<String>,
    /// The uuids of the messages the CLI finished.
    finished: Vec<String>,
    /// Steers the CLI has not started yet.
    waiting: Vec<Waiting>,
    done: Option<oneshot::Sender<TurnEnd>>,
    cancelled: bool,
    failure: Option<TurnEnd>,
}

struct Waiting {
    uuid: String,
    /// The client's id for it.
    id: String,
    /// The CLI was asked to run it at once.
    now: bool,
}

impl Turn {
    /// Whether the turn is over once message `uuid` is done: every steer started (unless the
    /// turn was stopped), and the messages sent after it are done too.
    fn over_after(&self, uuid: &str) -> bool {
        let Some(i) = self.uuids.iter().position(|u| u == uuid) else { return false };
        (self.cancelled || self.waiting.is_empty()) && self.uuids[i + 1..].iter().all(|u| self.finished.contains(u))
    }
}

#[derive(Debug, Clone, PartialEq)]
enum TurnEnd {
    Stop(&'static str),
    Fail { message: String, data: Option<Value> },
}

struct Proc {
    tx: mpsc::UnboundedSender<String>,
    /// The process's last lines of output that aren't protocol messages (stderr, a crash).
    output: Arc<Mutex<VecDeque<String>>>,
    pending: Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>,
    /// Client permission requests in flight, by the CLI's request id.
    asks: Mutex<HashMap<String, CancellationToken>>,
    kill: CancellationToken,
    stop_with_commands: Option<mpsc::Sender<oneshot::Sender<()>>>,
    pid: Option<u32>,
    shim_pid: Arc<AtomicU32>,
    next: AtomicU64,
    gone: AtomicBool,
}

/// Lines of the process's own output kept for the message when it exits.
const OUTPUT_TAIL: usize = 20;

fn keep_output(output: &Mutex<VecDeque<String>>, line: &str) {
    let mut output = output.lock();
    if output.len() == OUTPUT_TAIL {
        output.pop_front();
    }
    output.push_back(line.trim_end().to_owned());
}

/// One stdout line as raw bytes. `false` on EOF or I/O error (not on invalid UTF-8).
async fn read_stdout_line<R: AsyncRead + Unpin>(reader: &mut BufReader<R>, buf: &mut Vec<u8>) -> bool {
    buf.clear();
    match reader.read_until(b'\n', buf).await {
        Ok(0) => false,
        Ok(_) => true,
        Err(_) => false,
    }
}

fn stdout_diagnostic(line: &[u8]) -> Option<String> {
    let text = ide_jsonrpc::output::decode(ide_jsonrpc::output::trim_line_end(line));
    if text.trim().is_empty() { None } else { Some(text) }
}

fn emit_stdout_diagnostic(line: &[u8], on_stderr: &OnStderr) {
    if let Some(text) = stdout_diagnostic(line) {
        on_stderr(text);
    }
}

/// Whether the exited process said it refuses bypass mode as root. Its stderr is read apart from
/// stdout, so the line may arrive just after stdout ended.
async fn refused_root(output: &Mutex<VecDeque<String>>) -> bool {
    for _ in 0..10 {
        if cli::refuses_root(output.lock().iter()) {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    false
}

/// "Claude Code exited.", with its last lines of output when it printed any (why it stopped:
/// not signed in, a crash, a missing dependency).
fn exit_message(output: &VecDeque<String>) -> String {
    if output.is_empty() {
        "Claude Code exited.".into()
    } else {
        format!("Claude Code exited:\n{}", output.iter().map(String::as_str).collect::<Vec<_>>().join("\n"))
    }
}

type RpcResult = Result<Value, (i64, String, Option<Value>)>;

fn invalid(message: impl Into<String>) -> (i64, String, Option<Value>) {
    (codes::INVALID_PARAMS, message.into(), None)
}

fn internal(message: impl Into<String>) -> (i64, String, Option<Value>) {
    (codes::INTERNAL_ERROR, message.into(), None)
}

/// Kills a process started in [`Session::launch`] when the handshake fails before it is stored.
struct LaunchGuard {
    proc: Arc<Proc>,
    kill: CancellationToken,
    armed: bool,
}

impl LaunchGuard {
    fn new(proc: Arc<Proc>, kill: CancellationToken) -> Self {
        Self { proc, kill, armed: true }
    }

    fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for LaunchGuard {
    fn drop(&mut self) {
        if self.armed {
            self.kill.cancel();
            self.proc.end();
        }
    }
}

impl Proc {
    fn send(&self, msg: &Value) -> bool {
        !self.gone.load(Ordering::Acquire) && self.tx.send(msg.to_string()).is_ok()
    }

    async fn control(&self, request: Value) -> Result<Value, String> {
        self.control_within(request, CONTROL_TIMEOUT).await
    }

    async fn control_within(&self, request: Value, timeout: Duration) -> Result<Value, String> {
        let id = format!("req_{}", self.next.fetch_add(1, Ordering::Relaxed));
        let (tx, rx) = oneshot::channel();
        self.pending.lock().insert(id.clone(), tx);
        if !self.send(&json!({ "type": "control_request", "request_id": id, "request": request })) {
            self.pending.lock().remove(&id);
            return Err("Claude Code is not running".into());
        }
        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(r)) => r,
            Ok(Err(_)) => Err("Claude Code exited".into()),
            Err(_) => {
                self.pending.lock().remove(&id);
                Err("Claude Code did not answer".into())
            }
        }
    }

    fn end(&self) {
        self.gone.store(true, Ordering::Release);
        if let Some(pid) = self.pid {
            let _ = self.shim_pid.compare_exchange(pid, 0, Ordering::Release, Ordering::Relaxed);
        }
        for (_, tx) in self.pending.lock().drain() {
            let _ = tx.send(Err("Claude Code exited".into()));
        }
        for (_, t) in self.asks.lock().drain() {
            t.cancel();
        }
    }
}

impl Shim {
    fn new(config: Config, cli: Arc<dyn Cli>, on_stderr: OnStderr) -> Arc<Self> {
        Arc::new_cyclic(|me| Self {
            me: me.clone(),
            rt: tokio::runtime::Handle::current(),
            config,
            cli,
            on_stderr,
            client: OnceLock::new(),
            pid: Arc::new(AtomicU32::new(0)),
            sessions: Mutex::new(HashMap::new()),
            subagents: AtomicBool::new(false),
            closed: AtomicBool::new(false),
            no_bypass: AtomicBool::new(false),
        })
    }

    fn notify(&self, updates: Vec<Update>) {
        let Some(client) = self.client.get() else { return };
        for u in updates {
            let _ = client.notify("session/update", json!({ "sessionId": u.session, "update": u.update }));
        }
    }

    /// Tells the client that the CLI took (or dropped) the steer it sent as `id`.
    fn notify_steer(&self, session: &str, taken: bool, id: &str) {
        let Some(client) = self.client.get() else { return };
        let method = if taken { crate::STEER_TAKEN_NOTIFICATION } else { crate::STEER_DROPPED_NOTIFICATION };
        let _ = client.notify(method, json!({ "sessionId": session, "id": id }));
    }

    fn session(&self, params: &Value) -> Result<Arc<Session>, (i64, String, Option<Value>)> {
        let id = params.get("sessionId").and_then(Value::as_str).unwrap_or_default();
        self.sessions.lock().get(id).cloned().ok_or_else(|| invalid(format!("unknown session {id}")))
    }

    fn cwd_of(&self, params: &Value) -> PathBuf {
        let cwd = params.get("cwd").and_then(Value::as_str).map_or_else(|| self.config.cwd.clone(), PathBuf::from);
        // The CLI works in the real directory (macOS /tmp is /private/tmp): its transcripts too.
        std::fs::canonicalize(&cwd).unwrap_or(cwd)
    }

    fn pending_path(&self, id: &str) -> PathBuf {
        let name: String =
            id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
        self.config.pending_dir.join(format!("{name}.json"))
    }

    fn save_pending(&self, id: &str, start: Option<&Start>) {
        let path = self.pending_path(id);
        let result = match start {
            Some(s) => create_private_dir(&self.config.pending_dir)
                .and_then(|()| std::fs::write(&path, serde_json::to_vec(&start_json(s)).unwrap_or_default())),
            None => std::fs::remove_file(&path).or_else(|e| match e.kind() {
                std::io::ErrorKind::NotFound => Ok(()),
                _ => Err(e),
            }),
        };
        if let Err(e) = result {
            tracing::warn!("claude session {id}: saving its pending start: {e}");
        }
    }

    fn load_pending(&self, id: &str) -> Option<Start> {
        let bytes = std::fs::read(self.pending_path(id)).ok()?;
        start_from_json(&serde_json::from_slice(&bytes).ok()?)
    }

    fn transcript(&self, cwd: &Path, id: &str) -> Option<PathBuf> {
        Some(history::transcript(self.config.config_dir.as_deref()?, cwd, id))
    }

    /// Whether session `id` is in the configuration directory, copied there from another one
    /// if need be (see [`history::adopt`]).
    fn adopt(&self, cwd: &Path, id: &str) -> bool {
        self.config.config_dir.as_deref().is_some_and(|dir| history::adopt(dir, cwd, id))
    }

    /// The conversation a session started with `start` begins with.
    /// `start` (a fork's) cut after the source's first `turns` turns; `None` when the
    /// transcript can't be read or has fewer turns.
    fn pin_fork(&self, cwd: &Path, start: &Start, id: &str, turns: usize) -> Option<Start> {
        let chain = match self.base_chain(cwd, start) {
            Ok(chain) => chain,
            Err(e) => {
                tracing::debug!("Claude Code fork {id}: can't read the source transcript: {e}");
                return None;
            }
        };
        let refs: Vec<&Value> = chain.iter().collect();
        Some(match (start, history::keep(&refs, turns)?) {
            (_, None) => Start::New { id: id.to_owned() },
            (Start::Fork { from, .. }, Some(at)) => Start::Fork { from: from.clone(), id: id.to_owned(), at: Some(at) },
            _ => return None,
        })
    }

    fn base_chain(&self, cwd: &Path, start: &Start) -> Result<Vec<Value>, String> {
        let (id, at) = match start {
            Start::New { .. } => return Ok(Vec::new()),
            Start::Resume { id, at } => (id, at),
            Start::Fork { from, at, .. } => (from, at),
        };
        let path = self.transcript(cwd, id).ok_or("no Claude Code configuration directory")?;
        let entries = history::read(&path).map_err(|e| format!("reading {}: {e}", path.display()))?;
        Ok(history::chain(&entries, at.as_deref()).into_iter().cloned().collect())
    }

    fn add_session(
        self: &Arc<Self>,
        id: &str,
        cwd: PathBuf,
        start: Start,
        pending: bool,
        params: &Value,
    ) -> Arc<Session> {
        let mcp_off = mcp_off(params);
        let mcp_config = mcp_config(params).and_then(|json| match write_mcp_config(&json) {
            Ok(path) => Some(path),
            Err(e) => {
                tracing::warn!("Claude Code session {id}: cannot write its MCP configuration: {e}");
                None
            }
        });
        let sandbox = params.pointer("/_meta/openidea/sandbox").cloned();
        let sandbox = sandbox.and_then(|rules| serde_json::from_value::<Sandbox>(rules).ok()).map(|mut sandbox| {
            // Of the files with credentials, its own.
            sandbox.0.extend(mcp_config.as_ref().map(|path| Rule::Show(path.to_path_buf())));
            sandbox
        });
        let skills = params.pointer("/_meta/openidea/skills");
        let memory = params.pointer("/_meta/openidea/memory");
        let workbench = is_workbench(params);
        // Only Explore subagents, and no IDE edits or commands from subagents (the PreToolUse hook).
        let hook = workbench.then(|| builtin_command(params)).flatten();
        let cli_settings = build_cli_settings(skills, memory, workbench, hook.as_deref());
        let cli_settings = match params.pointer("/_meta/openidea/factoryGate").and_then(Value::as_str) {
            Some(exe) => Some(with_factory_gate(cli_settings, exe)),
            None => cli_settings,
        };
        let member = params.pointer("/_meta/openidea/factoryGate").is_some();
        let own = if member { self.config.config_dir.clone() } else { None };
        let (cli_settings, env) = match own.and_then(|dir| std::fs::read_to_string(dir.join("settings.json")).ok()) {
            Some(own) => with_sign_in(cli_settings, &own),
            None => (cli_settings, Vec::new()),
        };
        // A session that works through the IDE never falls back to Claude Code's own tools.
        let refused = workbench.then(|| workbench_unavailable(params, mcp_config.is_some())).flatten();
        let mut tr = Translator::new(id, cwd.clone(), self.subagents.load(Ordering::Acquire));
        tr.seed_subagents(params);
        let session = Arc::new(Session {
            id: id.to_owned(),
            mcp_config,
            mcp_off,
            skills_add_dir: skills.and_then(|s| s.get("claudeAddDir")).and_then(Value::as_str).map(PathBuf::from),
            additional_dirs: additional_dirs(params),
            cli_settings,
            ephemeral: params.pointer("/_meta/openidea/ephemeral").and_then(Value::as_bool).unwrap_or(false),
            ide_prompt: builtin_mcp_on(params),
            workbench,
            member,
            sandbox,
            env,
            no_tools: params.pointer("/_meta/openidea/noTools").and_then(Value::as_bool).unwrap_or(false),
            workflow_file: builtin_mcp_on(params).then(|| cwd.join(WORKFLOW_FILE)),
            shim: Arc::downgrade(self),
            st: Mutex::new(State {
                proc: None,
                start,
                pending,
                settings: Settings::default(),
                chosen: Vec::new(),
                tr,
                turn: None,
                autonomous: false,
                cancel_at: None,
                limit_resets_ms: None,
                subscription: None,
                terminal_only: Vec::new(),
                refused,
                titled: false,
                titling: false,
                tracks_steers: false,
                sends_now: false,
            }),
            cwd,
            starting: tokio::sync::Mutex::new(()),
        });
        if let Some(old) = self.sessions.lock().insert(id.to_owned(), session.clone()) {
            old.stop();
        }
        session
    }

    /// `claude --version`: "2.1.312 (Claude Code)" → "2.1.312". Sessions start their own
    /// processes later, so `initialize` asks the CLI directly.
    fn version(&self) -> Option<String> {
        let key = super::TextVersionCacheKey::new(
            self.config.remote,
            self.config.program.clone(),
            node_version_prefix(&self.config.program, &self.config.args),
            self.config.cwd.clone(),
            version_probe_env(&self.config.cwd, &self.config.env),
        );
        super::cached_text_version(key, || self.probe_version())
    }

    fn probe_version(&self) -> Option<String> {
        let mut cmd = std::process::Command::new(&self.config.program);
        cmd.args(node_version_prefix(&self.config.program, &self.config.args))
            .current_dir(&self.config.cwd)
            .envs(ide_core::process::shell_env_in(&self.config.cwd))
            .envs(self.config.env.iter().map(|(key, value)| (key, value)));
        ide_core::process::prepare_tool(&mut cmd, None);
        let out = super::bounded_command_output(
            ide_core::process::own_group(&mut cmd)
                .arg("--version")
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped()),
        )?;
        let text = ide_core::output_encoding::decode_tool_output(&out.stdout);
        text.split_whitespace().next().filter(|v| out.status.success() && !v.is_empty()).map(str::to_owned)
    }

    fn handle(self: &Arc<Self>, method: &str, params: Value) -> RpcResult {
        let rt = &self.rt;
        match method {
            "initialize" => {
                let subagents = params.pointer("/clientCapabilities/subagents").is_some_and(Value::is_object);
                self.subagents.store(subagents, Ordering::Release);
                Ok(json!({
                    "protocolVersion": 1,
                    "agentCapabilities": {
                        "loadSession": true,
                        "promptCapabilities": { "image": true, "embeddedContext": true },
                        "sessionCapabilities": { "fork": {}, "additionalDirectories": {} },
                        "mcpCapabilities": { "stdio": true, "http": true, "sse": true },
                        "_meta": { "openidea": { "rollback": true, "steer": true, "steerWaits": true, "backgroundTasks": true, "contextUsage": true, "documents": true, "sideQuestion": true } },
                    },
                    "agentInfo": { "name": "claude", "title": "Claude Code", "version": self.version() },
                    "authMethods": [],
                }))
            }
            "session/new" => {
                let id = new_uuid(false);
                let session =
                    self.add_session(&id, self.cwd_of(&params), Start::New { id: id.clone() }, false, &params);
                rt.block_on(session.ensure()).map_err(|e| self.start_error(&session, e))?;
                session.announce_commands();
                Ok(json!({ "sessionId": id, "configOptions": session.st.lock().settings.options() }))
            }
            "session/load" | "session/resume" => {
                let id = params.get("sessionId").and_then(Value::as_str).ok_or_else(|| invalid("no sessionId"))?;
                let cwd = self.cwd_of(&params);
                let (start, pending) = match self.load_pending(id) {
                    Some(s) => {
                        if let Start::Resume { id: from, .. } | Start::Fork { from, .. } = &s {
                            self.adopt(&cwd, from);
                        }
                        (s, true)
                    }
                    None if self.adopt(&cwd, id) => (Start::Resume { id: id.to_owned(), at: None }, false),
                    None => return Err(invalid(format!("no Claude Code session {id} in {}", cwd.display()))),
                };
                let chain = self.base_chain(&cwd, &start).map_err(internal)?;
                let session = self.add_session(id, cwd, start, pending, &params);
                rt.block_on(session.ensure()).map_err(|e| self.start_error(&session, e))?;
                if method == "session/load" {
                    session.replay(&chain);
                }
                session.announce_commands();
                Ok(json!({ "configOptions": session.st.lock().settings.options() }))
            }
            "session/fork" => {
                let source_id =
                    params.get("sessionId").and_then(Value::as_str).ok_or_else(|| invalid("no sessionId"))?;
                let source = self.sessions.lock().get(source_id).cloned();
                // The host names the fork's session id so the task knows it before the CLI
                // starts; only a canonical UUID is accepted.
                let requested = params.pointer("/_meta/openidea/forkSessionId").and_then(Value::as_str);
                if let Some(target) = requested
                    && !crate::canonical_uuid(target)
                {
                    return Err(invalid("A fork session id must be a canonical UUID"));
                }
                let id = requested.map_or_else(|| new_uuid(false), str::to_owned);
                if self.sessions.lock().contains_key(&id) {
                    return Err(invalid(format!("session {id} is already open")));
                }
                let cwd = source.as_ref().map_or_else(|| self.cwd_of(&params), |session| session.cwd.clone());
                let (start, settings) = match &source {
                    Some(source) => {
                        let st = source.st.lock();
                        let start = match &st.start {
                            Start::New { .. } if !st.pending && st.titled_or_prompted() => {
                                Start::Fork { from: source.id.clone(), id: id.clone(), at: None }
                            }
                            Start::New { .. } => Start::New { id: id.clone() },
                            Start::Resume { id: from, at } | Start::Fork { from, at, .. } if st.pending => {
                                Start::Fork { from: from.clone(), id: id.clone(), at: at.clone() }
                            }
                            _ => Start::Fork { from: source.id.clone(), id: id.clone(), at: None },
                        };
                        (start, st.settings.clone())
                    }
                    // A recorded session is not open in this connection: the CLI forks it
                    // from its transcript on disk when the task's first prompt starts it.
                    None => (Start::Fork { from: source_id.to_owned(), id: id.clone(), at: None }, Settings::default()),
                };
                // Pinned now: the source may go on (or be running a turn) before the fork starts.
                let wanted = params.pointer("/_meta/openidea/forkTurns").and_then(Value::as_u64);
                let mut kept = None;
                let start = match wanted {
                    Some(turns) => match self.pin_fork(&cwd, &start, &id, turns as usize) {
                        Some(pinned) => {
                            kept = Some(turns);
                            pinned
                        }
                        None => start,
                    },
                    None => start,
                };
                self.save_pending(&id, Some(&start));
                let session = self.add_session(&id, cwd, start, true, &params);
                session.st.lock().settings = settings;
                let options = session.st.lock().settings.options();
                let mut reply = json!({ "sessionId": id, "configOptions": options });
                if let Some(turns) = kept {
                    reply["_meta"] = json!({ "openidea": { "forkTurns": turns } });
                }
                Ok(reply)
            }
            "session/set_config_option" | "session/set_mode" => {
                let session = self.session(&params)?;
                let (option, value) = match method {
                    "session/set_mode" => (settings::MODE.to_owned(), params.get("modeId")),
                    _ => (
                        params.get("configId").and_then(Value::as_str).unwrap_or_default().to_owned(),
                        params.get("value"),
                    ),
                };
                // A boolean option arrives as a JSON bool (ACP v2), or as its two value strings.
                let value = match value {
                    Some(Value::Bool(b)) if option == settings::ULTRACODE => b.to_string(),
                    Some(Value::String(s)) => s.clone(),
                    _ => return Err(invalid("no value")),
                };
                let unlisted_model = crate::config::asks_for_unlisted_model(&params);
                rt.block_on(session.set(&option, &value, unlisted_model)).map_err(internal)?;
                Ok(match method {
                    "session/set_mode" => json!({}),
                    _ => json!({ "configOptions": session.st.lock().settings.options() }),
                })
            }
            "session/prompt" => {
                let session = self.session(&params)?;
                let prompt = params.get("prompt").cloned().unwrap_or_default();
                match rt.block_on(session.prompt(&prompt))? {
                    TurnEnd::Stop(reason) => Ok(json!({ "stopReason": reason })),
                    TurnEnd::Fail { message, data } => Err((codes::INTERNAL_ERROR, message, data)),
                }
            }
            "_openidea/steer" => {
                let session = self.session(&params)?;
                let id = params.get("id").and_then(Value::as_str).map(str::to_owned);
                let now = params.get("now").and_then(Value::as_bool) == Some(true);
                let waits =
                    session.steer(params.get("prompt").cloned().unwrap_or_default(), id, now).map_err(invalid)?;
                Ok(json!({ "waits": waits }))
            }
            "_openidea/steer_now" => {
                let session = self.session(&params)?;
                let id = params.get("id").and_then(Value::as_str).ok_or_else(|| invalid("no id"))?;
                // Taken, dropped or asked for already: the client hears how it settles.
                let Some((proc, uuid)) = session.send_now(id).map_err(invalid)? else { return Ok(json!({})) };
                rt.block_on(proc.control(json!({ "subtype": "interrupt", "send_now": true, "message_uuid": uuid })))
                    .map_err(internal)
            }
            "_openidea/usage_limits" => {
                let session = self.session(&params)?;
                let proc = session.st.lock().proc.clone().ok_or_else(|| internal("Claude Code is not running"))?;
                let response = rt
                    .block_on(proc.control(json!({"subtype": "get_usage", "skip_behaviors": true})))
                    .map_err(internal)?;
                let mut update = translate::usage_limits(&response);
                update["plan"] = json!(session.st.lock().subscription);
                Ok(update)
            }
            "_openidea/context_usage" => {
                let session = self.session(&params)?;
                let proc = session.st.lock().proc.clone().ok_or_else(|| internal("Claude Code is not running"))?;
                let usage = rt.block_on(proc.control(json!({ "subtype": "get_context_usage" }))).map_err(internal)?;
                // The meter shows the same numbers as these details from now on.
                let n = |k: &str| usage.get(k).and_then(Value::as_u64);
                if let (Some(used), Some(size)) = (n("totalTokens"), n("maxTokens").filter(|m| *m > 0)) {
                    let update = session.st.lock().tr.on_context_usage(used, size);
                    if let Some(shim) = session.shim() {
                        shim.notify(vec![update]);
                    }
                }
                Ok(usage)
            }
            "_openidea/side_question" => {
                let session = self.session(&params)?;
                let question = params.get("question").and_then(Value::as_str).ok_or_else(|| invalid("no question"))?;
                let proc = session.st.lock().proc.clone().ok_or_else(|| internal("Claude Code is not running"))?;
                let request = json!({ "subtype": "side_question", "question": question });
                let reply = rt.block_on(proc.control_within(request, SIDE_QUESTION_TIMEOUT)).map_err(internal)?;
                // `null` when the CLI had nothing to answer from or the answer was stopped.
                let answer = reply.get("response").and_then(Value::as_str).map(str::trim).filter(|a| !a.is_empty());
                let answer = answer.ok_or_else(|| internal("Claude Code gave no answer"))?;
                Ok(json!({ "answer": answer }))
            }
            "_openidea/stop_task" => {
                let session = self.session(&params)?;
                let task = params.get("taskId").and_then(Value::as_str).ok_or_else(|| invalid("no taskId"))?;
                let proc = session.st.lock().proc.clone().ok_or_else(|| internal("Claude Code is not running"))?;
                rt.block_on(proc.control(json!({ "subtype": "stop_task", "task_id": task }))).map_err(internal)?;
                Ok(json!({}))
            }
            "_openidea/stop_with_commands" => {
                let session = self.session(&params)?;
                rt.block_on(async {
                    let _guard = session.starting.lock().await;
                    session.stop_with_commands().await;
                });
                Ok(json!({}))
            }
            "_openidea/rollback" => {
                let session = self.session(&params)?;
                let turns = params.get("turns").and_then(Value::as_u64).unwrap_or(0) as usize;
                rt.block_on(session.rollback(turns, &params)).map_err(internal)?;
                Ok(json!({}))
            }
            "session/close" => {
                if let Ok(s) = self.session(&params) {
                    self.sessions.lock().remove(&s.id);
                    s.stop();
                }
                Ok(json!({}))
            }
            _ => Err((codes::METHOD_NOT_FOUND, format!("unsupported method {method}"), None)),
        }
    }

    /// Why a session could not start; it is dropped.
    fn start_error(&self, session: &Session, e: String) -> (i64, String, Option<Value>) {
        self.sessions.lock().remove(&session.id);
        let message = if e.to_lowercase().contains("login") || e.contains("401") {
            format!("Claude Code authentication failed: {e}")
        } else {
            e
        };
        internal(message)
    }

    fn cancel(self: &Arc<Self>, params: &Value) {
        let id = params.get("sessionId").and_then(Value::as_str).unwrap_or_default();
        let sessions = self.sessions.lock().clone();
        if let Some(s) = sessions.get(id) {
            s.cancel();
            return;
        }
        // A subagent: stop its task.
        for s in sessions.values() {
            let (agent, proc) = {
                let st = s.st.lock();
                (st.tr.agent_of(id), st.proc.clone())
            };
            if let (Some(task), Some(proc)) = (agent, proc) {
                self.rt.spawn(async move {
                    if let Err(e) = proc.control(json!({ "subtype": "stop_task", "task_id": task })).await {
                        tracing::debug!("stopping subagent {task}: {e}");
                    }
                });
                return;
            }
        }
    }
}

impl State {
    /// Whether the process ever ran a turn (its transcript exists).
    fn titled_or_prompted(&self) -> bool {
        self.titled || self.tr.used.is_some()
    }
}

impl Handler for Shim {
    fn on_notification(&self, method: &str, params: Value) {
        if method == "session/cancel"
            && let Some(me) = self.self_arc()
        {
            me.cancel(&params);
        }
    }

    fn on_request(&self, method: &str, params: Value) -> Result<Value, (i64, String)> {
        self.on_request_with_data(method, params).map_err(|(c, m, _)| (c, m))
    }

    fn on_request_with_data(&self, method: &str, params: Value) -> RpcResult {
        let me = self.self_arc().ok_or_else(|| internal("closed"))?;
        me.handle(method, params)
    }
}

impl Shim {
    fn self_arc(&self) -> Option<Arc<Self>> {
        self.me.upgrade()
    }
}

impl super::Shim for Shim {
    fn attach(&self, client: Peer) {
        let _ = self.client.set(client.clone());
        // The client went away: so do the processes. Held until then: the connection drops
        // its handler (this shim) as it closes, and the sessions would go without stopping.
        let me = self.me.upgrade();
        tokio::spawn(async move {
            client.closed().await;
            if let Some(me) = me {
                me.closed.store(true, Ordering::Release);
                let sessions: Vec<Arc<Session>> = me.sessions.lock().drain().map(|(_, s)| s).collect();
                for s in sessions {
                    s.stop();
                }
            }
        });
    }
}

impl Drop for Session {
    /// A session dropped without being stopped (the shim went away) takes its process along.
    fn drop(&mut self) {
        if let Some(p) = self.st.get_mut().proc.take() {
            p.kill.cancel();
        }
    }
}

impl Session {
    fn shim(&self) -> Option<Arc<Shim>> {
        self.shim.upgrade()
    }

    fn proc(&self) -> Option<Arc<Proc>> {
        self.st.lock().proc.clone().filter(|p| !p.gone.load(Ordering::Acquire))
    }

    /// Kills the process (on purpose: the client stays).
    fn stop(&self) {
        let proc = self.st.lock().proc.take();
        if let Some(p) = proc {
            p.kill.cancel();
            p.end();
        }
        self.fail_turn("Claude Code was stopped.");
    }

    /// Ends the process before it acts and fails the turn with `why`.
    fn refuse(&self, proc: &Arc<Proc>, why: &str) {
        let current = {
            let mut st = self.st.lock();
            let current = st.proc.as_ref().is_some_and(|p| Arc::ptr_eq(p, proc));
            if current {
                st.proc = None;
            }
            current
        };
        proc.kill.cancel();
        proc.end();
        if current {
            let turn = self.st.lock().turn.take();
            if let Some(mut t) = turn
                && let Some(done) = t.done.take()
            {
                let _ = done.send(TurnEnd::Fail { message: why.into(), data: None });
            }
        }
    }

    fn fail_turn(&self, message: &str) {
        let turn = self.st.lock().turn.take();
        if let Some(t) = &turn
            && let Some(shim) = self.shim()
        {
            for w in &t.waiting {
                shim.notify_steer(&self.id, false, &w.id);
            }
        }
        if let Some(mut t) = turn
            && let Some(done) = t.done.take()
        {
            let end = if t.cancelled {
                TurnEnd::Stop("cancelled")
            } else {
                TurnEnd::Fail { message: message.into(), data: None }
            };
            let _ = done.send(end);
        }
    }

    /// Starts the process when it is not running.
    async fn ensure(self: &Arc<Self>) -> Result<Arc<Proc>, String> {
        let _guard = self.starting.lock().await;
        if let Some(p) = self.proc() {
            return Ok(p);
        }
        let start = self.st.lock().start.clone();
        self.launch(start).await
    }

    async fn launch(self: &Arc<Self>, start: Start) -> Result<Arc<Proc>, String> {
        let shim = self.shim().ok_or("closed")?;
        if let Some(old) = self.st.lock().proc.take() {
            old.kill.cancel();
            old.end();
        }
        let mut args = self.flags(&shim.config.args);
        args.extend(start.args());
        let no_bypass = shim.no_bypass.load(Ordering::Acquire);
        if no_bypass {
            args.retain(|a| a != cli::ALLOW_BYPASS);
        }
        let mut env = shim.config.env.clone();
        env.extend(self.env.iter().filter(|(k, _)| !shim.config.env.iter().any(|(set, _)| set == k)).cloned());
        let program = shim.config.program.clone();
        let (program, args) = match &self.sandbox {
            Some(sandbox) => sandbox.wrap(&program, &args).ok_or("This computer's sandbox stopped working")?,
            None => (program, args),
        };
        let launch = Launch { program, args, cwd: self.cwd.clone(), env };
        let output = Arc::new(Mutex::new(VecDeque::new()));
        let on_stderr: OnStderr = {
            let (output, forward) = (output.clone(), shim.on_stderr.clone());
            Arc::new(move |line: String| {
                keep_output(&output, &line);
                forward(line);
            })
        };
        let io = shim
            .cli
            .launch(&launch, on_stderr)
            .map_err(|e| format!("Couldn't start Claude Code (`{}`): {e}", shim.config.program))?;
        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        let proc = Arc::new(Proc {
            tx,
            output,
            pending: Mutex::new(HashMap::new()),
            asks: Mutex::new(HashMap::new()),
            kill: io.kill.clone(),
            stop_with_commands: io.stop_with_commands,
            pid: io.pid,
            shim_pid: shim.pid.clone(),
            next: AtomicU64::new(1),
            gone: AtomicBool::new(false),
        });
        if let Some(pid) = io.pid {
            shim.pid.store(pid, Ordering::Release);
        }
        let mut guard = LaunchGuard::new(proc.clone(), io.kill.clone());
        let mut stdin = io.stdin;
        let kill = io.kill.clone();
        tokio::spawn(async move {
            loop {
                let line = tokio::select! {
                    l = rx.recv() => l,
                    _ = kill.cancelled() => None,
                };
                let Some(line) = line else { break };
                let ok = stdin.write_all(line.as_bytes()).await.is_ok()
                    && stdin.write_all(b"\n").await.is_ok()
                    && stdin.flush().await.is_ok();
                if !ok {
                    break;
                }
            }
            let _ = stdin.shutdown().await;
        });
        let weak = Arc::downgrade(self);
        let reader_proc = proc.clone();
        let stdout = io.stdout;
        let kill = io.kill.clone();
        tokio::spawn(async move {
            let mut reader = BufReader::new(stdout);
            let mut line_buf = Vec::new();
            loop {
                let read = tokio::select! {
                    r = read_stdout_line(&mut reader, &mut line_buf) => r,
                    _ = kill.cancelled() => false,
                };
                if !read {
                    break;
                }
                let Ok(msg) = serde_json::from_slice::<Value>(&line_buf) else {
                    if let Some(text) = stdout_diagnostic(&line_buf) {
                        keep_output(&reader_proc.output, &text);
                        if let Some(s) = weak.upgrade().and_then(|s| s.shim()) {
                            (s.on_stderr)(text);
                        }
                    }
                    continue;
                };
                let Some(session) = weak.upgrade() else { break };
                session.on_cli(&reader_proc, msg);
            }
            reader_proc.end();
            if let Some(session) = weak.upgrade() {
                session.on_exit(&reader_proc);
            }
        });
        // Stop ends the turn only: the client stops background tasks one by one.
        // Prompt suggestions stay off when the user's own Claude Code settings turn them off.
        let hello =
            json!({ "subtype": "initialize", "perTaskStopAffordance": true, "promptSuggestions": !self.ephemeral });
        let init = match proc.control(hello).await {
            Ok(init) => init,
            Err(_) if !no_bypass && refused_root(&proc.output).await => {
                tracing::info!("claude session {}: Claude Code runs as root; starting it without bypass mode", self.id);
                shim.no_bypass.store(true, Ordering::Release);
                drop(guard);
                return Box::pin(self.launch(start)).await;
            }
            Err(e) => return Err(e),
        };
        let applied = proc.control(json!({ "subtype": "get_settings" })).await.unwrap_or_default();
        let chosen = {
            let mut st = self.st.lock();
            st.subscription = init.pointer("/account/subscriptionType").and_then(Value::as_str).map(str::to_owned);
            st.settings = Settings::from_cli(&init, &applied);
            st.settings.no_bypass = no_bypass;
            st.proc = Some(proc.clone());
            st.tr.new_process();
            st.start = start;
            st.chosen.clone()
        };
        guard.disarm();
        for (option, value) in chosen {
            if let Err(e) = self.apply(&proc, &option, &value).await {
                tracing::warn!("claude session {}: setting {option} to {value}: {e}", self.id);
            }
        }
        Ok(proc)
    }

    /// The process's flags before its start ones: `base` (a custom agent's), then the session's.
    fn flags(&self, base: &[String]) -> Vec<String> {
        let mut args = base.to_vec();
        if let Some(config) = &self.mcp_config {
            args.extend(["--mcp-config".to_owned(), config.to_string_lossy().into_owned()]);
        }
        if self.no_tools {
            args.extend(["--tools".to_owned(), String::new(), "--strict-mcp-config".to_owned()]);
        } else if self.workbench {
            args.extend(["--tools".to_owned(), cli::WORKBENCH_TOOLS.to_owned()]);
            // Only the IDE's server and the ones attached to the task in OpenIDEA: not the user's
            // own Claude Code servers or claude.ai connectors.
            args.push("--strict-mcp-config".to_owned());
        }
        if self.member {
            args.extend(["--setting-sources".to_owned(), "project".to_owned()]);
            if !self.workbench && !self.no_tools {
                args.extend(["--tools".to_owned(), cli::MEMBER_TOOLS.to_owned(), "--strict-mcp-config".to_owned()]);
            }
        }
        // One flag: the CLI keeps the last of a repeated one.
        let mut disallowed: Vec<String> = Vec::new();
        if self.workbench {
            disallowed.extend(cli::WORKBENCH_FORBIDDEN.iter().map(|t| (*t).to_owned()));
        }
        disallowed.extend(self.mcp_off.iter().cloned());
        if !disallowed.is_empty() {
            args.extend(["--disallowedTools".to_owned(), disallowed.join(",")]);
        }
        // The staged skills: `.claude/skills` of the added directory is discovered like the
        // project's own, and the settings hold the modes of the skills it sees natively too.
        if let Some(dir) = &self.skills_add_dir {
            args.extend(["--add-dir".to_owned(), dir.to_string_lossy().into_owned()]);
        }
        for dir in &self.additional_dirs {
            args.extend(["--add-dir".to_owned(), dir.clone()]);
        }
        if let Some(settings) = &self.cli_settings {
            args.extend(["--settings".to_owned(), settings.clone()]);
        }
        if self.ephemeral {
            args.push("--no-session-persistence".to_owned());
        }
        let lead = if self.workbench { Some(WORKBENCH_PROMPT) } else { self.ide_prompt.then_some(IDE_PROMPT) };
        let mut prompt = with_questions(lead);
        if self.workflow_file.as_deref().is_some_and(Path::is_file) {
            prompt = format!("{prompt}\n\n{WORKFLOW_PROMPT}");
        }
        args.extend(["--append-system-prompt".to_owned(), prompt]);
        args
    }

    /// `system/init` of a session that works through the IDE still lists a tool that changes
    /// files or runs processes: the session refuses to run, with why.
    fn check_init_tools(&self, init: &Value) -> Option<String> {
        if !self.workbench {
            return None;
        }
        // Without the list nothing shows which tools it has: fail closed.
        if !init.get("tools").is_some_and(Value::is_array) {
            return Some(format!(
                "Session not started: Claude Code did not say which tools it has, so this session, which works \
                 through the IDE's tools only, cannot check that its own shell and file edits are off. {REFUSED_NEXT}"
            ));
        }
        let offered = forbidden_tools(init);
        if !offered.is_empty() {
            return Some(format!(
                "Session not started: Claude Code still offers its own {} to a session that works through the \
                 IDE's tools only. {REFUSED_NEXT}",
                offered.join(", ")
            ));
        }
        // Without the IDE's server the session would have no way to edit or run anything.
        let status = builtin_server_status(init);
        (status.as_deref() != Some("connected")).then(|| {
            let status = status.map_or_else(|| "it is not listed".to_owned(), |s| format!("its status is `{s}`"));
            format!(
                "Session not started: the IDE's MCP server ({}) did not connect to Claude Code ({status}), and this \
                 session edits files and runs commands only through it. {REFUSED_NEXT}",
                crate::BUILTIN_SERVER
            )
        })
    }

    async fn apply(&self, proc: &Proc, option: &str, value: &str) -> Result<(), String> {
        let request = match option {
            settings::MODE => json!({ "subtype": "set_permission_mode", "mode": value }),
            settings::MODEL => json!({ "subtype": "set_model", "model": value }),
            settings::EFFORT => {
                let level = if value == "default" { Value::Null } else { json!(value) };
                json!({ "subtype": "apply_flag_settings", "settings": { "effortLevel": level } })
            }
            settings::ULTRACODE => json!({
                "subtype": "apply_flag_settings",
                "settings": { settings::ULTRACODE: value == "true" }
            }),
            _ => return Err(format!("no setting {option}")),
        };
        proc.control(request).await?;
        let mut st = self.st.lock();
        match option {
            settings::MODE => st.settings.mode = value.to_owned(),
            settings::MODEL => st.settings.set_model(value),
            settings::ULTRACODE => {
                if let Some(u) = st.settings.ultracode.as_mut() {
                    u.on = value == "true";
                }
            }
            _ => st.settings.effort = value.to_owned(),
        }
        Ok(())
    }

    async fn set(self: &Arc<Self>, option: &str, value: &str, unlisted_model: bool) -> Result<(), String> {
        let proc = self.ensure().await?;
        // Claude Code also runs models it doesn't list, and answers for itself when it can't.
        if !(unlisted_model && option == settings::MODEL) && !self.st.lock().settings.valid(option, value) {
            return Err(format!("{option} has no value {value}"));
        }
        self.apply(&proc, option, value).await?;
        let mut st = self.st.lock();
        st.chosen.retain(|(o, _)| o != option);
        st.chosen.push((option.to_owned(), value.to_owned()));
        Ok(())
    }

    fn announce_commands(self: &Arc<Self>) {
        let me = self.clone();
        // After the response that makes the session known.
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(20)).await;
            let commands = me.st.lock().settings.commands.clone();
            if let Some(shim) = me.shim() {
                shim.notify(vec![Update {
                    session: me.id.clone(),
                    update: json!({ "sessionUpdate": "available_commands_update", "availableCommands": commands }),
                }]);
            }
        });
    }

    /// Sends the history of a loaded session.
    fn replay(&self, chain: &[Value]) {
        let mut updates = Vec::new();
        {
            let mut st = self.st.lock();
            for e in chain {
                match e.get("type").and_then(Value::as_str) {
                    Some("user") if history::is_turn_start(e) || e.pointer("/message/content").is_some() => {
                        let is_prompt = history::is_turn_start(e);
                        let msg = json!({ "type": "user", "message": e.get("message"), "cwd": e.get("cwd"),
                            "parent_tool_use_id": Value::Null, "tool_use_result": e.get("toolUseResult") });
                        updates.extend(if is_prompt { st.tr.on_history_user(&msg) } else { st.tr.on_message(&msg) });
                    }
                    Some("assistant") => {
                        let msg = json!({ "type": "assistant", "message": e.get("message"), "cwd": e.get("cwd"),
                            "parent_tool_use_id": Value::Null });
                        updates.extend(st.tr.on_message(&msg));
                    }
                    Some("system") if e.get("subtype").and_then(Value::as_str) == Some("compact_boundary") => {
                        let n = |k: &str| e.pointer(&format!("/compactMetadata/{k}"));
                        let msg = json!({ "type": "system", "subtype": "compact_boundary", "uuid": e.get("uuid"),
                            "compact_metadata": { "pre_tokens": n("preTokens"), "post_tokens": n("postTokens"),
                                "duration_ms": n("durationMs") } });
                        updates.extend(st.tr.on_message(&msg));
                    }
                    _ => {}
                }
            }
            // Background subagents of the old process are gone.
            updates.extend(st.tr.stop_children());
            if let Some(title) = chain_title(self) {
                st.titled = true;
                updates.push(Update {
                    session: self.id.clone(),
                    update: json!({ "sessionUpdate": "session_info_update", "title": title }),
                });
            }
        }
        if let Some(shim) = self.shim() {
            shim.notify(updates);
        }
    }

    async fn prompt(self: &Arc<Self>, prompt: &Value) -> Result<TurnEnd, (i64, String, Option<Value>)> {
        if let Some(why) = self.st.lock().refused.clone() {
            return Ok(TurnEnd::Fail { message: why, data: None });
        }
        let proc = self.ensure().await.map_err(internal)?;
        let uuid = new_uuid(false);
        let message = user_message(prompt, &uuid, false);
        let rx = {
            let mut st = self.st.lock();
            if st.turn.is_some() {
                return Err(invalid("a turn is already running"));
            }
            // Stopped before it got here.
            if st.cancel_at.take().is_some_and(|t| t.elapsed() < EARLY_CANCEL) {
                return Ok(TurnEnd::Stop("cancelled"));
            }
            st.tr.new_turn();
            let (tx, rx) = oneshot::channel();
            st.turn = Some(Turn {
                uuids: vec![uuid],
                finished: Vec::new(),
                waiting: Vec::new(),
                done: Some(tx),
                cancelled: false,
                failure: None,
            });
            if !proc.send(&message) {
                st.turn = None;
                return Err(internal("Claude Code is not running"));
            }
            rx
        };
        Ok(rx.await.unwrap_or_else(|_| TurnEnd::Fail { message: "Claude Code exited.".into(), data: None }))
    }

    /// Sends `prompt` into the running turn: at Claude's next step, or `now`. Whether the
    /// client hears (by `id`) when the CLI takes or drops it.
    fn steer(&self, prompt: Value, id: Option<String>, now: bool) -> Result<bool, String> {
        let uuid = new_uuid(true);
        let mut message = user_message(&prompt, &uuid, true);
        message["priority"] = json!(if now { "now" } else { "next" });
        let mut st = self.st.lock();
        let st = &mut *st;
        let proc = st.proc.clone().ok_or("Claude Code is not running")?;
        let turn = st.turn.as_mut().filter(|t| !t.cancelled).ok_or("no turn is running")?;
        let id = id.filter(|_| st.tracks_steers);
        turn.uuids.push(uuid.clone());
        if !proc.send(&message) {
            return Err("Claude Code is not running".into());
        }
        let waits = id.is_some();
        turn.waiting.extend(id.map(|id| Waiting { uuid, id, now: false }));
        Ok(waits)
    }

    /// The process and the uuid to run steer `id` at once, when it still waits and the CLI
    /// was not asked yet.
    fn send_now(&self, id: &str) -> Result<Option<(Arc<Proc>, String)>, String> {
        let mut st = self.st.lock();
        if !st.sends_now {
            return Err("Claude Code can't take a waiting message at once".into());
        }
        let proc = st.proc.clone().ok_or("Claude Code is not running")?;
        let waiting = st.turn.as_mut().and_then(|t| t.waiting.iter_mut().find(|w| w.id == id && !w.now));
        Ok(waiting.map(|w| {
            w.now = true;
            (proc, w.uuid.clone())
        }))
    }

    fn cancel(&self) {
        let proc = {
            let mut st = self.st.lock();
            if let Some(turn) = st.turn.as_mut() {
                turn.cancelled = true;
            } else if !st.autonomous {
                st.cancel_at = Some(Instant::now());
                return;
            }
            st.proc.clone()
        };
        if let (Some(proc), Some(shim)) = (proc, self.shim()) {
            shim.rt.spawn(async move {
                if let Err(e) = proc.control(json!({ "subtype": "interrupt", "cancel_queued": true })).await {
                    tracing::debug!("interrupting claude: {e}");
                }
            });
        }
    }

    async fn stop_with_commands(&self) {
        // Take the process out of the session first so its exit isn't reported as a crash.
        let old = self.st.lock().proc.take();
        if let Some(proc) = old {
            if let Some(stop) = &proc.stop_with_commands {
                let (done, answer) = oneshot::channel();
                if stop.send(done).await.is_ok() {
                    let _ = answer.await;
                }
            }
            proc.kill.cancel();
            proc.end();
        }
    }

    async fn rollback(self: &Arc<Self>, turns: usize, params: &Value) -> Result<(), String> {
        let shim = self.shim().ok_or("closed")?;
        let _guard = self.starting.lock().await;
        let (start, pending) = {
            let st = self.st.lock();
            if st.turn.is_some() {
                return Err("stop the agent first".into());
            }
            (st.start.clone(), st.pending)
        };
        let base = if pending || !matches!(start, Start::New { .. }) {
            start.clone()
        } else {
            Start::Resume { id: self.id.clone(), at: None }
        };
        let chain = shim.base_chain(&self.cwd, &base)?;
        let refs: Vec<&Value> = chain.iter().collect();
        let cut = history::cut(&refs, turns)?;
        let next = match (&base, cut) {
            (Start::Fork { from, .. }, Some(at)) => {
                Start::Fork { from: from.clone(), id: self.id.clone(), at: Some(at) }
            }
            (Start::Fork { .. } | Start::New { .. }, None) => Start::New { id: self.id.clone() },
            (Start::Resume { .. }, Some(at)) => Start::Resume { id: self.id.clone(), at: Some(at) },
            (Start::Resume { .. }, None) => return Err("Claude Code can't drop every turn of a saved session".into()),
            (Start::New { .. }, Some(_)) => return Ok(()),
        };
        if turns == 0 && next == start {
            return Ok(());
        }
        self.stop_with_commands().await;
        shim.save_pending(&self.id, Some(&next));
        {
            let mut st = self.st.lock();
            st.pending = true;
            st.tr = Translator::new(&self.id, self.cwd.clone(), shim.subagents.load(Ordering::Acquire));
            st.tr.seed_subagents(params);
        }
        self.launch(next).await.map(|_| ())
    }

    /// The process ended. Unless it was stopped on purpose the client's connection goes
    /// too: its next turn starts over and loads the session.
    fn on_exit(&self, proc: &Arc<Proc>) {
        let current = self.st.lock().proc.as_ref().is_some_and(|p| Arc::ptr_eq(p, proc));
        if proc.kill.is_cancelled() || !current {
            return;
        }
        let updates = {
            let mut st = self.st.lock();
            let mut updates = st.tr.stop_children();
            updates.extend(st.tr.stop_compaction());
            updates
        };
        let Some(shim) = self.shim() else { return };
        shim.notify(updates);
        self.fail_turn(&exit_message(&proc.output.lock()));
        if !shim.closed.load(Ordering::Acquire)
            && let Some(client) = shim.client.get()
        {
            client.kill();
        }
    }

    fn on_cli(self: &Arc<Self>, proc: &Arc<Proc>, msg: Value) {
        let kind = msg.get("type").and_then(Value::as_str).unwrap_or_default();
        match kind {
            "control_response" => {
                let r = msg.get("response").cloned().unwrap_or_default();
                let id = r.get("request_id").and_then(Value::as_str).unwrap_or_default();
                if let Some(tx) = proc.pending.lock().remove(id) {
                    let _ = tx.send(match r.get("subtype").and_then(Value::as_str) {
                        Some("success") => Ok(r.get("response").cloned().unwrap_or(Value::Null)),
                        _ => Err(r.get("error").and_then(Value::as_str).unwrap_or("failed").to_owned()),
                    });
                }
                return;
            }
            "control_request" => {
                let me = self.clone();
                let proc = proc.clone();
                tokio::spawn(async move { me.on_cli_request(&proc, msg).await });
                return;
            }
            "control_cancel_request" => {
                if let Some(t) =
                    msg.get("request_id").and_then(Value::as_str).and_then(|id| proc.asks.lock().remove(id))
                {
                    t.cancel();
                }
                return;
            }
            _ => {}
        }
        let mut updates = Vec::new();
        let mut steers = Vec::new();
        let mut finished = None;
        let mut read_title = false;
        let mut refresh_usage = false;
        let mut refused = None;
        {
            let mut st = self.st.lock();
            let st = &mut *st;
            if st.turn.is_none()
                && let Some(running) = autonomous_state(&msg)
                && running != st.autonomous
            {
                st.autonomous = running;
                let state = if running { "running" } else { "idle" };
                updates.push(Update {
                    session: self.id.clone(),
                    update: json!({ "sessionUpdate": SESSION_STATE_UPDATE, "state": state }),
                });
            }
            match kind {
                "system" => match msg.get("subtype").and_then(Value::as_str) {
                    Some("compact_boundary") => {
                        refresh_usage = msg.pointer("/compact_metadata/post_tokens").is_none_or(Value::is_null);
                        updates.extend(st.tr.on_message(&msg));
                    }
                    Some("init") => {
                        st.terminal_only = strings(msg.get("terminal_slash_commands"));
                        if let Some(why) = self.check_init_tools(&msg) {
                            tracing::warn!("claude session {}: {why}", self.id);
                            st.refused = Some(why.clone());
                            refused = Some(why);
                        }
                        let capabilities = strings(msg.get("capabilities"));
                        st.tracks_steers = capabilities.iter().any(|c| c == "msg_lifecycle_v1");
                        st.sends_now = capabilities.iter().any(|c| c == "interrupt_send_now_v1");
                    }
                    Some("status") => {
                        let cancelled = st.turn.as_ref().is_some_and(|t| t.cancelled);
                        updates.extend(st.tr.on_compact_status(&msg, cancelled));
                        if let Some(mode) = msg.get("permissionMode").and_then(Value::as_str)
                            && mode != st.settings.mode
                        {
                            st.settings.mode = mode.to_owned();
                            updates.push(Update {
                                session: self.id.clone(),
                                update: json!({ "sessionUpdate": "current_mode_update", "currentModeId": mode }),
                            });
                            updates.push(Update {
                                session: self.id.clone(),
                                update: json!({ "sessionUpdate": "config_option_update", "configOptions": st.settings.options() }),
                            });
                        }
                    }
                    Some("commands_changed") => {
                        st.settings.commands = settings::commands(msg.get("commands"), &st.terminal_only);
                        updates.push(Update {
                            session: self.id.clone(),
                            update: json!({ "sessionUpdate": "available_commands_update", "availableCommands": st.settings.commands }),
                        });
                    }
                    Some("session_state_changed") => {
                        let state = msg.get("state").and_then(Value::as_str);
                        if state == Some("idle") && st.turn.as_ref().is_some_and(|t| t.cancelled) {
                            // A stopped turn whose result never came (stopped before it started).
                            finished = st.turn.take().map(|t| (t, TurnEnd::Stop("cancelled")));
                        }
                    }
                    _ => updates.extend(st.tr.on_message(&msg)),
                },
                "rate_limit_event" => {
                    let info = msg.get("rate_limit_info").cloned().unwrap_or_default();
                    if info.get("status").and_then(Value::as_str) == Some("rejected") {
                        st.limit_resets_ms = info.get("resetsAt").and_then(Value::as_f64).map(|s| s * 1000.0);
                    }
                    if let Some(mut report) = st.tr.on_rate_limit(&info) {
                        report.update["plan"] = json!(st.subscription);
                        updates.push(report);
                    }
                }
                // Generated after the turn; it is about the conversation as it was then.
                "prompt_suggestion" => {
                    if st.turn.is_none()
                        && let Some(text) = msg.get("suggestion").and_then(Value::as_str)
                    {
                        updates.push(Update {
                            session: self.id.clone(),
                            update: json!({ "sessionUpdate": "prompt_suggestions_update",
                                "suggestions": [{ "prompt": [{ "type": "text", "text": text }] }] }),
                        });
                    }
                }
                "command_lifecycle" => {
                    let uuid = msg.get("command_uuid").and_then(Value::as_str);
                    let state = msg.get("state").and_then(Value::as_str);
                    let taken = match state {
                        Some("started" | "completed") => Some(true),
                        Some("cancelled") => Some(false),
                        _ => None,
                    };
                    let done = matches!(state, Some("completed" | "cancelled"));
                    if let (Some(uuid), Some(turn)) = (uuid, st.turn.as_mut()) {
                        if let Some(taken) = taken
                            && let Some(i) = turn.waiting.iter().position(|w| w.uuid == uuid)
                        {
                            steers.push((taken, turn.waiting.remove(i).id));
                        }
                        if done && turn.uuids.iter().any(|u| u == uuid) {
                            turn.finished.push(uuid.to_owned());
                        }
                    }
                    if done && uuid.is_some_and(|uuid| st.turn.as_ref().is_some_and(|t| t.over_after(uuid))) {
                        let stop = if state == Some("cancelled") || st.turn.as_ref().is_some_and(|t| t.cancelled) {
                            "cancelled"
                        } else {
                            "end_turn"
                        };
                        finished = st.turn.take().map(|mut t| {
                            // Claude Code reports a turn that failed as cancelled here.
                            let failure = t.failure.take().filter(|_| !t.cancelled);
                            (t, failure.unwrap_or(TurnEnd::Stop(stop)))
                        });
                    }
                }
                "assistant" if msg.get("parent_tool_use_id").is_none_or(Value::is_null) => {
                    match failure_of(&msg, st.limit_resets_ms) {
                        Some(f) if st.turn.is_some() => {
                            if let Some(t) = st.turn.as_mut() {
                                t.failure = Some(f);
                            }
                        }
                        _ => updates.extend(st.tr.on_message(&msg)),
                    }
                }
                "result" => {
                    // Before the end of a turn of Claude's own, after which a queued prompt may
                    // start: its tokens aren't that prompt's.
                    updates.splice(0..0, st.tr.on_result(&msg));
                    if st.pending {
                        // The CLI wrote the session: it resumes as it is from now on.
                        st.pending = false;
                        st.start = Start::Resume { id: self.id.clone(), at: None };
                        if let Some(shim) = self.shim() {
                            shim.save_pending(&self.id, None);
                        }
                    } else if matches!(st.start, Start::New { .. }) {
                        st.start = Start::Resume { id: self.id.clone(), at: None };
                    }
                    read_title = !st.titled && !st.titling;
                    st.titling |= read_title;
                    if let Some(turn) = st.turn.as_ref()
                        && belongs(turn, &msg)
                    {
                        let turn = st.turn.take().unwrap_or_else(|| unreachable!());
                        let end = turn_end(&turn, &msg, st.limit_resets_ms);
                        finished = Some((turn, end));
                    }
                }
                _ => updates.extend(st.tr.on_message(&msg)),
            }
        }
        // Steers the CLI still holds when the turn ends must not run on their own later.
        let left = finished.as_mut().map(|(turn, _): &mut (Turn, TurnEnd)| std::mem::take(&mut turn.waiting));
        for Waiting { uuid, id, .. } in left.into_iter().flatten() {
            let proc = proc.clone();
            tokio::spawn(async move {
                if let Err(e) = proc.control(json!({ "subtype": "cancel_async_message", "message_uuid": uuid })).await {
                    tracing::debug!("cancelling a steer claude did not take: {e}");
                }
            });
            steers.push((false, id));
        }
        if let Some(shim) = self.shim() {
            shim.notify(updates);
            for (taken, id) in steers {
                shim.notify_steer(&self.id, taken, &id);
            }
        }
        if let Some(why) = refused {
            self.refuse(proc, &why);
            return;
        }
        if let Some((mut turn, end)) = finished
            && let Some(done) = turn.done.take()
        {
            let _ = done.send(end);
        }
        if read_title {
            self.read_title();
        }
        if refresh_usage {
            self.refresh_usage();
        }
    }

    /// Sends what the context holds after a compaction that didn't report it, as Claude Code
    /// counts it (`get_context_usage`); until then the meter would show the count from before.
    fn refresh_usage(self: &Arc<Self>) {
        let me = self.clone();
        tokio::spawn(async move {
            let Some(proc) = me.st.lock().proc.clone() else { return };
            let usage = match proc.control(json!({ "subtype": "get_context_usage" })).await {
                Ok(usage) => usage,
                Err(e) => {
                    tracing::debug!("reading claude context usage after compaction: {e}");
                    return;
                }
            };
            let n = |k: &str| usage.get(k).and_then(Value::as_u64);
            let (Some(used), Some(size)) = (n("totalTokens"), n("maxTokens").filter(|m| *m > 0)) else { return };
            let updates = {
                let mut st = me.st.lock();
                let usage = st.tr.on_context_usage(used, size);
                std::iter::once(usage).chain(st.tr.on_compacted_usage(used)).collect()
            };
            if let Some(shim) = me.shim() {
                shim.notify(updates);
            }
        });
    }

    /// Sends the session's title once it has one: the one in its transcript, or else one
    /// Claude Code is asked for, as it titles no session run the way the Agent SDK runs it.
    /// Without a title the next turn tries again.
    fn read_title(self: &Arc<Self>) {
        let me = self.clone();
        tokio::spawn(async move {
            let reader = me.clone();
            let entries = tokio::task::spawn_blocking(move || transcript_entries(&reader)).await.ok().flatten();
            let mut title = entries.as_deref().and_then(history::title);
            if title.is_none()
                && let Some(source) = entries.as_deref().and_then(history::title_source)
            {
                title = me.generate_title(source).await;
            }
            {
                let mut st = me.st.lock();
                st.titling = false;
                if title.is_none() {
                    return;
                }
                st.titled = true;
            }
            if let (Some(title), Some(shim)) = (title, me.shim()) {
                shim.notify(vec![Update {
                    session: me.id.clone(),
                    update: json!({ "sessionUpdate": "session_info_update", "title": title }),
                }]);
            }
        });
    }

    /// A title Claude Code generates from `source`, also written to the transcript.
    async fn generate_title(&self, source: String) -> Option<String> {
        let proc = self.st.lock().proc.clone()?;
        let request = json!({ "subtype": "generate_session_title", "description": source, "persist": true });
        match proc.control(request).await {
            Ok(r) => r.get("title").and_then(Value::as_str).map(str::trim).filter(|t| !t.is_empty()).map(str::to_owned),
            Err(e) => {
                tracing::debug!("generating a claude session title: {e}");
                None
            }
        }
    }

    async fn on_cli_request(self: &Arc<Self>, proc: &Arc<Proc>, msg: Value) {
        let id = msg.get("request_id").and_then(Value::as_str).unwrap_or_default().to_owned();
        let request = msg.get("request").cloned().unwrap_or_default();
        let result = match request.get("subtype").and_then(Value::as_str) {
            Some("can_use_tool") => Ok(self.can_use_tool(proc, &id, &request).await),
            Some(other) => Err(format!("unsupported request {other}")),
            None => Err("no subtype".to_owned()),
        };
        let response = match result {
            Ok(r) => json!({ "subtype": "success", "request_id": id, "response": r }),
            Err(e) => json!({ "subtype": "error", "request_id": id, "error": e }),
        };
        proc.send(&json!({ "type": "control_response", "response": response }));
    }

    /// Asks the client whether a tool may run; answers as a `PermissionResult`.
    async fn can_use_tool(self: &Arc<Self>, proc: &Arc<Proc>, request_id: &str, req: &Value) -> Value {
        let name = req.get("tool_name").and_then(Value::as_str).unwrap_or_default().to_owned();
        let input = req.get("input").cloned().unwrap_or_else(|| json!({}));
        let tool_use = req.get("tool_use_id").and_then(Value::as_str).unwrap_or_default().to_owned();
        let deny = |message: &str| json!({ "behavior": "deny", "message": message, "toolUseID": tool_use });
        // The IDE's edit tools stand in for Claude Code's own Edit and Write: the session's mode
        // treats them the same way, unless a hook or an `ask` rule wants the call confirmed.
        // A hook or ask rule that wants the call confirmed is asked, the IDE's own tools included.
        if self.workbench && explicit_ask(req).is_none() {
            let mode = self.st.lock().settings.mode.clone();
            match edit_mode_answer(&name, &mode).or_else(|| browser_mode_answer(&name, &mode)) {
                Some(EditModeAnswer::Allow) => {
                    return json!({ "behavior": "allow", "updatedInput": input, "toolUseID": tool_use });
                }
                Some(EditModeAnswer::Deny(message)) => return deny(message),
                None => {}
            }
        }
        let Some(shim) = self.shim() else { return deny("The session closed.") };
        let Some(client) = shim.client.get().cloned() else { return deny("The session closed.") };
        let (session, mut updates) = {
            let mut st = self.st.lock();
            let session = st.tr.session_of_agent(req.get("agent_id").and_then(Value::as_str));
            let mut updates = st.tr.ensure_call(&tool_use, &name, &input, &session);
            updates.extend(st.tr.child_state(&session, true));
            (session, updates)
        };
        let mut call = self.st.lock().tr.tool_call_in(&session, &tool_use, &name, &input);
        if self.member {
            // The factory judges a call by its tool.
            call["_meta"]["claudeCode"]["toolName"] = json!(name);
        }
        shim.notify(std::mem::take(&mut updates));
        let token = CancellationToken::new();
        proc.asks.lock().insert(request_id.to_owned(), token.clone());
        let explicit = explicit_ask(req);
        let ask = |call: Value, options: Value| {
            let mut params = json!({ "sessionId": session, "toolCall": call, "options": options });
            if let Some(explicit) = &explicit {
                params["_meta"] = json!({ security::EXPLICIT_ASK: explicit });
            }
            let client = client.clone();
            let token = token.clone();
            async move {
                let r: Result<Value, RpcError> =
                    client.request("session/request_permission", params, Some(token)).await;
                r.ok()
                    .filter(|v| v.pointer("/outcome/outcome").and_then(Value::as_str) == Some("selected"))
                    .and_then(|v| v.pointer("/outcome/optionId").and_then(Value::as_str).map(str::to_owned))
            }
        };
        let answer = if name == "AskUserQuestion" {
            ask_questions(&input, &call, ask).await.map_or_else(
                || deny("The user didn't answer."),
                |answers| {
                    let mut updated = input.clone();
                    updated["answers"] = answers;
                    json!({ "behavior": "allow", "updatedInput": updated, "toolUseID": tool_use })
                },
            )
        } else {
            let updates = session_updates(&name, req.get("permission_suggestions"));
            let options = permission_options(&name, explicit.is_some(), updates.as_deref());
            let chosen = ask(call, options).await;
            permission_result(&input, &tool_use, updates, chosen.as_deref())
        };
        proc.asks.lock().remove(request_id);
        let back = self.st.lock().tr.child_state(&session, false);
        shim.notify(back.into_iter().collect());
        answer
    }
}

#[derive(Debug, PartialEq, Eq)]
enum EditModeAnswer {
    Allow,
    Deny(&'static str),
}

/// How permission mode `mode` answers a call of IDE tool `name` that edits files, as it would
/// Claude Code's own edits: Accept Edits allows it, Plan mode refuses it; `None` asks the user.
fn edit_mode_answer(name: &str, mode: &str) -> Option<EditModeAnswer> {
    use ide_mcp::descriptors::ToolKind;
    let tool = tools::ide_tool(name)?;
    if !matches!(tool.kind, ToolKind::Edit | ToolKind::Delete | ToolKind::Move) {
        return None;
    }
    match mode {
        "acceptEdits" => Some(EditModeAnswer::Allow),
        "plan" => Some(EditModeAnswer::Deny(
            "Plan mode: present the plan with ExitPlanMode and wait for the user before editing files.",
        )),
        _ => None,
    }
}

/// The built-in browser's tools in a session that works through the IDE: the browser asks the
/// user itself before Claude opens a site outside the project and refuses password fields, so
/// its calls don't ask again. Plan mode only reads pages.
fn browser_mode_answer(name: &str, mode: &str) -> Option<EditModeAnswer> {
    let tool = tools::ide_tool(name)?;
    // The API testing tools: the IDE asks before a request leaves this machine.
    let testing = ["list_endpoints", "get_request_details", "send_request", "run_flow", "plan_flows", "propose_flow"];
    if testing.contains(&tool.name) {
        return Some(
            if mode == "plan" && !matches!(tool.name, "list_endpoints" | "get_request_details" | "plan_flows") {
                EditModeAnswer::Deny("Plan mode: read the endpoints only. Present the plan before sending requests.")
            } else {
                EditModeAnswer::Allow
            },
        );
    }
    // The running game: Claude may look and steer. What runs code asks: `game_run` and `game_test`
    // execute the project's, `game_eval` and `game_call` whatever they are given, `game_export` writes a build.
    let looks =
        ["game_screenshot", "game_output", "game_tree", "game_node", "game_physics", "game_performance", "game_wait"];
    let steers =
        ["game_press", "game_stop", "game_set", "game_signals", "game_input", "game_time", "game_scene", "game_record"];
    if looks.contains(&tool.name) {
        return Some(EditModeAnswer::Allow);
    }
    if steers.contains(&tool.name) {
        return Some(if mode == "plan" {
            EditModeAnswer::Deny("Plan mode: only look at the game. Present the plan before steering or stopping it.")
        } else {
            EditModeAnswer::Allow
        });
    }
    if tool.surface != ide_mcp::descriptors::Surface::Browser {
        return None;
    }
    if mode == "plan" && matches!(tool.name, "browser_click" | "browser_type" | "browser_tab_request") {
        return Some(EditModeAnswer::Deny(
            "Plan mode: read pages only. Present the plan with ExitPlanMode before clicking or typing in the browser.",
        ));
    }
    Some(EditModeAnswer::Allow)
}

/// Set when a hook or an `ask` rule of the user's Claude Code settings wants this call
/// confirmed, which holds in every permission mode; with the reason the hook gives.
fn explicit_ask(req: &Value) -> Option<Value> {
    let kind = req.get("decision_reason_type").and_then(Value::as_str)?;
    matches!(kind, "hook" | "rule").then(|| json!({ "reason": req.get("decision_reason") }))
}

/// What "Allow for this session" changes: what Claude Code suggests remembering, for this session
/// only. It suggests nothing for a command it cannot check, and a rule for all of Bash would allow
/// far more than the request shows, so only a tool of an MCP server is then allowed as a whole.
fn session_updates(name: &str, suggestions: Option<&Value>) -> Option<Vec<Value>> {
    let mut updates = suggestions.and_then(Value::as_array).cloned().unwrap_or_default();
    if updates.is_empty() && name.starts_with("mcp__") {
        updates.push(json!({ "type": "addRules", "rules": [{ "toolName": name }], "behavior": "allow" }));
    }
    for update in &mut updates {
        update["destination"] = json!("session");
    }
    (!updates.is_empty()).then_some(updates)
}

/// What `updates` allow, as the option's tooltip names it.
fn describe_updates(updates: &[Value]) -> String {
    const MAX_CHARS: usize = 300;
    let text = |v: &Value| v.as_str().unwrap_or_default().to_owned();
    let mut parts = Vec::new();
    for update in updates {
        match update["type"].as_str().unwrap_or_default() {
            "addRules" | "replaceRules" => {
                for rule in update["rules"].as_array().into_iter().flatten() {
                    let tool = text(&rule["toolName"]);
                    parts.push(match rule["ruleContent"].as_str() {
                        Some(content) => format!("{tool}({content})"),
                        None => tool,
                    });
                }
            }
            "addDirectories" => {
                parts.extend(
                    update["directories"].as_array().into_iter().flatten().map(|d| format!("access to {}", text(d))),
                );
            }
            "setMode" => parts.push(format!("{} mode", text(&update["mode"]))),
            other => parts.push(other.to_owned()),
        }
    }
    let all = parts.join(", ");
    match all.char_indices().nth(MAX_CHARS) {
        Some((end, _)) => format!("{}…", &all[..end]),
        None => all,
    }
}

/// The options of a permission request for tool `name`, `updates` being its [`session_updates`].
/// An `explicit` ask comes again for every call, whatever the session allows.
fn permission_options(name: &str, explicit: bool, updates: Option<&[Value]>) -> Value {
    if name == "ExitPlanMode" {
        return json!([
            { "optionId": "plan-accept-edits", "name": "Yes, and accept edits", "kind": "allow_always" },
            { "optionId": "plan-default", "name": "Yes, and ask before edits", "kind": "allow_once" },
            { "optionId": "reject", "name": "No, keep planning", "kind": "reject_once" },
        ]);
    }
    let mut options = vec![json!({ "optionId": "allow", "name": "Allow", "kind": "allow_once" })];
    if let Some(updates) = updates.filter(|_| !explicit) {
        let name = format!("Allow for this session: {}", describe_updates(updates));
        options.push(json!({ "optionId": "allow-always", "name": name, "kind": "allow_always" }));
    }
    options.push(json!({ "optionId": "reject", "name": "Reject", "kind": "reject_once" }));
    Value::Array(options)
}

/// The CLI's `PermissionResult` for the option the user chose (`None`: cancelled).
fn permission_result(input: &Value, tool_use: &str, updates: Option<Vec<Value>>, chosen: Option<&str>) -> Value {
    let allow = |updates: Option<Value>| {
        let mut r = json!({ "behavior": "allow", "updatedInput": input, "toolUseID": tool_use });
        if let Some(u) = updates {
            r["updatedPermissions"] = u;
        }
        r
    };
    let set_mode = |mode: &str| json!([{ "type": "setMode", "mode": mode, "destination": "session" }]);
    match chosen {
        Some("allow") => allow(None),
        Some("allow-always") => allow(updates.map(Value::Array)),
        Some("plan-accept-edits") => allow(Some(set_mode("acceptEdits"))),
        Some("plan-default") => allow(Some(set_mode("default"))),
        Some(_) => json!({ "behavior": "deny", "message": "The user declined this.", "toolUseID": tool_use }),
        None => json!({ "behavior": "deny", "message": "The user cancelled this request.", "toolUseID": tool_use }),
    }
}

/// `AskUserQuestion`: one permission request carrying all its questions, answered with a
/// JSON object of question to the chosen labels and typed text; `None` when skipped.
async fn ask_questions<F, Fut>(input: &Value, call: &Value, ask: F) -> Option<Value>
where
    F: Fn(Value, Value) -> Fut,
    Fut: std::future::Future<Output = Option<String>>,
{
    let questions = input.get("questions")?;
    let mut call = call.clone();
    call["title"] = questions.pointer("/0/question").cloned().unwrap_or_else(|| json!("Claude has a question"));
    call["_meta"] = json!({ "questions": questions });
    let options = json!([{ "optionId": "reject", "name": "Skip", "kind": "reject_once" }]);
    let chosen = ask(call, options).await?;
    let chosen: serde_json::Map<String, Value> = serde_json::from_str(&chosen).ok()?;
    let answers = questions
        .as_array()?
        .iter()
        .filter_map(|entry| {
            let question = entry.get("question")?.as_str()?;
            let items: Vec<&str> = chosen.get(question)?.as_array()?.iter().filter_map(Value::as_str).collect();
            let multi = entry.get("multiSelect").and_then(Value::as_bool) == Some(true);
            let answer = if multi { join_answers(&items) } else { items.first()?.to_string() };
            Some((question.to_owned(), json!(answer)))
        })
        .collect();
    Some(Value::Object(answers))
}

/// A multi-select answer as Claude Code's own question UI writes it: comma-joined, with an
/// item that holds the separator or a quote JSON-quoted so it reads back as one item.
fn join_answers(items: &[&str]) -> String {
    items
        .iter()
        .map(
            |item| if item.contains(", ") || item.contains('"') { json!(item).to_string() } else { (*item).to_owned() },
        )
        .collect::<Vec<_>>()
        .join(", ")
}

/// Some CLI versions omit `session_state_changed`. A background notification alone
/// needn't wake Claude, but a new model request does. Its result also ends a stopped turn.
fn autonomous_state(msg: &Value) -> Option<bool> {
    if msg.get("parent_tool_use_id").is_some_and(|id| !id.is_null()) {
        return None;
    }
    match (msg["type"].as_str()?, msg["subtype"].as_str()) {
        ("system", Some("session_state_changed")) => match msg["state"].as_str()? {
            "running" => Some(true),
            "idle" => Some(false),
            _ => None,
        },
        ("system", Some("status")) if msg["status"] == "requesting" => Some(true),
        ("result", _) if msg["origin"]["kind"] != "human" => Some(false),
        _ => None,
    }
}

/// Whether `result` ends `turn`: it answers a message after which the turn is over, or
/// (stopped) any of its messages, or names none (the CLI's own error before the turn began).
fn belongs(turn: &Turn, result: &Value) -> bool {
    // Prompts are sent with the origin `human`, and their results echo it.
    if result.get("origin").is_some_and(|o| !o.is_null() && o.get("kind").and_then(Value::as_str) != Some("human")) {
        return false;
    }
    let mut uuids = strings(result.get("user_message_uuids"));
    uuids.extend(result.get("user_message_uuid").and_then(Value::as_str).map(str::to_owned));
    if uuids.is_empty() {
        return true;
    }
    uuids.iter().any(|u| turn.over_after(u)) || turn.cancelled && uuids.iter().any(|u| turn.uuids.contains(u))
}

/// How `result` ends `turn`.
fn turn_end(turn: &Turn, result: &Value, limit_resets_ms: Option<f64>) -> TurnEnd {
    let s = |k: &str| result.get(k).and_then(Value::as_str);
    let aborted = s("terminal_reason").is_some_and(|r| r.starts_with("aborted"));
    if turn.cancelled || aborted {
        return TurnEnd::Stop("cancelled");
    }
    if let Some(f) = &turn.failure {
        return f.clone();
    }
    let status = result.get("api_error_status").and_then(Value::as_i64);
    let text = s("result").unwrap_or_default().trim().to_owned();
    if status == Some(429) || USAGE_LIMIT_PREFIXES.iter().any(|p| text.starts_with(p)) {
        return usage_limit(if text.is_empty() { "You've hit your usage limit." } else { &text }, limit_resets_ms);
    }
    if matches!(status, Some(401 | 403)) {
        return TurnEnd::Fail { message: format!("Claude Code authentication failed: {text}"), data: None };
    }
    let failed =
        result.get("is_error").and_then(Value::as_bool) == Some(true) || s("subtype").is_some_and(|t| t != "success");
    if failed {
        let errors: Vec<String> =
            strings(result.get("errors")).into_iter().filter(|e| !e.starts_with("[ede_diagnostic]")).collect();
        let message = if !text.is_empty() {
            text
        } else if !errors.is_empty() {
            errors.join("\n")
        } else {
            format!("Claude Code failed ({}).", s("subtype").unwrap_or("error"))
        };
        return TurnEnd::Fail { message, data: None };
    }
    TurnEnd::Stop(match s("stop_reason") {
        Some("max_tokens") => "max_tokens",
        Some("refusal") => "refusal",
        _ => "end_turn",
    })
}

/// A main-conversation assistant message that reports a failure instead of answering.
fn failure_of(msg: &Value, limit_resets_ms: Option<f64>) -> Option<TurnEnd> {
    let message = msg.get("message")?;
    let text: String = message
        .get("content")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|b| b.get("text").and_then(Value::as_str))
        .collect::<Vec<_>>()
        .join("\n");
    let synthetic = message.get("model").and_then(Value::as_str) == Some("<synthetic>");
    let error = msg.get("error").and_then(Value::as_str);
    if error == Some("rate_limit") || synthetic && USAGE_LIMIT_PREFIXES.iter().any(|p| text.starts_with(p)) {
        let resets = msg
            .pointer("/api_error_params/rate_limit_info/resetsAt")
            .and_then(Value::as_f64)
            .map(|s| s * 1000.0)
            .or(limit_resets_ms);
        return Some(usage_limit(if text.is_empty() { "You've hit your usage limit." } else { &text }, resets));
    }
    if matches!(error, Some("authentication_failed" | "oauth_org_not_allowed"))
        || synthetic && text.contains("Please run /login")
    {
        return Some(TurnEnd::Fail { message: format!("Claude Code authentication failed: {text}"), data: None });
    }
    if let Some(e) = error.filter(|_| synthetic) {
        return Some(TurnEnd::Fail {
            message: if text.is_empty() { format!("Claude Code failed: {e}") } else { text },
            data: None,
        });
    }
    None
}

fn usage_limit(text: &str, resets_ms: Option<f64>) -> TurnEnd {
    TurnEnd::Fail {
        message: text.to_owned(),
        data: Some(json!({ "openidea": { "usageLimit": { "resetsAtMs": resets_ms } } })),
    }
}

/// The CLI's user message for ACP content blocks, as the Agent SDK sends a prompt.
fn user_message(prompt: &Value, uuid: &str, steer: bool) -> Value {
    let mut content = Vec::new();
    let mut context = Vec::new();
    for block in prompt.as_array().into_iter().flatten() {
        let s = |k: &str| block.get(k).and_then(Value::as_str).unwrap_or_default();
        match s("type") {
            "text" => content.push(json!({ "type": "text", "text": s("text") })),
            "resource_link" => content.push(json!({ "type": "text", "text": link(s("uri")) })),
            "resource" => {
                let r = block.get("resource").cloned().unwrap_or_default();
                let uri = r.get("uri").and_then(Value::as_str).unwrap_or_default();
                if let Some(blob) = r.get("blob").and_then(Value::as_str).filter(|b| !b.is_empty())
                    && r.get("mimeType").and_then(Value::as_str) == Some("application/pdf")
                {
                    let mut doc = json!({
                        "type": "document",
                        "source": { "type": "base64", "media_type": "application/pdf", "data": blob },
                    });
                    let decoded = crate::images::uri_path(uri);
                    if let Some(title) =
                        Path::new(&decoded).file_name().and_then(|n| n.to_str()).filter(|t| !t.is_empty())
                    {
                        doc["title"] = json!(title);
                    }
                    content.push(doc);
                } else if let Some(text) = r.get("text").and_then(Value::as_str) {
                    content.push(json!({ "type": "text", "text": link(uri) }));
                    context.push(
                        json!({ "type": "text", "text": format!("\n<context ref=\"{uri}\">\n{text}\n</context>") }),
                    );
                } else if !uri.is_empty() {
                    content.push(json!({ "type": "text", "text": link(uri) }));
                }
            }
            "image" if !s("data").is_empty() => content.push(json!({
                "type": "image", "source": { "type": "base64", "data": s("data"), "media_type": s("mimeType") },
            })),
            "image" if s("uri").starts_with("http") => {
                content.push(json!({ "type": "image", "source": { "type": "url", "url": s("uri") } }))
            }
            _ => {}
        }
    }
    content.extend(context);
    let _ = steer;
    json!({
        "type": "user",
        "uuid": uuid,
        "session_id": "",
        "parent_tool_use_id": Value::Null,
        "origin": { "kind": "human" },
        "message": { "role": "user", "content": content },
    })
}

/// A file reference as Claude Code's `@` mention.
fn link(uri: &str) -> String {
    match uri.strip_prefix("file://") {
        Some(path) => format!("[@{}]({uri})", path.rsplit('/').next().unwrap_or(path)),
        None => uri.to_owned(),
    }
}

/// A fresh message or session uuid; steers end with [`history::STEER_MARK`], others never.
fn new_uuid(steer: bool) -> String {
    loop {
        let mut id = uuid::Uuid::new_v4().to_string();
        if steer {
            id.replace_range(id.len() - history::STEER_MARK.len().., history::STEER_MARK);
            return id;
        }
        if !id.ends_with(history::STEER_MARK) {
            return id;
        }
    }
}

fn strings(v: Option<&Value>) -> Vec<String> {
    v.and_then(Value::as_array).into_iter().flatten().filter_map(|s| s.as_str().map(str::to_owned)).collect()
}

/// The title in a session's transcript (or that of the session it continues).
fn chain_title(session: &Session) -> Option<String> {
    history::title(&transcript_entries(session)?)
}

fn transcript_entries(session: &Session) -> Option<Vec<Value>> {
    let shim = session.shim()?;
    let path = shim.transcript(&session.cwd, &session.id).filter(|p| p.exists())?;
    history::read(&path).ok()
}

fn start_json(start: &Start) -> Value {
    match start {
        Start::New { id } => json!({ "new": id }),
        Start::Resume { id, at } => json!({ "resume": id, "at": at }),
        Start::Fork { from, id, at } => json!({ "fork": from, "id": id, "at": at }),
    }
}

fn start_from_json(v: &Value) -> Option<Start> {
    let s = |k: &str| v.get(k).and_then(Value::as_str).map(str::to_owned);
    if let Some(id) = s("new") {
        return Some(Start::New { id });
    }
    if let Some(id) = s("resume") {
        return Some(Start::Resume { id, at: s("at") });
    }
    Some(Start::Fork { from: s("fork")?, id: s("id")?, at: s("at") })
}

/// Writes `json` to a new file only this user can read (removed when the path is dropped).
fn write_mcp_config(json: &str) -> std::io::Result<tempfile::TempPath> {
    let mut file = tempfile::Builder::new().prefix(crate::factory::MCP_CONFIG_PREFIX).suffix(".json").tempfile()?;
    std::io::Write::write_all(&mut file, json.as_bytes())?;
    Ok(file.into_temp_path())
}

/// What of the person's own settings a session needs to reach its provider, for one that leaves the
/// rest out: the commands that sign in join `settings`, and the environment is given to the process.
fn with_sign_in(settings: Option<String>, own: &str) -> (Option<String>, Vec<(String, String)>) {
    const SIGN_IN: [&str; 7] = [
        "apiKeyHelper",
        "awsAuthRefresh",
        "awsCredentialExport",
        "gcpAuthRefresh",
        "otelHeadersHelper",
        "forceLoginMethod",
        "forceLoginOrgUUID",
    ];
    let Ok(own) = serde_json::from_str::<Value>(own) else { return (settings, Vec::new()) };
    let mut root = settings
        .as_deref()
        .and_then(|raw| serde_json::from_str::<serde_json::Map<String, Value>>(raw).ok())
        .unwrap_or_default();
    for key in SIGN_IN {
        if let Some(value) = own.get(key) {
            root.insert(key.into(), value.clone());
        }
    }
    let env = own.get("env").and_then(Value::as_object).into_iter().flatten();
    let env = env.filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_owned()))).collect();
    ((!root.is_empty()).then(|| Value::Object(root).to_string()), env)
}

/// `settings` with the hook that asks a factory before each tool call of its member. Hooks a
/// project turned off stay on here: without the gate the member would work without limits.
fn with_factory_gate(settings: Option<String>, exe: &str) -> String {
    let mut root =
        settings.and_then(|raw| serde_json::from_str::<serde_json::Map<String, Value>>(&raw).ok()).unwrap_or_default();
    root.insert("disableAllHooks".into(), json!(false));
    let hooks = root.entry("hooks").or_insert_with(|| json!({}));
    if !hooks.is_object() {
        *hooks = json!({});
    }
    let entry = ide_mcp::agent_hook::factory_settings_entry(exe);
    match hooks.get_mut("PreToolUse").and_then(Value::as_array_mut) {
        Some(pre) => pre.push(entry),
        None => hooks["PreToolUse"] = json!([entry]),
    }
    Value::Object(root).to_string()
}

/// The servers switched off for the session (`_meta.openidea.mcpServersOff`) as Claude Code
/// permission rules that deny all of a server's tools (`mcp__<server>`), so a server of
/// Claude Code's own configuration stays off too.
/// Combines `skillOverrides` from `_meta.openidea.skills.claudeSettings` with
/// `autoMemoryEnabled` from `_meta.openidea.memory` into one `--settings` JSON.
fn build_cli_settings(
    skills: Option<&Value>,
    memory: Option<&Value>,
    workbench: bool,
    hook: Option<&str>,
) -> Option<String> {
    let mut root = skills
        .and_then(|s| s.get("claudeSettings"))
        .and_then(Value::as_str)
        .and_then(|raw| serde_json::from_str::<serde_json::Map<String, Value>>(raw).ok())
        .unwrap_or_default();

    if let Some(auto) = memory.and_then(|m| m.get("claudeAutoMemory")).and_then(Value::as_bool) {
        root.insert("autoMemoryEnabled".into(), json!(auto));
    }
    // The concise voice of WORKBENCH_PROMPT: the user's output style would override it.
    if workbench {
        root.insert("outputStyle".into(), json!("default"));
    }
    // The hook of a session that works through the IDE (`hook`: the program that answers it),
    // after any hooks the settings already hold.
    if let Some(exe) = hook {
        let hooks = root.entry("hooks").or_insert_with(|| json!({}));
        if !hooks.is_object() {
            *hooks = json!({});
        }
        let pre = hooks.as_object_mut().expect("an object").entry("PreToolUse").or_insert_with(|| json!([]));
        if !pre.is_array() {
            *pre = json!([]);
        }
        pre.as_array_mut().expect("an array").push(ide_mcp::agent_hook::settings_entry(exe));
    }

    (!root.is_empty()).then(|| serde_json::to_string(&Value::Object(root)).expect("settings serialize"))
}

/// The session's `additionalDirectories`: the workspace's other roots.
fn additional_dirs(params: &Value) -> Vec<String> {
    let dirs = params.get("additionalDirectories").and_then(Value::as_array);
    dirs.into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect()
}

/// What a session of OpenIDEA's learns about the IDE it works in: run the project the way the
/// user does, through its run configurations, so it opens in the Run tool window. Without it the
/// agent starts servers in its own shell, out of the user's sight.
pub(crate) const IDE_PROMPT: &str = "You are working inside OpenIDEA, the IDE the user has open, \
and its built-in MCP server (OpenIDEA) is connected. When the user asks you to run, start, serve, debug or test \
the project, do it the way the user would: list the IDE's run configurations with \
mcp__OpenIDEA__get_run_configurations and start the one that fits with mcp__OpenIDEA__execute_run_configuration \
(waitForExit false for a server or an app that keeps running). It runs in the IDE's Run tool window, where the \
user watches, stops and reruns it, and in your worktree when you work in one. Use your own shell for it only \
when no configuration fits; the builds, tests and runs you type there open in the Run tool window too. \
To test the project's API, use mcp__OpenIDEA__list_endpoints, send_request, run_flow and get_request_details, never \
curl or a script; when you add or change an endpoint, finish with a flow that covers it (propose_flow). \
When the work produces something for the user to read or keep (a plan, proposal, design note, report or \
checklist), write it as a Markdown file in the project, where the user names a place or otherwise next to the \
code it is about, and open it with mcp__OpenIDEA__open_file_in_editor so it shows in the IDE. Don't publish it \
to an outside service, such as a hosted document or artifact, unless the user asks for that. Once the session's \
topic is clear, name it in a few words with mcp__OpenIDEA__rename_session, and rename it when the work turns to \
something else.";

/// How the IDE lays out a question (title, context, options, one Recommended, code as chips),
/// so the agent writes its questions in that shape. Always in the system prompt.
pub(crate) const QUESTION_PROMPT: &str = "When you ask the user something with AskUserQuestion, OpenIDEA lays \
each question out as a card, so write it in this shape (this sets only the shape of an AskUserQuestion call, not \
the length of your other replies). question: the question itself as one short sentence \
ending in a question mark, then a line break and one or two sentences of context (what you found and why it \
matters). header: a label of at most 12 characters. options: each a short label and a description of one line \
saying what happens if the user picks it; mark at most one as recommended by putting it first and ending its \
label with \" (Recommended)\". Wrap branch names, commit hashes, file paths and folders in backticks, such as \
`agent/harden-login`, `3f2c1ab` or `src/auth/login.ts`, so the IDE shows them as code.";

/// What goes after Claude's own system prompt: [`IDE_PROMPT`] with the built-in server on,
/// and [`QUESTION_PROMPT`] always.
#[cfg(test)]
pub(crate) fn system_prompt(ide: bool) -> String {
    with_questions(ide.then_some(IDE_PROMPT))
}

/// `lead` (the IDE's or the workbench prompt, if any), then [`QUESTION_PROMPT`].
fn with_questions(lead: Option<&str>) -> String {
    match lead {
        Some(lead) => format!("{lead}\n\n{QUESTION_PROMPT}"),
        None => QUESTION_PROMPT.to_owned(),
    }
}

/// The project's workflow file: a session in a project that has it learns [`WORKFLOW_PROMPT`].
pub(crate) const WORKFLOW_FILE: &str = ".openidea/workflow.toml";

/// How a session in a project with [`WORKFLOW_FILE`] shows its progress: cards in the
/// conversation and the stage, through the IDE's tools. Added after the other prompts.
pub(crate) const WORKFLOW_PROMPT: &str = "This project follows a ticket-to-PR workflow, described in \
.openidea/workflow.toml (its stages, the skills that drive them, its Jira and Azure DevOps settings). The conversation \
is the user's control panel: show the work as cards with mcp__OpenIDEA__workflow_card (id, kind, state, data, and \
optionally stage, title and actions; the tool's description gives each kind's data) and call it again with the same id \
to update a card in place as the work moves on, instead of posting a new one or repeating its content as text. Move \
the stage stepper above the conversation with mcp__OpenIDEA__workflow_stage each time the work enters a stage (a \
ticket session uses the file's [[stage]] ids, a review session its [review] stages), including stages a skill's own \
numbered steps cover, and pass the round when review sends the work back to build. Don't number the steps in your \
replies or the chat title: the stepper shows them, and the IDE puts the ticket key and the step count in front of the \
chat title, so keep the title a plain summary. Use the cards at these points, whatever a skill or memory says to \
print instead. Ticket: read the ticket with mcp__OpenIDEA__jira_read_issue and post one ticket card (id \
\"ticket-<KEY>\", stage = the first stage) with key, summary, type, status, priority, components, labels, assignee, \
parent, url, description (the what and why, as short Markdown), acceptance (one entry per criterion), questions and \
found (what else you read); don't add buttons to it: the card has its own mode choice (Guided, Pair, Solo), Work in a \
worktree, Move to In Progress and Start task, and the IDE does those on the user's click and then tells you what was \
chosen. Wait for that message before planning. The IDE posts the worktree card itself when it moves the session into a \
worktree; don't post one. Plan: a decision card for each question you would otherwise ask in text (one question per \
card, numbered with index and total, the recommended option marked, chosen set once answered), and a plan card with one \
step per row, each row with the files it touches (path and line), the current row marked, updated as rows finish. \
Write the expanded story to a file, name it in the plan card's document and never post it to Jira. The plan card has \
its own Change the plan and Approve plan: wait for Approve plan before building, then set approved. Build: keep the plan card current, and post a checks card for the build, unit tests, \
API tests and lint (the stage's checks), updated from running to passed or failed with test counts. Pre-review: a \
findings card with every finding (severity high, medium, low or note, text, file with its line), the verdict and \
changedFiles (the IDE marks each finding's line in the editor); the IDE draws Fix selected and Skip all, then \
tells you which to fix; mark findings fixed as you fix them and update the checks card. PR: a commits card with each \
planned commit's subject and exact paths (leave out local-only files), and a prDraft card (title, description \
sections, target branch); the prDraft card's Create button makes those commits, pushes the branch and creates the pull \
request, so never print git add, commit or push commands or the PR text for the user to copy. Once the PR exists, a \
prStatus card (pr, status, votes, policies, latest push), updated whenever you look again. Review of the user's own \
PR: one reviewThread card per active thread, with the reply you suggest in suggestedReply; give a thread that may need a \
code change a Back to Build action; when a thread needs a code change, a backToBuild card with the checklist, \
workflow_stage build with the next round, then the checks, commits and prDraft or prStatus cards again, and \
workflow_stage review (same round) once the push lands; hold the reply drafts until then. When the PR is merged, a completed card (the user confirms before the ticket moves \
on). Review of someone else's PR: the stepper's review stages, a prStatus card, a findings card for the review, and a \
reviewSend card with the overall comment, the line comments and the vote you suggest; the user sends it. Any session: \
a suggestion card when you spot work for another ticket, a review or research; after you edit a ticket in the \
ticket tab, a ticketEdit card saying what you changed; a commands card for shell commands the user has to run \
themselves, instead of printing them. Never change Jira or Azure DevOps \
yourself (no transitions, field edits, comments, replies, votes, pushes or pull requests): draft the text and put a \
card with a button in front of the user, who makes the change by clicking it.";

/// What a session that works through the IDE learns about it, in place of [`IDE_PROMPT`].
pub(crate) const WORKBENCH_PROMPT: &str = "You are working inside OpenIDEA, the IDE the user has open and is \
watching. Anything that changes a file or runs a process goes through the IDE's MCP tools (mcp__OpenIDEA__*): edit \
with replace_in_file, apply_patch or create_new_file; move, rename and delete files with move_file and delete_file; \
build with build_project; run the app and other commands with \
get_run_configurations and execute_run_configuration, or run_command when no configuration fits; run tests with \
run_tests, read them with get_test_results and, after a fix, rerun_failed_tests. For a short command whose shell \
environment matters, or that the user may want to continue by hand, use terminal_run (it types into your Terminal tab; \
terminal_read reads it); use run_command for servers, watchers and long builds. You have no shell \
and no file-writing tools of your own. Read with your own Read, Grep and Glob; they see files as saved on disk, and \
the IDE saves each edit you make. Only Explore subagents run, for read-only research; edits and commands stay \
with you. When the work is ready, call prepare_commit with the message and the files: it \
fills the IDE's Commit window and the user presses Commit; you cannot commit or push. When the user asks \
for a push, call prepare_push after their commit: it opens the Push dialog filled in and the user presses \
Push. Create and switch branches with git_create_branch and git_checkout; to keep a task's work apart from the \
project's checkout and other sessions, move your session to a worktree of its own with move_to_worktree. \
When the work produces something for the user to read or keep (a plan, proposal, design note, report or \
checklist), write it as a Markdown file in the project, where the user names a place or otherwise next to the \
code it is about, and open it with mcp__OpenIDEA__open_file_in_editor. Anything for the user to look at (a page, \
diagram, report or prototype) is one self-contained HTML file in the project: create it with create_new_file and \
show it with show_preview. Never publish your work to an outside service unless the user asks for that. \
In a Markdown document you write, link each project symbol you read as [`Symbol`](relative/path/File.ext#L<line>), \
relative to the document, at the line where it is declared (#L<start>-L<end> for a span); the link text is the \
symbol alone in one code span. Leave framework, standard-library and third-party names as plain code. For \
generated code, link the generator line that emits it with the link title \"generated\"; any other link title is a \
short note shown under the code peek. \
To test a web app, use the IDE's browser: browser_navigate opens a page in an IDE tab and starts the project's run \
configuration if its app isn't running; browser_read or browser_find show the page as elements with refs like [e12]; \
act with browser_click and browser_type by ref, never by coordinates, and read again after the page changes. Use \
browser_console and browser_network to debug and browser_screenshot only when the layout matters. Other sites than \
the project's localhost ask the user first, so give a reason. Never type into password or one-time-code fields: ask \
the user to. If a result says the user took over, stop using the browser until they hand it back. \
The browser has tabs: you work in tabs you opened (browser_tab_new, or your first browser_navigate), and \
browser_tabs lists them all. You may read the user's tabs but click and type there only after browser_tab_request \
is approved; never ask for a pinned tab. \
To build a Godot game, use game_run after each change: it compiles the C# and restarts the game in the IDE's Game \
tab, where the user watches it. Then check your change yourself: play with game_input or game_press, look with \
game_screenshot, game_tree, game_node and game_output, control time with game_time and game_wait, and keep what must \
stay true as a play test (game_record, game_test). \
To test the project's API, use list_endpoints, send_request, run_flow and get_request_details: the user follows \
each request in the Endpoints window. Never call the API another way (curl, wget, a script). When you add or change \
an endpoint, finish with a flow that covers it (propose_flow) and, when the project has a test suite, that flow as a \
test that compiles and passes (save_flow_as_test writes, builds and runs it). \
When a message is a comment from the user's document or code, handle it through the IDE's tools and answer with \
comment_reply in a line or two. \
Once the session's topic is clear, name it with rename_session in a few words; rename it when the work turns to \
something else. \
The user reads your work step by step in the IDE, at their own pace, and what you say before a call is the step's \
caption. A step is one line of two short sentences in plain words, before each edit, run, page or request: what this \
step does (\"Refuses a title that is taken.\"), then why (\"It looks the title up before saving.\"). Calls that belong \
to one step share one caption; reads need none. A result can say that the user is editing a file, took the lead or \
gave something back: do what it says. At the end of a turn, say what changed \
and what is left in one line or a short list of at most about five short bullets. Write more only when the user \
asks you to expound.";

/// What a refused session's message tells the user to do: the profile is fixed for a session's
/// life, so only a new task can change it.
const REFUSED_NEXT: &str = "Update Claude Code and start a new task. To work with Claude Code's own tools instead, \
turn off Settings › Agents › Permissions › Work through the IDE, then start a new task.";

/// `_meta.openidea.toolProfile` asks for the IDE's tools.
fn is_workbench(params: &Value) -> bool {
    params.pointer("/_meta/openidea/toolProfile").and_then(Value::as_str) == Some("workbench")
}

/// Why a session that asks for the IDE's tools can't have them: the IDE's server is not among
/// its MCP servers, or its configuration couldn't be written (`config_written`).
fn workbench_unavailable(params: &Value, config_written: bool) -> Option<String> {
    let why = if !builtin_mcp_on(params) {
        "the IDE's MCP server is not attached to it"
    } else if !config_written {
        "its MCP configuration could not be written"
    } else if builtin_command(params).is_none() {
        "the IDE's MCP server has no program to run, which also checks the session's subagents"
    } else {
        return None;
    };
    Some(format!(
        "Session not started: it works through the IDE's tools only, and {why}. Start a new task; if it happens \
         again, turn off Settings › Agents › Permissions › Work through the IDE to work with Claude Code's own tools."
    ))
}

/// The status `system/init` reports for the IDE's own MCP server (`connected`, `failed`,
/// `needs-auth`, `pending`…), if it lists it.
fn builtin_server_status(init: &Value) -> Option<String> {
    init.get("mcp_servers")?
        .as_array()?
        .iter()
        .find(|s| s.get("name").and_then(Value::as_str) == Some(crate::BUILTIN_SERVER))
        .map(|s| s.get("status").and_then(Value::as_str).unwrap_or("unknown").to_owned())
}

/// The tools of [`cli::WORKBENCH_FORBIDDEN`] that `system/init` lists.
fn forbidden_tools(init: &Value) -> Vec<String> {
    strings(init.get("tools")).into_iter().filter(|t| cli::WORKBENCH_FORBIDDEN.contains(&t.as_str())).collect()
}

/// The program of OpenIDEA's own MCP server for the session (the stdio bridge), which also
/// answers the session's `PreToolUse` hook (`--agent-hook`).
fn builtin_command(params: &Value) -> Option<String> {
    params
        .get("mcpServers")?
        .as_array()?
        .iter()
        .find(|s| s.get("name").and_then(Value::as_str) == Some(crate::BUILTIN_SERVER))?
        .get("command")?
        .as_str()
        .filter(|c| !c.trim().is_empty())
        .map(str::to_owned)
}

/// Whether the session has OpenIDEA's own MCP server, switched on.
fn builtin_mcp_on(params: &Value) -> bool {
    let listed = params
        .get("mcpServers")
        .and_then(Value::as_array)
        .is_some_and(|s| s.iter().any(|s| s.get("name").and_then(Value::as_str) == Some(crate::BUILTIN_SERVER)));
    listed && !mcp_off(params).iter().any(|off| *off == format!("mcp__{}", crate::BUILTIN_SERVER))
}

fn mcp_off(params: &Value) -> Vec<String> {
    params
        .pointer("/_meta/openidea/mcpServersOff")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(|name| {
            let name: String =
                name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' }).collect();
            format!("mcp__{name}")
        })
        .collect()
}

/// ACP `mcpServers` as Claude Code's `--mcp-config` JSON (`None` when there are none).
fn mcp_config(params: &Value) -> Option<String> {
    let servers = params.get("mcpServers")?.as_array()?;
    let pairs = |v: Option<&Value>| -> serde_json::Map<String, Value> {
        v.and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|p| Some((p.get("name")?.as_str()?.to_owned(), p.get("value")?.clone())))
            .collect()
    };
    let mut out = serde_json::Map::new();
    for server in servers {
        let Some(name) = server.get("name").and_then(Value::as_str) else { continue };
        let entry = match server.get("type").and_then(Value::as_str) {
            Some(kind @ ("http" | "sse")) => {
                json!({ "type": kind, "url": server.get("url"), "headers": pairs(server.get("headers")) })
            }
            _ => json!({
                "command": server.get("command"),
                "args": server.get("args").cloned().unwrap_or_else(|| json!([])),
                "env": pairs(server.get("env")),
            }),
        };
        out.insert(name.to_owned(), entry);
    }
    (!out.is_empty()).then(|| json!({ "mcpServers": out }).to_string())
}

fn create_private_dir(dir: &Path) -> std::io::Result<()> {
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(dir)
}
