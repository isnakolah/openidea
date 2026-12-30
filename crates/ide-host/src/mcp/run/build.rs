// Ported from JetBrains intellij-community plugins/mcp-server
// (mcpserver.toolsets/src/general/AnalysisToolset.kt, build_project), Apache-2.0.
//! `build_project`, and what the build commands an agent runs itself came to.

use super::agent::AgentRun;
use super::configs::run_exit;
use super::output::{MAX_TEXT_LENGTH, TRUNCATED_MARKER, truncate_tail};
use crate::Host;
use crate::mcp::run::timeout;
use crate::mcp::tool::{Call, Output, Param, ParamType, Tool, resolve_inside};
use crate::ops::build::{BuildOrder, Building, build_order};
use crate::ops::run::{starter_of, worktree_of};
use ide_build::compile::{BuildEvent, BuildKind, BuildMessage, BuildResult};
use ide_core::Severity;
use ide_core::{IdeError, IdeResult, RunId};
use parking_lot::Mutex;
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

const DEFAULT_TIMEOUT_MS: usize = 60_000;
const MAX_PROBLEMS: usize = 300;
/// Console lines attached to a failure whose messages were not parsed.
const CONSOLE_LINES: usize = 200;
/// How often a build command of an agent is asked whether it ended.
const FOLLOW_EVERY: Duration = Duration::from_millis(500);

/// The worktree the caller works in, which is what it builds; `None`: the project's own folder.
fn place(call: &Call) -> Option<PathBuf> {
    worktree_of(call.root(), &call.caller_session.as_ref()?.cwd)
}

/// `path` relative to `root`, `/`-separated.
fn display(root: &Path, path: &Path) -> String {
    ide_core::ipc_path::to_ipc(path.strip_prefix(root).unwrap_or(path))
}

/// A JetBrains `ProjectProblem`: `kind` ERROR or WARNING, the compiler's code as `group`,
/// 1-based `line` / `column` (JetBrains reports them 0-based).
fn problem(root: &Path, m: &BuildMessage) -> Value {
    let mut v = json!({
        "message": m.text,
        "kind": if m.severity == Severity::Error { "ERROR" } else { "WARNING" },
    });
    if let Some(code) = &m.code {
        v["group"] = code.clone().into();
    }
    if let Some(path) = &m.path {
        v["file"] = display(root, path).into();
    }
    if let Some(range) = m.range {
        v["line"] = (range.start.line + 1).into();
        v["column"] = (range.start.col + 1).into();
    }
    v
}

/// What a build of the whole project builds: an attached project alone, not its window's too.
pub fn whole_project(call: &Call) -> Option<PathBuf> {
    call.is_attached().then(|| call.root().to_path_buf())
}

/// Runs the build of `target` (the whole project when `None`) where the caller works, its console
/// into `console`.
/// Returns `None` when `deadline` passed first (the build is then stopped).
pub async fn build_once(
    call: &Call,
    kind: BuildKind,
    target: Option<PathBuf>,
    deadline: Instant,
    console: &Arc<Mutex<String>>,
) -> IdeResult<Option<BuildResult>> {
    let host = call.host();
    let request = crate::mcp::tool::request_id();
    let sink = console.clone();
    let channel = crate::ops::Channel::new(move |e: BuildEvent| match e {
        BuildEvent::Output { text, .. } => sink.lock().push_str(&text),
        BuildEvent::Step { command, .. } => sink.lock().push_str(&format!("$ {command}\n")),
        _ => {}
    });
    let place = place(call);
    let by = starter_of(call, None).await.owner;
    // One call may build several targets: none clears what another reported.
    let clear = target.is_none().then(Vec::new);
    let order = BuildOrder { kind, file: target, cmake: None, place, by, clear };
    let build = build_order(&host, call.window(), order, request, channel);
    tokio::pin!(build);
    let remaining = deadline.saturating_duration_since(Instant::now());
    tokio::select! {
        r = &mut build => r.map(Some),
        _ = tokio::time::sleep(remaining) => {
            host.cancel_request(request);
            let _ = build.await;
            Ok(None)
        }
        _ = call.cancel.cancelled() => {
            host.cancel_request(request);
            let _ = build.await;
            Err(IdeError::cancelled())
        }
    }
}

pub fn build_project() -> Tool {
    Tool::new(
        "build_project",
        "Triggers building of the project or specified files, waits for completion, and returns build errors.
For fast per-file diagnostics after edits without a confirmation prompt, prefer `check_files`; use `build_project`
when you need a full module or project compilation and detailed compiler errors and warnings.
In OpenIDEA the project's build system builds it (Maven, Gradle, Cargo, Go or TypeScript); with `filesToRebuild`, the \
modules containing those files. A session working in a worktree builds that worktree, and paths are relative to it. \
Asks the user first for every call. Problems have the project-relative \
`file` and 1-based `line` / `column`; at most 300 problems are listed, and `isSuccess` is false whenever one of them \
is an ERROR. On timeout (0 times out at once) the build is stopped.",
        |call| async move {
            let files: Vec<String> =
                call.str_list("filesToRebuild")?.into_iter().filter(|f| !f.trim().is_empty()).collect();
            let rebuild = call.flag("rebuild", false)? && files.is_empty();
            let kind = if rebuild { BuildKind::Rebuild } else { BuildKind::Build };
            let limit = timeout(&call, DEFAULT_TIMEOUT_MS)?;
            let root = place(&call).unwrap_or_else(|| call.root().to_path_buf());
            let mut targets: Vec<Option<PathBuf>> = Vec::new();
            let mut dirs: Vec<PathBuf> = Vec::new();
            for f in &files {
                let path = if root == call.root() { call.resolve_inside(f)? } else { resolve_inside(&root, f)? };
                if !path.exists() {
                    return Err(IdeError::not_found(format!("File not found: {f}")));
                }
                let dir = if path.is_dir() { path.clone() } else { path.parent().unwrap_or(&path).to_path_buf() };
                if !dirs.contains(&dir) {
                    dirs.push(dir);
                    targets.push(Some(path));
                }
            }
            if targets.is_empty() {
                targets.push(whole_project(&call));
            }
            let subject = if rebuild { "Rebuild project" } else { "Build project" };
            let named = targets.iter().flatten().filter(|_| !files.is_empty());
            let detail = named.map(|p| display(&root, p)).collect::<Vec<_>>().join(", ");
            call.confirm(subject, (!detail.is_empty()).then(|| format!("modules of {detail}"))).await?;
            // The build system starts its processes, out of the git guard's reach: detected only.
            let watching = super::git_watch::begin(&call).await?;

            if limit.is_zero() {
                // JetBrains' `withTimeoutOrNull(0)`: nothing is built.
                return Output::json(json!({ "isSuccess": false, "problems": [], "timedOut": true }));
            }
            let console = Arc::new(Mutex::new(String::new()));
            let deadline = Instant::now() + limit;
            let mut results: Vec<BuildResult> = Vec::new();
            let mut timed_out = false;
            for target in targets {
                match build_once(&call, kind, target, deadline, &console).await? {
                    Some(r) => {
                        let failed = !r.success;
                        results.push(r);
                        if failed {
                            break;
                        }
                    }
                    None => {
                        timed_out = true;
                        break;
                    }
                }
            }
            let messages: Vec<&BuildMessage> = results
                .iter()
                .flat_map(|r| r.messages.iter())
                .filter(|m| matches!(m.severity, Severity::Error | Severity::Warning))
                .collect();
            let mut problems: Vec<Value> = messages.iter().take(MAX_PROBLEMS).map(|m| problem(&root, m)).collect();
            let has_errors = messages.iter().any(|m| m.severity == Severity::Error);
            let failed = results.iter().any(|r| !r.success);
            if failed && !has_errors {
                let tail = truncate_tail(
                    console.lock().trim_end(),
                    CONSOLE_LINES,
                    MAX_TEXT_LENGTH,
                    TRUNCATED_MARKER,
                );
                problems.push(json!({
                    "message": "Build reported errors, but detailed error messages were not captured through build events.",
                    "kind": "ERROR",
                    "description": tail,
                }));
            }
            if let Some(watching) = watching {
                watching.running(|| false);
            }
            let mut result = Map::new();
            result.insert("isSuccess".into(), is_success(timed_out, &results).into());
            result.insert("problems".into(), problems.into());
            if timed_out {
                result.insert("timedOut".into(), true.into());
            }
            Output::json(Value::Object(result))
        },
    )
    .write()
    .param(Param::optional(
        "rebuild",
        ParamType::Boolean,
        "Whether to perform full rebuild the project. Defaults to false. Effective only when `filesToRebuild` is not \
specified.",
    ))
    .param(Param::optional(
        "filesToRebuild",
        ParamType::StringList,
        "If specified, only compile files with the specified paths. Paths are relative to the project root.",
    ))
    .param(Param::optional("timeout", ParamType::Integer, "Timeout in milliseconds"))
}

/// JetBrains' `isSuccess`: finished in time, every build succeeded and no ERROR was reported
/// (a build tool may exit 0 after printing errors).
fn is_success(timed_out: bool, results: &[BuildResult]) -> bool {
    !timed_out && results.iter().all(|r| r.success && r.messages.iter().all(|m| m.severity != Severity::Error))
}

/// A command of an agent that runs in the Run tool window.
enum Routed {
    Configuration(RunId),
    /// An agent tab, and where the output of the command starts in it.
    Tab(Arc<AgentRun>, u64),
}

impl Routed {
    /// What `agent_exec` answered for a command it started.
    fn of(call: &Call, output: &Output) -> Option<Self> {
        let started: Value = serde_json::from_str(&output.0).ok()?;
        if let Some(id) = started.get("runId").and_then(Value::as_u64) {
            return Some(Self::Configuration(RunId(u32::try_from(id).ok()?)));
        }
        let run = call.host().mcp_agent_runs.get(call.root(), started.get("name")?.as_str()?)?;
        Some(Self::Tab(run, started.get("offset")?.as_u64()?))
    }

    /// Its exit code once it ended, `Some(None)` when it was stopped.
    fn ended(&self, host: &Host) -> Option<Option<i32>> {
        match self {
            // As a shell reports SIGINT, SIGKILL and SIGTERM.
            Self::Configuration(id) => run_exit(host, *id).map(|code| code.filter(|c| !matches!(*c, 130 | 137 | 143))),
            // The person ran another command in the tab.
            Self::Tab(run, offset) if run.process_offset() != *offset => Some(None),
            Self::Tab(run, _) => {
                let status = run.status();
                match status.get("state").and_then(Value::as_str).unwrap_or_default() {
                    "starting" | "running" | "stopping" => None,
                    "stoppedByAgent" | "stoppedByUser" => Some(None),
                    "succeeded" => Some(Some(0)),
                    _ => {
                        let code = status.get("exitCode").and_then(Value::as_i64);
                        Some(Some(code.and_then(|c| i32::try_from(c).ok()).unwrap_or(1)))
                    }
                }
            }
        }
    }
}

/// Whether the command `label` names (`ide_mcp::agent_exec::classify`) builds the project.
fn builds(label: &str) -> bool {
    let mut words = label.split_whitespace();
    let (tool, first) = (words.next().unwrap_or_default(), words.next());
    match tool {
        "cargo" | "dotnet" | "go" | "swift" | "zig" | "npm" | "pnpm" | "yarn" | "bun" => first == Some("build"),
        "mix" => first == Some("compile"),
        "mvn" => first.into_iter().chain(words).any(|w| matches!(w, "compile" | "package" | "verify" | "install")),
        "make" | "just" => first.is_none_or(|target| matches!(target, "build" | "all")),
        _ => false,
    }
}

/// Keeps how the command `argv` ends as the last build of the folder it runs for, `base`, when it is
/// a build. `routed` is what `agent_exec` answers for it, returned as it is.
pub(super) async fn follow(call: &Call, argv: &[String], base: &Path, routed: IdeResult<Output>) -> IdeResult<Output> {
    let output = routed?;
    let label = argv.split_first().and_then(|(tool, args)| ide_mcp::agent_exec::classify(tool, args));
    if !label.is_some_and(|label| builds(&label)) {
        return Ok(output);
    }
    let Some(command) = Routed::of(call, &output) else { return Ok(output) };
    let by = starter_of(call, None).await.owner;
    let host = call.host();
    let root = worktree_of(call.root(), base).unwrap_or_else(|| call.root().to_path_buf());
    if let Some(building) = Building::command(&host, &root, &by) {
        let there = Arc::downgrade(&host);
        host.runtime.spawn(async move {
            while let Some(host) = there.upgrade() {
                if let Some(code) = command.ended(&host) {
                    building.exited(&host, code);
                    return;
                }
                drop(host);
                tokio::time::sleep(FOLLOW_EVERY).await;
            }
        });
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::HostConfig;
    use crate::ops::build::{BuildMark, BuildResultKind, build_marks};
    use ide_core::CancellationToken;
    use ide_run::RunOwnerKind;

    fn git(dir: &Path, args: &[&str]) {
        let out = std::process::Command::new("git")
            .current_dir(dir)
            .args(["-c", "user.name=Noor Bakr", "-c", "user.email=noor@example.com", "-c", "commit.gpgSign=false"])
            .args(args)
            .output()
            .unwrap();
        assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
    }

    /// The project `orders`, whose agent works in a worktree beside it.
    struct Orders {
        _temp: tempfile::TempDir,
        root: PathBuf,
        worktree: PathBuf,
        host: Arc<Host>,
    }

    impl Orders {
        fn new() -> Self {
            let temp = tempfile::tempdir().unwrap();
            let base = ide_core::canonicalize(temp.path()).unwrap();
            let (root, worktree) = (base.join("orders"), base.join("orders.worktrees").join("49"));
            std::fs::create_dir_all(root.join("src")).unwrap();
            let manifest = "[package]\nname = \"orders\"\nversion = \"0.1.0\"\nedition = \"2021\"\n\n[workspace]\n";
            std::fs::write(root.join("Cargo.toml"), manifest).unwrap();
            std::fs::write(root.join("src/lib.rs"), "pub fn tables() -> u32 {\n    12\n}\n").unwrap();
            std::fs::write(root.join(".gitignore"), "target/\nCargo.lock\n").unwrap();
            git(&root, &["init", "-q"]);
            git(&root, &["add", "."]);
            git(&root, &["commit", "-q", "-m", "Orders"]);
            git(&root, &["worktree", "add", "-q", "-b", "task-49", &worktree.to_string_lossy()]);
            let host = Host::new(HostConfig::for_test(&base)).shared();
            host.trust.decide(&root, true, false).unwrap();
            host.open_project("main", &root).unwrap();
            Self { _temp: temp, root, worktree, host }
        }

        fn call(&self, cwd: &Path, args: Value) -> Call {
            Call {
                client: "claude-code".into(),
                caller_session: Some(ide_agent::McpCallerSession {
                    is_automation_session: false,
                    task_automation_id: None,
                    in_scheduled_turn: false,
                    active_automation_id: None,
                    task_id: "t49".into(),
                    title: "Refunds".into(),
                    provider: "Claude Code".into(),
                    branch: Some("task-49".into()),
                    cwd: cwd.to_path_buf(),
                    workbench: true,
                    factory: false,
                }),
                tool: "build_project".into(),
                host: self.host.clone(),
                root: self.host.project("main").unwrap().root.clone(),
                project: self.host.project("main").unwrap(),
                window: "main".into(),
                args,
                cancel: CancellationToken::new(),
                confirm_wait_ms: Default::default(),
            }
        }

        async fn build(&self, cwd: &Path, args: Value) -> Value {
            let output = (build_project().handler)(self.call(cwd, args)).await.map_err(|e| e.message).unwrap();
            serde_json::from_str(&output.0).unwrap()
        }

        async fn mark(&self, root: &Path) -> Option<BuildMark> {
            let root = ide_core::ipc_path::to_ipc(root);
            let marks = build_marks(&self.host, "main").await.unwrap();
            marks.into_iter().find(|m| m.root == root && m.known)
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_agent_builds_the_worktree_it_works_in() {
        let orders = Orders::new();
        // Only the worktree is broken.
        std::fs::write(orders.worktree.join("src/lib.rs"), "pub fn tables() -> u32 {\n    \"twelve\"\n}\n").unwrap();
        let args = json!({ "timeout": 120_000 });
        let there = orders.build(&orders.worktree, args.clone()).await;
        assert_eq!(there["isSuccess"], false, "{there}");
        assert_eq!((&there["problems"][0]["file"], &there["problems"][0]["line"]), (&json!("src/lib.rs"), &json!(2)));
        assert!(orders.mark(&orders.root).await.is_none());
        let mark = orders.mark(&orders.worktree).await.unwrap();
        let by = mark.by.unwrap();
        assert_eq!((mark.result, by.kind), (Some(BuildResultKind::Failed), RunOwnerKind::Agent));
        assert_eq!(by.name, "Claude Code");

        // One module that builds doesn't say that the rest does.
        std::fs::write(orders.worktree.join("src/lib.rs"), "pub fn tables() -> u32 {\n    14\n}\n").unwrap();
        let module = json!({ "filesToRebuild": ["src/lib.rs"], "timeout": 120_000 });
        assert_eq!(orders.build(&orders.worktree, module).await["isSuccess"], true);
        assert_eq!(orders.mark(&orders.worktree).await.unwrap().result, Some(BuildResultKind::Failed));

        // An agent in the project's own folder builds that.
        assert_eq!(orders.build(&orders.root, args).await["isSuccess"], true);
        assert_eq!(orders.mark(&orders.root).await.unwrap().result, Some(BuildResultKind::Passed));
        orders.host.shutdown().await;
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_member_marks_the_worktree_it_builds_and_leaves_the_projects_mark_alone() {
        use crate::factory::testing;
        let orders = Orders::new();
        let args = json!({ "timeout": 120_000 });
        assert_eq!(orders.build(&orders.root, args.clone()).await["isSuccess"], true);
        let before = orders.mark(&orders.root).await.unwrap();

        let running = testing::running(&orders.host, &orders.root).await;
        let member = testing::at_work(&running, "unused", 49).await;
        let session = testing::seated(&orders.host, &running, &member, 49, &orders.worktree).await;
        let label = running.factory.read(move |s| s.label(&member)).await.unwrap();
        let call = |args| {
            let mut call = orders.call(&orders.worktree, args);
            call.caller_session.as_mut().unwrap().task_id = session.clone();
            call
        };
        let theirs = |mark: &BuildMark| {
            let by = mark.by.clone().unwrap();
            assert_eq!((by.kind, by.role.as_deref(), by.task), (RunOwnerKind::Member, Some("builder"), Some(49)));
            assert_eq!(by.name, label);
        };
        let built = (build_project().handler)(call(args)).await.map_err(|e| e.message).unwrap();
        assert!(built.0.contains("\"isSuccess\":true"), "{}", built.0);
        let mark = orders.mark(&orders.worktree).await.unwrap();
        assert_eq!(mark.result, Some(BuildResultKind::Passed));
        theirs(&mark);

        // A build command it types runs in the IDE, and its exit code is what the build came to.
        let ends_badly = ide_run::RunConfig {
            id: "orders-build".into(),
            name: "Build Orders".into(),
            kind: "shell".into(),
            command: "/bin/sh".into(),
            args: vec!["-c".into(), "exit 1".into()],
            cwd: Some(orders.worktree.clone().into()),
            env: Default::default(),
            detected: false,
            is_test: false,
            debug_adapter: None,
            allow_parallel: false,
            extras: Default::default(),
        };
        let member_call = call(json!({}));
        let starter = starter_of(&member_call, Some(orders.worktree.clone())).await;
        let output = crate::ops::Channel::new(|_| {});
        let run = crate::ops::run::start_for_agent(&orders.host, "main", ends_badly, output, starter).await.unwrap();
        let routed = Output::json(json!({ "routed": true, "kind": "configuration", "runId": run.id.0 }));
        let argv = ["cargo".to_owned(), "build".to_owned()];
        follow(&member_call, &argv, &orders.worktree, routed).await.unwrap();
        let failed = async {
            loop {
                let mark = orders.mark(&orders.worktree).await.unwrap();
                if !mark.running {
                    break mark;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        };
        let mark = tokio::time::timeout(Duration::from_secs(20), failed).await.expect("the build ends");
        assert_eq!((mark.result, mark.problems.len()), (Some(BuildResultKind::Failed), 0));
        theirs(&mark);

        let after = orders.mark(&orders.root).await.unwrap();
        assert_eq!((after.result, after.ended_ms, after.by), (before.result, before.ended_ms, before.by));
        running.halt();
        orders.host.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_build_command_of_an_agent_leaves_its_exit_code_only() {
        let orders = Orders::new();
        let call = orders.call(&orders.worktree, json!({}));
        let by = starter_of(&call, None).await.owner;
        for (code, result) in
            [(Some(0), BuildResultKind::Passed), (Some(2), BuildResultKind::Failed), (None, BuildResultKind::Stopped)]
        {
            let building = Building::command(&orders.host, &orders.worktree, &by).unwrap();
            assert!(orders.mark(&orders.worktree).await.unwrap().running);
            building.exited(&orders.host, code);
            let mark = orders.mark(&orders.worktree).await.unwrap();
            assert_eq!((mark.result, mark.running, mark.problems.len(), mark.more), (Some(result), false, 0, 0));
        }

        // Another command leaves no mark, and a build whose run is gone was stopped.
        let words = |line: &str| line.split(' ').map(str::to_owned).collect::<Vec<_>>();
        let started = || Output::json(json!({ "routed": true, "kind": "configuration", "runId": 4_000_000 }));
        let home = orders.call(&orders.root, json!({}));
        follow(&home, &words("cargo test"), &orders.root, started()).await.unwrap();
        assert!(orders.mark(&orders.root).await.is_none());
        let answer = follow(&home, &words("cargo build"), &orders.root, started()).await.unwrap();
        assert_eq!(answer.0, started().unwrap().0);
        let ended = async {
            while orders.mark(&orders.root).await.is_none_or(|m| m.running) {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(20), ended).await.unwrap();
        assert_eq!(orders.mark(&orders.root).await.unwrap().result, Some(BuildResultKind::Stopped));
        orders.host.shutdown().await;
    }

    #[test]
    fn only_commands_that_build_the_project_count() {
        for label in ["cargo build", "dotnet build", "pnpm build", "mvn clean package", "make", "mix compile"] {
            assert!(builds(label), "{label}");
        }
        for label in ["cargo test", "cargo check", "dotnet run", "npm dev", "mvn test", "make check", "just lint"] {
            assert!(!builds(label), "{label}");
        }
    }

    fn result(success: bool, severities: &[Severity]) -> BuildResult {
        BuildResult {
            system: ide_build::compile::BuildSystem::Cargo,
            title: "build".into(),
            success,
            errors: 0,
            warnings: 0,
            duration_ms: 0.0,
            output_dirs: Vec::new(),
            messages: severities
                .iter()
                .map(|s| BuildMessage { severity: *s, text: "m".into(), path: None, range: None, code: None })
                .collect(),
        }
    }

    #[test]
    fn an_error_problem_fails_the_build() {
        assert!(is_success(false, &[result(true, &[Severity::Warning])]));
        assert!(!is_success(false, &[result(true, &[Severity::Warning, Severity::Error])]));
        assert!(!is_success(false, &[result(false, &[])]));
        assert!(!is_success(true, &[result(true, &[])]));
    }

    #[test]
    fn description_prefers_check_files_over_mandatory_post_edit_builds() {
        let description = build_project().metadata.description;
        assert!(description.contains("check_files"), "{description}");
        assert!(!description.contains("You have to use this tool after performing edits"), "{description}");
    }
}
