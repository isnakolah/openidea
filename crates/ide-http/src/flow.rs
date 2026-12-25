//! Running requests with what they need: one request after the ones it names in `# @needs`, or
//! every request of a file in order (a flow). Each request is sent as its sign-in profile, checked
//! by its `client.test`s, and reported as it starts and ends.

use crate::history::History;
use crate::parse::{self, Entry, HttpFile};
use crate::script::{self, GlobalsDelta};
use crate::sign_in::{self, Context, SIGNED_OUT, Sessions, Setup, now_ms, with_address};
use crate::{EnvSearch, Environments, HttpExchange, HttpResponse, PreparedRun, RunInput};
use ide_core::http_run::{
    HttpRunCheck, HttpRunEvent, HttpRunInfo, HttpRunResult, HttpRunStep, HttpRunValue, HttpSignInUse, HttpStepResult,
    HttpStepState,
};
use ide_core::{CancellationToken, IdeError, IdeResult, IpcPath};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

/// More requests than this in one run is a mistake (files that need each other's files).
const MAX_STEPS: usize = 500;

/// What to run and how, as the UI or an agent asks for it.
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpRunRequest {
    /// The file `text` is the buffer of; `None` for a request that is in no file yet.
    pub path: Option<IpcPath>,
    pub text: String,
    /// One request (and what it needs); every request of the file without it.
    pub only: Option<u32>,
    /// Start at this request, with the values the last run left.
    pub from: Option<u32>,
    pub env: Option<String>,
    /// The folder whose environment files apply, when several could; the nearest without it.
    #[serde(default)]
    pub env_dir: Option<IpcPath>,
    /// The profile `only` is sent as, over the file's own; `none` sends it signed out.
    pub profile: Option<String>,
    pub overrides: Vec<(String, String)>,
    /// What `{{host}}` is when nothing in the files says.
    pub address: Option<String>,
    /// Also try each step's checks on broken answers, to find the ones that notice nothing.
    pub prove: bool,
    /// The run's name when the file has none.
    pub title: Option<String>,
    /// Before the last request, wait until [`Holds::release`] is called with this name: the
    /// database is read then, after what the request needs was created.
    pub hold: Option<String>,
    /// Wait before this request of the file instead, be it the first.
    pub hold_at: Option<u32>,
}

/// The runs waiting before their last request.
#[derive(Default)]
pub struct Holds(Mutex<HashMap<String, Arc<tokio::sync::Notify>>>);

impl Holds {
    /// Nobody answering must not keep a run open.
    const LIMIT: std::time::Duration = std::time::Duration::from_secs(10);

    pub fn release(&self, hold: &str) {
        if let Some(waiting) = self.0.lock().get(hold) {
            waiting.notify_one();
        }
    }

    async fn wait(&self, hold: &str, cancel: &CancellationToken, announce: impl FnOnce()) {
        let notify = Arc::new(tokio::sync::Notify::new());
        self.0.lock().insert(hold.to_owned(), notify.clone());
        announce();
        tokio::select! {
            () = notify.notified() => {}
            () = cancel.cancelled() => {}
            () = tokio::time::sleep(Self::LIMIT) => {}
        }
        self.0.lock().remove(hold);
    }
}

/// What a run works with besides its request.
pub struct Runner<'a> {
    pub root: &'a Path,
    /// The scratches or content root the file is in, outside the project: its environment files are looked for there.
    pub env_mount: Option<PathBuf>,
    pub sessions: &'a Sessions,
    pub history: Arc<History>,
    /// `client.global` of the project.
    pub globals: &'a Mutex<HashMap<String, String>>,
    /// The agent task running it.
    pub agent: Option<String>,
    pub holds: &'a Holds,
    pub report: &'a (dyn Fn(HttpRunEvent) + Send + Sync),
}

struct Source {
    path: Option<PathBuf>,
    text: Arc<str>,
    parsed: HttpFile,
    /// Read the first time a name isn't in the file itself.
    imports: Option<Vec<usize>>,
}

/// A request to send, with the file it is in.
#[derive(Clone)]
struct Planned {
    path: Option<PathBuf>,
    text: Arc<str>,
    index: u32,
    overrides: Vec<(String, String)>,
    /// Variables its text reads, for the result's "values it used".
    reads: Vec<String>,
    own_profile: Option<String>,
    step: HttpRunStep,
}

struct Plan<'a> {
    root: &'a Path,
    cancel: &'a CancellationToken,
    sources: Vec<Source>,
    steps: Vec<Planned>,
    done: HashSet<(usize, u32)>,
    open: Vec<(usize, u32, String)>,
}

impl Plan<'_> {
    fn add_source(&mut self, path: Option<PathBuf>, text: String) -> IdeResult<usize> {
        if let Some(at) = self.sources.iter().position(|s| s.path.is_some() && s.path == path) {
            return Ok(at);
        }
        let parsed = parse::parse_cancellable(&text, self.cancel)?;
        self.sources.push(Source { path, text: text.into(), parsed, imports: None });
        Ok(self.sources.len() - 1)
    }

    fn named(&self, source: usize, name: &str) -> Vec<(usize, u32)> {
        self.sources[source]
            .parsed
            .entries
            .iter()
            .filter_map(|entry| match entry {
                Entry::Request(r) if r.block.name.as_deref() == Some(name) => Some((source, r.block.index)),
                _ => None,
            })
            .collect()
    }

    /// The request called `name`: the file's own, else one of its imports'.
    fn find(&mut self, source: usize, name: &str) -> IdeResult<(usize, u32)> {
        let mut hits = self.named(source, name);
        if hits.is_empty() {
            if self.sources[source].imports.is_none() {
                let files = match &self.sources[source].path {
                    Some(path) => {
                        crate::import_run::imported(&self.sources[source].parsed, path, self.root, self.cancel)?
                    }
                    None => Vec::new(),
                };
                let mut imports = Vec::new();
                for (path, text) in files {
                    imports.push(self.add_source(Some(path), text)?);
                }
                self.sources[source].imports = Some(imports);
            }
            for import in self.sources[source].imports.clone().unwrap_or_default() {
                hits.extend(self.named(import, name));
            }
        }
        match hits.as_slice() {
            [hit] => Ok(*hit),
            [] => Err(IdeError::not_found(format!(
                "no request is called `{name}`: name it with `# @name {name}`, or import the file it is in"
            ))),
            _ => Err(IdeError::invalid(format!("more than one request is called `{name}`"))),
        }
    }

    /// Adds request `index` of `source` after everything it needs, each request once.
    fn add(&mut self, source: usize, index: u32, needed_by: Option<&str>, needs: bool) -> IdeResult<()> {
        if self.cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        if self.done.contains(&(source, index)) {
            return Ok(());
        }
        let src = &self.sources[source];
        let raw = match src.parsed.entries.get(index as usize) {
            Some(Entry::Request(raw)) => raw.clone(),
            Some(Entry::Run(_)) => return self.add_run(source, index),
            None => return Err(IdeError::not_found(format!("no request #{}", index + 1))),
        };
        let label = raw.block.name.clone().unwrap_or_else(|| format!("{} {}", raw.block.method, raw.block.url));
        if self.open.iter().any(|(s, i, _)| (*s, *i) == (source, index)) {
            let names = self.open.iter().map(|(_, _, name)| name.as_str()).collect::<Vec<_>>().join(", ");
            return Err(IdeError::invalid(format!("requests need each other: {names}, {label}")));
        }
        self.open.push((source, index, label.clone()));
        if needs {
            for name in &raw.needs {
                let (s, i) = self.find(source, name)?;
                self.add(s, i, Some(&label), true)?;
            }
        }
        self.open.pop();
        if self.steps.len() >= MAX_STEPS {
            return Err(IdeError::invalid(format!("more than {MAX_STEPS} requests in one run")));
        }
        self.done.insert((source, index));
        let src = &self.sources[source];
        self.steps.push(Planned {
            path: src.path.clone(),
            text: src.text.clone(),
            index,
            overrides: Vec::new(),
            reads: reads(&raw),
            own_profile: raw.profile.clone().or_else(|| src.parsed.profile.clone()),
            step: HttpRunStep {
                file: src.path.clone().map(IpcPath::from),
                request: index,
                line: raw.block.line,
                name: raw.block.name.clone(),
                title: raw.title.clone(),
                method: raw.block.method.clone(),
                url: raw.block.url.clone(),
                profile: None,
                needed_by: needed_by.map(str::to_owned),
            },
        });
        Ok(())
    }

    /// The requests of a `run other.http` line, as if they were written here.
    fn add_run(&mut self, source: usize, index: u32) -> IdeResult<()> {
        let (path, text) = (self.sources[source].path.clone(), self.sources[source].text.clone());
        for step in crate::resolve_run_cancellable(path.as_deref(), &text, index, Some(self.root), self.cancel)? {
            let at = self.add_source(Some(step.file.to_path_buf()), step.text)?;
            let before = self.steps.len();
            self.add(at, step.index, None, true)?;
            for planned in &mut self.steps[before..] {
                planned.overrides.clone_from(&step.overrides);
            }
        }
        Ok(())
    }
}

/// The names in `{{…}}` a request reads, dynamic ones (`$uuid`) left out, in order.
fn reads(raw: &parse::RawRequest) -> Vec<String> {
    let body = raw.body.iter().filter_map(|part| match part {
        parse::BodyPart::Text(text) => Some(text.as_str()),
        parse::BodyPart::File(_) => None,
    });
    let texts = std::iter::once(raw.block.url.as_str()).chain(raw.headers.iter().map(|(_, v)| v.as_str())).chain(body);
    let mut names = Vec::new();
    for text in texts {
        let mut rest = text;
        while let Some((_, tail)) = rest.split_once("{{") {
            let Some((name, after)) = tail.split_once("}}") else { break };
            let name = name.trim();
            if !name.is_empty() && !name.starts_with('$') && !names.iter().any(|n| n == name) {
                names.push(name.to_owned());
            }
            rest = after;
        }
    }
    names
}

/// Whether a variable holds something to keep off the screen, going by its name.
pub fn is_secret(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    ["token", "password", "passwd", "secret", "apikey", "api_key", "api-key", "cookie", "credential", "authorization"]
        .iter()
        .any(|word| name.contains(word))
}

fn shown(name: &str, value: &str, from: Option<u32>) -> HttpRunValue {
    let secret = is_secret(name);
    let value = if secret { "\u{2022}".repeat(8) } else { value.chars().take(200).collect() };
    HttpRunValue { name: name.to_owned(), value, secret, from }
}

/// Runs `request` and reports each step. Fails only when nothing could be planned (a broken file,
/// a name that isn't there); a request that fails is part of the result.
pub async fn run(runner: &Runner<'_>, request: HttpRunRequest, cancel: &CancellationToken) -> IdeResult<HttpRunResult> {
    let path = request.path.as_ref().map(|p| p.to_path_buf());
    let setup = {
        let (path, root) = (path.clone(), runner.root.to_path_buf());
        blocking(move || sign_in::setup(path.as_deref(), &root)).await?
    };
    let mut setup = setup.unwrap_or_default();
    // Another copy of the project answers elsewhere than its files say; it is signed in to there too.
    let given = request.overrides.iter().rev().find(|(name, _)| name == "host").map(|(_, host)| host);
    if let Some(host) = given {
        setup.address = Some(host.clone());
    } else if setup.address.is_none() {
        setup.address.clone_from(&request.address);
    }
    let env = request.env.clone().or_else(|| setup.environment.clone());

    let (mut steps, flow) = {
        let (root, cancel, request, path) = (runner.root.to_path_buf(), cancel.clone(), request.clone(), path.clone());
        blocking(move || plan(&root, path, &request, &cancel)).await?
    };
    let target = steps.len().saturating_sub(1);
    for (i, planned) in steps.iter_mut().enumerate() {
        let chosen = request.only.is_some() && i == target;
        planned.step.profile = profile_of(planned, request.profile.as_deref(), chosen, &setup);
    }
    let title = flow.or_else(|| request.title.clone()).or_else(|| steps.last().map(|s| label(&s.step)));
    let info = HttpRunInfo {
        id: uuid::Uuid::new_v4().simple().to_string(),
        title: title.unwrap_or_default(),
        file: request.path.clone(),
        only: request.only,
        started_ms: now_ms(),
        agent: runner.agent.clone(),
        steps: steps.iter().map(|s| s.step.clone()).collect(),
    };
    (runner.report)(HttpRunEvent::Started { run: info.clone() });

    // A whole flow starts from nothing: one that only works with what an earlier run left behind
    // is not a test.
    let fresh = request.only.is_none() && request.from.is_none();
    let mut globals = if fresh { HashMap::new() } else { runner.globals.lock().clone() };
    // Moves on by the time spent waiting, which isn't the API's.
    let mut started = Instant::now();
    let since = |started: Instant| started.elapsed().as_secs_f64() * 1000.0;
    let mut set_by: HashMap<String, u32> = HashMap::new();
    let mut results: Vec<HttpStepResult> = Vec::new();
    let mut going = true;
    for (i, planned) in steps.iter().enumerate() {
        let step = i as u32;
        let held = match request.hold_at {
            Some(at) => planned.step.needed_by.is_none() && planned.step.request == at,
            None => i > 0 && i == target,
        };
        if let Some(hold) = request.hold.as_deref().filter(|_| going && held) {
            let before = Instant::now();
            let event = HttpRunEvent::Held { run: info.id.clone(), hold: hold.to_owned() };
            runner.holds.wait(hold, cancel, || (runner.report)(event)).await;
            started += before.elapsed();
        }
        let result = if going && !cancel.is_cancelled() {
            let start_ms = since(started);
            (runner.report)(HttpRunEvent::StepStarted { run: info.id.clone(), step, start_ms });
            let base = with_address(&globals, setup.address.as_deref());
            let sent = Step {
                runner,
                setup: &setup,
                env: env.as_deref(),
                request: &request,
                planned,
                cancel,
                run_id: &info.id,
            };
            let mut result = blank(step, start_ms);
            result.uses = sent.uses(&base, &set_by).await;
            match sent.send(&base, &mut result).await {
                Ok(delta) => {
                    for (name, value) in &delta.set {
                        result.saved.push(shown(name, value, None));
                        set_by.insert(name.clone(), step);
                    }
                    result.saved.sort_by(|a, b| a.name.cmp(&b.name));
                    delta.apply(&mut globals);
                    delta.apply(&mut runner.globals.lock());
                }
                Err(e) if cancel.is_cancelled() || e.kind == ide_core::error::ErrorKind::Cancelled => {
                    result.state = HttpStepState::Skipped;
                }
                Err(e) => {
                    result.state = HttpStepState::Failed;
                    result.error = Some(e.message);
                }
            }
            result.total_ms = result.total_ms.max(since(started) - start_ms);
            going = result.state == HttpStepState::Passed;
            result
        } else {
            blank(step, since(started))
        };
        (runner.report)(HttpRunEvent::StepDone { run: info.id.clone(), result: Box::new(result.clone()) });
        results.push(result);
    }
    let total_ms = since(started);
    let passed = going && !results.is_empty();
    let stopped = cancel.is_cancelled();
    (runner.report)(HttpRunEvent::Finished { run: info.id.clone(), passed, stopped, total_ms });
    Ok(HttpRunResult { run: info, results, passed, stopped, total_ms })
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> IdeResult<T> + Send + 'static) -> IdeResult<T> {
    tokio::task::spawn_blocking(f).await.map_err(|e| IdeError::internal(e.to_string()))?
}

fn label(step: &HttpRunStep) -> String {
    step.title.clone().or_else(|| step.name.clone()).unwrap_or_else(|| format!("{} {}", step.method, step.url))
}

/// The requests to send, in order, and the flow's name.
fn plan(
    root: &Path,
    path: Option<PathBuf>,
    request: &HttpRunRequest,
    cancel: &CancellationToken,
) -> IdeResult<(Vec<Planned>, Option<String>)> {
    let mut plan =
        Plan { root, cancel, sources: Vec::new(), steps: Vec::new(), done: HashSet::new(), open: Vec::new() };
    // As imports resolve: the same file through a symlink is one source.
    let path = path.map(|p| std::fs::canonicalize(&p).unwrap_or(p));
    let source = plan.add_source(path, request.text.clone())?;
    let count = plan.sources[source].parsed.entries.len() as u32;
    match (request.only, request.from) {
        (Some(index), _) => plan.add(source, index, None, true)?,
        // The values of the steps before are still there: nothing is sent again for them.
        (None, Some(from)) => (from..count).try_for_each(|index| plan.add(source, index, None, false))?,
        (None, None) => (0..count).try_for_each(|index| plan.add(source, index, None, true))?,
    }
    if plan.steps.is_empty() {
        return Err(IdeError::not_found("the file has no requests"));
    }
    for planned in &mut plan.steps {
        planned.overrides.extend(request.overrides.iter().cloned());
    }
    let flow = plan.sources[source].parsed.flow.clone();
    Ok((plan.steps, flow))
}

/// Who a request is sent as. The profile picked for a single request wins over the file's, also
/// "signed out"; what it needs first keeps its own, so a signed-out try still has its data.
fn profile_of(planned: &Planned, picked: Option<&str>, chosen: bool, setup: &Setup) -> Option<String> {
    let own = planned.own_profile.as_deref();
    let name = if chosen && picked.is_some() {
        picked
    } else {
        own.or(setup.default_profile.as_deref()).or(picked.filter(|p| *p != SIGNED_OUT))
    };
    // A sign-in request is how a token is got: it has no use for one.
    let signs_in = setup.profiles.values().flat_map(|p| p.sign_in.iter().chain(&p.refresh)).any(|r| {
        planned.step.name.as_deref() == Some(r.request.as_str())
            && planned.path.as_deref().and_then(Path::file_name)
                == Path::new(r.file.as_deref().unwrap_or("auth.http")).file_name()
    });
    name.filter(|n| *n != SIGNED_OUT && (!signs_in || own.is_some())).map(str::to_owned)
}

fn blank(step: u32, start_ms: f64) -> HttpStepResult {
    HttpStepResult {
        step,
        state: HttpStepState::Skipped,
        exchange: None,
        start_ms,
        total_ms: 0.0,
        ttfb_ms: 0.0,
        status: None,
        status_text: String::new(),
        size: 0.0,
        error: None,
        checks: Vec::new(),
        script_error: None,
        uses: Vec::new(),
        saved: Vec::new(),
        trace_id: None,
        sign_in: None,
        resent: false,
        tried: Vec::new(),
        unnoticed: Vec::new(),
    }
}

struct Step<'a> {
    runner: &'a Runner<'a>,
    setup: &'a Setup,
    env: Option<&'a str>,
    request: &'a HttpRunRequest,
    planned: &'a Planned,
    cancel: &'a CancellationToken,
    run_id: &'a str,
}

impl Step<'_> {
    /// The variables the request reads, as it will get them.
    async fn uses(&self, globals: &HashMap<String, String>, set_by: &HashMap<String, u32>) -> Vec<HttpRunValue> {
        if self.planned.reads.is_empty() {
            return Vec::new();
        }
        let root = self.runner.root.to_path_buf();
        let env = self.env.map(str::to_owned);
        let (env_file, env_dir, env_mount) = self.env_from();
        let env_vars = blocking(move || {
            let search =
                EnvSearch { project_root: Some(&root), mount_root: env_mount.as_deref(), env_dir: env_dir.as_deref() };
            Ok(Environments::load_for(env_file.as_deref(), search)?.variables(env.as_deref()))
        })
        .await
        .unwrap_or_default();
        let over: HashMap<&str, &str> =
            self.planned.overrides.iter().rev().map(|(k, v)| (k.as_str(), v.as_str())).collect();
        self.planned
            .reads
            .iter()
            .filter_map(|name| {
                let value = over
                    .get(name.as_str())
                    .copied()
                    .or_else(|| self.env.and_then(|_| env_vars.get(name)).map(String::as_str))
                    .or_else(|| globals.get(name).map(String::as_str))
                    .or_else(|| env_vars.get(name).map(String::as_str))?;
                let from = set_by.get(name).copied().filter(|_| !over.contains_key(name.as_str()));
                Some(shown(name, value, from))
            })
            .collect()
    }

    /// The file whose environments apply, the folder chosen for it and its mount. It is the file that
    /// was started, also for the requests it runs from others.
    fn env_from(&self) -> (Option<PathBuf>, Option<PathBuf>, Option<PathBuf>) {
        let file = self.request.path.as_ref().map(|p| p.to_path_buf()).or_else(|| self.planned.path.clone());
        let dir = self.request.env_dir.as_ref().map(|d| d.to_path_buf());
        (file, dir, self.runner.env_mount.clone())
    }

    async fn prepare(&self, globals: &HashMap<String, String>) -> IdeResult<PreparedRun> {
        let planned = self.planned.clone();
        let (root, env) = (self.runner.root.to_path_buf(), self.env.map(str::to_owned));
        let (globals, cancel) = (globals.clone(), self.cancel.clone());
        let (env_file, env_dir, env_mount) = self.env_from();
        blocking(move || {
            let input = RunInput {
                overrides: &planned.overrides,
                env_file: env_file.as_deref(),
                env_dir: env_dir.as_deref(),
                env_mount: env_mount.as_deref(),
                ..RunInput::new(&planned.text, planned.index, planned.path.as_deref(), Some(&root), env.as_deref())
            };
            crate::prepare_run(&input, &globals, &cancel)
        })
        .await
    }

    async fn send(&self, globals: &HashMap<String, String>, result: &mut HttpStepResult) -> IdeResult<GlobalsDelta> {
        let mut prepared = self.prepare(globals).await?;
        let url = prepared.request.url.parse::<reqwest::Url>().ok();
        let local = url.as_ref().is_some_and(crate::exec::is_loopback);
        if local && !has_header(&prepared.request.headers, "traceparent") {
            let trace = uuid::Uuid::new_v4().simple().to_string();
            let span = &uuid::Uuid::new_v4().simple().to_string()[..16];
            prepared.request.headers.push(("traceparent".to_owned(), format!("00-{trace}-{span}-01")));
            (self.runner.report)(HttpRunEvent::StepSent {
                run: self.run_id.to_owned(),
                step: result.step,
                trace_id: trace.clone(),
            });
            result.trace_id = Some(trace);
        }
        // A token goes to the project's own API, never to another site a flow happens to call.
        let own_api = local || url.as_ref().is_some_and(|u| self.own_address(globals, u));
        let profile = self.planned.step.profile.as_deref().filter(|_| own_api);
        let unsigned = prepared.clone();
        let cx = Context { setup: self.setup, root: self.runner.root, env: self.env, globals, cancel: self.cancel };
        let mut sent_as = None;
        let mut from_sign_in = GlobalsDelta::default();
        if let Some(name) = profile {
            (sent_as, from_sign_in) = self.sign(&cx, name, &mut prepared, None, result).await?;
        }
        let (mut exchange, mut delta) = self.execute(prepared, globals).await?;
        if let (Some(name), Some(used)) = (profile, sent_as.as_deref())
            && exchange.response.as_ref().is_some_and(|r| r.status == 401)
            && !expected(&exchange)
        {
            // The token was refused before the request did anything: a new one, and once more.
            let mut again = unsigned;
            (_, from_sign_in) = self.sign(&cx, name, &mut again, Some(used), result).await?;
            (exchange, delta) = self.execute(again, globals).await?;
            result.resent = true;
        }
        for (k, v) in from_sign_in.set {
            delta.set.entry(k).or_insert(v);
        }
        self.record(&exchange, result).await;
        if self.request.prove
            && result.state == HttpStepState::Passed
            && let Some(response) = exchange.response
        {
            (result.tried, result.unnoticed) = self.unnoticed(response, globals).await;
        }
        Ok(delta)
    }

    /// Adds the profile's headers to `prepared`, unless the request writes its own; returns the
    /// header value sent.
    async fn sign(
        &self,
        cx: &Context<'_>,
        name: &str,
        prepared: &mut PreparedRun,
        used: Option<&str>,
        result: &mut HttpStepResult,
    ) -> IdeResult<(Option<String>, GlobalsDelta)> {
        let header = self.setup.profiles.get(name).and_then(|p| p.header.as_deref()).unwrap_or("Authorization");
        if has_header(&prepared.request.headers, header) {
            return Ok((None, GlobalsDelta::default()));
        }
        let before = Instant::now();
        let signed = self.runner.sessions.headers(cx, name, used).await?;
        let sent = signed.headers.first().map(|(_, value)| value.clone());
        prepared.request.headers.extend(signed.headers);
        result.sign_in = Some(HttpSignInUse {
            profile: name.to_owned(),
            action: signed.action,
            ms: before.elapsed().as_secs_f64() * 1000.0,
        });
        Ok((sent, signed.globals))
    }

    fn own_address(&self, globals: &HashMap<String, String>, url: &reqwest::Url) -> bool {
        [self.setup.address.as_deref(), globals.get("host").map(String::as_str)]
            .into_iter()
            .flatten()
            .filter_map(|address| crate::client::with_scheme(address).parse::<reqwest::Url>().ok())
            .any(|address| address.origin() == url.origin())
    }

    async fn execute(
        &self,
        prepared: PreparedRun,
        globals: &HashMap<String, String>,
    ) -> IdeResult<(HttpExchange, GlobalsDelta)> {
        let trust = self.setup.allow_untrusted_localhost;
        let (exchange, delta) =
            crate::execute_prepared(prepared, self.planned.path.as_deref(), globals, None, trust, self.cancel).await?;
        Ok((exchange, delta))
    }

    async fn record(&self, exchange: &HttpExchange, result: &mut HttpStepResult) {
        let (history, saved) = (self.runner.history.clone(), exchange.clone());
        // Saved before the step is reported: the UI opens the exchange from the history.
        let saved = blocking(move || history.add(&saved)).await;
        result.exchange = saved.is_ok().then(|| exchange.entry.id.clone());
        fill(exchange, result);
    }

    /// The broken answers the request's checks were tried on, and those they would let through.
    async fn unnoticed(&self, response: HttpResponse, globals: &HashMap<String, String>) -> (Vec<String>, Vec<String>) {
        let Ok(prepared) = self.prepare(globals).await else { return Default::default() };
        let globals = globals.clone();
        let url = prepared.request.url.clone();
        blocking(move || {
            let passes = |answer: &HttpResponse| {
                let outcome = script::run_handlers(
                    &prepared.handlers,
                    Some(answer),
                    &url,
                    &mut globals.clone(),
                    prepared.base_dir.as_deref(),
                );
                outcome.is_none_or(|o| o.error.is_none() && o.tests.iter().all(|t| t.passed))
            };
            let sent = prepared.request.body.map(String::from);
            let answers = broken(&response, sent.as_deref());
            let missed = answers.iter().filter(|(_, answer)| passes(answer)).map(|(what, _)| what.clone()).collect();
            Ok((answers.into_iter().map(|(what, _)| what).collect(), missed))
        })
        .await
        .unwrap_or_default()
    }
}

/// What an exchange says about its step: the status, the checks, and whether it passed.
fn fill(exchange: &HttpExchange, result: &mut HttpStepResult) {
    result.error.clone_from(&exchange.entry.error);
    if let Some(response) = &exchange.response {
        result.status = Some(response.status);
        result.status_text.clone_from(&response.status_text);
        result.size = response.size;
        result.ttfb_ms = response.ttfb_ms;
    }
    if let Some(script) = &exchange.script {
        result.script_error.clone_from(&script.error);
        result.checks = script
            .tests
            .iter()
            .map(|t| HttpRunCheck { name: t.name.clone(), passed: t.passed, message: t.message.clone() })
            .collect();
    }
    // Without checks, an answer that says it failed is a failure.
    let fine = result.error.is_none()
        && result.script_error.is_none()
        && if result.checks.is_empty() {
            result.status.is_some_and(|s| s < 400)
        } else {
            result.checks.iter().all(|c| c.passed)
        };
    result.state = if fine { HttpStepState::Passed } else { HttpStepState::Failed };
}

/// A single request sent outside [`run`] (an agent's `http_run_request`, which asked the user about
/// exactly that request), announced like a run so it can be followed the same way.
pub struct Announced {
    info: HttpRunInfo,
    started: Instant,
}

impl Announced {
    pub fn start(
        block: &parse::HttpRequestBlock,
        file: &Path,
        agent: Option<String>,
        report: &dyn Fn(HttpRunEvent),
    ) -> Self {
        let step = HttpRunStep {
            file: Some(file.into()),
            request: block.index,
            line: block.line,
            name: block.name.clone(),
            title: None,
            method: block.method.clone(),
            url: block.url.clone(),
            profile: None,
            needed_by: None,
        };
        let info = HttpRunInfo {
            id: uuid::Uuid::new_v4().simple().to_string(),
            title: label(&step),
            file: Some(file.into()),
            only: Some(block.index),
            started_ms: now_ms(),
            agent,
            steps: vec![step],
        };
        report(HttpRunEvent::Started { run: info.clone() });
        report(HttpRunEvent::StepStarted { run: info.id.clone(), step: 0, start_ms: 0.0 });
        Self { info, started: Instant::now() }
    }

    /// `exchange` is already in the history; `None` when the request could not be sent.
    pub fn done(self, exchange: Option<&HttpExchange>, report: &dyn Fn(HttpRunEvent)) {
        let mut result = blank(0, 0.0);
        result.total_ms = self.started.elapsed().as_secs_f64() * 1000.0;
        if let Some(exchange) = exchange {
            result.exchange = Some(exchange.entry.id.clone());
            fill(exchange, &mut result);
        }
        let (passed, total_ms) = (result.state == HttpStepState::Passed, result.total_ms);
        report(HttpRunEvent::StepDone { run: self.info.id.clone(), result: Box::new(result) });
        report(HttpRunEvent::Finished { run: self.info.id, passed, stopped: exchange.is_none(), total_ms });
    }
}

fn has_header(headers: &[(String, String)], name: &str) -> bool {
    headers.iter().any(|(k, _)| k.eq_ignore_ascii_case(name))
}

/// Whether the request's own checks were about this answer (a flow that tests a 401).
fn expected(exchange: &HttpExchange) -> bool {
    exchange
        .script
        .as_ref()
        .is_some_and(|s| s.error.is_none() && !s.tests.is_empty() && s.tests.iter().all(|t| t.passed))
}

/// The field an error is told apart by: one named for it, else a text that is no sentence
/// (FastAPI's `{"detail": "todo.not_found"}`).
fn code_field(fields: &serde_json::Map<String, serde_json::Value>) -> Option<&'static str> {
    let text = |name: &str| fields.get(name).and_then(serde_json::Value::as_str);
    let is_code = |text: &str| !text.contains(char::is_whitespace) && text.contains(['.', '_', '-', ':']);
    ["code", "errorCode", "error_code"]
        .into_iter()
        .find(|name| text(name).is_some())
        .or_else(|| ["error", "detail", "message"].into_iter().find(|name| text(name).is_some_and(is_code)))
}

/// Copies of `response` a good flow refuses: another status, an empty body, no `id`, another error
/// code, and each value the request sent coming back empty (`empty title`).
fn broken(response: &HttpResponse, sent: Option<&str>) -> Vec<(String, HttpResponse)> {
    use serde_json::{Map, Value};
    let mut out = vec![{
        let status = if response.status == 500 { 200 } else { 500 };
        (format!("status {status}"), HttpResponse { status, ..response.clone() })
    }];
    let Some(Ok(body)) = response.body.as_deref().map(serde_json::from_str::<Value>) else { return out };
    let with = |body: &Value| HttpResponse { body: Some(body.to_string()), ..response.clone() };
    match &body {
        Value::Array(items) if !items.is_empty() => {
            out.push(("empty body".to_owned(), with(&Value::Array(Vec::new()))))
        }
        Value::Object(fields) if !fields.is_empty() => {
            out.push(("empty body".to_owned(), with(&Value::Object(Map::new()))));
            let change = |name: &str, value: Option<Value>| {
                let mut fields = fields.clone();
                match value {
                    Some(value) => fields.insert(name.to_owned(), value),
                    None => fields.remove(name),
                };
                with(&Value::Object(fields))
            };
            if response.status >= 400 {
                if let Some(name) = code_field(fields) {
                    out.push(("wrong code".to_owned(), change(name, Some("another.code".into()))));
                }
                return out;
            }
            if fields.contains_key("id") {
                out.push(("no id".to_owned(), change("id", None)));
            }
            let sent = sent.and_then(|text| serde_json::from_str::<Map<String, Value>>(text).ok()).unwrap_or_default();
            for (name, value) in
                sent.iter().filter(|(name, value)| !value.is_null() && fields.get(*name) == Some(*value))
            {
                let empty = if value.is_string() { "".into() } else { Value::Null };
                out.push((format!("empty {name}"), change(name, Some(empty))));
            }
        }
        _ => {}
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    type Seen = Arc<Mutex<Vec<String>>>;

    /// A server answering each request with `answer(request text, how many came before)`.
    async fn server(answer: impl Fn(&str, usize) -> (u16, String) + Send + Sync + 'static) -> (String, Seen) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let seen: Seen = Arc::default();
        let (log, count, answer) = (seen.clone(), Arc::new(AtomicUsize::new(0)), Arc::new(answer));
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let (log, count, answer) = (log.clone(), count.clone(), answer.clone());
                tokio::spawn(async move {
                    let mut text = String::new();
                    let mut buf = [0u8; 4096];
                    loop {
                        let n = socket.read(&mut buf).await.unwrap_or(0);
                        text.push_str(&String::from_utf8_lossy(&buf[..n]));
                        let length = text
                            .lines()
                            .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(str::to_owned))
                            .and_then(|l| l.trim().parse::<usize>().ok())
                            .unwrap_or(0);
                        if n == 0 || text.split_once("\r\n\r\n").is_some_and(|(_, body)| body.len() >= length) {
                            break;
                        }
                    }
                    let (status, body) = answer(&text, count.fetch_add(1, Ordering::SeqCst));
                    log.lock().push(text);
                    let head = format!(
                        "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = socket.write_all(format!("{head}{body}").as_bytes()).await;
                });
            }
        });
        (address, seen)
    }

    struct Project {
        dir: tempfile::TempDir,
        sessions: Sessions,
        globals: Mutex<HashMap<String, String>>,
        events: Mutex<Vec<HttpRunEvent>>,
        holds: Holds,
    }

    impl Project {
        fn new(files: &[(&str, &str)]) -> Self {
            let dir = tempfile::tempdir().unwrap();
            for (name, text) in files {
                let path = dir.path().join(name);
                std::fs::create_dir_all(path.parent().unwrap()).unwrap();
                std::fs::write(path, text).unwrap();
            }
            Self {
                dir,
                sessions: Sessions::default(),
                globals: Mutex::default(),
                events: Mutex::default(),
                holds: Holds::default(),
            }
        }

        async fn run(&self, file: &str, request: HttpRunRequest) -> IdeResult<HttpRunResult> {
            let path = self.dir.path().join(file);
            let request = HttpRunRequest {
                text: std::fs::read_to_string(&path).unwrap(),
                path: Some(path.as_path().into()),
                ..request
            };
            let runner = Runner {
                root: self.dir.path(),
                env_mount: None,
                sessions: &self.sessions,
                history: Arc::new(History::new(self.dir.path().join(".history"))),
                globals: &self.globals,
                agent: None,
                holds: &self.holds,
                report: &|event| {
                    if let HttpRunEvent::Held { hold, .. } = &event {
                        self.holds.release(hold);
                    }
                    self.events.lock().push(event);
                },
            };
            run(&runner, request, &CancellationToken::new()).await
        }
    }

    const AUTH: &str = "### Sign in\n# @name signIn\nPOST {{host}}/login\nContent-Type: application/json\n\n{\"email\":\"{{email}}\"}\n\n### Refresh\n# @name refresh\nPOST {{host}}/refresh\n\n{{refreshToken}}\n";

    fn setup_json(address: &str) -> String {
        format!(
            r#"{{"address":"{address}","profiles":{{"Member":{{"signIn":{{"request":"signIn","variables":{{"email":"a@b.test"}}}},"refresh":{{"request":"refresh"}}}}}}}}"#
        )
    }

    #[tokio::test]
    async fn runs_what_a_request_needs_first_and_hands_the_value_on() {
        let (address, seen) =
            server(
                |text, _| if text.starts_with("POST") { (201, r#"{"id":"42"}"#.into()) } else { (200, "{}".into()) },
            )
            .await;
        let todos = "### Create\n# @name createTodo\nPOST {{host}}/todos\n\n> {% client.global.set(\"todoId\", response.body.id); %}\n\n### Get\n# @needs createTodo\nGET {{host}}/todos/{{todoId}}\n";
        let project = Project::new(&[("http/todos.http", todos)]);
        let request = HttpRunRequest { only: Some(1), address: Some(address), ..Default::default() };
        let result = project.run("http/todos.http", request).await.unwrap();
        assert!(result.passed, "{result:?}");
        assert_eq!(result.run.steps[0].needed_by.as_deref(), Some("Get"));
        assert!(seen.lock()[1].starts_with("GET /todos/42 "));
        let used = result.results[1].uses.iter().find(|v| v.name == "todoId").unwrap();
        assert_eq!((used.value.as_str(), used.from), ("42", Some(0)));
        assert!(result.results[1].trace_id.is_some());
        assert!(matches!(project.events.lock().last(), Some(HttpRunEvent::Finished { passed: true, .. })));
    }

    #[tokio::test]
    async fn a_host_given_for_the_run_is_used_before_the_project_s_own() {
        let (address, seen) = server(|text, _| {
            (200, if text.contains("/login") { r#"{"accessToken":"t"}"#.into() } else { "{}".into() })
        })
        .await;
        let mine = "# @flow Mine\n# @as Member\n\n### Mine\nGET {{host}}/mine\n";
        let project = Project::new(&[
            ("http/mine.http", mine),
            ("http/auth.http", AUTH),
            ("http/api.json", &setup_json("http://localhost:1")),
        ]);
        let request = HttpRunRequest { overrides: vec![("host".into(), address)], ..Default::default() };
        let result = project.run("http/mine.http", request).await.unwrap();
        assert!(result.passed, "{result:?}");
        assert!(seen.lock().iter().any(|r| r.starts_with("POST /login ")));
        assert!(seen.lock().iter().any(|r| r.starts_with("GET /mine ")));
    }

    #[tokio::test]
    async fn a_failed_need_keeps_the_request_from_being_sent() {
        let (address, seen) = server(|_, _| (500, "{}".into())).await;
        let text = "### A\n# @name a\nGET {{host}}/a\n### B\n# @needs a\nGET {{host}}/b\n";
        let project = Project::new(&[("a.http", text)]);
        let request = HttpRunRequest { only: Some(1), address: Some(address), ..Default::default() };
        let result = project.run("a.http", request).await.unwrap();
        let states: Vec<_> = result.results.iter().map(|r| r.state).collect();
        assert_eq!(states, [HttpStepState::Failed, HttpStepState::Skipped]);
        assert_eq!(seen.lock().len(), 1);
    }

    #[tokio::test]
    async fn the_chosen_environment_folder_wins_over_the_nearest() {
        let (address, seen) = server(|_, _| (200, "{}".into())).await;
        let env = |path: &str| format!(r#"{{"dev":{{"path":"{path}"}}}}"#);
        let (near, far) = (env("near"), env("far"));
        let project = Project::new(&[
            ("http/orders/orders.http", "### Orders\nGET {{host}}/{{path}}\n"),
            ("http/orders/http-client.env.json", &near),
            ("http/http-client.env.json", &far),
        ]);
        let ask = |dir: Option<PathBuf>| HttpRunRequest {
            env: Some("dev".into()),
            env_dir: dir.map(|d| d.as_path().into()),
            address: Some(address.clone()),
            ..Default::default()
        };
        let nearest = project.run("http/orders/orders.http", ask(None)).await.unwrap();
        assert_eq!(nearest.results[0].uses.iter().find(|u| u.name == "path").unwrap().value, "near");
        let chosen = project.run("http/orders/orders.http", ask(Some(project.dir.path().join("http")))).await.unwrap();
        assert_eq!(chosen.results[0].uses.iter().find(|u| u.name == "path").unwrap().value, "far");
        assert_eq!(seen.lock().len(), 2);
    }

    #[tokio::test]
    async fn requests_of_another_file_use_the_environment_of_the_one_that_runs_them() {
        let (address, _) = server(|_, _| (200, "{}".into())).await;
        let project = Project::new(&[
            ("http/orders.http", "import ./shared/auth.http\nrun #login\n"),
            ("http/http-client.env.json", r#"{"dev":{"path":"caller"}}"#),
            ("http/shared/auth.http", "### login\nGET {{host}}/{{path}}\n"),
            ("http/shared/http-client.env.json", r#"{"dev":{"path":"other"}}"#),
        ]);
        let request = HttpRunRequest { env: Some("dev".into()), address: Some(address), ..Default::default() };
        let result = project.run("http/orders.http", request).await.unwrap();
        assert_eq!(result.results[0].uses.iter().find(|u| u.name == "path").unwrap().value, "caller");
    }

    #[tokio::test]
    async fn requests_that_need_each_other_are_refused() {
        let text = "### A\n# @name a\n# @needs b\nGET http://localhost/a\n### B\n# @name b\n# @needs a\nGET http://localhost/b\n";
        let project = Project::new(&[("a.http", text)]);
        let error = project.run("a.http", HttpRunRequest::default()).await.unwrap_err();
        assert!(error.message.contains("need each other"), "{}", error.message);
        let error = Project::new(&[("a.http", "# @needs gone\nGET http://localhost/a\n")])
            .run("a.http", HttpRunRequest::default())
            .await
            .unwrap_err();
        assert!(error.message.contains("`gone`"), "{}", error.message);
    }

    #[tokio::test]
    async fn waits_before_the_last_request_when_asked() {
        let (address, _) = server(|_, _| (200, "{}".into())).await;
        let text = "### Make\n# @name make\nPOST {{host}}/a\n\n### Use\n# @needs make\nPUT {{host}}/a\n";
        let project = Project::new(&[("a.http", text)]);
        let ask = |only| HttpRunRequest {
            only: Some(only),
            address: Some(address.clone()),
            hold: Some("h1".into()),
            ..Default::default()
        };
        let result = project.run("a.http", ask(1)).await.unwrap();
        assert!(result.passed, "{result:?}");
        let kinds: Vec<_> = project
            .events
            .lock()
            .iter()
            .filter_map(|e| match e {
                HttpRunEvent::StepDone { result, .. } => Some(format!("done {}", result.step)),
                HttpRunEvent::Held { hold, .. } => Some(hold.clone()),
                _ => None,
            })
            .collect();
        assert_eq!(kinds, ["done 0", "h1", "done 1"]);
        // Nothing comes before a request that needs nothing.
        project.events.lock().clear();
        project.run("a.http", ask(0)).await.unwrap();
        assert!(!project.events.lock().iter().any(|e| matches!(e, HttpRunEvent::Held { .. })));
    }

    #[tokio::test]
    async fn waits_before_any_step_when_told_which() {
        let (address, _) = server(|_, _| (200, "{}".into())).await;
        let text = "# @flow Three\n\n### A\nGET {{host}}/a\n\n### B\nGET {{host}}/a\n\n### C\nGET {{host}}/a\n";
        let project = Project::new(&[("a.http", text)]);
        for at in 0..3 {
            project.events.lock().clear();
            let request = HttpRunRequest {
                address: Some(address.clone()),
                hold: Some("h".into()),
                hold_at: Some(at),
                ..Default::default()
            };
            assert!(project.run("a.http", request).await.unwrap().passed);
            let events = project.events.lock();
            let held = events.iter().position(|e| matches!(e, HttpRunEvent::Held { .. })).unwrap();
            let done = events[..held].iter().filter(|e| matches!(e, HttpRunEvent::StepDone { .. })).count();
            assert_eq!(done as u32, at);
        }
    }

    #[tokio::test]
    async fn signs_in_once_and_renews_a_refused_token() {
        let (address, seen) = server(|text, _| {
            let line = text.lines().next().unwrap_or_default();
            if line.contains("/login") {
                (200, r#"{"accessToken":"first","refreshToken":"r1"}"#.into())
            } else if line.contains("/refresh") {
                (200, r#"{"accessToken":"second","refreshToken":"r2"}"#.into())
            } else if line.contains("/old") && text.contains("Bearer first") {
                (401, "{}".into())
            } else {
                (200, "{}".into())
            }
        })
        .await;
        let flow = "# @flow Two reads\n# @as Member\n\n### One\nGET {{host}}/new\n\n### Two\nGET {{host}}/old\n";
        let project = Project::new(&[
            ("http/api.json", &setup_json(&address)),
            ("http/auth.http", AUTH),
            ("http/flows/a.http", flow),
        ]);
        let result = project.run("http/flows/a.http", HttpRunRequest::default()).await.unwrap();
        assert!(result.passed, "{result:?}");
        assert_eq!(result.run.title, "Two reads");
        assert_eq!(result.run.steps[1].title.as_deref(), Some("Two"));
        assert!(result.results[1].resent);
        let lines: Vec<_> = seen.lock().iter().map(|t| t.split(' ').nth(1).unwrap_or_default().to_owned()).collect();
        assert_eq!(lines, ["/login", "/new", "/old", "/refresh", "/old"]);
        assert!(seen.lock()[3].contains("r1"));
    }

    #[tokio::test]
    async fn a_wrong_password_is_sent_once() {
        let no = r#"{"title":"Invalid credentials","code":"auth.invalid_credentials"}"#;
        let (address, seen) = server(move |_, _| (400, no.into())).await;
        let project = Project::new(&[
            ("http/api.json", &setup_json(&address)),
            ("http/auth.http", AUTH),
            ("http/a.http", "# @as Member\nGET {{host}}/a\n"),
        ]);
        for _ in 0..3 {
            let result = project.run("http/a.http", HttpRunRequest::default()).await.unwrap();
            assert_eq!(
                result.results[0].error.as_deref(),
                Some("Member: the sign-in was refused (auth.invalid_credentials)")
            );
        }
        assert_eq!(seen.lock().len(), 1);
    }

    #[tokio::test]
    async fn a_401_the_checks_expect_is_left_alone() {
        let (address, seen) =
            server(
                |text, _| {
                    if text.contains("/login") { (200, r#"{"token":"t"}"#.into()) } else { (401, "{}".into()) }
                },
            )
            .await;
        let text = "# @as Member\nGET {{host}}/a\n\n> {% client.test(\"401\", function () { client.assert(response.status === 401); }); %}\n";
        let project =
            Project::new(&[("http/api.json", &setup_json(&address)), ("http/auth.http", AUTH), ("http/a.http", text)]);
        let result = project.run("http/a.http", HttpRunRequest::default()).await.unwrap();
        assert!(result.passed && !result.results[0].resent, "{result:?}");
        assert_eq!(seen.lock().len(), 2);
    }

    #[tokio::test]
    async fn proving_finds_checks_that_notice_nothing() {
        let (address, _) = server(|_, _| (200, r#"{"id":1}"#.into())).await;
        let weak = "GET {{host}}/a\n\n> {% client.test(\"ok\", function () { client.assert(true); }); %}\n";
        let strong = "GET {{host}}/a\n\n> {% client.test(\"ok\", function () { client.assert(response.status === 200 && response.body.id === 1); }); %}\n";
        let project = Project::new(&[("weak.http", weak), ("strong.http", strong)]);
        let request = || HttpRunRequest { prove: true, address: Some(address.clone()), ..Default::default() };
        let result = project.run("weak.http", request()).await.unwrap();
        assert_eq!(result.results[0].tried, ["status 500", "empty body", "no id"]);
        assert_eq!(result.results[0].unnoticed, ["status 500", "empty body", "no id"]);
        assert!(project.run("strong.http", request()).await.unwrap().results[0].unnoticed.is_empty());
    }

    #[test]
    fn breaks_what_was_sent_and_the_error_code() {
        let answer = |status, body: &str| HttpResponse { status, body: Some(body.into()), ..Default::default() };
        let names = |r, sent| broken(&r, sent).into_iter().map(|(what, _)| what).collect::<Vec<_>>();
        let made = answer(201, r#"{"id":"1","title":"A","done":false}"#);
        assert_eq!(
            names(made, Some(r#"{"title":"A","notes":"n"}"#)),
            ["status 500", "empty body", "no id", "empty title"]
        );
        assert_eq!(
            names(answer(404, r#"{"code":"todo.not_found"}"#), None),
            ["status 500", "empty body", "wrong code"]
        );
        assert_eq!(
            names(answer(404, r#"{"detail":"todo.not_found"}"#), None),
            ["status 500", "empty body", "wrong code"]
        );
        assert_eq!(names(answer(404, r#"{"detail":"Not Found"}"#), None), ["status 500", "empty body"]);
        assert_eq!(names(answer(204, ""), None), ["status 500"]);
    }
}
