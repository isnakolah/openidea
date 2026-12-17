//! `terminal_run` and `terminal_read`: commands an agent session types into a Terminal tab of
//! its own, named for the session, where the user watches them and can type too. The shell's
//! integration marks where each command starts and ends and carries its exit status, so the
//! call returns the command's output and exit code. Commands go through the same git guard
//! and watch as `run_command`.

use crate::Host;
use crate::mcp::run::{agent::clean_output, git_guard, git_watch};
use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use ide_core::{IdeError, IdeResult, TerminalId};
use parking_lot::Mutex;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};
use tokio::sync::Notify;

pub fn tools() -> Vec<Tool> {
    vec![terminal_run(), terminal_read()]
}

const DEFAULT_WAIT_SECS: u64 = 60;
/// Below Claude Code's own MCP tool timeout: a longer command keeps running and
/// `terminal_read` follows it.
const MAX_WAIT_SECS: u64 = 120;
/// How long a new shell may take to draw its first prompt.
const PROMPT_WAIT: Duration = Duration::from_secs(15);
/// Characters of output a result carries, the last ones; `truncated` tells the rest was cut.
const MAX_OUTPUT_CHARS: usize = 20_000;
/// Raw output kept per command and for the tab's log, the last of it.
const KEEP_BYTES: usize = 256 * 1024;

/// Agent terminals by project root and session.
type Terminals = HashMap<(PathBuf, String), Arc<AgentTerminal>>;

/// The terminal of each agent session.
static TERMINALS: LazyLock<Mutex<Terminals>> = LazyLock::new(Default::default);

struct AgentTerminal {
    id: TerminalId,
    /// The tab's name: the session's title.
    title: String,
    root: PathBuf,
    /// The directory the last command was typed in: a command elsewhere `cd`s first.
    dir: Mutex<PathBuf>,
    state: Arc<Mutex<Tap>>,
    changed: Arc<Notify>,
}

/// What the terminal printed, read as it prints it.
#[derive(Default)]
struct Tap {
    marks: Marks,
    /// The tab's output, its last [`KEEP_BYTES`].
    log: String,
    log_cut: bool,
    /// The shell drew its prompt and waits for a command line.
    at_prompt: bool,
    /// A command line runs (the user's too), between its start and end marks.
    running: bool,
    last_exit: Option<i32>,
    /// The command `terminal_run` typed, until the next one.
    command: Option<Typed>,
}

#[derive(Default)]
struct Typed {
    started: bool,
    output: String,
    cut: bool,
    /// Set when it ended: its exit status (`None` inside when the shell reported none).
    ended: Option<Option<i32>>,
}

impl Tap {
    fn feed(&mut self, chunk: &str) {
        let mut pieces = Vec::new();
        self.marks.feed(chunk, |p| pieces.push(p));
        for piece in pieces {
            match piece {
                Piece::Text(text) => {
                    push_kept(&mut self.log, &mut self.log_cut, &text);
                    if let Some(typed) = self.command.as_mut().filter(|t| t.started && t.ended.is_none()) {
                        push_kept(&mut typed.output, &mut typed.cut, &text);
                    }
                }
                Piece::Mark(Mark::PromptEnd) => self.at_prompt = true,
                Piece::Mark(Mark::CommandStart) => {
                    self.at_prompt = false;
                    self.running = true;
                    if let Some(typed) = self.command.as_mut().filter(|t| !t.started) {
                        typed.started = true;
                    }
                }
                Piece::Mark(Mark::CommandEnd(status)) => {
                    // Each prompt reports the last status, also the first one, before any command.
                    if !self.running {
                        continue;
                    }
                    self.running = false;
                    self.last_exit = status;
                    if let Some(typed) = self.command.as_mut().filter(|t| t.started && t.ended.is_none()) {
                        typed.ended = Some(status);
                    }
                }
            }
        }
    }
}

fn push_kept(buffer: &mut String, cut: &mut bool, text: &str) {
    buffer.push_str(text);
    if buffer.len() > KEEP_BYTES * 2 {
        let mut from = buffer.len() - KEEP_BYTES;
        while !buffer.is_char_boundary(from) {
            from += 1;
        }
        buffer.drain(..from);
        *cut = true;
    }
}

/// The last [`MAX_OUTPUT_CHARS`] of `raw` as text, and whether anything was cut.
fn shown(raw: &str, cut: bool) -> (String, bool) {
    let text = clean_output(raw);
    let count = text.chars().count();
    if count <= MAX_OUTPUT_CHARS {
        return (text, cut);
    }
    (text.chars().skip(count - MAX_OUTPUT_CHARS).collect(), true)
}

#[derive(Debug, PartialEq)]
enum Mark {
    /// OSC 133;B: the prompt is drawn, the command line starts.
    PromptEnd,
    /// OSC 133;C: the command line runs.
    CommandStart,
    /// OSC 133;D[;status]: it ended.
    CommandEnd(Option<i32>),
}

#[derive(Debug, PartialEq)]
enum Piece {
    Text(String),
    Mark(Mark),
}

/// Splits terminal output into text and shell-integration marks; other OSC sequences (the
/// working directory, titles) are dropped. A sequence split between chunks is kept for the next.
#[derive(Default)]
struct Marks {
    scan: Scan,
    osc: String,
}

#[derive(Default, Clone, Copy, PartialEq)]
enum Scan {
    #[default]
    Text,
    Esc,
    Osc,
    OscEsc,
}

impl Marks {
    fn feed(&mut self, chunk: &str, mut on: impl FnMut(Piece)) {
        let mut text = String::new();
        for c in chunk.chars() {
            match self.scan {
                Scan::Text if c == '\x1b' => self.scan = Scan::Esc,
                Scan::Text => text.push(c),
                Scan::Esc if c == ']' => {
                    self.scan = Scan::Osc;
                    self.osc.clear();
                }
                Scan::Esc if c == '\x1b' => text.push(c),
                Scan::Esc => {
                    text.push('\x1b');
                    text.push(c);
                    self.scan = Scan::Text;
                }
                Scan::Osc if c == '\x07' => self.end(&mut text, &mut on),
                Scan::Osc if c == '\x1b' => self.scan = Scan::OscEsc,
                Scan::Osc => {
                    if self.osc.len() < 4096 {
                        self.osc.push(c);
                    }
                }
                // ESC \ ends it; any other ESC does too, and starts what follows.
                Scan::OscEsc => {
                    self.end(&mut text, &mut on);
                    if c == ']' {
                        self.scan = Scan::Osc;
                        self.osc.clear();
                    } else if c != '\\' {
                        text.push('\x1b');
                        text.push(c);
                    }
                }
            }
        }
        if !text.is_empty() {
            on(Piece::Text(text));
        }
    }

    fn end(&mut self, text: &mut String, on: &mut impl FnMut(Piece)) {
        self.scan = Scan::Text;
        let mark = match self.osc.strip_prefix("133;") {
            Some("B") => Some(Mark::PromptEnd),
            Some("C") => Some(Mark::CommandStart),
            Some(rest) if rest == "D" || rest.starts_with("D;") => {
                Some(Mark::CommandEnd(rest.get(2..).and_then(|s| s.trim().parse().ok())))
            }
            _ => None,
        };
        if let Some(mark) = mark {
            if !text.is_empty() {
                on(Piece::Text(std::mem::take(text)));
            }
            on(Piece::Mark(mark));
        }
    }
}

/// Whose terminal `call` uses: its session's, or its client's.
fn owner(call: &Call) -> (PathBuf, String, String) {
    let root = call.root().to_path_buf();
    match call.caller_session.as_ref() {
        Some(s) => {
            let title = s.title.trim();
            (root, s.task_id.clone(), if title.is_empty() { s.provider.clone() } else { title.to_owned() })
        }
        None => (root, format!("client:{}", call.client), call.client.clone()),
    }
}

/// The shells whose integration marks commands.
fn integrated(shell: &str) -> bool {
    let name = Path::new(shell).file_stem().and_then(|n| n.to_str()).unwrap_or_default().to_ascii_lowercase();
    matches!(name.as_str(), "zsh" | "bash" | "fish")
}

/// `text` quoted for zsh, bash and fish.
fn quoted(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

/// The session's terminal, started (and shown as its tab) when it has none or it exited.
async fn terminal(call: &Call, cwd: &Path) -> IdeResult<Arc<AgentTerminal>> {
    let (root, key, title) = owner(call);
    let host = call.host();
    let existing = TERMINALS.lock().get(&(root.clone(), key.clone())).cloned();
    if let Some(term) = existing.filter(|t| !host.terminals.has_exited(t.id)) {
        return Ok(term);
    }
    let settings = call.project().settings.effective().terminal;
    let (shell, args) = ide_terminal::resolve_shell(Some(settings.shell_path.as_str()), &[]);
    if !integrated(&shell) {
        return Err(IdeError::invalid(format!(
            "terminal_run needs zsh, bash or fish as the terminal's shell (Settings › Tools › Terminal); it is {shell}. \
             Use run_command instead."
        )));
    }
    let mut env: Vec<(String, String)> = settings.env.into_iter().collect();
    git_guard::guard_env(call, &mut env).await?;
    let options = ide_terminal::TerminalOptions {
        cwd: cwd.to_path_buf().into(),
        shell: Some(shell),
        args,
        env: env.into_iter().collect(),
        cols: 120,
        rows: 30,
        shell_integration: true,
        use_project_sdks: false,
    };
    let window = call.window();
    let info = host.terminals.spawn(
        options,
        (host.terminal_key(window), host.owner_window(window).to_owned()),
        host.window_sink(window),
        // The tab attaches and replays the scrollback; until then only the tap reads it.
        Box::new(|_| {}),
        None,
    )?;
    let state = Arc::new(Mutex::new(Tap::default()));
    let changed = Arc::new(Notify::new());
    let (s, n) = (state.clone(), changed.clone());
    host.terminals.tap(
        info.id,
        Box::new(move |chunk| {
            s.lock().feed(chunk);
            n.notify_waiters();
        }),
    )?;
    let term =
        Arc::new(AgentTerminal { id: info.id, title, root: root.clone(), dir: Mutex::new(cwd.into()), state, changed });
    TERMINALS.lock().insert((root, key), term.clone());
    Ok(term)
}

/// Waits until `done` holds for the terminal's tap, the terminal exits, `deadline` passes or
/// the call is cancelled; returns whether `done` held.
async fn wait_until(
    call: &Call,
    host: &Host,
    term: &AgentTerminal,
    deadline: Instant,
    done: impl Fn(&Tap) -> bool,
) -> IdeResult<bool> {
    loop {
        let notified = term.changed.notified();
        if done(&term.state.lock()) {
            return Ok(true);
        }
        if host.terminals.has_exited(term.id) {
            return Ok(false);
        }
        let now = Instant::now();
        if now >= deadline {
            return Ok(false);
        }
        let step = (deadline - now).min(Duration::from_millis(250));
        tokio::select! {
            () = notified => {}
            () = tokio::time::sleep(step) => {}
            () = call.cancel.cancelled() => return Err(IdeError::cancelled()),
        }
    }
}

fn terminal_run() -> Tool {
    Tool::new(
        "terminal_run",
        &format!(
            "Types a shell command line into this session's own tab of OpenIDEA's Terminal tool window (named for \
the session, started on first use; the user sees it and can type into it too) and waits up to `waitSeconds` (default \
{DEFAULT_WAIT_SECS}, at most {MAX_WAIT_SECS}) for it to finish. Returns its `exitCode` and `output` (the last \
{MAX_OUTPUT_CHARS} characters; `truncated` when cut). A command still running then keeps running: `terminal_read` \
follows it. The shell stays between calls, so `export`, `source` and activated environments carry over. Use it for \
short commands whose environment matters or that the user may want to continue in by hand; use run_command for \
servers, watchers and long builds, and run_tests for tests."
        ),
        |call| async move {
            call.needs_window()?;
            let command = call.str("command")?;
            let command = command.trim();
            if command.is_empty() {
                return Err(IdeError::invalid("command must not be empty"));
            }
            if command.contains(['\n', '\r']) {
                return Err(IdeError::invalid("command must be one line: join commands with && or ;"));
            }
            let base = crate::mcp::run::exec::caller_worktree(&call).unwrap_or_else(|| call.root().to_path_buf());
            let cwd = match call.opt_str("cwd")?.filter(|d| !d.trim().is_empty()) {
                Some(dir) => {
                    let path = call.resolve_inside(&dir)?;
                    if !path.is_dir() {
                        return Err(IdeError::not_found(format!("cwd {dir} is not a directory")));
                    }
                    path
                }
                None => base.clone(),
            };
            let wait = match call.opt_i64("waitSeconds")? {
                None => DEFAULT_WAIT_SECS,
                Some(s) if s < 0 => return Err(IdeError::invalid("waitSeconds must not be negative")),
                Some(s) => (s as u64).min(MAX_WAIT_SECS),
            };
            git_guard::refuse_git_writes(&call, command, Some(&cwd)).await?;
            if let Some(sent) = crate::mcp::api::instead(&call, command).await? {
                return Output::json(sent);
            }
            let shown_cwd = match call.display(&cwd) {
                s if s.is_empty() => ".".to_owned(),
                s => s,
            };
            call.confirm(&format!("Run {command} in the terminal"), Some(format!("{command}\n\nWorking directory: {shown_cwd}")))
                .await?;
            let host = call.host();
            let term = terminal(&call, &base).await?;
            {
                let tap = term.state.lock();
                if tap.running {
                    return Err(IdeError::invalid(format!(
                        "The terminal '{}' is still running a command: terminal_read shows it. Wait for it, or ask \
                         the user to stop it.",
                        term.title
                    )));
                }
            }
            call.ask(ide_core::event::McpUiRequest::ShowTerminal {
                terminal: term.id,
                title: term.title.clone(),
                cwd: base.clone().into(),
            })
            .await?;
            if !wait_until(&call, &host, &term, Instant::now() + PROMPT_WAIT, |t| t.at_prompt).await? {
                return Err(IdeError::invalid(format!(
                    "The terminal '{}' didn't show a prompt: its shell may be stuck or waiting for input. terminal_read \
                     shows it.",
                    term.title
                )));
            }
            let line = {
                let mut dir = term.dir.lock();
                if *dir == cwd {
                    command.to_owned()
                } else {
                    *dir = cwd.clone();
                    format!("cd -- {} && {command}", quoted(&cwd.to_string_lossy()))
                }
            };
            let watching = git_watch::begin(&call).await?;
            {
                let mut tap = term.state.lock();
                tap.command = Some(Typed::default());
                tap.at_prompt = false;
            }
            host.terminals.write(term.id, &format!("{line}\r"))?;
            if let Some(watching) = watching {
                let (state, h, id) = (term.state.clone(), host.clone(), term.id);
                watching.running(move || {
                    !h.terminals.has_exited(id) && state.lock().command.as_ref().is_some_and(|t| t.ended.is_none())
                });
            }
            let deadline = Instant::now() + Duration::from_secs(wait);
            wait_until(&call, &host, &term, deadline, |t| t.command.as_ref().is_some_and(|c| c.ended.is_some()))
                .await?;
            let tap = term.state.lock();
            let typed = tap.command.as_ref();
            let (output, truncated) = shown(typed.map_or("", |t| t.output.as_str()), typed.is_some_and(|t| t.cut));
            let mut out = json!({ "terminal": term.title, "output": output, "truncated": truncated });
            match typed.and_then(|t| t.ended) {
                Some(status) => {
                    out["status"] = "exited".into();
                    out["exitCode"] = status.map_or(Value::Null, Value::from);
                }
                None if host.terminals.has_exited(term.id) => {
                    out["status"] = "terminalClosed".into();
                    out["note"] = "The terminal closed before the command finished (the user may have closed it).".into();
                }
                None => {
                    out["status"] = "running".into();
                    out["note"] = format!("Still running after {wait} s: terminal_read follows it.").into();
                }
            }
            Output::json(out)
        },
    )
    .write()
    .param(Param::required("command", ParamType::String, "One shell command line, e.g. `npm install` or `make lint`"))
    .param(Param::optional(
        "cwd",
        ParamType::String,
        "Directory inside the project to run in, relative to the project root; default: the session's working directory",
    ))
    .param(Param::optional(
        "waitSeconds",
        ParamType::Integer,
        "Seconds to wait for the command to finish (0 returns once it is typed); it keeps running after",
    ))
}

fn terminal_read() -> Tool {
    Tool::new(
        "terminal_read",
        &format!(
            "Reads what this session's terminal tab (`terminal_run`) shows: its last {MAX_OUTPUT_CHARS} characters of \
output, whether a command is running, and the last exit code. Pass `tab` to read another session's terminal of the \
project by its name. Waits up to `waitSeconds` (default 0) for a running command to finish first."
        ),
        |call| async move {
            let (root, key, _) = owner(&call);
            let term = match call.opt_str("tab")?.map(|t| t.trim().to_owned()).filter(|t| !t.is_empty()) {
                Some(tab) => TERMINALS.lock().values().find(|t| t.root == root && t.title == tab).cloned(),
                None => TERMINALS.lock().get(&(root, key)).cloned(),
            };
            let Some(term) = term else {
                return Err(IdeError::not_found("No terminal of this session yet: terminal_run starts one"));
            };
            let wait = call.opt_i64("waitSeconds")?.unwrap_or(0).clamp(0, MAX_WAIT_SECS as i64) as u64;
            let host = call.host();
            if wait > 0 {
                wait_until(&call, &host, &term, Instant::now() + Duration::from_secs(wait), |t| !t.running).await?;
            }
            let tap = term.state.lock();
            let (output, truncated) = shown(&tap.log, tap.log_cut);
            Output::json(json!({
                "terminal": term.title,
                "open": !host.terminals.has_exited(term.id),
                "running": tap.running,
                "lastExitCode": tap.last_exit,
                "output": output,
                "truncated": truncated,
            }))
        },
    )
    .param(Param::optional("tab", ParamType::String, "The terminal tab's name; default: this session's"))
    .param(Param::optional("waitSeconds", ParamType::Integer, "Seconds to wait for a running command to finish"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pieces(chunks: &[&str]) -> Vec<Piece> {
        let mut marks = Marks::default();
        let mut out = Vec::new();
        for chunk in chunks {
            marks.feed(chunk, |p| out.push(p));
        }
        out
    }

    #[test]
    fn marks_are_found_across_chunks_and_other_sequences_dropped() {
        let got = pieces(&["a\x1b]7;file://h/p\x07b\x1b]13", "3;D;2\x07\x1b[31mred\x1b]133;B\x1b\\", "x"]);
        assert_eq!(
            got,
            vec![
                Piece::Text("ab".into()),
                Piece::Mark(Mark::CommandEnd(Some(2))),
                Piece::Text("\x1b[31mred".into()),
                Piece::Mark(Mark::PromptEnd),
                Piece::Text("x".into()),
            ]
        );
        assert_eq!(pieces(&["\x1b]133;D\x07"]), vec![Piece::Mark(Mark::CommandEnd(None))]);
    }

    #[test]
    fn a_typed_command_gets_its_own_output_and_status() {
        let mut tap = Tap::default();
        // The first prompt reports a status before any command ran.
        tap.feed("\x1b]133;D;0\x07\x1b]133;B\x07");
        assert!(tap.at_prompt && !tap.running && tap.last_exit.is_none());
        tap.command = Some(Typed::default());
        tap.at_prompt = false;
        tap.feed("npm test\r\n\x1b]133;C\x07");
        tap.feed("1 failed\r\n\x1b]133;D;1\x07\x1b]133;B\x07");
        let typed = tap.command.as_ref().unwrap();
        assert_eq!(typed.ended, Some(Some(1)));
        assert_eq!(typed.output, "1 failed\r\n");
        assert!(tap.at_prompt && !tap.running);
        assert!(tap.log.contains("npm test") && tap.log.contains("1 failed"));
    }

    #[test]
    fn output_keeps_its_end_and_says_when_it_was_cut() {
        let long = "x".repeat(MAX_OUTPUT_CHARS + 10);
        let (text, cut) = shown(&format!("{long}end"), false);
        assert!(cut && text.ends_with("end") && text.chars().count() == MAX_OUTPUT_CHARS);
        assert_eq!(shown("ok", false), ("ok".into(), false));
        let mut buffer = String::new();
        let mut cut = false;
        push_kept(&mut buffer, &mut cut, &"é".repeat(KEEP_BYTES + 1));
        assert!(cut && buffer.len() <= KEEP_BYTES + 1);
    }

    #[test]
    fn paths_are_quoted_for_the_shell_and_only_integrated_shells_are_used() {
        assert_eq!(quoted("/a b/it's"), r"'/a b/it'\''s'");
        assert!(integrated("/bin/zsh") && integrated("/usr/local/bin/fish"));
        assert!(!integrated("/bin/sh") && !integrated("pwsh"));
    }
}
