//! Agent commands that run in the IDE: `<app exe> --agent-exec <tool> [args…]`.
//!
//! OpenIDEA puts a directory of small `sh` shims ([`install_shims`]) first on the `PATH` of the
//! agents it starts. A build, test or run command an agent types in its own shell (`cargo test`,
//! `pnpm build`…) reaches the shim, which hands it to this forwarder. The forwarder asks the
//! IDE's MCP server (`agent_exec`) to run it in the Run tool window, through the matching run
//! configuration when there is one, streams the run's output to its stdout and exits with the
//! run's exit code. Whatever goes wrong first (no IDE, a sandbox that refuses the connection, a
//! command that isn't routed, the setting off), it runs the real tool instead, with the same
//! arguments, stdin and exit code, as if the shim weren't there.

use crate::discovery::Discovery;
use serde_json::{Map, Value, json};
use std::ffi::{OsStr, OsString};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// The command-line flag that runs the executable as the forwarder.
pub const FLAG: &str = "--agent-exec";
/// The executable the shims hand commands to (the IDE's own).
pub const EXEC_ENV: &str = "OPENIDEA_AGENT_EXEC";
/// The agent's `PATH` before the shims were put first.
pub const REAL_PATH_ENV: &str = "OPENIDEA_AGENT_REAL_PATH";
/// The project the agent works for, which names the IDE's project to the MCP server.
pub const PROJECT_ENV: &str = "OPENIDEA_AGENT_PROJECT";
/// The directory of the shims.
pub const SHIMS_ENV: &str = "OPENIDEA_AGENT_SHIMS";
/// The name of the directory the shims live under (one subdirectory per app version). A `PATH`
/// entry under it is never searched for a real tool.
pub const SHIMS_DIR_NAME: &str = "openidea-agent-shims";
/// The script beside the shims that puts them back in front of `PATH` (see [`env_script`]).
pub const ENV_SCRIPT: &str = "openidea-agent-env.sh";
/// A `CLAUDE_ENV_FILE` of the user's own, which [`ENV_SCRIPT`] sources first.
pub const PREV_ENV_FILE_ENV: &str = "OPENIDEA_AGENT_PREV_CLAUDE_ENV_FILE";
/// What every shim says first, so the forwarder never takes one for the real tool.
const SHIM_MARKER: &str = "# openidea-agent-shim";

/// The tools the shims stand in for. Only some of their commands are routed ([`classify`]).
pub const ROUTED_TOOLS: &[&str] = &[
    "cargo", "dotnet", "go", "npm", "pnpm", "yarn", "bun", "mvn", "make", "just", "swift", "zig", "mix", "pytest",
    "curl", "wget", "http", "https", "xh",
];

/// Whether `tool` sends HTTP requests: one at the project's API is sent from the Endpoints window.
pub fn is_http_client(tool: &str) -> bool {
    tool_name(tool).is_some_and(|t| matches!(t, "curl" | "wget" | "http" | "https" | "xh"))
}

/// Whether an argument names an address of this machine, so the IDE is worth asking.
fn names_this_machine(args: &[String]) -> bool {
    args.iter()
        .any(|a| ["localhost", "127.0.0.1", "0.0.0.0", "[::1]"].iter().any(|h| a.contains(h)) || a.starts_with(':'))
}

/// Longest tab label made from a command.
const MAX_LABEL_CHARS: usize = 48;

/// Whether `args` (the process's, program name first) ask for the forwarder; then the command.
pub fn request(args: &[String]) -> Option<&[String]> {
    (args.get(1).map(String::as_str) == Some(FLAG)).then(|| &args[2..])
}

/// The name of a tool as the allow-list knows it: the file name, without `.exe` / `.cmd`.
fn tool_name(tool: &str) -> Option<&'static str> {
    let file = Path::new(tool).file_name()?.to_str()?;
    let lower = file.to_ascii_lowercase();
    let bare = [".exe", ".cmd", ".bat"].iter().find_map(|ext| lower.strip_suffix(ext)).unwrap_or(&lower);
    ROUTED_TOOLS.iter().find(|t| **t == bare).copied()
}

/// Options of `tool` that take the next argument as their value, before its subcommand.
fn value_options(tool: &str) -> &'static [&'static str] {
    match tool {
        "cargo" => &["-Z", "--config", "-C", "--color", "--explain"],
        "go" => &["-C"],
        "npm" | "pnpm" | "yarn" | "bun" => &["--prefix", "-C", "--dir", "--filter", "-F", "--cwd", "-w", "--workspace"],
        "mvn" => &[
            "-pl",
            "-f",
            "-s",
            "-gs",
            "-P",
            "-T",
            "-rf",
            "-l",
            "-b",
            "--projects",
            "--file",
            "--settings",
            "--global-settings",
            "--activate-profiles",
            "--threads",
            "--resume-from",
        ],
        "make" => &["-C", "-f", "-I", "-o", "-W", "--directory", "--file", "--include-dir"],
        "just" => &["-f", "--justfile", "-d", "--working-directory", "--color", "--shell"],
        _ => &[],
    }
}

/// The arguments of `tool` that aren't options (nor their values), in order.
fn positionals<'a>(tool: &str, args: &'a [String]) -> Vec<&'a str> {
    let takes_value = value_options(tool);
    let mut out = Vec::new();
    let mut i = 0;
    while i < args.len() {
        let a = args[i].as_str();
        if a == "--" {
            out.extend(args[i + 1..].iter().map(String::as_str));
            break;
        }
        if tool == "cargo" && a.starts_with('+') {
            i += 1;
            continue;
        }
        if a.starts_with('-') && a.len() > 1 {
            let numeric_next = args.get(i + 1).is_some_and(|n| n.chars().all(|c| c.is_ascii_digit()));
            let skip_value = takes_value.contains(&a) || (tool == "make" && matches!(a, "-j" | "-l") && numeric_next);
            i += if skip_value { 2 } else { 1 };
            continue;
        }
        out.push(a);
        i += 1;
    }
    out
}

/// Whether `tool args` is a build, test or run command the IDE runs for an agent: its label
/// (`cargo nextest`, `pnpm build`, `make check`…) when it is.
pub fn classify(tool: &str, args: &[String]) -> Option<String> {
    let tool = tool_name(tool)?;
    // Help and version requests answer at once: nothing to watch.
    if args.iter().any(|a| matches!(a.as_str(), "--help" | "-h" | "--version" | "-V")) {
        return None;
    }
    let words = positionals(tool, args);
    let first = words.first().copied();
    let sub = |allowed: &[&str]| first.filter(|s| allowed.contains(s)).map(|s| format!("{tool} {s}"));
    let label = match tool {
        "cargo" => {
            let s = match first? {
                "b" => "build",
                "t" => "test",
                "r" => "run",
                "c" => "check",
                s => s,
            };
            ["build", "test", "nextest", "run", "check", "clippy", "bench"].contains(&s).then(|| format!("cargo {s}"))
        }
        "dotnet" => sub(&["build", "test", "run", "watch"]),
        "go" => sub(&["build", "test", "run", "vet"]),
        "swift" => sub(&["build", "test", "run"]),
        "zig" => sub(&["build"]),
        "mix" => sub(&["test", "compile", "run"]),
        "npm" | "pnpm" | "yarn" | "bun" => match first? {
            s @ ("test" | "build" | "start" | "dev") => Some(format!("{tool} {s}")),
            "run" | "run-script" => words.get(1).map(|script| format!("{tool} {script}")),
            _ => None,
        },
        "mvn" => {
            let phases = ["compile", "test", "package", "verify", "install"];
            words.iter().any(|w| phases.contains(w)).then(|| format!("mvn {}", words.join(" ")))
        }
        "make" | "just" => Some(first.map_or_else(|| tool.to_owned(), |t| format!("{tool} {t}"))),
        "pytest" => Some("pytest".to_owned()),
        _ => None,
    }?;
    Some(if label.chars().count() > MAX_LABEL_CHARS {
        format!("{}…", label.chars().take(MAX_LABEL_CHARS - 1).collect::<String>())
    } else {
        label
    })
}

/// The shim script for `tool`: hands the command to the forwarder when the agent's environment
/// names it, else runs the real tool, found on `PATH` without any shim directory, so a shim
/// never runs itself.
pub fn shim_script(tool: &str) -> String {
    format!(
        r#"#!/bin/sh
{SHIM_MARKER}: generated by OpenIDEA for `{tool}`; rewritten when OpenIDEA updates.
if [ -n "${{{EXEC_ENV}:-}}" ] && [ -x "${EXEC_ENV}" ]; then
  exec "${EXEC_ENV}" {FLAG} {tool} "$@"
fi
rest=
IFS=:
for d in ${{PATH:-${{{REAL_PATH_ENV}:-}}}}; do
  case "$d" in
    */{SHIMS_DIR_NAME}|*/{SHIMS_DIR_NAME}/*) ;;
    *) rest="${{rest:+$rest:}}$d" ;;
  esac
done
unset IFS
PATH=$rest
export PATH
exec {tool} "$@"
"#
    )
}

/// The script an agent's shell sources before each command (Claude Code's `CLAUDE_ENV_FILE`).
/// Commands run in a login shell, whose profile can put the real tools first again (macOS
/// `path_helper` moves `/etc/paths.d` entries such as `/usr/local/share/dotnet` ahead of the
/// shims), so the shims go back in front. A `CLAUDE_ENV_FILE` the user had runs first.
pub fn env_script() -> String {
    format!(
        r#"# openidea-agent-env: generated by OpenIDEA; rewritten when OpenIDEA updates.
if [ -n "${{{PREV_ENV_FILE_ENV}:-}}" ] && [ -r "${PREV_ENV_FILE_ENV}" ]; then
  . "${PREV_ENV_FILE_ENV}"
fi
if [ -n "${{{SHIMS_ENV}:-}}" ] && [ -d "${SHIMS_ENV}" ]; then
  case "$PATH" in
    "${SHIMS_ENV}":*) ;;
    *) PATH="${SHIMS_ENV}:$PATH"; export PATH ;;
  esac
fi
"#
    )
}

/// Writes the shim of every tool of [`ROUTED_TOOLS`] into `dir` (made if missing), executable,
/// and [`env_script`] beside them, leaving those already as they should be.
pub fn install_shims(dir: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    for tool in ROUTED_TOOLS {
        write_if_changed(dir, tool, &shim_script(tool), true)?;
    }
    write_if_changed(dir, ENV_SCRIPT, &env_script(), false)
}

fn write_if_changed(dir: &Path, name: &str, content: &str, executable: bool) -> std::io::Result<()> {
    let path = dir.join(name);
    if std::fs::read_to_string(&path).is_ok_and(|s| s == content) && (!executable || is_executable(&path)) {
        return Ok(());
    }
    let temp = dir.join(format!(".{name}.{}", std::process::id()));
    std::fs::write(&temp, content)?;
    #[cfg(unix)]
    if executable {
        use std::os::unix::fs::PermissionsExt as _;
        std::fs::set_permissions(&temp, std::fs::Permissions::from_mode(0o755))?;
    }
    std::fs::rename(&temp, &path)
}

fn is_executable(path: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        std::fs::metadata(path).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    {
        path.is_file()
    }
}

/// Whether `dir` is a shim directory (or one under it).
pub fn is_shim_dir(dir: &Path) -> bool {
    dir.components().any(|c| c.as_os_str() == SHIMS_DIR_NAME)
        || std::env::var_os(SHIMS_ENV).is_some_and(|shims| !shims.is_empty() && Path::new(&shims) == dir)
}

/// `path` (a `PATH` value) without shim directories.
pub fn without_shims(path: &OsStr) -> OsString {
    let kept: Vec<PathBuf> =
        std::env::split_paths(path).filter(|d| !d.as_os_str().is_empty() && !is_shim_dir(d)).collect();
    std::env::join_paths(kept).unwrap_or_else(|_| path.to_owned())
}

/// The `PATH` the real tool runs with: the agent's, shims left out (the IDE's original when
/// that leaves nothing).
fn real_path() -> OsString {
    let path = without_shims(&std::env::var_os("PATH").unwrap_or_default());
    if !path.is_empty() {
        return path;
    }
    without_shims(&std::env::var_os(REAL_PATH_ENV).unwrap_or_default())
}

/// The real `tool` on `path`: not a shim, wherever one is.
fn find_real(tool: &str, path: &OsStr) -> Option<PathBuf> {
    if Path::new(tool).components().count() > 1 {
        return Some(PathBuf::from(tool));
    }
    #[cfg(windows)]
    let names = windows_names(tool);
    #[cfg(not(windows))]
    let names = [tool.to_owned()];
    std::env::split_paths(path)
        .filter(|d| !d.as_os_str().is_empty() && !is_shim_dir(d))
        .find_map(|dir| names.iter().map(|n| dir.join(n)).find(|c| is_executable(c) && !is_shim_file(c)))
}

#[cfg(windows)]
fn windows_names(tool: &str) -> Vec<String> {
    let mut names = vec![tool.to_owned()];
    names.extend([".exe", ".cmd", ".bat"].iter().map(|e| format!("{tool}{e}")));
    names
}

fn is_shim_file(path: &Path) -> bool {
    use std::io::Read as _;
    let mut head = [0u8; 128];
    let Ok(mut file) = std::fs::File::open(path) else { return false };
    let n = file.read(&mut head).unwrap_or(0);
    String::from_utf8_lossy(&head[..n]).contains(SHIM_MARKER)
}

/// Runs the real `tool` in place of this process (Unix), or as a child whose exit code this
/// process takes. Returns only when that fails, or with the child's code.
fn run_real(tool: &str, args: &[String]) -> i32 {
    let path = real_path();
    let Some(exe) = find_real(tool, &path) else {
        eprintln!("{tool}: command not found");
        return 127;
    };
    let mut cmd = std::process::Command::new(&exe);
    cmd.args(args).env("PATH", &path);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt as _;
        let err = cmd.arg0(tool).exec();
        eprintln!("{tool}: {err}");
        126
    }
    #[cfg(not(unix))]
    match cmd.status() {
        Ok(status) => status.code().unwrap_or(1),
        Err(err) => {
            eprintln!("{tool}: {err}");
            126
        }
    }
}

/// The forwarder: `command` is the tool and its arguments. Returns the exit code.
pub fn run(discovery: &Path, command: &[String]) -> i32 {
    let Some((tool, args)) = command.split_first() else {
        eprintln!("openidea {FLAG}: no command");
        return 2;
    };
    match forward(discovery, tool, args) {
        Some(code) => code,
        None => run_real(tool, args),
    }
}

/// The environment the command runs with in the IDE: the agent shell's, without OpenIDEA's own
/// variables and the shims (the IDE keeps only what differs from its own).
fn forwarded_env() -> Map<String, Value> {
    std::env::vars()
        .filter(|(k, _)| !k.starts_with("OPENIDEA_"))
        .map(|(k, v)| {
            if k == "PATH" {
                let path = without_shims(OsStr::new(&v));
                (k, Value::String(path.to_string_lossy().into_owned()))
            } else {
                (k, Value::String(v))
            }
        })
        .collect()
}

/// How often the run's output is fetched.
const POLL: Duration = Duration::from_millis(150);
/// How long the IDE has to start the run.
const START_WAIT: Duration = Duration::from_secs(60);
/// How long one status call may take.
const STATUS_WAIT: Duration = Duration::from_secs(10);
/// Failed status calls in a row after which the IDE is taken for gone.
const MAX_FAILURES: u32 = 40;
/// How long a run stopped on a signal has to end.
const STOP_WAIT: Duration = Duration::from_secs(15);
/// How long after the run ended its last output is read again: it can arrive after the exit.
const LAST_OUTPUT_GRACE: Duration = Duration::from_millis(300);

/// `None` when the command isn't run in the IDE (the caller runs the real tool), else the exit code.
fn forward(discovery: &Path, tool: &str, args: &[String]) -> Option<i32> {
    if is_http_client(tool) {
        names_this_machine(args).then_some(())?;
    } else {
        classify(tool, args)?;
    }
    // Only an agent session OpenIDEA started (which the nonce proves) has commands routed.
    std::env::var(crate::SESSION_NONCE_ENV).ok().filter(|n| !n.trim().is_empty())?;
    let cwd = std::env::current_dir().ok()?;
    let project = std::env::var_os(PROJECT_ENV).filter(|p| !p.is_empty()).map_or_else(|| cwd.clone(), PathBuf::from);
    let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build().ok()?;
    let mut command = vec![tool.to_owned()];
    command.extend(args.iter().cloned());
    let arguments = json!({
        "command": command,
        "workingDirectory": cwd.to_string_lossy(),
        "env": forwarded_env(),
    });
    runtime.block_on(follow(discovery, &project, arguments))
}

/// A connection to the server that took the command.
struct Server {
    info: Discovery,
    project: PathBuf,
    scope: String,
}

impl Server {
    async fn call(&self, tool: &str, arguments: Value, wait: Duration) -> Result<Value, String> {
        let message = json!({
            "jsonrpc": "2.0",
            "id": own_id(),
            "method": "tools/call",
            "params": { "name": tool, "arguments": arguments },
        });
        match tokio::time::timeout(wait, call_tool(&self.info, &self.project, &message, &self.scope)).await {
            Ok(result) => result.map_err(|(_, e)| e),
            Err(_) => Err(format!("{tool} timed out")),
        }
    }
}

fn own_id() -> String {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    format!("agent-exec-{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed))
}

/// Calls the tool of `message` on `info`: its structured result, or the error code (when the
/// server gave one) and message.
async fn call_tool(
    info: &Discovery,
    project: &Path,
    message: &Value,
    scope: &str,
) -> Result<Value, (Option<i64>, String)> {
    let (sent, mut received) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let answer = crate::stdio::post_one(info, project, message, scope, &sent).await.map_err(|e| (None, e))?;
    let reply = match answer {
        crate::stdio::Answer::Body(_, body) => {
            serde_json::from_slice::<Value>(&body).map_err(|_| (None, String::from_utf8_lossy(&body).into_owned()))?
        }
        crate::stdio::Answer::Streamed { .. } => {
            drop(sent);
            let mut reply = None;
            while let Some(m) = received.recv().await {
                if m.get("method").is_none() {
                    reply = Some(m);
                }
            }
            reply.ok_or_else(|| (None, "OpenIDEA's answer ended early".to_owned()))?
        }
    };
    if let Some(error) = reply.get("error") {
        let message = error.get("message").and_then(Value::as_str).unwrap_or("error").to_owned();
        return Err((error.get("code").and_then(Value::as_i64), message));
    }
    let result = reply.get("result").ok_or_else(|| (None, "no result".to_owned()))?;
    let text = result.pointer("/content/0/text").and_then(Value::as_str).unwrap_or_default();
    if result.get("isError").and_then(Value::as_bool) == Some(true) {
        return Err((None, text.to_owned()));
    }
    Ok(result.get("structuredContent").cloned().unwrap_or_else(|| serde_json::from_str(text).unwrap_or(Value::Null)))
}

/// Asks the servers in the discovery file, in turn, to run the command; follows it on the one
/// that took it. `None` when none did.
async fn follow(discovery: &Path, project: &Path, arguments: Value) -> Option<i32> {
    let scope = crate::server::new_token().ok()?;
    let message = json!({
        "jsonrpc": "2.0",
        "id": own_id(),
        "method": "tools/call",
        "params": { "name": "agent_exec", "arguments": arguments },
    });
    let mut taken = None;
    for info in Discovery::candidates(discovery) {
        match tokio::time::timeout(START_WAIT, call_tool(&info, project, &message, &scope)).await {
            Ok(Ok(started)) => {
                taken = Some((info, started));
                break;
            }
            // Another server may serve the project.
            Ok(Err((Some(crate::protocol::NOT_OPEN), _))) => continue,
            Ok(Err(_)) | Err(_) => return None,
        }
    }
    let (info, started) = taken?;
    if started.get("routed").and_then(Value::as_bool) != Some(true) {
        return None;
    }
    // Answered at once: a request sent from the Endpoints window.
    if let Some(code) = started.get("exitCode").and_then(Value::as_i64) {
        if let Some(error) = started.get("error").and_then(Value::as_str) {
            eprintln!("{error}");
        }
        use std::io::Write as _;
        let output = started.get("output").and_then(Value::as_str).unwrap_or_default();
        let _ = std::io::stdout().write_all(output.as_bytes());
        return Some(i32::try_from(code).unwrap_or(1));
    }
    let server = Server { info, project: project.to_owned(), scope };
    let target = match (started.get("runId"), started.get("name")) {
        (Some(id @ Value::Number(_)), _) => json!({ "runId": id }),
        (_, Some(name @ Value::String(_))) => json!({ "name": name }),
        _ => return Some(1),
    };
    let start = started.get("offset").and_then(Value::as_u64).unwrap_or(0);
    Some(stream(&server, target, start).await)
}

/// What ended the forwarder's wait for the run, besides the run.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Interrupted {
    Signal(i32),
    /// Stdout closed (`| head`).
    Pipe,
}

/// Streams the run's output to stdout until it ends; its exit code.
async fn stream(server: &Server, target: Value, start: u64) -> i32 {
    let mut offset = start;
    let mut failures = 0;
    let mut interrupted: Option<Interrupted> = None;
    let mut stop_deadline = None;
    let mut ended_seen = false;
    let mut signals = Signals::new();
    let mut stdout = std::io::stdout();
    loop {
        let mut arguments = target.clone();
        arguments["offset"] = offset.into();
        arguments["start"] = start.into();
        let status = match server.call("agent_exec_status", arguments, STATUS_WAIT).await {
            Ok(status) => {
                failures = 0;
                status
            }
            Err(e) => {
                failures += 1;
                if failures >= MAX_FAILURES {
                    eprintln!("openidea: lost track of the run in OpenIDEA: {e}");
                    return 1;
                }
                tokio::time::sleep(POLL).await;
                continue;
            }
        };
        if let Some(text) = status.get("output").and_then(Value::as_str)
            && !text.is_empty()
            && interrupted != Some(Interrupted::Pipe)
            && (stdout.write_all(text.as_bytes()).is_err() || stdout.flush().is_err())
        {
            interrupted = Some(Interrupted::Pipe);
            let _ = server.call("agent_exec_stop", target.clone(), STATUS_WAIT).await;
            stop_deadline = Some(tokio::time::Instant::now() + STOP_WAIT);
        }
        offset = status.get("nextOffset").and_then(Value::as_u64).unwrap_or(offset);
        let more = status.get("more").and_then(Value::as_bool) == Some(true);
        let running = status.get("running").and_then(Value::as_bool) == Some(true);
        if !running && !more && !ended_seen {
            ended_seen = true;
            tokio::time::sleep(LAST_OUTPUT_GRACE).await;
            continue;
        }
        if !running && !more {
            if status.get("stoppedByUser").and_then(Value::as_bool) == Some(true) {
                eprintln!("stopped by the user in OpenIDEA");
                return 130;
            }
            return match interrupted {
                Some(Interrupted::Signal(code)) => code,
                Some(Interrupted::Pipe) => 141,
                None => status.get("exitCode").and_then(Value::as_i64).map_or(1, |c| c as i32),
            };
        }
        if more {
            continue;
        }
        if stop_deadline.is_some_and(|d| tokio::time::Instant::now() >= d) {
            return match interrupted {
                Some(Interrupted::Signal(code)) => code,
                _ => 141,
            };
        }
        tokio::select! {
            _ = tokio::time::sleep(POLL) => {}
            code = signals.next(), if interrupted.is_none() => {
                interrupted = Some(Interrupted::Signal(code));
                let _ = server.call("agent_exec_stop", target.clone(), STATUS_WAIT).await;
                stop_deadline = Some(tokio::time::Instant::now() + STOP_WAIT);
            }
        }
    }
}

/// SIGINT, SIGTERM and SIGHUP, as the exit code a shell gives a process they ended.
struct Signals {
    #[cfg(unix)]
    streams: Vec<(tokio::signal::unix::Signal, i32)>,
}

impl Signals {
    fn new() -> Self {
        #[cfg(unix)]
        {
            use tokio::signal::unix::{SignalKind, signal};
            let kinds = [(SignalKind::interrupt(), 130), (SignalKind::terminate(), 143), (SignalKind::hangup(), 129)];
            Self { streams: kinds.into_iter().filter_map(|(k, code)| signal(k).ok().map(|s| (s, code))).collect() }
        }
        #[cfg(not(unix))]
        Self {}
    }

    async fn next(&mut self) -> i32 {
        #[cfg(unix)]
        {
            if self.streams.is_empty() {
                return std::future::pending().await;
            }
            let futures = self.streams.iter_mut().map(|(s, code)| {
                let code = *code;
                Box::pin(async move {
                    s.recv().await;
                    code
                })
            });
            futures_select_all(futures).await
        }
        #[cfg(not(unix))]
        {
            let _ = tokio::signal::ctrl_c().await;
            130
        }
    }
}

/// The value of whichever future finishes first.
#[cfg(unix)]
async fn futures_select_all<F: std::future::Future<Output = i32> + Unpin>(futures: impl Iterator<Item = F>) -> i32 {
    let mut futures: Vec<F> = futures.collect();
    std::future::poll_fn(move |cx| {
        for f in futures.iter_mut() {
            if let std::task::Poll::Ready(v) = std::pin::Pin::new(f).poll(cx) {
                return std::task::Poll::Ready(v);
            }
        }
        std::task::Poll::Pending
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn classified(line: &str) -> Option<String> {
        let words: Vec<String> = line.split_whitespace().map(str::to_owned).collect();
        classify(&words[0], &words[1..])
    }

    #[test]
    fn builds_tests_and_runs_are_routed() {
        assert_eq!(classified("cargo test -p ide-mcp").as_deref(), Some("cargo test"));
        assert_eq!(classified("cargo +nightly nextest run").as_deref(), Some("cargo nextest"));
        assert_eq!(classified("cargo -Z unstable-options b").as_deref(), Some("cargo build"));
        assert_eq!(classified("/usr/local/bin/cargo clippy --all-targets").as_deref(), Some("cargo clippy"));
        assert_eq!(classified("dotnet watch run").as_deref(), Some("dotnet watch"));
        assert_eq!(classified("go -C sub test ./...").as_deref(), Some("go test"));
        assert_eq!(classified("pnpm --filter web build").as_deref(), Some("pnpm build"));
        assert_eq!(classified("npm run lint -- --fix").as_deref(), Some("npm lint"));
        assert_eq!(classified("bun test").as_deref(), Some("bun test"));
        assert_eq!(classified("mvn -q clean install").as_deref(), Some("mvn clean install"));
        assert_eq!(classified("make -j 8 check").as_deref(), Some("make check"));
        assert_eq!(classified("make").as_deref(), Some("make"));
        assert_eq!(classified("just -f x.just e2e").as_deref(), Some("just e2e"));
        assert_eq!(classified("swift build").as_deref(), Some("swift build"));
        assert_eq!(classified("zig build test").as_deref(), Some("zig build"));
        assert_eq!(classified("mix test").as_deref(), Some("mix test"));
        assert_eq!(classified("pytest -k slow tests/").as_deref(), Some("pytest"));
        assert_eq!(classified("cargo.exe test").as_deref(), Some("cargo test"));
    }

    #[test]
    fn other_commands_are_not() {
        for line in [
            "cargo add serde",
            "cargo fmt --all",
            "cargo --version",
            "cargo test --help",
            "npm install",
            "npm run",
            "pnpm exec vitest",
            "yarn",
            "go mod tidy",
            "mvn clean",
            "zig fmt .",
            "dotnet restore",
            "git status",
            "cargo",
        ] {
            assert_eq!(classified(line), None, "{line}");
        }
    }

    #[test]
    fn long_labels_are_cut() {
        let label = classified(&format!("npm run {}", "x".repeat(80))).unwrap();
        assert_eq!(label.chars().count(), MAX_LABEL_CHARS);
        assert!(label.ends_with('…'));
    }

    #[test]
    fn the_flag_comes_first() {
        let args = |a: &[&str]| a.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>();
        assert_eq!(request(&args(&["openidea", FLAG, "cargo", "test"])), Some(&args(&["cargo", "test"])[..]));
        assert_eq!(request(&args(&["openidea", "x", FLAG])), None);
    }

    #[test]
    fn shims_hand_over_or_run_the_real_tool_without_themselves() {
        let script = shim_script("cargo");
        assert!(script.starts_with("#!/bin/sh\n# openidea-agent-shim"));
        assert!(script.contains(r#"exec "$OPENIDEA_AGENT_EXEC" --agent-exec cargo "$@""#));
        assert!(script.contains(&format!("*/{SHIMS_DIR_NAME}|*/{SHIMS_DIR_NAME}/*) ;;")));
        assert!(script.trim_end().ends_with(r#"exec cargo "$@""#));
    }

    #[test]
    fn shim_directories_are_left_out_of_path() {
        let path = std::env::join_paths([
            PathBuf::from("/a/bin"),
            PathBuf::from(format!("/data/{SHIMS_DIR_NAME}/0.1.0")),
            PathBuf::from("/b/bin"),
        ])
        .unwrap();
        let kept: Vec<PathBuf> = std::env::split_paths(&without_shims(&path)).collect();
        assert_eq!(kept, [PathBuf::from("/a/bin"), PathBuf::from("/b/bin")]);
    }

    #[cfg(unix)]
    #[test]
    fn the_env_script_puts_the_shims_back_in_front_after_a_login_profile() {
        let dir = tempfile::tempdir().unwrap();
        let shims = dir.path().join(SHIMS_DIR_NAME).join("1.0");
        install_shims(&shims).unwrap();
        let prev = dir.path().join("mine.sh");
        std::fs::write(&prev, "MINE=1; export MINE\n").unwrap();
        // As path_helper leaves it: the system's directories first, the shims after them.
        let path = format!("/usr/local/share/dotnet:/usr/bin:/bin:{}", shims.display());
        let out = std::process::Command::new("/bin/sh")
            .arg("-c")
            .arg(format!(
                ". '{}'; . '{}'; printf '%s|%s' \"$PATH\" \"$MINE\"",
                shims.join(ENV_SCRIPT).display(),
                shims.join(ENV_SCRIPT).display()
            ))
            .env("PATH", &path)
            .env(SHIMS_ENV, &shims)
            .env(PREV_ENV_FILE_ENV, &prev)
            .output()
            .unwrap();
        let out = String::from_utf8(out.stdout).unwrap();
        // Sourced twice, the shims are put first once.
        assert_eq!(out, format!("{}:{path}|1", shims.display()));
    }

    #[cfg(unix)]
    #[test]
    fn shims_are_installed_once_and_never_found_as_the_real_tool() {
        let dir = tempfile::tempdir().unwrap();
        let shims = dir.path().join(SHIMS_DIR_NAME).join("1.0");
        install_shims(&shims).unwrap();
        install_shims(&shims).unwrap();
        for tool in ROUTED_TOOLS {
            assert!(is_executable(&shims.join(tool)), "{tool}");
            assert!(is_shim_file(&shims.join(tool)));
        }
        // A copy of a shim elsewhere on PATH is skipped too.
        let elsewhere = dir.path().join("bin");
        std::fs::create_dir_all(&elsewhere).unwrap();
        std::fs::copy(shims.join("make"), elsewhere.join("make")).unwrap();
        let real = dir.path().join("real");
        std::fs::create_dir_all(&real).unwrap();
        std::fs::copy(shims.join("make"), real.join("make")).unwrap();
        std::fs::write(real.join("make"), "#!/bin/sh\necho real\n").unwrap();
        let path = std::env::join_paths([&shims, &elsewhere, &real]).unwrap();
        assert_eq!(find_real("make", &path), Some(real.join("make")));
    }

    #[cfg(unix)]
    #[test]
    fn a_shim_without_the_forwarder_runs_the_real_tool() {
        let dir = tempfile::tempdir().unwrap();
        let shims = dir.path().join(SHIMS_DIR_NAME).join("1.0");
        install_shims(&shims).unwrap();
        let real = dir.path().join("real");
        std::fs::create_dir_all(&real).unwrap();
        let tool = real.join("make");
        std::fs::write(&tool, "#!/bin/sh\necho \"real $*\"\nexit 3\n").unwrap();
        use std::os::unix::fs::PermissionsExt as _;
        std::fs::set_permissions(&tool, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = std::env::join_paths([&shims, &real, &PathBuf::from("/usr/bin"), &PathBuf::from("/bin")]).unwrap();
        let out = std::process::Command::new(shims.join("make"))
            .arg("check")
            .env("PATH", &path)
            .env_remove(EXEC_ENV)
            .output()
            .unwrap();
        assert_eq!(String::from_utf8_lossy(&out.stdout), "real check\n");
        assert_eq!(out.status.code(), Some(3));
    }
}
