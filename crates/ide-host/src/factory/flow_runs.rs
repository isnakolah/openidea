//! A task's API flows: the `.http` files that prove its checks. A Tester's `board_check` runs them
//! against the API of its own copy, and what every step sent, got and caused is kept as one proof,
//! with secrets hidden. What each task's flows did last is read from here.

use super::runner::Running;
use super::{checks, git};
use crate::api_trace::{self, HttpTrace};
use ide_agent::AgentTaskFactory;
use ide_core::event::IdeEvent;
use ide_core::http_run::{HttpRunResult, HttpStepResult, HttpStepState};
use ide_core::{CancellationToken, IdeError, IdeResult, IpcPath};
use ide_factory::{
    CheckState, FlowStop, ProofKind, TaskCheck, TaskDetail, TaskFlow, TaskFlowRun, TaskFlowStep, WorkspaceState,
};
use ide_http::flow::{Holds, Runner, is_secret};
use ide_http::parse::Entry;
use ide_http::{History, HttpExchange, HttpRunRequest, Sessions};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;
use std::fmt::Write as _;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;

const RUNS: &str = "flow-runs.jsonl";
/// The exchanges of the last runs, before they are kept as proof.
const HISTORY: &str = "flow-exchanges";
/// Kept of one body.
const BODY: usize = 64 << 10;
const HIDDEN: &str = "\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}";
/// A flow that passed is run once more, unless it took longer than this.
const REPEATED_MS: f64 = 60_000.0;

/// A flow's recorded run, step by step.
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FactoryFlowRun {
    /// The flow's file as it was run.
    pub text: String,
    pub result: HttpRunResult,
    /// By step: what was sent and answered. Secrets are hidden and long bodies cut.
    pub exchanges: Vec<Option<HttpExchange>>,
    /// By step: the SQL and log of the API, where it told.
    pub traces: Vec<Option<HttpTrace>>,
}

/// What a task's list needs of a run without opening its proof.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    digest: String,
    task: u32,
    candidate: String,
    commit: String,
    tree: String,
    by: String,
    checks: Vec<String>,
    /// From the project's folder.
    file: String,
    title: String,
    env: Option<String>,
    passed: bool,
    at_ms: f64,
    total_ms: f64,
    steps: Vec<TaskFlowStep>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "type")]
enum Line {
    Run(Box<Record>),
    /// Where the debugger should stop for a run, as its Tester found out.
    Stop(Stop),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stop {
    task: u32,
    digest: String,
    at: FlowStop,
}

/// The file a check's test names: "tests/a.test.js › adds", "tests/test_a.py::test_b",
/// "src/lib.rs (adds)".
pub fn file_of(test: &str) -> &str {
    let file = test.split(['›', '(', '#', '>']).next().unwrap_or(test).trim();
    file.split("::").next().unwrap_or(file).trim()
}

/// "http/order.http:12" is a place in it.
fn without_line(file: &str) -> &str {
    match file.rsplit_once(':') {
        Some((path, line)) if !line.is_empty() && line.bytes().all(|b| b.is_ascii_digit()) => path,
        _ => file,
    }
}

/// Whether the test is an API flow, which no test suite runs.
pub fn is_flow(test: &str) -> bool {
    let file = without_line(file_of(test)).to_ascii_lowercase();
    file.ends_with(".http") || file.ends_with(".rest")
}

/// A flow file as the checks name it, with those checks.
#[derive(Clone, Debug, PartialEq)]
pub struct Flow {
    pub file: String,
    pub checks: Vec<String>,
}

/// The flows that prove some of `checks`, each once.
fn flows_of<'a>(checks: impl Iterator<Item = &'a TaskCheck>) -> Vec<Flow> {
    let mut out: Vec<Flow> = Vec::new();
    for check in checks {
        let Some(test) = check.test.as_deref().filter(|t| is_flow(t)) else { continue };
        let file = without_line(file_of(test)).trim_start_matches("./");
        match out.iter_mut().find(|f| f.file == file) {
            Some(flow) => flow.checks.push(check.id.clone()),
            None => out.push(Flow { file: file.to_owned(), checks: vec![check.id.clone()] }),
        }
    }
    out
}

/// Of the checks a run is asked for, the flows that prove some and the checks that are left.
pub async fn split(running: &Running, task: u32, asked: &[String]) -> IdeResult<(Vec<Flow>, Vec<String>)> {
    let known = running.factory.read(|s| s.tasks.get(&task).map(|t| t.checks.clone()).unwrap_or_default()).await?;
    let flows = flows_of(known.iter().filter(|k| asked.contains(&k.id)));
    let rest = asked.iter().filter(|id| !flows.iter().any(|f| f.checks.contains(id))).cloned().collect();
    Ok((flows, rest))
}

/// The candidate a Tester has in its copy.
pub struct Tried<'a> {
    pub task: u32,
    pub candidate: &'a str,
    pub commit: &'a str,
    pub dir: &'a Path,
}

/// Runs `flows` against the API of the copy, at `address` or where a program started in it answers,
/// and records each. Returns what the Tester reads.
pub async fn check(
    running: &Running,
    seat: &AgentTaskFactory,
    tried: &Tried<'_>,
    flows: Vec<Flow>,
    address: Option<String>,
    cancel: &CancellationToken,
) -> IdeResult<String> {
    let given = address.map(|a| a.trim().trim_end_matches('/').to_owned()).filter(|a| !a.is_empty());
    let address = match given {
        Some(address) => address,
        None => {
            let folders = vec![(tried.task, tried.dir.to_path_buf())];
            let mut found = super::blocking(move || Ok(super::serving::addresses(folders))).await?;
            found.remove(&tried.task).ok_or_else(|| {
                IdeError::unavailable(
                    "These checks are proven by API flows, and no API of your copy answers. Start it from your workspace in \
                     the background and run board_check again. Give its `address` when it isn't found by itself.",
                )
            })?
        }
    };
    if !is_local(&address) {
        return Err(IdeError::invalid(format!(
            "{address} is not on this computer. A flow proves a check only against the API of your own copy."
        )));
    }
    let host = running.host()?;
    let project = running.places_of(tried.task).await?.root;
    let (dir, data) = (tried.dir.to_path_buf(), running.places.data.clone());
    let wanted = tried.commit.to_owned();
    let (root, tree) = super::blocking(move || {
        super::tools::exact(&dir, &wanted)?;
        Ok((dir.join(git::project_folder(&project)?), git::tree(&dir, &wanted)?))
    })
    .await?;
    let _held = running.stop_with(cancel);
    let mut out = String::new();
    for flow in flows {
        let file = in_folder(&root, tried.dir, &flow.file).ok_or_else(|| {
            IdeError::not_found(format!("There is no flow {} in candidate {}.", flow.file, tried.candidate))
        })?;
        let path = root.join(&file);
        let begun = super::now_ms();
        let run = || super::erase(send(&data, &root, &path, &address, cancel));
        let (mut text, mut result, history) = run().await?;
        let mut steady = true;
        // A pass has to repeat, as any test's.
        if result.passed && result.total_ms < REPEATED_MS {
            let (again_text, again, _) = run().await?;
            if !again.passed {
                (text, result, steady) = (again_text, again, false);
            }
        }
        if result.stopped || cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        if let Some(why) = unreached(&result) {
            return Err(IdeError::unavailable(format!(
                "The API at {address} doesn't answer ({why}), so nothing was recorded. Start it from your workspace, then run \
                 board_check again with its `address`."
            )));
        }
        let (traced, at) = (host.local_data_dir.clone(), root.clone());
        let (env, kept) = {
            let path = path.clone();
            super::blocking(move || {
                let env = ide_http::sign_in::setup(Some(&path), &at)?.and_then(|s| s.environment);
                Ok((env, keep(text, result, &history, |id| api_trace::read(&traced, &at, id))))
            })
            .await?
        };
        let bytes = serde_json::to_vec_pretty(&kept).map_err(|e| IdeError::internal(e.to_string()))?;
        let size = bytes.len();
        let digest = running.factory.keep_proof(bytes, "application/json").await?;
        let title = kept.result.run.title.clone();
        let record = Record {
            digest: digest.clone(),
            task: tried.task,
            candidate: tried.candidate.to_owned(),
            commit: tried.commit.to_owned(),
            tree: tree.clone(),
            by: seat.member.clone(),
            checks: flow.checks.clone(),
            file: file.clone(),
            title: title.clone(),
            env,
            passed: kept.result.passed,
            at_ms: begun,
            total_ms: kept.result.total_ms,
            steps: steps_of(&kept.result),
        };
        let as_check = checks::Run {
            digest: digest.clone(),
            task: tried.task,
            candidate: record.candidate.clone(),
            commit: record.commit.clone(),
            by: record.by.clone(),
            checks: flow.checks,
            kind: ProofKind::Request,
            title,
            command: None,
            passed: Some(record.passed),
            at_ms: begun,
            duration_ms: record.total_ms,
            bytes: size as f64,
            tree: tree.clone(),
            coverage: None,
        };
        let (dir, commit, data) = (tried.dir.to_path_buf(), tried.commit.to_owned(), data.clone());
        super::blocking(move || {
            // The run must not have changed what it was testing.
            super::tools::exact(&dir, &commit)?;
            add(&data, &Line::Run(Box::new(record)))?;
            checks::record(&data, &as_check)
        })
        .await?;
        if !steady {
            out.push_str("It passed once and then failed, so it can't be relied on. This is the second run.\n");
        }
        let _ = writeln!(out, "{}Proof {digest}: the flow's run, against {address}\n", told(&kept));
    }
    changed(running, tried.task).await;
    running.acted(&seat.member);
    Ok(out)
}

/// The windows read the task again: a run is no change of the record they would hear of.
async fn changed(running: &Running, task: u32) {
    let revision = running.factory.read(|s| s.revision).await.unwrap_or_default();
    running.tell(&IdeEvent::FactoryChanged { revision, tasks: vec![task], network: false });
}

fn is_local(address: &str) -> bool {
    let local = |url: url::Url| matches!(url.scheme(), "http" | "https") && ide_http::exec::is_loopback(&url);
    url::Url::parse(address).is_ok_and(local)
}

/// Whether `path` leads nowhere outside the folder it is read from.
fn stays(path: &str) -> bool {
    Path::new(path).components().all(|c| matches!(c, std::path::Component::Normal(_)))
}

/// `file` from the project's folder `root`, for one that is named from there or from the top of
/// its checkout.
fn in_folder(root: &Path, top: &Path, file: &str) -> Option<String> {
    if !stays(file) {
        return None;
    }
    if root.join(file).is_file() {
        return Some(file.to_owned());
    }
    let inside = top.join(file).strip_prefix(root).ok()?.to_string_lossy().replace('\\', "/");
    root.join(&inside).is_file().then_some(inside)
}

async fn send(
    data: &Path,
    root: &Path,
    path: &Path,
    address: &str,
    cancel: &CancellationToken,
) -> IdeResult<(String, HttpRunResult, Arc<History>)> {
    let file = path.to_path_buf();
    let text = super::blocking(move || Ok(std::fs::read_to_string(file)?)).await?;
    let (sessions, globals, holds) = (Sessions::default(), Mutex::default(), Holds::default());
    let history = Arc::new(History::new(data.join(HISTORY)));
    let runner = Runner {
        root,
        env_mount: None,
        sessions: &sessions,
        history: history.clone(),
        globals: &globals,
        agent: None,
        holds: &holds,
        report: &|_| {},
    };
    let request = HttpRunRequest {
        path: Some(path.into()),
        text: text.clone(),
        // The copy answers somewhere else than the project's files say.
        overrides: vec![("host".to_owned(), address.to_owned())],
        address: Some(address.to_owned()),
        ..Default::default()
    };
    let result = ide_http::flow::run(&runner, request, cancel).await?;
    Ok((text, result, history))
}

/// Why nothing was asked of the API at all. An API that ends in the middle of a flow did answer.
fn unreached(result: &HttpRunResult) -> Option<&str> {
    let first = result.results.iter().find(|r| r.state != HttpStepState::Passed)?;
    let error = first.error.as_deref().filter(|_| first.status.is_none())?;
    let low = error.to_lowercase();
    let none = ["connection refused", "tcp connect", "error trying to connect"].iter().any(|w| low.contains(w));
    none.then_some(error)
}

fn keep(text: String, result: HttpRunResult, history: &History, trace: impl Fn(&str) -> HttpTrace) -> FactoryFlowRun {
    let exchange = |r: &HttpStepResult| r.exchange.as_deref().and_then(|id| history.get(id).ok()).map(hidden);
    let exchanges = result.results.iter().map(exchange).collect();
    let traced = |r: &HttpStepResult| r.trace_id.as_deref().map(&trace).filter(|t| !t.entries.is_empty());
    let traces = result.results.iter().map(traced).collect();
    FactoryFlowRun { text, result, exchanges, traces }
}

/// An exchange without what must not lie in a record: tokens, passwords, cookies.
fn hidden(mut exchange: HttpExchange) -> HttpExchange {
    let headers = |list: &mut Vec<(String, String)>| {
        for (_, value) in list.iter_mut().filter(|(name, _)| is_secret(name)) {
            HIDDEN.clone_into(value);
        }
    };
    let body = |text: String| cut(hide_body(&text).unwrap_or(text));
    headers(&mut exchange.request.headers);
    exchange.request.url = hide_query(&exchange.request.url);
    exchange.entry.url = hide_query(&exchange.entry.url);
    exchange.request.body = exchange.request.body.map(|b| body(b.display()).into());
    if let Some(response) = &mut exchange.response {
        headers(&mut response.headers);
        response.truncated |= response.body.as_ref().is_some_and(|b| b.len() > BODY);
        response.body = response.body.take().map(body);
    }
    // What a script printed can be anything; its checks are in the result.
    (exchange.script, exchange.pre_script) = (None, None);
    exchange
}

fn cut(mut text: String) -> String {
    if text.len() > BODY {
        let end = (0..=BODY).rev().find(|i| text.is_char_boundary(*i)).unwrap_or(0);
        text.truncate(end);
    }
    text
}

/// `None` when there is nothing to hide, so the body stays as it was written.
fn hide_body(text: &str) -> Option<String> {
    if let Ok(mut value) = serde_json::from_str::<Value>(text) {
        let hid = hide_fields(&mut value);
        return hid.then(|| if text.contains('\n') { format!("{value:#}") } else { value.to_string() });
    }
    let form = !text.contains(char::is_whitespace) && text.contains('=');
    form.then(|| hide_pairs(text)).filter(|hid| hid != text)
}

fn hide_fields(value: &mut Value) -> bool {
    match value {
        Value::Array(items) => items.iter_mut().fold(false, |hid, item| hide_fields(item) | hid),
        Value::Object(fields) => fields.iter_mut().fold(false, |hid, (name, value)| {
            if is_secret(name) && !value.is_null() && !value.is_boolean() {
                *value = HIDDEN.into();
                return true;
            }
            hide_fields(value) | hid
        }),
        _ => false,
    }
}

fn hide_pairs(text: &str) -> String {
    let pair = |pair: &str| match pair.split_once('=') {
        Some((name, _)) if is_secret(name) => format!("{name}={HIDDEN}"),
        _ => pair.to_owned(),
    };
    text.split('&').map(pair).collect::<Vec<_>>().join("&")
}

fn hide_query(url: &str) -> String {
    match url.split_once('?') {
        Some((path, query)) => format!("{path}?{}", hide_pairs(query)),
        None => url.to_owned(),
    }
}

/// The flow's own steps as they ended. A step that was not sent because something it needs failed
/// is the one that failed: what it needs is no step of the flow.
fn steps_of(result: &HttpRunResult) -> Vec<TaskFlowStep> {
    let mut out = Vec::new();
    let mut needed: Option<&HttpStepResult> = None;
    for (step, own) in result.run.steps.iter().zip(&result.results) {
        if step.needed_by.is_some() {
            if own.state == HttpStepState::Failed {
                needed = Some(own);
            }
            continue;
        }
        let ended = needed.take().filter(|_| own.state == HttpStepState::Skipped).unwrap_or(own);
        let sent = ended.state != HttpStepState::Skipped;
        out.push(TaskFlowStep {
            request: step.request,
            line: step.line,
            title: name_of(step.title.as_deref(), step.name.as_deref(), &step.method, &step.url),
            method: step.method.clone(),
            url: step.url.clone(),
            state: match ended.state {
                HttpStepState::Passed => CheckState::Passed,
                HttpStepState::Failed => CheckState::Failed,
                HttpStepState::Skipped => CheckState::NotRun,
            },
            status: ended.status,
            ms: sent.then_some(ended.total_ms),
        });
    }
    out
}

fn name_of(title: Option<&str>, name: Option<&str>, method: &str, url: &str) -> String {
    title.or(name).map_or_else(|| format!("{method} {url}"), str::to_owned)
}

/// The name and the steps of a flow that was not run yet.
fn planned(text: &str) -> (Option<String>, Vec<TaskFlowStep>) {
    let Ok(file) = ide_http::parse::parse(text) else { return Default::default() };
    let steps = file.entries.iter().filter_map(|entry| match entry {
        Entry::Request(r) => Some(TaskFlowStep {
            request: r.block.index,
            line: r.block.line,
            title: name_of(r.title.as_deref(), r.block.name.as_deref(), &r.block.method, &r.block.url),
            method: r.block.method.clone(),
            url: r.block.url.clone(),
            state: CheckState::NotRun,
            status: None,
            ms: None,
        }),
        Entry::Run(_) => None,
    });
    (file.flow.clone(), steps.collect())
}

/// The run as its reader needs it: every step in a line, and why one failed.
fn told(kept: &FactoryFlowRun) -> String {
    let steps = steps_of(&kept.result);
    let ended = match steps.iter().position(|s| s.state == CheckState::Failed) {
        Some(at) => format!("failed at step {} of {}", at + 1, steps.len()),
        None => format!("passed, {} steps in {:.0} ms", steps.len(), kept.result.total_ms),
    };
    let mut out = format!("The flow “{}” {ended}.\n", kept.result.run.title);
    for (i, step) in steps.iter().enumerate() {
        let how = match (step.state, step.status) {
            (CheckState::NotRun, _) => "not sent".to_owned(),
            (_, Some(status)) => format!("{status}, {:.0} ms", step.ms.unwrap_or_default()),
            (_, None) => "no answer".to_owned(),
        };
        let mark = if step.state == CheckState::Failed { ". FAILED" } else { "" };
        let _ = writeln!(out, "{}. {}: {} {}, {how}{mark}", i + 1, step.title, step.method, step.url);
    }
    for result in kept.result.results.iter().filter(|r| r.state == HttpStepState::Failed) {
        for check in result.checks.iter().filter(|c| !c.passed) {
            let _ = writeln!(out, "Failed: {}. {}", check.name, check.message.as_deref().unwrap_or_default());
        }
        for error in result.error.iter().chain(&result.script_error) {
            let _ = writeln!(out, "Failed: {error}");
        }
        let body = result.exchange.as_ref().and_then(|_| kept.exchanges.get(result.step as usize)?.as_ref());
        if let Some(body) = body.and_then(|e| e.response.as_ref()?.body.as_deref()) {
            let _ = writeln!(out, "It answered: {}", body.chars().take(2000).collect::<String>());
        }
    }
    out
}

/// A recorded flow run for a session that opens its proof; `None` for any other proof.
pub fn proof_text(json: &str) -> Option<String> {
    serde_json::from_str::<FactoryFlowRun>(json).ok().map(|kept| told(&kept))
}

pub fn read(path: &Path) -> IdeResult<FactoryFlowRun> {
    serde_json::from_slice(&std::fs::read(path)?).map_err(|_| IdeError::invalid("This proof is not the run of a flow"))
}

// ---------------------------------------------------------------------------------------------
// Where the debugger stops

/// "src/OrderService.cs:58", from the project's folder; lines count from 1.
fn place_of(text: &str) -> IdeResult<FlowStop> {
    let place = text.trim().rsplit_once(':').and_then(|(path, line)| {
        let line = line.trim().parse::<u32>().ok()?.checked_sub(1)?;
        let path = path.trim().trim_start_matches("./");
        (!path.is_empty() && stays(path)).then(|| FlowStop { path: path.to_owned(), line })
    });
    place.ok_or_else(|| {
        IdeError::invalid(format!("`at` is a file of the project and its line, src/orders.ts:58, not {text}"))
    })
}

/// The places a Tester's results name, by the proof they are about.
pub fn places(named: Vec<(Vec<String>, String)>) -> IdeResult<Vec<(Vec<String>, FlowStop)>> {
    named.into_iter().map(|(proof, at)| Ok((proof, place_of(&at)?))).collect()
}

/// Remembers them with the flows' runs they are about; other proof has nothing to debug.
pub async fn keep_places(running: &Running, task: u32, places: Vec<(Vec<String>, FlowStop)>) -> IdeResult<()> {
    if places.is_empty() {
        return Ok(());
    }
    let data = running.places.data.clone();
    super::blocking(move || {
        let (runs, _) = kept(&data, task)?;
        for (proof, at) in places {
            for run in runs.iter().filter(|r| proof.contains(&r.digest)) {
                add(&data, &Line::Stop(Stop { task, digest: run.digest.clone(), at: at.clone() }))?;
            }
        }
        Ok(())
    })
    .await
}

// ---------------------------------------------------------------------------------------------
// The record

fn add(data: &Path, line: &Line) -> IdeResult<()> {
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(data.join(RUNS))?;
    let mut bytes = serde_json::to_vec(line).map_err(|e| IdeError::internal(e.to_string()))?;
    bytes.push(b'\n');
    file.write_all(&bytes)?;
    file.sync_data()?;
    Ok(())
}

/// The runs of a task's flows, oldest first, and where to stop in them. A line cut off by a crash
/// is none.
fn kept(data: &Path, task: u32) -> IdeResult<(Vec<Record>, Vec<Stop>)> {
    let text = match std::fs::read_to_string(data.join(RUNS)) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.into()),
    };
    let (mut runs, mut stops) = (Vec::new(), Vec::new());
    for line in text.lines().filter_map(|l| serde_json::from_str::<Line>(l).ok()) {
        match line {
            Line::Run(run) if run.task == task => runs.push(*run),
            Line::Stop(stop) if stop.task == task => stops.push(stop),
            _ => {}
        }
    }
    Ok((runs, stops))
}

/// The flows that prove the task's checks, each with its steps and what it did last.
pub fn of_task(root: &Path, data: &Path, detail: &TaskDetail) -> IdeResult<Vec<TaskFlow>> {
    let flows = flows_of(detail.checks.iter());
    if flows.is_empty() {
        return Ok(Vec::new());
    }
    let (runs, stops) = kept(data, detail.card.id)?;
    let folder = git::project_folder(root)?;
    let commit = detail.candidates.last().map(|k| k.commit.clone());
    let tree = commit.as_deref().and_then(|c| git::tree(root, c).ok());
    let workspace = detail.workspace.path.as_deref().filter(|_| detail.workspace.state == WorkspaceState::Ready);
    let places: Vec<PathBuf> = workspace.map(|w| w.join(&folder)).into_iter().chain([root.to_path_buf()]).collect();
    let list = flows.into_iter().map(|flow| {
        let inside = flow.file.strip_prefix(&folder).and_then(|f| f.strip_prefix('/')).filter(|_| !folder.is_empty());
        let names = [Some(flow.file.as_str()), inside];
        let last = runs.iter().rev().find(|r| names.contains(&Some(r.file.as_str())));
        let there = || names.into_iter().flatten().flat_map(|n| places.iter().map(move |p| (n, p.join(n))));
        let found = there().find(|(_, path)| path.is_file());
        // The same files are the same product, whichever candidate it was.
        let same =
            |r: &&Record| commit.as_ref() == Some(&r.commit) || !r.tree.is_empty() && tree.as_ref() == Some(&r.tree);
        let now = last.filter(same);
        let (title, steps) = match now {
            Some(run) => (Some(run.title.clone()), run.steps.clone()),
            None => {
                let committed = commit.as_deref().and_then(|c| {
                    names.into_iter().flatten().find_map(|n| {
                        let of = if folder.is_empty() { format!("{c}:{n}") } else { format!("{c}:{folder}/{n}") };
                        git::run(root, &["show", &of]).ok().filter(|out| out.ok).map(|out| out.stdout)
                    })
                });
                let text = committed.or_else(|| std::fs::read_to_string(&found.as_ref()?.1).ok());
                planned(&text.unwrap_or_default())
            }
        };
        let file = last.map(|r| r.file.clone()).or_else(|| found.as_ref().map(|(name, _)| (*name).to_owned()));
        let file = file.unwrap_or_else(|| flow.file.clone());
        let stem = || Path::new(&file).file_stem().unwrap_or_default().to_string_lossy().into_owned();
        TaskFlow {
            title: title.filter(|t| !t.is_empty()).unwrap_or_else(stem),
            path: found.map(|(_, path)| IpcPath::from(path)),
            checks: flow.checks,
            steps,
            run: last.map(|r| TaskFlowRun {
                digest: r.digest.clone(),
                candidate: r.candidate.clone(),
                by: r.by.clone(),
                at_ms: r.at_ms,
                env: r.env.clone(),
                passed: r.passed,
                total_ms: r.total_ms,
                stale: now.is_none(),
                stop: stops.iter().rev().find(|s| s.digest == r.digest).map(|s| s.at.clone()),
            }),
            file,
        }
    });
    Ok(list.collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ide_core::http_run::HttpRunStep;
    use serde_json::json;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    const ORDER: &str = "# @flow Place an order\n\n### Sign in\nPOST {{host}}/sessions\nContent-Type: application/json\n\n{\"password\":\"p4ss\"}\n\n### After closing\nPOST {{host}}/orders\n\n> {% client.test(\"refuses the order\", () => client.assert(response.status === 409, \"expected 409, got \" + response.status)); %}\n\n### Clean up\nDELETE {{host}}/orders/1\n";

    /// Answers each path with a status and a body; everything else is not found.
    async fn api(answers: &'static [(&'static str, u16, &'static str)]) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let mut buffer = [0u8; 8192];
                let n = socket.read(&mut buffer).await.unwrap_or(0);
                let text = String::from_utf8_lossy(&buffer[..n]).into_owned();
                let path = text.split_whitespace().nth(1).unwrap_or_default().to_owned();
                let (_, status, body) = answers.iter().find(|a| a.0 == path).copied().unwrap_or(("", 404, "{}"));
                let head = format!(
                    "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nSet-Cookie: a=b\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = socket.write_all(format!("{head}{body}").as_bytes()).await;
            }
        });
        address
    }

    fn commit(at: &Path, files: &[(&str, &str)]) -> String {
        for (path, text) in files {
            std::fs::create_dir_all(at.join(path).parent().unwrap()).unwrap();
            std::fs::write(at.join(path), text).unwrap();
        }
        git::text(at, &["add", "-A"]).unwrap();
        git::text(at, &["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-q", "--allow-empty", "-m", "x"])
            .unwrap();
        git::head(at).unwrap()
    }

    /// As a host of an earlier version answers: it knows nothing of flows.
    fn detail(commit: Option<&str>, workspace: Option<&Path>) -> TaskDetail {
        let candidates = commit.map(|commit| {
            json!({ "letter": "A", "round": 1, "commit": commit, "base": "", "branch": "", "by": "Builder-1", "atMs": 0.0,
                "files": 1, "added": 1, "removed": 0, "state": "testing" })
        });
        serde_json::from_value(json!({
            "card": { "id": 52, "title": "Refuse orders after closing", "line": "", "state": "testing", "size": "small",
                "priority": "normal", "order": 0, "next": false, "people": [], "checksTotal": 2, "checksPassed": 0,
                "checksFailed": 0, "returns": 0, "sinceMs": 0.0, "after": [], "fresh": false, "revision": 1 },
            "goal": "", "includes": [], "excludes": [], "personJudges": [], "mayTouch": [], "mustNotTouch": [],
            "checks": [
                { "id": "c1", "text": "Refuses", "state": "notRun", "proof": [], "fromComment": false,
                    "test": "http/flows/order.http › After closing" },
                { "id": "c2", "text": "Counts", "state": "notRun", "proof": [], "fromComment": false,
                    "test": "tests/count.test.js" }
            ],
            "checksLocked": true, "people": [], "messages": [], "candidates": candidates.into_iter().collect::<Vec<_>>(),
            "rounds": [], "links": [], "grants": [], "decisions": [], "changes": [],
            "workspace": { "state": if workspace.is_some() { "ready" } else { "none" }, "path": workspace },
            "edits": []
        }))
        .unwrap()
    }

    fn result(steps: &[(Option<&str>, HttpStepState, Option<u16>)]) -> HttpRunResult {
        let step = |i: usize, needed_by: Option<&str>| HttpRunStep {
            file: None,
            request: i as u32,
            line: 0,
            name: None,
            title: Some(format!("Step {i}")),
            method: "GET".into(),
            url: "{{host}}/a".into(),
            profile: None,
            needed_by: needed_by.map(str::to_owned),
        };
        let results = steps.iter().enumerate().map(|(i, (_, state, status))| {
            serde_json::from_value(json!({
                "step": i, "state": state, "startMs": 0.0, "totalMs": 5.0, "ttfbMs": 1.0, "status": status,
                "statusText": "", "size": 0.0, "checks": [], "uses": [], "saved": [], "resent": false, "tried": [],
                "unnoticed": []
            }))
            .unwrap()
        });
        HttpRunResult {
            results: results.collect(),
            passed: steps.iter().all(|s| s.1 == HttpStepState::Passed),
            stopped: false,
            total_ms: 10.0,
            run: ide_core::http_run::HttpRunInfo {
                id: "r".into(),
                title: "Place an order".into(),
                file: None,
                only: None,
                started_ms: 0.0,
                agent: None,
                steps: steps.iter().enumerate().map(|(i, s)| step(i, s.0)).collect(),
            },
        }
    }

    fn record(digest: &str, commit: &str, tree: &str, result: &HttpRunResult) -> Record {
        Record {
            digest: digest.into(),
            task: 52,
            candidate: "A".into(),
            commit: commit.into(),
            tree: tree.into(),
            by: "Tester-1".into(),
            checks: vec!["c1".into()],
            file: "http/flows/order.http".into(),
            title: "Place an order".into(),
            env: Some("test".into()),
            passed: result.passed,
            at_ms: 1.0,
            total_ms: result.total_ms,
            steps: steps_of(result),
        }
    }

    #[test]
    fn a_flow_is_told_from_a_test_of_the_suite() {
        for flow in ["http/order.http", "http/order.http › After closing", "api/a.rest", "http/order.HTTP:12"] {
            assert!(is_flow(flow), "{flow}");
        }
        for test in ["tests/http.test.js › adds", "tests/test_http.py::test_b", "src/lib.rs (a.http)", ""] {
            assert!(!is_flow(test), "{test}");
        }
        let flows = flows_of(detail(None, None).checks.iter());
        assert_eq!(flows, [Flow { file: "http/flows/order.http".into(), checks: vec!["c1".into()] }]);
    }

    #[test]
    fn a_step_whose_need_failed_is_the_one_that_failed() {
        let steps = steps_of(&result(&[
            (None, HttpStepState::Passed, Some(200)),
            (Some("Step 2"), HttpStepState::Failed, Some(500)),
            (None, HttpStepState::Skipped, None),
            (None, HttpStepState::Skipped, None),
        ]));
        let ended: Vec<_> = steps.iter().map(|s| (s.request, s.state, s.status)).collect();
        assert_eq!(
            ended,
            [(0, CheckState::Passed, Some(200)), (2, CheckState::Failed, Some(500)), (3, CheckState::NotRun, None)]
        );
        assert_eq!(steps[2].ms, None);
    }

    #[test]
    fn secrets_are_hidden_wherever_they_are() {
        assert_eq!(
            hide_body(r#"{"user":{"password":"p"},"list":[{"accessToken":"t"}],"id":1}"#).map(|b| b.contains(HIDDEN)),
            Some(true)
        );
        assert_eq!(hide_body("{\"id\":  1}"), None);
        assert_eq!(hide_body("name=a&password=b"), Some(format!("name=a&password={HIDDEN}")));
        assert_eq!(hide_body("a plain = text"), None);
        assert_eq!(hide_query("http://a/b?api_key=1&c=2"), format!("http://a/b?api_key={HIDDEN}&c=2"));
        assert_eq!(cut("é".repeat(BODY)).len(), BODY);
    }

    #[test]
    fn a_place_to_stop_is_a_line_of_the_project() {
        assert_eq!(place_of("src/orders.ts:58").unwrap(), FlowStop { path: "src/orders.ts".into(), line: 57 });
        for bad in ["src/orders.ts", "src/orders.ts:0", "../orders.ts:3", "/etc/passwd:1", ":4", ""] {
            assert!(place_of(bad).is_err(), "{bad}");
        }
    }

    #[tokio::test]
    async fn a_run_is_kept_with_every_step_and_without_secrets() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("order.http");
        std::fs::write(&path, ORDER).unwrap();
        let address =
            api(&[("/sessions", 200, r#"{"token":"s3cr3t-value","id":7}"#), ("/orders", 201, r#"{"id":1}"#)]).await;
        let (text, result, history) =
            send(dir.path(), dir.path(), &path, &address, &CancellationToken::new()).await.unwrap();
        assert!(!result.passed && unreached(&result).is_none(), "{result:?}");
        let kept = keep(text, result, &history, |_| HttpTrace::default());
        let states: Vec<_> = steps_of(&kept.result).iter().map(|s| (s.state, s.status)).collect();
        assert_eq!(
            states,
            [(CheckState::Passed, Some(200)), (CheckState::Failed, Some(201)), (CheckState::NotRun, None)]
        );
        let json = serde_json::to_string(&kept).unwrap();
        assert!(!json.contains("s3cr3t-value") && !json.contains("a=b"), "{json}");
        assert!(!serde_json::to_string(&kept.exchanges).unwrap().contains("p4ss"));
        assert!(kept.exchanges[2].is_none() && kept.traces.iter().all(Option::is_none));
        let said = proof_text(&json).unwrap();
        assert!(said.starts_with("The flow “Place an order” failed at step 2 of 3."), "{said}");
        assert!(
            said.contains("expected 409, got 201") && said.contains("3. Clean up: DELETE {{host}}/orders/1, not sent")
        );
        assert_eq!(proof_text("{\"a\":1}"), None);
    }

    #[tokio::test]
    async fn an_api_that_is_not_there_proves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("order.http");
        std::fs::write(&path, ORDER).unwrap();
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        let (_, result, _) =
            send(dir.path(), dir.path(), &path, &format!("http://{closed}"), &CancellationToken::new()).await.unwrap();
        assert!(unreached(&result).is_some(), "{result:?}");
        assert!(is_local("http://localhost:5100") && is_local("http://127.0.0.1:5100"));
        assert!(!is_local("https://staging.example.com") && !is_local("file:///etc") && !is_local("localhost"));
    }

    #[test]
    fn a_task_s_flows_show_their_last_run_and_know_when_it_is_old() {
        let (repo, data) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let (at, data) = (repo.path(), data.path());
        git::text(at, &["init", "-q", "-b", "main"]).unwrap();
        let first = commit(at, &[("http/flows/order.http", ORDER)]);
        let old = detail(Some(&first), Some(at));
        assert!(old.flows.is_empty());

        let flows = of_task(at, data, &old).unwrap();
        assert_eq!((flows.len(), flows[0].title.as_str(), flows[0].steps.len()), (1, "Place an order", 3));
        assert!(flows[0].run.is_none() && flows[0].steps.iter().all(|s| s.state == CheckState::NotRun));
        assert_eq!(flows[0].path.as_ref().unwrap().0, at.join("http/flows/order.http"));

        let failed = result(&[(None, HttpStepState::Passed, Some(200)), (None, HttpStepState::Failed, Some(201))]);
        add(data, &Line::Run(Box::new(record("d1", &first, &git::tree(at, &first).unwrap(), &failed)))).unwrap();
        let stop = Stop { task: 52, digest: "d1".into(), at: FlowStop { path: "a.cs".into(), line: 57 } };
        add(data, &Line::Stop(stop)).unwrap();
        std::fs::OpenOptions::new()
            .append(true)
            .open(data.join(RUNS))
            .unwrap()
            .write_all(b"{\"type\":\"run\",\"digest\":\"d")
            .unwrap();
        let flows = of_task(at, data, &old).unwrap();
        let run = flows[0].run.as_ref().unwrap();
        assert_eq!((run.digest.as_str(), run.stale, run.stop.as_ref().unwrap().line), ("d1", false, 57));
        assert_eq!(flows[0].steps[1].state, CheckState::Failed);

        // A commit of the same files is the same product; other files are not.
        let same = commit(at, &[]);
        assert!(!of_task(at, data, &detail(Some(&same), None)).unwrap()[0].run.as_ref().unwrap().stale);
        let next = commit(at, &[("src/a.cs", "fixed")]);
        let flows = of_task(at, data, &detail(Some(&next), None)).unwrap();
        assert!(flows[0].run.as_ref().unwrap().stale);
        assert!(flows[0].steps.len() == 3 && flows[0].steps.iter().all(|s| s.state == CheckState::NotRun));
    }
}
