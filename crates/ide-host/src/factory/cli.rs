//! The factory on the command line.
//!
//! `openidea-server factory …` calls the same `factory_*` commands as the window, as the person.
//! It talks to the host's running service when there is one and otherwise opens the project itself;
//! nothing works on by itself then, and the output says so.

use super::discovery::now_ms;
use futures::future::BoxFuture;
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use ide_factory::{
    BriefLine, CheckState, Decision, DecisionKind, DecisionState, FactoryAction, FactoryReceipt, FactoryRequest,
    FactorySnapshot, FoundState, HostKind, MemoryHit, MemoryQuery, Setup, SetupStart, SourceState, TaskCard,
    TaskDetail, TaskState,
};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Exit codes. Scripts rely on them.
pub mod code {
    pub const OK: i32 = 0;
    pub const FAILED: i32 = 1;
    pub const USAGE: i32 = 2;
    /// No factory, task or decision like that.
    pub const NOT_FOUND: i32 = 3;
    /// What was reviewed changed since; nothing was done.
    pub const STALE: i32 = 4;
    /// Not allowed.
    pub const REFUSED: i32 = 5;
    /// Something it needs is not there or not reachable now.
    pub const UNAVAILABLE: i32 = 6;
}

pub const USAGE: &str = "\
usage: openidea-server factory <command> [--project <path>] [--json] [--request-id <id>]

  init [--idea <text>] [--kind <kind>] [--trust]
                                  read the project and show the review; writes nothing into it
  activate --revision <n>         accept the review as shown and start the factory
  status                          how the factory is doing
  task show <number>              one task with its checks and conversation
  task comment <number> <text>    write to a task; @Lead, @Tester… asks someone
  decisions list                  what waits for you
  decision show <id>              one decision with its reasons and options
  decision approve <id> --revision <n> [--option <id>] [--note <text>]
  decision decline <id> --revision <n> [--option <id>] [--note <text>]
  pause [--reason <text>]         finish nothing new; running work is saved
  resume
  log [--task <number>] [--hours <n>]

  --project <path>     the project's folder (default: the current one)
  --json               print JSON
  --request-id <id>    repeat a command safely: the same id never acts twice
  --trust              trust this folder, so agents may run in it

exit codes: 0 done, 1 failed, 2 wrong usage, 3 not found, 4 changed since you read it,
            5 not allowed, 6 not available";

#[derive(Clone, Debug, PartialEq)]
pub enum Command {
    Help,
    Init { idea: Option<String>, kind: Option<String>, trust: bool },
    Activate { revision: u32 },
    Status,
    TaskShow { task: u32 },
    TaskComment { task: u32, text: String },
    Decisions,
    DecisionShow { id: String },
    Decide { id: String, approve: bool, revision: u32, option: Option<String>, note: Option<String> },
    Pause { reason: Option<String> },
    Resume,
    Log { task: Option<u32>, hours: f64 },
}

#[derive(Clone, Debug, PartialEq)]
pub struct Cli {
    pub project: Option<PathBuf>,
    pub json: bool,
    pub request_id: Option<String>,
    pub command: Command,
}

/// Reads the arguments after `factory`. The error says what is wrong.
pub fn parse(args: &[String]) -> Result<Cli, String> {
    let mut words: Vec<&str> = Vec::new();
    let mut flags: Vec<(&str, String)> = Vec::new();
    let (mut json, mut trust, mut help) = (false, false, false);
    let mut rest = args.iter().map(String::as_str);
    while let Some(arg) = rest.next() {
        match arg {
            "--json" => json = true,
            "--trust" => trust = true,
            "--help" | "-h" => help = true,
            // Everything after it is text.
            "--" => words.extend(rest.by_ref()),
            _ if arg.starts_with("--") => {
                let (name, value) = match arg.split_once('=') {
                    Some((name, value)) => (name, value.to_owned()),
                    None => (arg, rest.next().ok_or_else(|| format!("{arg} needs a value"))?.to_owned()),
                };
                if flags.iter().any(|(n, _)| *n == name) {
                    return Err(format!("{name} is given twice"));
                }
                flags.push((name, value));
            }
            _ => words.push(arg),
        }
    }
    let mut flag = |name: &str| flags.iter().position(|(n, _)| *n == name).map(|at| flags.remove(at).1);
    let number = |text: &str, what: &str| {
        text.trim_start_matches('#').parse::<u32>().map_err(|_| format!("{what} is a number, not “{text}”"))
    };
    let project = flag("--project").map(PathBuf::from);
    let request_id = flag("--request-id");
    if request_id.as_deref().is_some_and(|id| id.trim().is_empty() || id.len() > 200) {
        return Err("--request-id needs 1 to 200 characters".into());
    }
    let command = if help {
        Command::Help
    } else {
        match words.as_slice() {
            [] | ["help"] => Command::Help,
            ["init"] => Command::Init { idea: flag("--idea"), kind: flag("--kind"), trust: std::mem::take(&mut trust) },
            ["activate"] => {
                let revision = flag("--revision").ok_or("activate needs --revision, the number init showed")?;
                Command::Activate { revision: number(&revision, "--revision")? }
            }
            ["status"] => Command::Status,
            ["task", "show", id] => Command::TaskShow { task: number(id, "A task")? },
            ["task", "comment", id, text @ ..] => {
                let text = text.join(" ");
                if text.trim().is_empty() {
                    return Err("Nothing to say: add the text after the task's number".into());
                }
                Command::TaskComment { task: number(id, "A task")?, text }
            }
            ["decisions"] | ["decisions", "list"] | ["decision", "list"] => Command::Decisions,
            ["decision", "show", id] => Command::DecisionShow { id: (*id).into() },
            ["decision", answer @ ("approve" | "decline"), id] => {
                let revision = flag("--revision").ok_or_else(|| {
                    format!("{answer} needs --revision, the one you read: factory decision show {id}")
                })?;
                Command::Decide {
                    id: (*id).into(),
                    approve: *answer == "approve",
                    revision: number(&revision, "--revision")?,
                    option: flag("--option"),
                    note: flag("--note"),
                }
            }
            ["pause"] => Command::Pause { reason: flag("--reason") },
            ["resume"] => Command::Resume,
            ["log"] => {
                let hours =
                    flag("--hours").map_or(Ok(24.0), |h| h.parse::<f64>().map_err(|_| "--hours is a number"))?;
                if !(hours.is_finite() && hours > 0.0) {
                    return Err("--hours is more than 0".into());
                }
                Command::Log { task: flag("--task").map(|t| number(&t, "--task")).transpose()?, hours }
            }
            other => return Err(format!("There is no command “factory {}”", other.join(" "))),
        }
    };
    if command != Command::Help {
        if let Some((name, _)) = flags.first() {
            return Err(format!("{name} does not belong to this command"));
        }
        if trust {
            return Err("--trust belongs to init".into());
        }
    }
    Ok(Cli { project, json, request_id, command })
}

/// Runs one `factory_*` command of the host, as the person at the project's window.
pub type Call<'a> = &'a (dyn Fn(&'static str, Value) -> BoxFuture<'a, IdeResult<Value>> + Sync);

/// What to print and how to end.
#[derive(Clone, Debug, PartialEq)]
pub struct Outcome {
    pub code: i32,
    pub out: String,
    pub err: String,
}

async fn ask<T: DeserializeOwned>(call: Call<'_>, cmd: &'static str, args: Value) -> IdeResult<T> {
    let value = call(cmd, args).await?;
    serde_json::from_value(value).map_err(|e| IdeError::internal(format!("{cmd} gave an unexpected answer: {e}")))
}

fn exit_code(e: &IdeError) -> i32 {
    match e.kind {
        ErrorKind::NotFound => code::NOT_FOUND,
        ErrorKind::OutOfSync => code::STALE,
        ErrorKind::PermissionDenied => code::REFUSED,
        ErrorKind::Unavailable | ErrorKind::TimedOut => code::UNAVAILABLE,
        ErrorKind::InvalidInput => code::USAGE,
        _ => code::FAILED,
    }
}

/// Runs a parsed command against `call`. `service`: whether the host's service runs and goes on
/// with the work; `progress` shows what happens while a project is read.
pub async fn run(cli: &Cli, call: Call<'_>, service: bool, progress: &(dyn Fn(&str) + Sync)) -> Outcome {
    match answer(cli, call, service, progress).await {
        Ok((value, text)) => {
            let out = if cli.json { format!("{value}\n") } else { text };
            Outcome { code: code::OK, out, err: String::new() }
        }
        Err(e) => {
            let code = exit_code(&e);
            if cli.json {
                let out = json!({ "error": { "kind": e.kind, "message": e.message, "exit": code } });
                return Outcome { code, out: format!("{out}\n"), err: String::new() };
            }
            let mut err = String::new();
            if code == code::STALE {
                err.push_str("Not accepted.\n");
            }
            let _ = writeln!(err, "{}", e.message);
            match &cli.command {
                Command::Decide { id, .. } if code == code::STALE => {
                    let _ = writeln!(err, "To read what changed: factory decision show {id}");
                }
                Command::Activate { .. } if code == code::STALE => {
                    let _ = writeln!(err, "To read it again: factory init");
                }
                _ => {}
            }
            Outcome { code, out: String::new(), err }
        }
    }
}

fn value(of: &impl Serialize) -> Value {
    serde_json::to_value(of).unwrap_or(Value::Null)
}

const ELSEWHERE: &str = "The project holds the files of a factory that is not kept here. It may live in the OpenIDEA app or on another machine. Don't start a second one beside it.";
const ASLEEP: &str =
    "The host's service is not running, so nothing is worked on now. Start it: openidea-server --serve\n";

async fn answer(
    cli: &Cli,
    call: Call<'_>,
    service: bool,
    progress: &(dyn Fn(&str) + Sync),
) -> IdeResult<(Value, String)> {
    let act = async |action: FactoryAction| -> IdeResult<FactoryReceipt> {
        let id = cli.request_id.clone().unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        ask(call, "factory_act", json!({ "request": FactoryRequest { id, action } })).await
    };
    let done = |receipt: FactoryReceipt, mut text: String| {
        if receipt.repeated {
            text = format!("Already done with this request id. Nothing happened twice.\n{text}");
        }
        if !service {
            text.push_str(ASLEEP);
        }
        Ok((value(&receipt), text))
    };
    match &cli.command {
        Command::Help => Ok((json!({ "usage": USAGE }), format!("{USAGE}\n"))),
        Command::Init { idea, kind, .. } => {
            let start = SetupStart { idea: idea.clone(), kind: kind.clone(), sources: None, host: None };
            let mut setup: Setup = ask(call, "factory_setup_start", json!({ "start": start })).await?;
            let mut shown = Vec::new();
            loop {
                for s in &setup.sources {
                    let line =
                        format!("{}: {}", s.title, if s.detail.is_empty() { source_word(s.state) } else { &s.detail });
                    if !matches!(s.state, SourceState::Waiting | SourceState::Reading) && !shown.contains(&s.id) {
                        shown.push(s.id.clone());
                        progress(&line);
                    }
                }
                if !setup.reading {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(400)).await;
                setup = ask::<Option<Setup>>(call, "factory_setup", json!({}))
                    .await?
                    .ok_or_else(|| IdeError::not_found("The setup was closed while the project was read"))?;
            }
            Ok((value(&setup), review(&setup)))
        }
        Command::Activate { revision } => {
            let _: Value =
                ask(call, "factory_activate", json!({ "revision": revision, "withoutTasks": false })).await?;
            let mut text = "The factory is on. Its files are in .openidea/factory.\n".to_owned();
            if !service {
                text.push_str(ASLEEP);
            }
            Ok((json!({ "active": true, "working": service }), text))
        }
        Command::Status => {
            let snapshot = snapshot(cli, call).await?;
            Ok((value(&snapshot), status(&snapshot, service)))
        }
        Command::TaskShow { task } => {
            let detail: TaskDetail = ask(call, "factory_task", json!({ "task": task })).await?;
            Ok((value(&detail), task_text(&detail)))
        }
        Command::TaskComment { task, text } => {
            let action = FactoryAction::Post {
                task: Some(*task),
                text: text.clone(),
                reply_to: None,
                proof: Vec::new(),
                pin: None,
            };
            let receipt = act(action).await?;
            let next = receipt.next.clone().map(|n| format!(" {n}")).unwrap_or_default();
            done(receipt, format!("Written to #{task}.{next}\n"))
        }
        Command::Decisions => {
            let snapshot = snapshot(cli, call).await?;
            let waiting: Vec<&Decision> =
                snapshot.decisions.iter().filter(|d| d.state == DecisionState::Waiting).collect();
            Ok((value(&waiting), decisions(&waiting, now_ms())))
        }
        Command::DecisionShow { id } => {
            let snapshot = snapshot(cli, call).await?;
            let decision = find(&snapshot, id)?;
            Ok((value(decision), decision_text(decision)))
        }
        Command::Decide { id, approve, revision, option, note } => {
            let snapshot = snapshot(cli, call).await?;
            let decision = find(&snapshot, id)?;
            // A repeated request must reach the record, which knows its first answer.
            if decision.revision != *revision && cli.request_id.is_none() {
                return Err(IdeError::new(
                    ErrorKind::OutOfSync,
                    format!(
                        "You reviewed revision {revision}. {id} is now at revision {}. Nothing changed.",
                        decision.revision
                    ),
                ));
            }
            let chosen = choice(decision, *approve, option.as_deref())?;
            let label = decision.options.iter().find(|o| o.id == chosen).map_or(chosen.clone(), |o| o.label.clone());
            let only = decision.task.map(|t| format!(" For #{t} only.")).unwrap_or_default();
            let action = FactoryAction::Decide {
                decision: decision.id.clone(),
                revision: *revision,
                option: chosen,
                note: note.clone(),
            };
            let receipt = act(action).await?;
            let next = receipt.next.clone().map(|n| format!(" {n}")).unwrap_or_default();
            let word = if *approve { "Approved" } else { "Declined" };
            done(receipt, format!("{word} {id}, revision {revision}: {label}.{only}{next}\n"))
        }
        Command::Pause { reason } => {
            let receipt = act(FactoryAction::Pause { reason: reason.clone() }).await?;
            done(receipt, "Paused. Running work is saved and nothing new starts.\n".into())
        }
        Command::Resume => {
            let receipt = act(FactoryAction::Resume).await?;
            done(receipt, "Resumed. Work goes on from where it was saved.\n".into())
        }
        Command::Log { task, hours } => {
            let query = MemoryQuery {
                text: String::new(),
                task: *task,
                person: None,
                since_ms: Some(now_ms() - hours * 3_600_000.0),
                until_ms: None,
                version: None,
            };
            let mut hits: Vec<MemoryHit> = ask(call, "factory_search", json!({ "query": query })).await?;
            hits.sort_by(|a, b| a.at_ms.total_cmp(&b.at_ms));
            Ok((value(&hits), log(&hits)))
        }
    }
}

async fn snapshot(cli: &Cli, call: Call<'_>) -> IdeResult<FactorySnapshot> {
    let mut snapshot = ask::<Option<FactorySnapshot>>(call, "factory_snapshot", json!({}))
        .await?
        .ok_or_else(|| IdeError::not_found("This project has no factory. Start one: factory init"))?;
    // An earlier version kept proposed changes with less masked.
    for diff in snapshot.decisions.iter_mut().filter_map(|d| d.diff.as_mut()) {
        let (folder, raw) = (project_folder(cli)?, diff.clone());
        let masked = move || {
            let whole = super::committer::masked_proposal(&folder, &raw);
            Ok(whole.unwrap_or_else(|_| ide_factory::secrets::mask_diff(&raw)))
        };
        *diff = super::blocking(masked).await?;
    }
    Ok(snapshot)
}

/// A decision by its id, or by the start of it when only one fits.
fn find<'a>(s: &'a FactorySnapshot, id: &str) -> IdeResult<&'a Decision> {
    if let Some(d) = s.decisions.iter().find(|d| d.id == id) {
        return Ok(d);
    }
    let mut fits = s.decisions.iter().filter(|d| id.len() >= 4 && d.id.starts_with(id));
    match (fits.next(), fits.next()) {
        (Some(d), None) => Ok(d),
        (Some(_), Some(_)) => Err(IdeError::invalid(format!("More than one decision starts with {id}"))),
        _ => Err(IdeError::not_found(format!("There is no decision {id}. See: factory decisions list"))),
    }
}

/// The option an answer stands for; never a guess.
fn choice(d: &Decision, approve: bool, option: Option<&str>) -> IdeResult<String> {
    let has = |id: &str| d.options.iter().any(|o| o.id == id);
    if let Some(option) = option {
        return if has(option) { Ok(option.into()) } else { Err(which(d, &format!("There is no option {option}"))) };
    }
    let known = match (d.kind, approve) {
        (DecisionKind::Result, true) => Some("keep"),
        (DecisionKind::Result, false) => Some("changes"),
        (DecisionKind::Limit, true) => Some("raise"),
        (DecisionKind::Limit, false) => Some("keep"),
        (DecisionKind::Protected, true) => Some("allow"),
        (DecisionKind::FirstWork, false) => Some("refuse"),
        (_, false) => Some("decline"),
        (_, true) => ["approve", "allow"].into_iter().find(|id| has(id)),
    };
    known.filter(|id| has(id)).map(str::to_owned).ok_or_else(|| which(d, "This one has several answers"))
}

fn which(d: &Decision, why: &str) -> IdeError {
    let options: Vec<String> = d.options.iter().map(|o| format!("--option {} ({})", o.id, o.label)).collect();
    IdeError::invalid(format!("{why}. Say which: {}", options.join(", ")))
}

// ---------------------------------------------------------------------------------------------
// Words

/// Agents write much of what is shown here. Nothing they write may drive the terminal.
fn plain(text: &str) -> String {
    text.chars().filter(|c| *c == '\n' || !c.is_control()).collect()
}

fn line(text: &str) -> String {
    plain(text).split_whitespace().collect::<Vec<_>>().join(" ")
}

fn since(ms: f64) -> String {
    let minutes = (ms.max(0.0) / 60_000.0).round() as u64;
    match minutes {
        0..60 => format!("{minutes} min"),
        60..2880 => format!("{} h", minutes / 60),
        _ => format!("{} days", minutes / 1440),
    }
}

fn source_word(state: SourceState) -> &'static str {
    match state {
        SourceState::Waiting => "waits",
        SourceState::Reading => "being read",
        SourceState::Done => "read",
        SourceState::Skipped => "left out",
        SourceState::NotSignedIn => "not signed in",
        SourceState::Failed => "could not be read",
    }
}

fn state_word(state: TaskState) -> &'static str {
    match state {
        TaskState::Planned => "planned",
        TaskState::Building => "building",
        TaskState::Testing => "testing",
        TaskState::Review => "in review",
        TaskState::NeedsYou => "needs you",
        TaskState::Done => "done",
    }
}

fn review(s: &Setup) -> String {
    let mut out = String::new();
    if s.external != ide_factory::ExternalMode::None {
        return "Another tool runs this project. Its board can be shown (factory status), but no factory is started here.\n".into();
    }
    if let Some(error) = &s.error {
        let _ = writeln!(out, "Reading stopped: {}\n", line(error));
    }
    let _ = writeln!(out, "{}\n", plain(&s.plan.text).trim());
    let open: Vec<_> = s.found.iter().filter(|f| f.accepted && f.state <= FoundState::Started).collect();
    let finished = s.found.iter().filter(|f| f.accepted && f.state > FoundState::Started).count();
    let _ = writeln!(out, "Open work ({}):", open.len());
    for f in &open {
        let _ = writeln!(out, "  {}  ({})", line(&f.title), line(&f.origin));
    }
    let _ = writeln!(out, "Finished before: {finished}");
    let unsure: Vec<_> = s.corrections.iter().filter(|c| c.answer.is_none() && !c.unsure).collect();
    if !unsure.is_empty() {
        out.push_str("\nWhere the sources disagree:\n");
        for c in unsure {
            let must = if c.required { " (needs an answer, in OpenIDEA)" } else { "" };
            let _ = writeln!(out, "  {}{must}", line(&c.question));
            for e in &c.evidence {
                let _ = writeln!(out, "    {}", line(e));
            }
        }
    }
    if !s.questions.is_empty() {
        out.push_str("\nQuestions, with the answer that is taken unless you change it:\n");
        for q in &s.questions {
            let answer = q.options.get(q.answer as usize).map_or("", String::as_str);
            let _ = writeln!(out, "  {} {}", line(&q.question), line(answer));
        }
    }
    let l = &s.limits;
    let spend = l.spend_usd.map_or("no spending limit".to_owned(), |usd| format!("${usd:.0}"));
    let _ = writeln!(out, "\nLimits: {spend}, {} Builders, {} Testers", l.builders, l.testers);
    if !s.delegation.protected.is_empty() {
        let _ = writeln!(out, "Only with your approval: {}", line(&s.delegation.protected.join(", ")));
    }
    out.push_str("\nFiles that will be written:\n");
    for f in &s.files {
        let _ = writeln!(out, "  {}{}", line(&f.path), if f.exists { " (replaces the one there)" } else { "" });
    }
    let _ = writeln!(
        out,
        "\nNothing is written yet. To change something, open the project in OpenIDEA.\nTo accept it all: factory activate --revision {}",
        s.revision
    );
    out
}

fn status(s: &FactorySnapshot, service: bool) -> String {
    let count = |state: TaskState| s.cards.iter().filter(|c| c.state == state).count();
    let here = if s.host.kind == HostKind::ThisComputer { "this computer" } else { s.host.name.as_str() };
    let how = if s.external != ide_factory::ExternalMode::None {
        "read only"
    } else if s.paused {
        "paused"
    } else if service {
        "running"
    } else {
        "not running"
    };
    let mut out = format!("{} on {} · {how}\n", line(&s.title), line(here));
    let states = [
        TaskState::Planned,
        TaskState::Building,
        TaskState::Testing,
        TaskState::Review,
        TaskState::NeedsYou,
        TaskState::Done,
    ];
    let parts: Vec<String> =
        states.into_iter().filter(|t| count(*t) > 0).map(|t| format!("{} {}", count(t), state_word(t))).collect();
    let _ = writeln!(out, "{}", if parts.is_empty() { "No tasks yet".into() } else { parts.join(" · ") });
    if let Some(why) = s.paused_reason.as_ref().filter(|_| s.paused) {
        let _ = writeln!(out, "{}", line(why));
    }
    if let Some(met) = &s.plan.met {
        let _ = writeln!(out, "The goal is met: {}\n  {}", line(&s.plan.outcome), line(&met.note));
    }
    let working = |c: &&TaskCard| {
        matches!(c.state, TaskState::Building | TaskState::Testing | TaskState::Review | TaskState::NeedsYou)
    };
    for c in s.cards.iter().filter(working) {
        let _ = writeln!(out, "  #{:<4} {:<10} {}  {}", c.id, state_word(c.state), line(&c.title), line(&c.line));
    }
    let note = |lines: &[BriefLine]| lines.iter().map(|l| format!("  {}\n", line(&l.text))).collect::<String>();
    if !s.briefing.watch.is_empty() {
        let _ = write!(out, "To watch:\n{}", note(&s.briefing.watch));
    }
    let spent = &s.usage.spend_usd;
    if s.external == ide_factory::ExternalMode::None {
        let about = if spent.estimate { "at least " } else { "" };
        let limit = spent.limit.map(|l| format!(" of ${l:.0}")).unwrap_or_default();
        let _ = writeln!(out, "Spent: {about}${:.2}{limit}", spent.used);
        if !service {
            out.push_str(ASLEEP);
        }
    }
    out
}

pub(super) fn task_text(d: &TaskDetail) -> String {
    let c = &d.card;
    let mut out = format!("#{} {} · {} · revision {}\n", c.id, line(&c.title), state_word(c.state), c.revision);
    if !c.line.is_empty() {
        let _ = writeln!(out, "{}", line(&c.line));
    }
    if !d.goal.is_empty() {
        let _ = writeln!(out, "\n{}", plain(&d.goal).trim());
    }
    if !d.checks.is_empty() {
        out.push_str("\nChecks:\n");
        for check in &d.checks {
            // Not run is never a pass.
            let word = match check.state {
                CheckState::NotRun => "not run",
                CheckState::Running => "running",
                CheckState::Passed => "passed",
                CheckState::Failed => "failed",
                CheckState::NoRunner => "not run: no runner",
            };
            let _ = writeln!(out, "  {word:<18} {}", line(&check.text));
        }
    }
    if !d.messages.is_empty() {
        out.push_str("\nConversation:\n");
        for m in &d.messages {
            let _ = writeln!(out, "  {} · {}: {}", time(m.at_ms), line(&m.author), line(&m.text));
        }
    }
    out
}

fn decisions(waiting: &[&Decision], now: f64) -> String {
    if waiting.is_empty() {
        return "Nothing needs you.\n".into();
    }
    let wide = waiting.iter().map(|d| d.id.chars().count()).max().unwrap_or(2).max(2);
    let mut out = format!("{:<wide$}  TASK   REVISION  WAITING  QUESTION\n", "ID");
    for d in waiting {
        let task = d.task.map(|t| format!("#{t}")).unwrap_or_default();
        let _ = writeln!(
            out,
            "{:<wide$}  {task:<5}  {:<8}  {:<7}  {}",
            line(&d.id),
            d.revision,
            since(now - d.asked_ms),
            line(&d.question)
        );
    }
    out
}

fn decision_text(d: &Decision) -> String {
    let mut out = format!("{} · revision {}\n{}\n", line(&d.id), d.revision, line(&d.question));
    if let Some(task) = d.task {
        let _ = writeln!(out, "For #{task}, asked by {}", line(&d.by));
    }
    if let Some(what) = &d.recommendation {
        let _ = writeln!(out, "Recommended: {}", line(what));
    }
    if let Some(why) = &d.why {
        let _ = writeln!(out, "Why: {}", line(why));
    }
    for i in &d.impact {
        let _ = writeln!(out, "  {}", line(i));
    }
    if !d.options.is_empty() {
        out.push_str("Options:\n");
        for o in &d.options {
            let detail = o.detail.as_ref().map(|t| format!(". {}", line(t))).unwrap_or_default();
            let _ = writeln!(out, "  {:<12} {}{detail}", line(&o.id), line(&o.label));
        }
    }
    if let Some(diff) = &d.diff {
        let _ = writeln!(out, "\nNot applied yet:\n{}", plain(diff));
    }
    match (d.state, &d.answer) {
        (DecisionState::Waiting, _) => {
            let _ = writeln!(out, "To answer: factory decision approve {} --revision {}", line(&d.id), d.revision);
        }
        (DecisionState::Answered, answer) => {
            let _ = writeln!(out, "Answered: {}", line(answer.as_deref().unwrap_or_default()));
        }
        (DecisionState::Withdrawn, _) => out.push_str("Withdrawn\n"),
    }
    out
}

fn time(ms: f64) -> String {
    // UTC, said with the date: the host may be in another place than the reader.
    let minutes = (ms / 60_000.0).max(0.0) as i64;
    let (days, minute) = (minutes / 1440, minutes % 1440);
    let (y, m, d) = civil(days);
    format!("{y:04}-{m:02}-{d:02} {:02}:{:02} UTC", minute / 60, minute % 60)
}

/// The calendar day `days` after 1970-01-01 (Howard Hinnant's algorithm).
fn civil(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, doy - (153 * mp + 2) / 5 + 1)
}

fn log(hits: &[MemoryHit]) -> String {
    if hits.is_empty() {
        return "Nothing happened in this time.\n".into();
    }
    let mut out = String::new();
    for h in hits {
        let task = h.task.map(|t| format!(" #{t}")).unwrap_or_default();
        let who = h.who.as_deref().map(|w| format!(" {}:", line(w))).unwrap_or_default();
        let _ = writeln!(out, "{}{task}{who} {}", time(h.at_ms), line(&h.text));
    }
    out
}

// ---------------------------------------------------------------------------------------------
// Where the commands run

/// The project's folder, absolute.
pub fn project_folder(cli: &Cli) -> IdeResult<PathBuf> {
    let given = cli.project.clone().unwrap_or_else(|| PathBuf::from("."));
    let path = ide_core::canonicalize(&given)
        .map_err(|e| IdeError::not_found(format!("{} can't be opened: {e}", given.display())))?;
    if path.is_dir() { Ok(path) } else { Err(IdeError::invalid(format!("{} is not a folder", path.display()))) }
}

/// Opens the project for `call` and runs the command.
pub async fn open_and_run(
    cli: &Cli,
    project: &Path,
    call: Call<'_>,
    service: bool,
    progress: &(dyn Fn(&str) + Sync),
) -> Outcome {
    let opened = async {
        if matches!(cli.command, Command::Init { trust: true, .. }) {
            call("project_trust_set", json!({ "path": project, "trusted": true, "folder": false })).await?;
        }
        call("open_project", json!({ "path": project })).await
    };
    match opened.await {
        Ok(_) => {
            // The desktop app keeps its factories apart from this service's.
            if project.join(ide_factory::policy::AGREEMENT).is_dir()
                && !matches!(cli.command, Command::Activate { .. })
                && matches!(call("factory_snapshot", json!({})).await, Ok(Value::Null))
            {
                progress(ELSEWHERE);
            }
            run(cli, call, service, progress).await
        }
        Err(e) => {
            let code = exit_code(&e);
            if cli.json {
                let out = json!({ "error": { "kind": e.kind, "message": e.message, "exit": code } });
                Outcome { code, out: format!("{out}\n"), err: String::new() }
            } else {
                Outcome { code, out: String::new(), err: format!("{}\n", e.message) }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ide_factory::DecisionOption;
    use parking_lot::Mutex;

    fn args(text: &str) -> Vec<String> {
        text.split(' ').map(str::to_owned).collect()
    }

    fn command(text: &str) -> Command {
        parse(&args(text)).unwrap().command
    }

    #[test]
    fn commands_are_read() {
        assert_eq!(command("status --project /srv/checkout"), Command::Status);
        assert_eq!(command("task show #42"), Command::TaskShow { task: 42 });
        assert_eq!(
            command("task comment 42 @Lead check the keyboard"),
            Command::TaskComment { task: 42, text: "@Lead check the keyboard".into() }
        );
        assert_eq!(
            command("task comment 42 -- --json is broken"),
            Command::TaskComment { task: 42, text: "--json is broken".into() }
        );
        assert_eq!(
            command("decision approve d-17 --revision=4"),
            Command::Decide { id: "d-17".into(), approve: true, revision: 4, option: None, note: None }
        );
        assert_eq!(command("log --hours 2 --task 7"), Command::Log { task: Some(7), hours: 2.0 });
        assert_eq!(command("--help"), Command::Help);
        let cli = parse(&args("pause --json --request-id night-1 --project /srv/a")).unwrap();
        assert_eq!((cli.json, cli.request_id.as_deref(), cli.project), (true, Some("night-1"), Some("/srv/a".into())));
    }

    #[test]
    fn wrong_usage_says_what_is_missing() {
        for (text, says) in [
            ("decision approve d-17", "--revision"),
            ("activate", "--revision"),
            ("task show soon", "number"),
            ("task comment 4", "Nothing to say"),
            ("status --hours 3", "--hours does not belong"),
            ("status --trust", "--trust belongs to init"),
            ("log --hours -1", "more than 0"),
            ("fly", "no command"),
            ("status --project", "needs a value"),
        ] {
            let error = parse(&args(text)).unwrap_err();
            assert!(error.contains(says), "{text}: {error}");
        }
    }

    fn decision(kind: DecisionKind, options: &[&str]) -> Decision {
        Decision {
            id: "d-17".into(),
            kind,
            task: Some(50),
            question: "Authorise the card\u{1b}[2J when the table is held?".into(),
            recommendation: None,
            why: None,
            impact: Vec::new(),
            options: options
                .iter()
                .map(|o| DecisionOption {
                    id: (*o).into(),
                    label: format!("Label {o}"),
                    detail: None,
                    recommended: false,
                })
                .collect(),
            proof: Vec::new(),
            diff: None,
            blocks: Vec::new(),
            by: "Lead".into(),
            asked_ms: 0.0,
            state: DecisionState::Waiting,
            answer: None,
            answered_ms: None,
            revision: 4,
            repository: None,
            fault: None,
        }
    }

    #[test]
    fn yes_and_no_mean_what_the_question_asks() {
        let pick = |kind, options: &[&str], approve| choice(&decision(kind, options), approve, None).ok();
        assert_eq!(pick(DecisionKind::Result, &["keep", "changes"], true).as_deref(), Some("keep"));
        assert_eq!(pick(DecisionKind::Limit, &["raise", "keep"], false).as_deref(), Some("keep"));
        assert_eq!(pick(DecisionKind::Protected, &["allow", "decline"], true).as_deref(), Some("allow"));
        assert_eq!(pick(DecisionKind::FirstWork, &["approve", "refuse"], false).as_deref(), Some("refuse"));
        assert_eq!(pick(DecisionKind::FirstWork, &["approve", "refuse"], true).as_deref(), Some("approve"));
        assert_eq!(pick(DecisionKind::Choice, &["a", "b"], true), None, "never guessed");
        let error = choice(&decision(DecisionKind::Choice, &["a", "b"]), true, None).unwrap_err();
        assert!(error.message.contains("--option b"));
        assert_eq!(choice(&decision(DecisionKind::Choice, &["a", "b"]), true, Some("b")).unwrap(), "b");
    }

    fn board() -> Value {
        let host = ide_factory::FactoryHost {
            kind: HostKind::Server,
            name: "atlas".into(),
            connected: true,
            as_of_ms: 1.0,
            enforces_limits: false,
            note: None,
            uncontained: None,
            machine: None,
        };
        let kind = ide_factory::FactoryKind {
            id: "web".into(),
            title: "Web app".into(),
            surface: "browser".into(),
            surface_title: "Browser".into(),
            product_word: "In the app".into(),
            tester_word: "Tester".into(),
            stages: Vec::new(),
            prover: "visit".into(),
            pins: true,
            runners: Vec::new(),
        };
        let state = ide_factory::State::new("p", "Table for Two", "web");
        let mut card = ide_factory::state::TaskRecord::new(50, "Hold the card", 0.0).card;
        card.state = TaskState::NeedsYou;
        value(&FactorySnapshot {
            repositories: Vec::new(),
            machine: Default::default(),
            network: Default::default(),
            lessons: Vec::new(),
            outside: None,
            tickets: Vec::new(),
            health_waiting: 0,
            designs_waiting: 0,
            rules_in_effect: 0,
            started_ms: None,
            start_can_be_undone: false,
            model_trouble: Vec::new(),
            project_id: "p".into(),
            title: "Table for Two".into(),
            revision: 9,
            kind,
            kind_from: None,
            open_play_tests: 0,
            host,
            external: ide_factory::ExternalMode::None,
            paused: false,
            paused_reason: None,
            stages: Vec::new(),
            flow: ide_factory::Flow {
                state: ide_factory::FlowState::Flowing,
                done_today: 0,
                sent_back: 0,
                typical_ms: None,
                stuck: Vec::new(),
            },
            columns: Vec::new(),
            cards: vec![card],
            set_aside: Vec::new(),
            members: Vec::new(),
            decisions: vec![decision(DecisionKind::Protected, &["allow", "decline"])],
            briefing: ide_factory::Briefing {
                at_ms: 0.0,
                since_ms: 0.0,
                now: Vec::new(),
                since: Vec::new(),
                next: Vec::new(),
                watch: Vec::new(),
                needs_you: Vec::new(),
            },
            earlier_briefings: Vec::new(),
            recap: None,
            delegation: state.delegation,
            team: Vec::new(),
            limits: state.limits,
            usage: state.usage,
            versions: Vec::new(),
            plan: state.plan,
            resumed: None,
            lead_talk: Vec::new(),
            sources: Vec::new(),
            grants: Vec::new(),
            unassigned: Vec::new(),
        })
    }

    type Asked = Mutex<Vec<(&'static str, Value)>>;

    async fn told(text: &str, asked: &Asked) -> Outcome {
        let call = |cmd: &'static str, args: Value| -> BoxFuture<'_, IdeResult<Value>> {
            asked.lock().push((cmd, args));
            Box::pin(async move {
                match cmd {
                    "factory_snapshot" => Ok(board()),
                    "factory_act" => Ok(json!({
                        "revision": 10, "task": 50, "message": null, "made": null,
                        "next": "It starts when a Builder is free.", "repeated": false,
                    })),
                    _ => Err(IdeError::not_found("There is no task #9")),
                }
            })
        };
        run(&parse(&args(text)).unwrap(), &call, true, &|_| {}).await
    }

    #[tokio::test]
    async fn a_decision_is_answered_on_the_revision_that_was_read() {
        let asked = Asked::default();
        let stale = told("decision approve d-17 --revision 3", &asked).await;
        assert_eq!(stale.code, code::STALE);
        assert_eq!(
            stale.err,
            "Not accepted.\nYou reviewed revision 3. d-17 is now at revision 4. Nothing changed.\nTo read what changed: factory decision show d-17\n"
        );
        assert!(asked.lock().iter().all(|(cmd, _)| *cmd != "factory_act"));

        let done = told("decision approve d-17 --revision 4 --request-id once", &asked).await;
        assert_eq!(
            (done.code, done.out.as_str()),
            (0, "Approved d-17, revision 4: Label allow. For #50 only. It starts when a Builder is free.\n")
        );
        let (_, request) = asked.lock().last().cloned().unwrap();
        assert_eq!(request["request"]["id"], "once");
        assert_eq!(
            request["request"]["action"],
            json!({ "type": "decide", "decision": "d-17", "revision": 4, "option": "allow", "note": null })
        );
    }

    #[tokio::test]
    async fn output_is_for_people_or_for_scripts() {
        let asked = Asked::default();
        let status = told("status", &asked).await;
        assert!(status.out.starts_with("Table for Two on atlas · running\n1 needs you\n"), "{}", status.out);
        let list = told("decisions list", &asked).await;
        assert!(list.out.contains("ID") && list.out.contains("d-17") && !list.out.contains('\u{1b}'), "{}", list.out);

        let json: Value = serde_json::from_str(&told("decisions list --json", &asked).await.out).unwrap();
        assert_eq!(json[0]["revision"], 4);
        let missing = told("task show 9 --json", &asked).await;
        let error: Value = serde_json::from_str(&missing.out).unwrap();
        assert_eq!((missing.code, error["error"]["exit"].as_i64()), (code::NOT_FOUND, Some(3)));
    }

    #[test]
    fn times_are_calendar_times() {
        assert_eq!(time(1_798_021_800_000.0), "2026-12-23 10:30 UTC");
        assert_eq!((since(120_000.0), since(3.0 * 3_600_000.0)), ("2 min".into(), "3 h".into()));
    }
}
