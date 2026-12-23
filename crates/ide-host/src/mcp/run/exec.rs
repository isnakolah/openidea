//! `agent_exec`, `agent_exec_status` and `agent_exec_stop`: the builds, tests and runs an
//! OpenIDEA agent session types in its own shell, handed over by `<app exe> --agent-exec`
//! (`ide_mcp::agent_exec`) so they run in the Run tool window. A command that is a saved or
//! detected run configuration's runs as that configuration; another runs in an agent tab named
//! after it. The user watches, stops, reruns or debugs it like their own runs, and the forwarder
//! streams its output back to the agent's shell with its exit code. The agent's own permission
//! system already allowed the command, so the user isn't asked again. Not listed in
//! `tools/list`: only the forwarder calls them.

use super::agent::{Execution, tab_name};
use super::agent_tools::{Tab, launch_tab};
use super::configs::{JVM_APPLICATION_KINDS, load_configs, run_exit, start_in_place, supports_overrides};
use super::output::OutputCollector;
use super::process::{quote, split_words};
use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use ide_core::event::McpRunAgent;
use ide_core::{IdeError, IdeResult, RunId};
use ide_run::RunConfig;
use parking_lot::Mutex;
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::ffi::OsString;
use std::io::{Read as _, Seek as _, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};

/// The tools of this module, which `tools/list` leaves out.
pub(crate) const UNLISTED: [&str; 3] = ["agent_exec", "agent_exec_status", "agent_exec_stop"];
/// Bytes of output one status returns at most.
const READ_CAP: usize = 256 * 1024;
/// Variables of the agent's shell never passed on: the shell's own bookkeeping.
const SHELL_VARS: [&str; 7] = ["PWD", "OLDPWD", "SHLVL", "_", "COLUMNS", "LINES", "TERM_SESSION_ID"];
/// Variables passed on at most.
const MAX_ENV: usize = 200;
/// Tabs named after one command at most (`cargo test`, `cargo test (2)`…).
const MAX_SAME_NAME: usize = 20;

/// The agent session `call` comes from, as the Run tool window tags what it starts.
pub(crate) fn run_agent(call: &Call) -> Option<McpRunAgent> {
    call.caller_session.as_ref().map(|c| McpRunAgent {
        task_id: c.task_id.clone(),
        title: c.title.clone(),
        provider: c.provider.clone(),
        branch: c.branch.clone(),
    })
}

/// A configuration run `agent_exec` started: where its output goes and who stopped it.
struct ExecRun {
    output: PathBuf,
    window: String,
    agent_stopped: bool,
    user_stopped: bool,
}

static RUNS: LazyLock<Mutex<HashMap<RunId, ExecRun>>> = LazyLock::new(Default::default);

/// The next Stop of run `id` is the agent's.
pub(crate) fn agent_stopping(id: RunId) {
    if let Some(run) = RUNS.lock().get_mut(&id) {
        run.agent_stopped = true;
    }
}

/// A Stop of run `id`: the user's unless the agent asked for it.
pub(crate) fn stopping(id: RunId) {
    if let Some(run) = RUNS.lock().get_mut(&id)
        && !run.agent_stopped
    {
        run.user_stopped = true;
    }
}

fn not_routed(reason: &str) -> IdeResult<Output> {
    Output::json(json!({ "routed": false, "reason": reason }))
}

fn caller(call: &Call) -> IdeResult<&ide_agent::McpCallerSession> {
    call.caller_session.as_ref().ok_or_else(|| {
        IdeError::invalid(format!("{} serves the commands of OpenIDEA's own agent sessions only", call.tool))
    })
}

fn canonical(path: &Path) -> PathBuf {
    dunce::canonicalize(path).unwrap_or_else(|_| crate::mcp::tool::normalize(path))
}

/// The words of a command line as they are compared: the program by its file name, and
/// `npm|pnpm|yarn|bun run <script>` as `… <script>`.
fn normalized(words: &[String]) -> Vec<String> {
    let mut out = words.to_vec();
    if let Some(first) = out.first_mut() {
        let name = Path::new(first.as_str()).file_name().and_then(|n| n.to_str()).unwrap_or(first).to_ascii_lowercase();
        let bare = [".exe", ".cmd", ".bat"].iter().find_map(|e| name.strip_suffix(e)).unwrap_or(&name).to_owned();
        *first = bare;
    }
    if out.len() >= 3
        && matches!(out[0].as_str(), "npm" | "pnpm" | "yarn" | "bun")
        && matches!(out[1].as_str(), "run" | "run-script")
    {
        out.remove(1);
    }
    out
}

/// The command line of `config` as words: its command (one shell line, or a program whose path
/// may hold spaces) and its arguments.
fn config_words(config: &RunConfig) -> Option<Vec<String>> {
    let command = config.command.trim();
    let mut words = if command.contains(char::is_whitespace) && !Path::new(command).exists() {
        split_words(command).ok()?
    } else {
        vec![command.to_owned()]
    };
    words.extend(config.args.iter().cloned());
    Some(words)
}

/// Where `config` runs when the agent works in `base` (the project root, or the task's worktree
/// standing for it): a directory relative to the root is taken relative to `base`.
fn config_dir(config: &RunConfig, roots: &[&Path], base: &Path) -> PathBuf {
    match config.cwd.as_deref() {
        None => base.to_path_buf(),
        Some(dir) if dir.is_absolute() => match roots.iter().find_map(|r| dir.strip_prefix(r).ok()) {
            Some(rel) => base.join(rel),
            None => dir.to_path_buf(),
        },
        Some(dir) => base.join(dir),
    }
}

/// The worktree the calling agent session works in, when it is not the project's own checkout.
pub(crate) fn caller_worktree(call: &Call) -> Option<PathBuf> {
    let task = canonical(&call.caller_session.as_ref()?.cwd);
    let root = canonical(call.root());
    (task != root && (!task.starts_with(&root) || task.join(".git").is_file())).then_some(task)
}

/// Rewrites paths into the project, as text, to the same places in a worktree of it.
struct Mover {
    /// The spellings of the project's root and what each becomes, the longest first.
    pairs: Vec<(String, String)>,
    /// The spellings of the worktree, which may lie inside the project: left as they are.
    there: Vec<String>,
}

impl Mover {
    fn new(root: &Path, worktree: &Path) -> Self {
        let spellings = |path: &Path| [path.to_string_lossy().into_owned(), ide_core::ipc_path::to_ipc(path)];
        let to = spellings(worktree);
        let mut pairs: Vec<(String, String)> = [root.to_path_buf(), canonical(root)]
            .iter()
            .flat_map(|root| spellings(root).into_iter().zip(to.clone()))
            .filter(|(from, _)| from.len() > 1)
            .collect();
        pairs.sort_by(|a, b| b.0.len().cmp(&a.0.len()).then_with(|| a.cmp(b)));
        pairs.dedup_by(|a, b| a.0 == b.0);
        let mut there: Vec<String> = to.into_iter().chain(spellings(&canonical(worktree))).collect();
        there.sort_by_key(|path| std::cmp::Reverse(path.len()));
        Self { pairs, there }
    }

    fn text(&self, text: &str) -> String {
        let names = |rest: &str, path: &str| {
            rest.strip_prefix(path).is_some_and(|after| {
                after.chars().next().is_none_or(|c| {
                    matches!(c, '/' | '\\' | ':' | ';' | ',' | '"' | '\'' | ')' | '&' | '|') || c.is_whitespace()
                })
            })
        };
        let mut out = String::with_capacity(text.len());
        let mut rest = text;
        while let Some(c) = rest.chars().next() {
            let there = self.there.iter().find(|path| names(rest, path));
            let from = self.pairs.iter().find(|(from, _)| names(rest, from));
            let (taken, put) = match (there, from) {
                (Some(path), Some((from, to))) if from.len() > path.len() => (from.len(), to.as_str()),
                (Some(path), _) => (path.len(), path.as_str()),
                (None, Some((from, to))) => (from.len(), to.as_str()),
                (None, None) => (c.len_utf8(), &rest[..c.len_utf8()]),
            };
            out.push_str(put);
            rest = &rest[taken..];
        }
        out
    }

    fn change(&self, text: &mut String) {
        *text = self.text(text);
    }
}

/// `config` run from `worktree` instead of the project `root`: its directory, and the paths into
/// the root its command, arguments, variables, fields and files name (`--project
/// <root>/api/Api.csproj`). What already names the worktree stays, so moving twice changes nothing.
pub(crate) fn into_worktree(config: &mut RunConfig, root: &Path, worktree: &Path) {
    let mover = Mover::new(root, worktree);
    let original = config.clone();
    config.cwd = Some(match config.cwd.as_deref() {
        Some(dir) if dir.is_absolute() => PathBuf::from(mover.text(&dir.to_string_lossy())).into(),
        Some(dir) if !dir.as_os_str().is_empty() => worktree.join(dir).into(),
        _ => worktree.to_path_buf().into(),
    });
    mover.change(&mut config.command);
    config.args.iter_mut().for_each(|arg| mover.change(arg));
    config.env.values_mut().for_each(|value| mover.change(value));
    config.extras.params.values_mut().for_each(|value| mover.change(value));
    if let Some(stop) = &mut config.extras.stop_command {
        mover.change(stop);
    }
    // Relative ones start at the project's root, wherever the process runs.
    let there = |path: &mut String| {
        let moved = if path.is_empty() { worktree.to_path_buf() } else { worktree.join(mover.text(path)) };
        *path = ide_core::ipc_path::to_ipc(&moved);
    };
    let extras = &mut config.extras;
    extras.env_files.iter_mut().for_each(there);
    [&mut extras.module, &mut extras.stdin_file, &mut extras.output_file].into_iter().flatten().for_each(there);
    let fields: &[&str] = match config.kind.as_str() {
        "go" => &["module", "outputDir"],
        "dotnet" | "dotnet-test" => &["project", "targetPath"],
        _ => &[],
    };
    for field in fields {
        if let Some(value) = extras.params.get_mut(*field).filter(|v| !v.is_empty()) {
            there(value);
        }
    }
    if ide_run::is_python_kind(&config.kind) {
        keep_interpreter(config, &original);
    }
}

/// A worktree seldom has a virtual environment of its own: its Python runs on the project's.
fn keep_interpreter(config: &mut RunConfig, original: &RunConfig) {
    let missing = |now: &str, before: &str| now != before && !Path::new(now).exists() && Path::new(before).exists();
    if missing(&config.command, &original.command) {
        config.command.clone_from(&original.command);
    }
    if let (Some(now), Some(before)) = (config.env.get_mut("VIRTUAL_ENV"), original.env.get("VIRTUAL_ENV"))
        && missing(now, before)
    {
        now.clone_from(before);
    }
    if let (Some(now), Some(before)) = (config.env.get_mut("PATH"), original.env.get("PATH")) {
        let kept = std::env::split_paths(now)
            .zip(std::env::split_paths(before))
            .map(|(now, before)| if !now.exists() && before.exists() { before } else { now });
        if let Ok(joined) = std::env::join_paths(kept) {
            *now = joined.to_string_lossy().into_owned();
        }
    }
}

/// The configuration that runs exactly `argv` in `cwd`, and the directory it runs in there.
fn matching_config<'a>(
    configs: &'a [RunConfig],
    roots: &[&Path],
    base: &Path,
    cwd: &Path,
    argv: &[String],
) -> Option<(&'a RunConfig, PathBuf)> {
    let wanted = normalized(argv);
    let cwd = canonical(cwd);
    configs
        .iter()
        .filter(|c| {
            supports_overrides(c)
                && !JVM_APPLICATION_KINDS.contains(&c.kind.as_str())
                && c.extras.target.as_deref().is_none_or(str::is_empty)
        })
        .find_map(|c| {
            if normalized(&config_words(c)?) != wanted {
                return None;
            }
            let dir = config_dir(c, roots, base);
            (canonical(&dir) == cwd).then_some((c, dir))
        })
}

/// The directory the command runs in, which must be inside the project or the caller's
/// worktree, and the directory configurations are resolved against (that worktree, or the root).
fn working_dir(call: &Call, task_cwd: &Path, dir: &str) -> IdeResult<(PathBuf, PathBuf)> {
    let path = Path::new(dir);
    if !path.is_absolute() {
        return Err(IdeError::invalid("workingDirectory must be absolute"));
    }
    let cwd = dunce::canonicalize(path)
        .map_err(|_| IdeError::not_found(format!("workingDirectory {dir} is not a directory")))?;
    if !cwd.is_dir() {
        return Err(IdeError::not_found(format!("workingDirectory {dir} is not a directory")));
    }
    let root = canonical(call.root());
    let task = canonical(task_cwd);
    if task != root && cwd.starts_with(&task) {
        return Ok((cwd, task));
    }
    if cwd.starts_with(&root) {
        return Ok((cwd, root));
    }
    Err(IdeError::invalid("workingDirectory is outside the project and the agent's worktree"))
}

/// The variables of the agent's shell that differ from those the IDE gives its runs.
fn env_overrides(call: &Call, cwd: &Path) -> IdeResult<Vec<(String, String)>> {
    if call.args.get("env").is_none_or(Value::is_null) {
        return Ok(Vec::new());
    }
    let given = call.str_map("env")?;
    let mut base: HashMap<OsString, OsString> = ide_core::process::host_vars_in(cwd).collect();
    base.extend(ide_core::process::shell_env_in(cwd));
    let mut out: Vec<(String, String)> = given
        .into_iter()
        .filter(|(k, v)| {
            !k.is_empty()
                && !k.starts_with("OPENIDEA_")
                && !SHELL_VARS.contains(&k.as_str())
                && base.get(&OsString::from(k)).is_none_or(|b| b.to_str() != Some(v.as_str()))
        })
        .collect();
    out.sort();
    out.truncate(MAX_ENV);
    Ok(out)
}

/// Starts `config` in the Run tool window as the user's Run would, without its before-launch
/// tasks: the agent asked for exactly its command.
async fn start_config(
    call: &Call,
    mut config: RunConfig,
    dir: PathBuf,
    in_worktree: bool,
    env: Vec<(String, String)>,
) -> IdeResult<Output> {
    call.project().require_trust()?;
    config.extras.before_launch.clear();
    let place = if in_worktree { caller_worktree(call) } else { None };
    if let Some(worktree) = &place {
        // The agent typed the command and its arguments; the rest follows it into its worktree.
        let typed = (config.command.clone(), config.args.clone());
        into_worktree(&mut config, call.root(), worktree);
        (config.command, config.args) = typed;
    }
    if in_worktree {
        config.cwd = Some(dir.into());
    }
    config.env.extend(env);
    let name = config.name.clone();
    let collector = Arc::new(Mutex::new(OutputCollector::create(&name)?));
    let output = collector.lock().path.clone();
    let info = match start_in_place(call, config, collector, place).await {
        Ok(info) => info,
        Err(e) => {
            let _ = std::fs::remove_file(&output);
            return Err(e);
        }
    };
    let window = call.window().to_owned();
    RUNS.lock().insert(info.id, ExecRun { output, window, agent_stopped: false, user_stopped: false });
    Output::json(json!({ "routed": true, "kind": "configuration", "runId": info.id.0, "name": name, "offset": 0 }))
}

/// Starts `argv` in an agent tab named after `label` (another one while that one runs).
async fn start_tab(
    call: &Call,
    label: &str,
    argv: &[String],
    cwd: PathBuf,
    env: Vec<(String, String)>,
) -> IdeResult<Output> {
    let host = call.host();
    let mut name = None;
    for n in 1..=MAX_SAME_NAME {
        let candidate = tab_name(&if n == 1 { label.to_owned() } else { format!("{label} ({n})") })?;
        if host.mcp_agent_runs.get(call.root(), &candidate).is_none_or(|r| !r.running()) {
            name = Some(candidate);
            break;
        }
    }
    let name = name.ok_or_else(|| IdeError::invalid(format!("too many `{label}` commands are running")))?;
    let command = argv.iter().map(|a| quote(a)).collect::<Vec<_>>().join(" ");
    let root = crate::ops::run::worktree_of(call.root(), &cwd).unwrap_or_else(|| call.root().to_path_buf());
    let root = ide_core::ipc_path::to_ipc(&root);
    for run in host.mcp_agent_runs.list(call.root()).iter().filter(|r| r.command() == command) {
        let Some(info) = run.live_process().and_then(|id| crate::ops::run::info(&host, id)) else { continue };
        if info.root.as_deref() == Some(root.as_str()) {
            crate::ops::run::refuse_taken(&info)?;
        }
    }
    let tab = Tab {
        subject: name.clone(),
        name: name.clone(),
        command,
        detail: String::new(),
        cwd,
        env,
        execution: Execution::Host,
        extra: Map::new(),
        always_ask: false,
    };
    let run = launch_tab(call, tab, false).await?;
    Output::json(json!({ "routed": true, "kind": "tab", "name": name, "offset": run.process_offset() }))
}

pub fn agent_exec() -> Tool {
    Tool::new(
        "agent_exec",
        "For OpenIDEA's command forwarder (`--agent-exec`), not for agents: runs a build, test or run command an \
OpenIDEA agent session typed in its shell in the Run tool window — as the saved or detected run configuration whose \
command line it is (run in the agent's worktree when it works in one), else in an agent tab named after it. Returns \
`routed: false` with a `reason` for a command it doesn't run; else `routed: true`, `kind` (configuration or tab), \
`runId` (a configuration) or `name` (a tab), and `offset`, where its output starts. `agent_exec_status` follows it \
up, `agent_exec_stop` stops it.",
        |call| async move {
            call.needs_window()?;
            let task_cwd = caller(&call)?.cwd.clone();
            if !call.project().settings.effective().agents.route_commands {
                return not_routed("Settings › Agents › Permissions › Run builds and tests in the IDE is off");
            }
            if !call.has_window() {
                return not_routed("the project's window is not ready");
            }
            let argv = call.str_list("command")?;
            let Some((tool, args)) = argv.split_first() else {
                return Err(IdeError::invalid("command must not be empty"));
            };
            if ide_mcp::agent_exec::is_http_client(tool) {
                let line = argv.iter().map(|word| quote(word)).collect::<Vec<_>>().join(" ");
                return match crate::mcp::api::instead(&call, &line).await {
                    Ok(Some(sent)) => {
                        let output = sent.get("body").and_then(Value::as_str).unwrap_or_default();
                        let failed = sent.get("status").and_then(Value::as_u64).is_none();
                        Output::json(json!({ "routed": true, "output": output, "exitCode": i32::from(failed) * 7 }))
                    }
                    Ok(None) => not_routed("not a request to the project's API"),
                    Err(e) => Output::json(json!({ "routed": true, "error": e.message, "exitCode": 1 })),
                };
            }
            let Some(label) = ide_mcp::agent_exec::classify(tool, args) else {
                return not_routed("not a build, test or run command");
            };
            let (cwd, base) = working_dir(&call, &task_cwd, &call.str("workingDirectory")?)?;
            let env = env_overrides(&call, &cwd)?;
            let configs = load_configs(&call).await?;
            let canonical_root = canonical(call.root());
            let roots = [call.root(), canonical_root.as_path()];
            if let Some((config, dir)) = matching_config(&configs, &roots, &base, &cwd, &argv) {
                let in_worktree = base != canonical_root;
                let started = start_config(&call, config.clone(), dir, in_worktree, env).await;
                return super::build::follow(&call, &argv, &base, started).await;
            }
            let started = start_tab(&call, &label, &argv, cwd, env).await;
            super::build::follow(&call, &argv, &base, started).await
        },
    )
    .write()
    .param(Param::required(
        "command",
        ParamType::StringList,
        "The program and its arguments, e.g. [\"cargo\", \"test\"]",
    ))
    .param(Param::required("workingDirectory", ParamType::String, "Absolute directory the command runs in"))
    .param(Param::optional("env", ParamType::StringMap, "The environment of the agent's shell"))
}

/// Text of `path` from `offset` up to [`READ_CAP`] bytes, cut before a character split at the
/// end; with where it ends and whether more follows.
fn read_from(path: &Path, offset: u64) -> IdeResult<(String, u64, bool)> {
    let mut file = std::fs::File::open(path)
        .map_err(|e| IdeError::not_found(format!("the run's output is no longer available: {e}")))?;
    let len = file.metadata()?.len();
    let from = offset.min(len);
    file.seek(SeekFrom::Start(from))?;
    let mut bytes = Vec::new();
    file.take(READ_CAP as u64).read_to_end(&mut bytes)?;
    let end = match std::str::from_utf8(&bytes) {
        Err(e) if e.error_len().is_none() && e.valid_up_to() > 0 => e.valid_up_to(),
        _ => bytes.len(),
    };
    let next = from + end as u64;
    Ok((String::from_utf8_lossy(&bytes[..end]).into_owned(), next, next < len))
}

fn configuration_status(call: &Call, id: RunId, offset: u64) -> IdeResult<Output> {
    let (output, user_stopped) = RUNS
        .lock()
        .get(&id)
        .map(|r| (r.output.clone(), r.user_stopped))
        .ok_or_else(|| IdeError::not_found(format!("no run {} started by agent_exec", id.0)))?;
    // How it ended first: output written before the end is then all in the file.
    let exit = run_exit(&call.host(), id);
    let (text, next, more) = read_from(&output, offset)?;
    let mut out = json!({
        "output": text,
        "nextOffset": next,
        "more": more,
        "running": exit.is_none(),
        "stoppedByUser": exit.is_some() && user_stopped,
    });
    if let Some(Some(code)) = exit {
        out["exitCode"] = code.into();
    }
    Output::json(out)
}

fn tab_status(call: &Call, name: &str, offset: u64, start: Option<u64>) -> IdeResult<Output> {
    let name = tab_name(name)?;
    let run = call
        .host()
        .mcp_agent_runs
        .get(call.root(), &name)
        .ok_or_else(|| IdeError::not_found(format!("no agent tab named `{name}`")))?;
    let status = run.status();
    let state = status.get("state").and_then(Value::as_str).unwrap_or_default();
    // A rerun from the tab replaced the command the forwarder follows.
    let replaced = start.is_some_and(|s| s != run.process_offset());
    let running = !replaced && matches!(state, "starting" | "running" | "stopping");
    let (text, _, mut next) = run.read(offset, READ_CAP)?;
    let len = run.log_len();
    if next == offset.min(len) && next < len {
        // A byte that is no character: skipped.
        next += 1;
    }
    let mut out = json!({
        "output": text,
        "nextOffset": next,
        "more": next < len && !replaced,
        "running": running,
        "stoppedByUser": replaced || state == "stoppedByUser",
    });
    if let Some(code) = status.get("exitCode").filter(|_| !replaced) {
        out["exitCode"] = code.clone();
    }
    Output::json(out)
}

fn offset_arg(call: &Call, name: &str) -> IdeResult<Option<u64>> {
    match call.opt_i64(name)? {
        Some(n) if n < 0 => Err(IdeError::invalid(format!("{name} must not be negative"))),
        n => Ok(n.map(|n| n as u64)),
    }
}

pub fn agent_exec_status() -> Tool {
    Tool::new(
        "agent_exec_status",
        "For OpenIDEA's command forwarder: the output of an `agent_exec` run from `offset` (at most 256 KB; `more` \
says whether more is there already), `nextOffset`, whether it is `running`, its `exitCode` once it ended, and \
`stoppedByUser` when the user stopped (or reran) it.",
        |call| async move {
            caller(&call)?;
            let offset = offset_arg(&call, "offset")?.unwrap_or(0);
            match (call.opt_i64("runId")?, call.opt_str("name")?) {
                (Some(id), None) => {
                    let id = u32::try_from(id).map_err(|_| IdeError::invalid("invalid runId"))?;
                    configuration_status(&call, RunId(id), offset)
                }
                (None, Some(name)) => tab_status(&call, &name, offset, offset_arg(&call, "start")?),
                _ => Err(IdeError::invalid("pass either `runId` or `name`")),
            }
        },
    )
    .param(Param::optional("runId", ParamType::Integer, "`runId` from agent_exec"))
    .param(Param::optional("name", ParamType::String, "`name` from agent_exec"))
    .param(Param::optional("offset", ParamType::Integer, "Where to read the output from"))
    .param(Param::optional("start", ParamType::Integer, "`offset` from agent_exec, for a tab"))
}

pub fn agent_exec_stop() -> Tool {
    Tool::new(
        "agent_exec_stop",
        "For OpenIDEA's command forwarder: stops an `agent_exec` run as the Run tool window's Stop does (the forwarder \
got SIGINT or SIGTERM).",
        |call| async move {
            caller(&call)?;
            let host = call.host();
            match (call.opt_i64("runId")?, call.opt_str("name")?) {
                (Some(id), None) => {
                    let id = RunId(u32::try_from(id).map_err(|_| IdeError::invalid("invalid runId"))?);
                    let window = RUNS
                        .lock()
                        .get(&id)
                        .map(|run| run.window.clone())
                        .ok_or_else(|| IdeError::not_found(format!("no run {} started by agent_exec", id.0)))?;
                    if run_exit(&host, id).is_none() {
                        crate::ops::run::agent_stop(&host, &window, id)?;
                    }
                }
                (None, Some(name)) => {
                    let name = tab_name(&name)?;
                    let run = host
                        .mcp_agent_runs
                        .get(call.root(), &name)
                        .ok_or_else(|| IdeError::not_found(format!("no agent tab named `{name}`")))?;
                    if let Some(id) = run.live_process() {
                        if let Some(info) = crate::ops::run::info(&host, id) {
                            crate::ops::run::refuse_taken(&info)?;
                        }
                        run.agent_stopping();
                        crate::ops::run::agent_stop(&host, &run.window(), id)?;
                    }
                }
                _ => return Err(IdeError::invalid("pass either `runId` or `name`")),
            }
            Output::json(json!({ "stopping": true }))
        },
    )
    .write()
    .param(Param::optional("runId", ParamType::Integer, "`runId` from agent_exec"))
    .param(Param::optional("name", ParamType::String, "`name` from agent_exec"))
}

pub fn tools() -> Vec<Tool> {
    vec![agent_exec(), agent_exec_status(), agent_exec_stop()]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(line: &str) -> Vec<String> {
        line.split_whitespace().map(str::to_owned).collect()
    }

    fn config(name: &str, command: &str, args: &[&str], cwd: Option<&str>) -> RunConfig {
        RunConfig {
            id: format!("detected:{name}"),
            name: name.into(),
            kind: "shell".into(),
            command: command.into(),
            args: args.iter().map(|a| (*a).to_owned()).collect(),
            cwd: cwd.map(|c| PathBuf::from(c).into()),
            env: Default::default(),
            detected: true,
            is_test: false,
            debug_adapter: None,
            allow_parallel: false,
            extras: Default::default(),
        }
    }

    #[test]
    fn command_lines_compare_by_program_name_and_without_run() {
        assert_eq!(normalized(&words("/usr/bin/cargo test -p x")), words("cargo test -p x"));
        assert_eq!(normalized(&words("pnpm run build")), words("pnpm build"));
        assert_eq!(normalized(&words("npm.cmd run-script test")), words("npm test"));
        assert_eq!(normalized(&words("cargo run x")), words("cargo run x"));
        assert_eq!(normalized(&words("npm run")), words("npm run"));
    }

    #[test]
    fn a_configuration_matches_its_command_line_in_its_directory() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        std::fs::create_dir_all(root.join("web")).unwrap();
        let configs = vec![
            config("build", "cargo", &["build"], None),
            config("web: build", "npm run build", &[], Some("web")),
            config("test all", "cargo", &["test", "--workspace"], None),
        ];
        let roots = [root.as_path()];
        let found = |line: &str, cwd: &Path| {
            matching_config(&configs, &roots, &root, cwd, &words(line)).map(|(c, _)| c.name.clone())
        };
        assert_eq!(found("cargo build", &root).as_deref(), Some("build"));
        assert_eq!(found("pnpm build", &root.join("web")), None);
        assert_eq!(found("npm build", &root.join("web")).as_deref(), Some("web: build"));
        assert_eq!(found("npm run build", &root.join("web")).as_deref(), Some("web: build"));
        assert_eq!(found("npm run build", &root), None);
        assert_eq!(found("cargo test --workspace", &root).as_deref(), Some("test all"));
        assert_eq!(found("cargo test", &root), None);
    }

    #[test]
    fn a_configuration_moved_into_a_worktree_runs_its_copy() {
        let (root, worktree) = (Path::new("/repo"), Path::new("/repo.worktrees/fix"));
        let mut c = config(
            "Api: https",
            "dotnet",
            &["run", "--project", "/repo/api/Api.csproj", "--launch-profile", "https"],
            Some("/repo/api"),
        );
        into_worktree(&mut c, root, worktree);
        assert_eq!(c.cwd.as_deref().map(|p| p.to_path_buf()), Some(PathBuf::from("/repo.worktrees/fix/api")));
        assert_eq!(c.args, ["run", "--project", "/repo.worktrees/fix/api/Api.csproj", "--launch-profile", "https"]);
        // A sibling whose name starts like the root's is not under it.
        let mut c = config("x", "/repo-tools/run.sh", &["/repo"], None);
        into_worktree(&mut c, root, worktree);
        assert_eq!(c.command, "/repo-tools/run.sh");
        assert_eq!(c.args, ["/repo.worktrees/fix"]);
        assert_eq!(c.cwd.as_deref().map(|p| p.to_path_buf()), Some(PathBuf::from("/repo.worktrees/fix")));
    }

    #[test]
    fn everything_a_configuration_names_moves_into_the_worktree_once() {
        // The worktree lies inside the project, as some tools make them.
        let (root, worktree) = (Path::new("/orders"), Path::new("/orders/.trees/43"));
        let mut c = config("Api", "/orders/run.sh && cat /orders", &[], Some("api"));
        c.env.insert("LIBS".into(), "/orders/lib:/usr/lib:/orders".into());
        c.extras.params.insert("project".into(), "api/Api.csproj".into());
        c.extras.params.insert("note".into(), "/orders-old/x".into());
        c.extras.env_files = vec![".env".into()];
        c.extras.output_file = Some("/orders/out.log".into());
        c.kind = "dotnet".into();
        into_worktree(&mut c, root, worktree);
        assert_eq!(c.command, "/orders/.trees/43/run.sh && cat /orders/.trees/43");
        assert_eq!(c.cwd.as_deref(), Some(Path::new("/orders/.trees/43/api")));
        assert_eq!(c.env["LIBS"], "/orders/.trees/43/lib:/usr/lib:/orders/.trees/43");
        assert_eq!(c.extras.params["project"], "/orders/.trees/43/api/Api.csproj");
        assert_eq!(c.extras.params["note"], "/orders-old/x");
        assert_eq!(c.extras.env_files, ["/orders/.trees/43/.env"]);
        assert_eq!(c.extras.output_file.as_deref(), Some("/orders/.trees/43/out.log"));
        let once = c.clone();
        into_worktree(&mut c, root, worktree);
        assert_eq!(c, once);
    }

    #[test]
    fn python_in_a_worktree_keeps_the_projects_interpreter_unless_it_has_its_own() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let (root, worktree) = (base.join("orders"), base.join("orders.worktrees/43"));
        let python = |root: &Path| root.join(".venv/bin/python").to_string_lossy().into_owned();
        std::fs::create_dir_all(root.join(".venv/bin")).unwrap();
        std::fs::create_dir_all(&worktree).unwrap();
        std::fs::write(python(&root), "").unwrap();
        let mut c = config("tests", &python(&root), &[&root.join("a.py").to_string_lossy()], None);
        c.kind = "python".into();
        let mut own = c.clone();
        into_worktree(&mut c, &root, &worktree);
        assert_eq!(c.command, python(&root));
        assert_eq!(c.args, [worktree.join("a.py").to_string_lossy()]);
        std::fs::create_dir_all(worktree.join(".venv/bin")).unwrap();
        std::fs::write(python(&worktree), "").unwrap();
        into_worktree(&mut own, &root, &worktree);
        assert_eq!(own.command, python(&worktree));
    }

    #[test]
    fn in_a_worktree_configurations_run_relative_to_it() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let (root, worktree) = (base.join("project"), base.join("worktree"));
        std::fs::create_dir_all(root.join("web")).unwrap();
        std::fs::create_dir_all(worktree.join("web")).unwrap();
        let configs = vec![
            config("web: test", "npm", &["test"], Some("web")),
            config("abs", "make", &["check"], Some(&root.join("web").to_string_lossy())),
        ];
        let roots = [root.as_path()];
        let (c, at) = matching_config(&configs, &roots, &worktree, &worktree.join("web"), &words("npm test")).unwrap();
        assert_eq!((c.name.as_str(), at), ("web: test", worktree.join("web")));
        let (c, at) =
            matching_config(&configs, &roots, &worktree, &worktree.join("web"), &words("make check")).unwrap();
        assert_eq!((c.name.as_str(), at), ("abs", worktree.join("web")));
        assert!(matching_config(&configs, &roots, &worktree, &root.join("web"), &words("npm test")).is_none());
    }

    #[test]
    fn compound_remote_and_jvm_configurations_never_match() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        let mut remote = config("remote", "cargo", &["test"], None);
        remote.extras.target = Some("docker:x".into());
        let mut jvm = config("app", "java", &["-cp", "x", "Main"], None);
        jvm.kind = "application".into();
        let mut compound = config("all", "cargo", &["build"], None);
        compound.extras.compound = vec!["a".into()];
        let configs = vec![remote, jvm, compound];
        let roots = [root.as_path()];
        for line in ["cargo test", "java -cp x Main", "cargo build"] {
            assert!(matching_config(&configs, &roots, &root, &root, &words(line)).is_none(), "{line}");
        }
    }

    #[test]
    fn output_is_read_in_whole_characters() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("out");
        std::fs::write(&path, &"ok é".as_bytes()[..4]).unwrap();
        let (text, next, more) = read_from(&path, 0).unwrap();
        assert_eq!((text.as_str(), next, more), ("ok ", 3, true));
        std::fs::write(&path, "ok é\n").unwrap();
        let (text, next, more) = read_from(&path, 3).unwrap();
        assert_eq!((text.as_str(), next, more), ("é\n", 6, false));
    }
}
