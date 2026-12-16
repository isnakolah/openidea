//! What an API did for each request: its SQL, log and time. A hook the IDE adds to the environment
//! when it starts the API writes them to a file, one JSON object per line, whatever logger the app
//! uses. The project is never changed. The hooks: `dotnet/request-trace` (a startup hook),
//! `java/request-trace` (a Java agent), `api_trace/node.cjs` and `api_trace/python`.

mod secrets;

use ide_core::{IdeError, IdeResult};
use ide_run::RunConfig;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const HOOK: &[u8] = include_bytes!("../../../dotnet/request-trace/OpenIdea.RequestTrace.dll");
const JAVA: &[u8] = include_bytes!("../../../java/request-trace/openidea-request-trace.jar");
const NODE: &[u8] = include_bytes!("api_trace/node.cjs");
const PYTHON: &[u8] = include_bytes!("api_trace/python/sitecustomize.py");
const HOOK_VERSION: &str = "1.0.0";
/// Where the hooks look for the line of the project that ran a query.
const ROOT_ENV: &str = "OPENIDEA_TRACE_ROOT";
const HOOKS_ENV: &str = "DOTNET_STARTUP_HOOKS";
const NODE_ENV: &str = "NODE_OPTIONS";
const PYTHON_ENV: &str = "PYTHONPATH";
const FILE_ENV: &str = "OPENIDEA_TRACE_FILE";
/// The runtime the hook is built for.
const OLDEST: u32 = 8;
/// From this SDK on, `dotnet watch` starts the app with its own startup hooks instead of the
/// environment's. The hook puts the two together when it is also given as an option of `run`.
const WATCH_REPLACES: u32 = 10;
/// The parameter the command line takes that option from.
const WATCH_ENV: &str = "watchEnv";
/// A request's entries are near the end of the file: it was just sent.
const TAIL: u64 = 16 * 1024 * 1024;
const MAX_ENTRIES: usize = 5000;
/// The same for the latest requests, which are asked for again and again while a command runs.
const LATEST: u64 = 1024 * 1024;
const MAX_ARRIVALS: usize = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum HttpTraceKind {
    /// The API was started with the hook in it.
    Start,
    Sql,
    Log,
    /// The request ended.
    Request,
}

/// One thing the API did for a request.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpTraceEntry {
    pub kind: HttpTraceKind,
    /// When it ended, in ms since 1970.
    pub at: f64,
    /// How long the query or the request took.
    pub ms: Option<f64>,
    /// The statement, the log message, or the route that served the request.
    pub text: Option<String>,
    /// The line of the project that ran the query, 1-based.
    pub file: Option<String>,
    pub line: Option<u32>,
    pub level: Option<String>,
    pub category: Option<String>,
    /// The exception with its stack, or what the database said.
    pub error: Option<String>,
    pub status: Option<u16>,
    /// The values bound to the statement, by the name of their place in it; a secret's is hidden.
    #[serde(default)]
    pub values: Vec<(String, Option<String>)>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpTrace {
    /// An API of this project was started with the hook: no entries means nothing happened.
    pub watching: bool,
    pub entries: Vec<HttpTraceEntry>,
}

/// A request that reached one of the project's APIs, whoever sent it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpArrival {
    /// Empty when it was sent without a W3C trace id.
    pub trace: String,
    /// When it was answered, in ms since 1970.
    pub at: f64,
    pub ms: Option<f64>,
    pub status: Option<u16>,
    pub method: String,
    pub path: String,
    /// The client's `User-Agent`.
    pub agent: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpArrivals {
    /// The host's clock, in ms since 1970: what to ask with next time.
    pub now: f64,
    pub requests: Vec<HttpArrival>,
}

#[derive(Deserialize)]
struct Line {
    trace: String,
    #[serde(flatten)]
    entry: HttpTraceEntry,
}

/// This project's trace files: one per run configuration, so two APIs don't share one.
fn folder(data_dir: &Path, root: &Path) -> PathBuf {
    let key = blake3::hash(root.to_string_lossy().as_bytes()).to_hex();
    data_dir.join("request-traces").join(&key[..16])
}

/// Adds the hook to the environment `config` starts with. `config` is already resolved: its
/// `project` is an absolute path. Anything that isn't a web project on a supported runtime, or
/// whose setup says `"trace": false`, starts as it would without the IDE.
pub fn attach(data_dir: &Path, root: &Path, config: &mut RunConfig) {
    if let Err(e) = try_attach(data_dir, root, config) {
        tracing::warn!("request trace: {e}");
    }
}

fn try_attach(data_dir: &Path, root: &Path, config: &mut RunConfig) -> IdeResult<()> {
    if config.kind != "dotnet" || config.env.contains_key(FILE_ENV) {
        return Ok(());
    }
    let Some(project) = config.extras.params.get("project") else { return Ok(()) };
    let (project, real_root) = (dunce::canonicalize(project)?, dunce::canonicalize(root)?);
    let Some(parsed) = ide_run::dotnet::parse_project_file(&project, &real_root) else { return Ok(()) };
    let chosen = config.extras.params.get("framework").filter(|f| !f.is_empty());
    let runs = |framework: &str| runtime_major(framework).is_some_and(|major| major >= OLDEST);
    let supported = match chosen {
        Some(framework) => runs(framework),
        None => !parsed.frameworks.is_empty() && parsed.frameworks.iter().all(|f| runs(f)),
    };
    if !parsed.web || !supported {
        return Ok(());
    }
    if is_off(&project, &real_root) {
        return Ok(());
    }
    // The name of the file is the name of the assembly, so the version is a folder.
    let hook = install(data_dir, "OpenIdea.RequestTrace.dll", HOOK)?;
    let separator = if cfg!(windows) { ';' } else { ':' };
    let hook = hook.to_string_lossy();
    let hooks = match inherited(&config.env, HOOKS_ENV) {
        Some(own) => format!("{own}{separator}{hook}"),
        None => hook.into_owned(),
    };
    let watches = config.extras.params.get("watch").is_some_and(|w| !w.is_empty());
    let dir = project.parent().unwrap_or(&real_root);
    if watches && ide_sdk::dotnet::sdk_major(&config.command, dir).is_some_and(|major| major >= WATCH_REPLACES) {
        config.extras.params.insert(WATCH_ENV.into(), format!("{HOOKS_ENV}={hooks}"));
    }
    config.env.insert(HOOKS_ENV.into(), hooks);
    write_to(data_dir, root, &config.id, &mut config.env)
}

/// `"trace": false` in the API's setup. One that can't be read is the request's error to tell, not
/// the run's.
fn is_off(near: &Path, root: &Path) -> bool {
    ide_http::sign_in::setup(Some(near), root).ok().flatten().is_some_and(|s| s.trace == Some(false))
}

/// The run's own file, and the variables that tell the hook about it.
fn write_to(data_dir: &Path, root: &Path, id: &str, env: &mut BTreeMap<String, String>) -> IdeResult<()> {
    let folder = folder(data_dir, root);
    std::fs::create_dir_all(&folder)?;
    let file = folder.join(format!("{}.jsonl", &blake3::hash(id.as_bytes()).to_hex()[..16]));
    create_private(&file)?;
    env.insert(FILE_ENV.into(), file.to_string_lossy().into_owned());
    env.insert(ROOT_ENV.into(), dunce::canonicalize(root)?.to_string_lossy().into_owned());
    Ok(())
}

/// The run's own value of a variable, else the one it inherits from the IDE.
fn inherited(env: &BTreeMap<String, String>, name: &str) -> Option<String> {
    env.get(name).cloned().or_else(|| std::env::var(name).ok()).filter(|v| !v.is_empty())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stack {
    Java,
    Node,
    Python,
}

/// Node packages that answer HTTP requests: without one, a script is a build or a page's dev server.
const NODE_SERVERS: &[&str] = &[
    "express",
    "fastify",
    "koa",
    "hono",
    "restify",
    "polka",
    "@hapi/hapi",
    "@nestjs/core",
    "@hono/node-server",
    "@feathersjs/express",
    "@adonisjs/core",
    "apollo-server",
    "@apollo/server",
];

/// What a run configuration starts, when it can serve an API whose requests the IDE can follow.
fn stack_of(config: &RunConfig, run_dir: &Path, root: &Path) -> Option<Stack> {
    if config.is_test {
        return None;
    }
    if ide_run::java_agent::applies(&config.kind) {
        return Some(Stack::Java);
    }
    let program = Path::new(&config.command).file_stem().and_then(|n| n.to_str()).unwrap_or_default();
    let python = ["python", "uvicorn", "gunicorn", "hypercorn", "granian", "flask", "fastapi", "uv", "poetry"];
    if ide_run::is_python_kind(&config.kind) || python.iter().any(|p| program.starts_with(p)) {
        return Some(Stack::Python);
    }
    let node = ["node", "npm", "npx", "pnpm", "yarn", "tsx", "ts-node", "nodemon", "nest"];
    (node.contains(&program) && serves_with_node(run_dir, root)).then_some(Stack::Node)
}

/// Whether the nearest `package.json` depends on a server.
fn serves_with_node(run_dir: &Path, root: &Path) -> bool {
    run_dir
        .ancestors()
        .take_while(|dir| dir.starts_with(root))
        .find_map(|dir| std::fs::read(dir.join("package.json")).ok())
        .and_then(|text| serde_json::from_slice::<serde_json::Value>(&text).ok())
        .and_then(|package| {
            Some(package.get("dependencies")?.as_object()?.keys().any(|k| NODE_SERVERS.contains(&k.as_str())))
        })
        .unwrap_or_default()
}

/// The same as [`attach`] for the other stacks, right before the process starts.
pub fn attach_run(data_dir: &Path, root: &Path, run_dir: &Path, config: &mut RunConfig) {
    if config.env.contains_key(FILE_ENV) {
        return;
    }
    let Some(stack) = stack_of(config, run_dir, root) else { return };
    match add(data_dir, root, run_dir, &config.id, stack, &mut config.env) {
        Ok(Some(option)) => ide_run::java_agent::add_to_args(&mut config.args, &[option]),
        Ok(None) => {}
        Err(e) => tracing::warn!("request trace: {e}"),
    }
}

/// For a debug session of `adapter`; returns the JVM option a Java one needs.
pub fn attach_debug(
    data_dir: &Path,
    root: &Path,
    run_dir: &Path,
    name: &str,
    adapter: &str,
    env: &mut BTreeMap<String, String>,
) -> Option<String> {
    if env.contains_key(FILE_ENV) {
        return None;
    }
    let stack = match adapter {
        "debugpy" => Stack::Python,
        "js-debug" if serves_with_node(run_dir, root) => Stack::Node,
        "java-debug" | ide_dap::kotlin::ADAPTER | ide_dap::adapter::JAVA_ANALYZER => Stack::Java,
        _ => return None,
    };
    add(data_dir, root, run_dir, name, stack, env).unwrap_or_else(|e| {
        tracing::warn!("request trace: {e}");
        None
    })
}

/// Puts the hook of `stack` in `env`; a JVM takes it as an option instead.
fn add(
    data_dir: &Path,
    root: &Path,
    run_dir: &Path,
    id: &str,
    stack: Stack,
    env: &mut BTreeMap<String, String>,
) -> IdeResult<Option<String>> {
    // Any file there will do: the setup is looked for in the folders above it.
    if is_off(&run_dir.join("http"), root) {
        return Ok(None);
    }
    let option = match stack {
        Stack::Java => Some(format!("-javaagent:{}", install(data_dir, "openidea-request-trace.jar", JAVA)?.display())),
        Stack::Node => {
            let hook = install(data_dir, "node.cjs", NODE)?;
            // Split at spaces, but for quotes; `\` escapes inside them.
            let hook = hook.to_string_lossy().replace('\\', "\\\\");
            let own = inherited(env, NODE_ENV).map(|own| format!("{own} ")).unwrap_or_default();
            env.insert(NODE_ENV.into(), format!("{own}--require \"{hook}\""));
            None
        }
        Stack::Python => {
            let hook = install(data_dir, "python/sitecustomize.py", PYTHON)?;
            let mut paths = vec![hook.parent().unwrap_or(&hook).to_path_buf()];
            paths.extend(inherited(env, PYTHON_ENV).iter().flat_map(std::env::split_paths));
            let paths = std::env::join_paths(paths).map_err(|e| IdeError::internal(e.to_string()))?;
            env.insert(PYTHON_ENV.into(), paths.to_string_lossy().into_owned());
            None
        }
    };
    write_to(data_dir, root, id, env)?;
    Ok(option)
}

/// `net10.0` and `net8.0-windows` → 10 and 8; `net48`, `netcoreapp3.1` and variables → None.
fn runtime_major(framework: &str) -> Option<u32> {
    framework.trim().strip_prefix("net")?.split_once('.')?.0.parse().ok()
}

fn install(data_dir: &Path, name: &str, hook: &[u8]) -> IdeResult<PathBuf> {
    let path = data_dir.join("request-traces").join(format!("hook-{HOOK_VERSION}")).join(name);
    if std::fs::read(&path).is_ok_and(|bytes| bytes == hook) {
        return Ok(path);
    }
    let own = path.parent().unwrap_or(data_dir);
    std::fs::create_dir_all(own)?;
    // Renamed into place: a running API may have the old one mapped.
    let mut new = tempfile::NamedTempFile::new_in(own)?;
    std::io::Write::write_all(&mut new, hook)?;
    new.persist(&path).map_err(|e| IdeError::internal(e.to_string()))?;
    Ok(path)
}

/// An empty file only this user can read: log messages can have anything in them.
fn create_private(path: &Path) -> std::io::Result<()> {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(path).map(drop)
}

/// What the project's APIs did for the request sent with `trace`.
pub fn read(data_dir: &Path, root: &Path, trace: &str) -> HttpTrace {
    let mut out = HttpTrace::default();
    let Ok(files) = std::fs::read_dir(folder(data_dir, root)) else { return out };
    for file in files.flatten().filter(|f| f.path().extension().is_some_and(|e| e == "jsonl")) {
        // A file that can't be read now is read with the next request.
        let _ = read_file(&file.path(), trace, &mut out);
    }
    out.entries.sort_by(|a, b| a.at.total_cmp(&b.at));
    out
}

fn read_file(path: &Path, trace: &str, out: &mut HttpTrace) -> std::io::Result<()> {
    let mut file = std::fs::File::open(path)?;
    let length = file.metadata()?.len();
    if length == 0 {
        return Ok(());
    }
    out.watching = true;
    file.seek(SeekFrom::Start(length.saturating_sub(TAIL)))?;
    let mut reader = BufReader::new(file);
    let mut line = Vec::new();
    while reader.read_until(b'\n', &mut line)? > 0 {
        // The last line may be half written, and the first one half skipped.
        if out.entries.len() < MAX_ENTRIES
            && contains(&line, trace.as_bytes())
            && let Ok(mut parsed) = serde_json::from_slice::<Line>(&line)
            && parsed.trace.eq_ignore_ascii_case(trace)
        {
            if let Some(sql) = parsed.entry.text.as_deref().filter(|_| !parsed.entry.values.is_empty()) {
                secrets::hide(sql, &mut parsed.entry.values);
            }
            out.entries.push(parsed.entry);
        }
        line.clear();
    }
    Ok(())
}

/// The requests answered after `since`, oldest first; only the time when there is no `since`.
pub fn arrivals(data_dir: &Path, root: &Path, since: Option<f64>) -> HttpArrivals {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64() * 1e3);
    let mut out = HttpArrivals { now, requests: Vec::new() };
    let (Some(since), Ok(files)) = (since, std::fs::read_dir(folder(data_dir, root))) else { return out };
    for file in files.flatten().filter(|f| f.path().extension().is_some_and(|e| e == "jsonl")) {
        let _ = read_arrivals(&file.path(), since, &mut out.requests);
    }
    out.requests.sort_by(|a, b| a.at.total_cmp(&b.at));
    out.requests.truncate(MAX_ARRIVALS);
    out
}

fn read_arrivals(path: &Path, since: f64, out: &mut Vec<HttpArrival>) -> std::io::Result<()> {
    let mut file = std::fs::File::open(path)?;
    let length = file.metadata()?.len();
    file.seek(SeekFrom::Start(length.saturating_sub(LATEST)))?;
    let mut reader = BufReader::new(file);
    let mut line = Vec::new();
    while reader.read_until(b'\n', &mut line)? > 0 {
        // The kind comes first, with or without a space.
        if line.windows(9).take(24).any(|w| w == b"\"request\"")
            && let Ok(found) = serde_json::from_slice::<HttpArrival>(&line)
            && found.at > since
        {
            out.push(found);
        }
        line.clear();
    }
    Ok(())
}

fn contains(line: &[u8], trace: &[u8]) -> bool {
    !trace.is_empty() && line.windows(trace.len()).take(160).any(|w| w.eq_ignore_ascii_case(trace))
}

#[cfg(test)]
mod tests {
    use super::*;

    const TRACE: &str = "0af7651916cd43dd8448eb211c80319c";

    fn run(kind: &str, command: &str) -> RunConfig {
        serde_json::from_value(serde_json::json!({
            "id": "api", "name": "api", "kind": kind, "command": command, "args": [], "cwd": null,
            "env": {}, "detected": true, "isTest": false, "debugAdapter": null,
        }))
        .unwrap()
    }

    fn web_project(root: &Path, framework: &str) -> RunConfig {
        let project = root.join("Api.csproj");
        std::fs::write(
            &project,
            format!(
                r#"<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>{framework}</TargetFramework></PropertyGroup></Project>"#
            ),
        )
        .unwrap();
        let mut config = run("dotnet", "");
        config.extras.params.insert("project".into(), project.to_string_lossy().into_owned());
        config
    }

    #[test]
    fn a_web_project_starts_with_the_hook_after_its_own() {
        let dir = tempfile::tempdir().unwrap();
        let mut config = web_project(dir.path(), "net10.0");
        config.env.insert(HOOKS_ENV.into(), "/own.dll".into());
        attach(&dir.path().join("data"), dir.path(), &mut config);
        let hooks = &config.env[HOOKS_ENV];
        assert!(hooks.starts_with("/own.dll"), "{hooks}");
        assert!(hooks.ends_with("OpenIdea.RequestTrace.dll"), "{hooks}");
        assert!(Path::new(&config.env[FILE_ENV]).exists());
    }

    #[test]
    fn under_dotnet_watch_the_hook_is_an_option_too() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("data");
        let sdk = |version: &str| {
            let path = dir.path().join(format!("dotnet{version}"));
            std::fs::write(&path, format!("#!/bin/sh\necho {version}.0.100\n")).unwrap();
            #[cfg(unix)]
            std::fs::set_permissions(&path, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
            path.to_string_lossy().into_owned()
        };
        let attached = |version: &str, watch: bool| {
            let mut config = web_project(dir.path(), "net10.0");
            config.command = sdk(version);
            if watch {
                config.extras.params.insert("watch".into(), "true".into());
            }
            attach(&data, dir.path(), &mut config);
            (config.extras.params.get(WATCH_ENV).cloned(), config.env[HOOKS_ENV].clone())
        };
        if cfg!(unix) {
            let (option, hooks) = attached("10", true);
            assert_eq!(option, Some(format!("{HOOKS_ENV}={hooks}")));
            assert_eq!(attached("9", true).0, None);
            assert_eq!(attached("10", false).0, None);
        }
    }

    #[test]
    fn other_projects_and_runtimes_start_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("data");
        for framework in ["net6.0", "net48", "$(Framework)"] {
            let mut config = web_project(dir.path(), framework);
            attach(&data, dir.path(), &mut config);
            assert!(config.env.is_empty(), "{framework}");
        }
        let mut console = web_project(dir.path(), "net10.0");
        std::fs::write(
            dir.path().join("Api.csproj"),
            r#"<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>"#,
        )
        .unwrap();
        attach(&data, dir.path(), &mut console);
        assert!(console.env.is_empty());
    }

    #[test]
    fn the_setup_can_turn_it_off() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("http")).unwrap();
        std::fs::write(dir.path().join("http/api.json"), r#"{"trace": false}"#).unwrap();
        let mut config = web_project(dir.path(), "net10.0");
        attach(&dir.path().join("data"), dir.path(), &mut config);
        assert!(config.env.is_empty());
    }

    #[test]
    fn a_spring_boot_run_gets_the_agent_among_its_jvm_options() {
        let dir = tempfile::tempdir().unwrap();
        let mut config = run("spring-boot", "java");
        config.args = ["-Xmx1g", "-cp", "a.jar", "com.acme.App", "--server.port=1"].map(String::from).to_vec();
        attach_run(&dir.path().join("data"), dir.path(), dir.path(), &mut config);
        let agent = config.args.iter().position(|a| a.starts_with("-javaagent:")).expect("the agent");
        assert!(agent < config.args.iter().position(|a| a == "com.acme.App").unwrap(), "{:?}", config.args);
        assert!(Path::new(config.args[agent].strip_prefix("-javaagent:").unwrap()).exists());
        assert!(Path::new(&config.env[FILE_ENV]).exists());
    }

    #[test]
    fn a_node_server_gets_the_hook_and_a_page_build_does_not() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("my data");
        let package = dir.path().join("package.json");
        std::fs::write(&package, r#"{"dependencies": {"react": "19"}, "devDependencies": {"express": "5"}}"#).unwrap();
        let mut page = run("npm", "npm");
        attach_run(&data, dir.path(), dir.path(), &mut page);
        assert!(page.env.is_empty());

        std::fs::write(&package, r#"{"dependencies": {"@nestjs/core": "11"}}"#).unwrap();
        let mut api = run("npm", "/usr/local/bin/pnpm");
        api.env.insert(NODE_ENV.into(), "--max-old-space-size=4096".into());
        attach_run(&data, dir.path(), &dir.path().join("src"), &mut api);
        let options = &api.env[NODE_ENV];
        assert!(options.starts_with("--max-old-space-size=4096 --require \""), "{options}");
        assert!(options.ends_with("node.cjs\""), "{options}");

        let mut tests = run("npm", "npm");
        tests.is_test = true;
        attach_run(&data, dir.path(), dir.path(), &mut tests);
        assert!(tests.env.is_empty());
    }

    #[test]
    fn a_python_run_keeps_its_own_paths_after_the_hook() {
        let dir = tempfile::tempdir().unwrap();
        let mut config = run("shell", "/project/.venv/bin/uvicorn");
        config.env.insert(PYTHON_ENV.into(), "/own".into());
        attach_run(&dir.path().join("data"), dir.path(), dir.path(), &mut config);
        let paths: Vec<PathBuf> = std::env::split_paths(&config.env[PYTHON_ENV]).collect();
        assert!(paths[0].join("sitecustomize.py").exists());
        assert_eq!(paths[1], Path::new("/own"));
    }

    #[test]
    fn a_debug_session_gets_the_hook_of_its_adapter() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("data");
        let attach = |adapter: &str| {
            let mut env = BTreeMap::new();
            (attach_debug(&data, dir.path(), dir.path(), "api", adapter, &mut env), env)
        };
        let (option, env) = attach("java-debug");
        assert!(option.unwrap().starts_with("-javaagent:") && env.contains_key(FILE_ENV));
        let (option, env) = attach("debugpy");
        assert!(option.is_none() && env.contains_key(PYTHON_ENV));
        assert!(attach("delve").1.is_empty());

        std::fs::create_dir(dir.path().join("http")).unwrap();
        std::fs::write(dir.path().join("http/api.json"), r#"{"trace": false}"#).unwrap();
        assert!(attach("debugpy").1.is_empty());
        assert_eq!(attach("java-debug"), (None, BTreeMap::new()));
    }

    #[test]
    fn reads_only_the_lines_of_one_request() {
        let dir = tempfile::tempdir().unwrap();
        let folder = folder(dir.path(), Path::new("/project"));
        assert_eq!(read(dir.path(), Path::new("/project"), TRACE), HttpTrace::default());
        std::fs::create_dir_all(&folder).unwrap();
        let line = |trace: &str, at: u32, rest: &str| format!(r#"{{"kind":"sql","trace":"{trace}","at":{at},{rest}}}"#);
        std::fs::write(
            folder.join("a.jsonl"),
            [
                line(TRACE, 2, r#""text":"SELECT 2","ms":1.5,"file":"/project/A.cs","line":4"#),
                line("ffffffffffffffffffffffffffffffff", 1, r#""text":"SELECT 9""#),
                line(
                    TRACE,
                    1,
                    r#""text":"SELECT 1 WHERE token = @p0 AND id = @p1","values":[["@p0","abc"],["@p1",null]]"#,
                ),
                format!(r#"{{"kind":"sql","trace":"{TRACE}","at":3,"te"#),
            ]
            .join("\n"),
        )
        .unwrap();
        let trace = read(dir.path(), Path::new("/project"), &TRACE.to_uppercase());
        assert!(trace.watching);
        assert_eq!(
            trace.entries.iter().map(|e| e.text.as_deref().unwrap()).collect::<Vec<_>>(),
            ["SELECT 1 WHERE token = @p0 AND id = @p1", "SELECT 2"]
        );
        assert_eq!(trace.entries[0].values, [("@p0".into(), Some(secrets::HIDDEN.into())), ("@p1".into(), None)]);
        assert_eq!(trace.entries[1].line, Some(4));
        assert!(!read(dir.path(), Path::new("/other"), TRACE).watching);
    }

    #[test]
    fn reads_the_requests_that_arrived_since() {
        let dir = tempfile::tempdir().unwrap();
        let (data, root) = (dir.path(), Path::new("/project"));
        assert!(arrivals(data, root, Some(0.0)).requests.is_empty());
        std::fs::create_dir_all(folder(data, root)).unwrap();
        let lines = [
            r#"{"kind":"request","trace":"aa","at":5,"ms":1,"status":200,"method":"GET","path":"/old"}"#,
            // Node and Python send no trace id for a request without one; Python writes spaces.
            r#"{"kind": "request", "trace": "", "at": 12, "status": 401, "method": "GET", "path": "/b", "agent": "curl/8"}"#,
            r#"{"kind":"log","trace":"aa","at":13,"text":"\"request\"","method":"GET","path":"/no"}"#,
            r#"{"kind":"request","trace":"bb","at":11,"ms":2.5,"status":201,"text":"/a/{id}","method":"POST","path":"/a/1"}"#,
            r#"{"kind":"request","trace":"cc","at":14,"me"#,
        ];
        std::fs::write(folder(data, root).join("a.jsonl"), lines.join("\n")).unwrap();
        let found = arrivals(data, root, Some(10.0));
        assert_eq!(found.requests.iter().map(|r| r.path.as_str()).collect::<Vec<_>>(), ["/a/1", "/b"]);
        assert_eq!(found.requests[1].agent.as_deref(), Some("curl/8"));
        assert!(found.now > 1.7e12);
        assert!(arrivals(data, root, None).requests.is_empty());
    }

    #[test]
    fn reads_the_runtime_from_a_framework_name() {
        assert_eq!(runtime_major("net8.0-windows"), Some(8));
        assert_eq!(runtime_major(" net11.0"), Some(11));
        assert_eq!(runtime_major("netcoreapp3.1"), None);
        assert_eq!(runtime_major("net48"), None);
    }
}
