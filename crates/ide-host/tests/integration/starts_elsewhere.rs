//! A window whose factory works in other repositories starts nothing in one the person does not trust:
//! one test for each group of commands that takes a folder or a file.
use crate::common;

use ide_core::{IdeError, IdeResult, RequestId};
use ide_dap::LaunchConfig;
use ide_host::ops::{self, Channel};
use ide_host::{Host, places::Start};
use ide_run::RunConfig;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

const REFUSED: &str = "payments is not trusted, so nothing in it is run.";

fn git(root: &Path, args: &[&str]) {
    let who = ["-c", "user.name=Ida Holm", "-c", "user.email=ida@example.test", "-c", "commit.gpgsign=false"];
    let output = Command::new("git").current_dir(root).args(who).args(args).output().unwrap();
    assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
}

/// The repository `name` in `base`, and its worktree in the folder beside it.
fn repository(base: &Path, name: &str) -> (PathBuf, PathBuf) {
    let (root, task) = (base.join(name), base.join(format!("{name}.worktrees")).join("ORD-733"));
    std::fs::create_dir(&root).unwrap();
    git(&root, &["init", "-q", "-b", "main"]);
    std::fs::write(root.join("app.py"), "x=1\n").unwrap();
    std::fs::write(root.join("notes.ipynb"), "").unwrap();
    git(&root, &["add", "."]);
    git(&root, &["commit", "-q", "-m", "one"]);
    git(&root, &["worktree", "add", "-q", "--detach", task.to_str().unwrap()]);
    (root, task)
}

/// The window of "orders". Its factory works in "payments" too, which nobody trusts yet.
struct World {
    host: Arc<Host>,
    base: PathBuf,
    root: PathBuf,
    payments: PathBuf,
    /// A task in "payments".
    task: PathBuf,
    _temp: tempfile::TempDir,
}

impl World {
    fn new() -> Self {
        let temp = tempfile::tempdir().unwrap();
        let base = ide_core::canonicalize(temp.path()).unwrap();
        let ((root, _), (payments, task)) = (repository(&base, "orders"), repository(&base, "payments"));
        let host = Arc::new(Host::new(common::host_config(&base.join("host"))));
        host.trust.decide(&root, true, false).unwrap();
        host.open_project("main", &root).unwrap().set_factory_repositories(vec![payments.clone()]);
        Self { host, base, root, payments, task, _temp: temp }
    }

    fn trust(&self) {
        self.host.trust.decide(&self.payments, true, false).unwrap();
    }

    fn check(&self, start: Start) -> IdeResult<()> {
        self.host.project("main").unwrap().check_start(&start)
    }
}

#[track_caller]
fn refused<T>(what: &str, result: IdeResult<T>) {
    match result {
        Ok(_) => panic!("{what} was started"),
        Err(IdeError { message, .. }) => assert!(message.starts_with(REFUSED), "{what}: {message}"),
    }
}

/// It got past the question, however it ended.
#[track_caller]
fn asked_no_more<T>(result: IdeResult<T>) {
    if let Err(e) = result {
        assert!(!e.message.contains("is not trusted") && !e.message.contains("is not a worktree"), "{}", e.message);
    }
}

fn config(kind: &str, cwd: Option<&Path>) -> RunConfig {
    RunConfig {
        id: "payments-api".into(),
        name: "Payments API".into(),
        kind: kind.into(),
        command: "openidea-no-such-program".into(),
        args: Vec::new(),
        cwd: cwd.map(Into::into),
        env: Default::default(),
        detected: false,
        is_test: false,
        debug_adapter: None,
        allow_parallel: false,
        extras: Default::default(),
    }
}

fn launch(cwd: Option<&Path>) -> LaunchConfig {
    LaunchConfig {
        name: "Payments API".into(),
        adapter: "openidea-no-such-adapter".into(),
        request: "launch".into(),
        program: None,
        args: Vec::new(),
        cwd: cwd.map(Into::into),
        env: Default::default(),
        extra_json: None,
        elevated: false,
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_rule_asks_for_a_named_repository_that_is_trusted() {
    let w = World::new();
    let (_, menus) = repository(&w.base, "menus");
    let tools = w.base.join("tools");
    std::fs::create_dir(&tools).unwrap();
    let own_task = w.base.join("orders.worktrees/ORD-733");

    // The project, its worktrees and a plain folder: as ever.
    for home in [&w.root, &own_task, &tools] {
        w.check(Start::at(home)).unwrap();
    }
    for elsewhere in [w.payments.clone(), w.task.clone(), w.task.join("app.py"), w.task.join("gone/later.py")] {
        refused("a folder of payments", w.check(Start::at(elsewhere)));
    }
    refused("a way around", w.check(Start::at(w.root.join("../payments"))));
    // Started at home, and yet its code is over there.
    let app = w.task.join("app.py").to_string_lossy().into_owned();
    for name in [app.clone(), format!("--file={app}"), "../payments/app.py".into()] {
        refused("an argument", w.check(Start::at(&w.root).naming([name])));
    }
    // A worktree of it that lies in another place is no way around either.
    let far = w.base.join("far");
    git(&w.payments, &["worktree", "add", "-q", "--detach", far.to_str().unwrap()]);
    refused("a worktree far away", w.check(Start::at(&far)));

    w.host.trust.decide(&menus, true, false).unwrap();
    let unnamed = w.check(Start::at(&menus)).unwrap_err().message;
    assert!(unnamed.ends_with("is not a worktree of this project"), "{unnamed}");

    w.trust();
    w.check(Start::at(&w.task).naming([app])).unwrap();

    // A factory with only home asks nothing.
    w.host.trust.decide(&w.payments, false, false).unwrap();
    w.host.project("main").unwrap().set_factory_repositories(Vec::new());
    for any in [&w.task, &menus] {
        w.check(Start::at(any)).unwrap();
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn debugging_asks_first() {
    let w = World::new();
    let start = |config| ops::debug::debug_start(&w.host, "main", config);
    refused("a debug session", start(launch(Some(&w.task))).await);
    let program = LaunchConfig {
        extra_json: Some(serde_json::json!({ "runtimeArgs": [w.task.join("app.py")] }).to_string()),
        ..launch(None)
    };
    refused("a program there", start(program).await);
    let (_, menus) = repository(&w.base, "menus");
    let unnamed = start(launch(Some(&menus))).await.unwrap_err().message;
    assert!(unnamed.ends_with("is not a worktree of this project"), "{unnamed}");

    asked_no_more(start(launch(None)).await);
    asked_no_more(start(launch(Some(&w.base))).await);
    w.trust();
    asked_no_more(start(launch(Some(&w.task))).await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn runs_tests_and_coverage_ask_first() {
    let w = World::new();
    let there = || config("shell", Some(&w.task));
    let run = |config| ops::run::run_start(&w.host, "main", config, None, Channel::new(|_| {}), None);
    // No place is asked for: the configuration itself says where.
    refused("a run", run(there()).await);
    refused("coverage", ops::coverage::coverage_prepare(&w.host, "main", there()).await);
    let dotnet = config("dotnet", Some(&w.task));
    refused("a .NET project", ops::run::commands::run_dotnet_resolve(&w.host, "main", dotnet, true).await);
    let tests = w.task.join("Payments.csproj").to_string_lossy().into_owned();
    let found =
        ops::run::commands::run_dotnet_discover_tests(&w.host, "main", tests, "net9.0".into(), true, RequestId::next());
    refused(".NET tests", found.await);
    let update =
        ops::run::commands::run_application_build(&w.host, "main", config("spring-boot", None), w.task.clone());
    refused("an application update", update.await);
    let derived = ops::xcode_clean::xcode_derived_data(
        &w.host,
        "main",
        Some(w.task.to_string_lossy().into_owned()),
        Default::default(),
    );
    refused("xcodebuild", derived.await);

    asked_no_more(run(config("shell", None)).await);
    w.trust();
    asked_no_more(run(there()).await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn builds_ask_first() {
    use ide_build::compile::{BuildKind, DotnetCommand};
    let w = World::new();
    let (host, file) = (&w.host, w.task.join("Payments.csproj"));
    let id = RequestId::next;
    let build = ops::build::build_run(
        host,
        "main",
        BuildKind::Build,
        Some(file.clone()),
        None,
        None,
        id(),
        Vec::new(),
        Channel::new(|_| {}),
    );
    refused("a build", build.await);
    let events = || Channel::new(|_| {});
    let compiled = ops::build::build_compile_file(host, "main", file.clone(), id(), Vec::new(), events());
    refused("a compiler", compiled.await);
    let restore = DotnetCommand::Restore;
    let restored =
        ops::build::build_dotnet_command(host, "main", file.clone(), restore, Vec::new(), id(), Vec::new(), events());
    refused("a restore", restored.await);
    let formatted = ops::build::build_dotnet_format(host, "main", file.clone(), true, id(), Vec::new(), events());
    refused("dotnet format", formatted.await);
    let migrated = ops::build::build_dotnet_ef(
        host,
        "main",
        w.root.join("Orders.csproj"),
        file,
        "net9.0".into(),
        Vec::new(),
        id(),
        Vec::new(),
        events(),
    );
    refused("a start-up project there", migrated.await);
    let resolved = ops::java::java_resolve_launch(
        host,
        "main",
        w.task.clone(),
        false,
        ide_run::BuildPolicy::Automatic,
        id(),
        false,
        false,
        events(),
    );
    refused("a Java launch", resolved.await);
    refused("JUnit", ops::java::java_junit_runner(host, "main", w.task.clone(), Vec::new()).await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_preview_that_compiles_asks_first() {
    use ops::android_preview::{AndroidPreviewListRequest, android_preview_list_previews};
    let w = World::new();
    let request = AndroidPreviewListRequest { file_path: w.task.join("Home.kt"), compile: true };
    refused("a preview", android_preview_list_previews(&w.host, "main", RequestId::next(), request).await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn interpreters_and_package_tools_ask_first() {
    use ops::sdk;
    let w = World::new();
    let (host, python) = (&w.host, w.task.join(".venv/bin/python"));
    let id = RequestId::next;
    let out = || Channel::new(|_: String| {});
    refused("a version", sdk::sdk_python_interpreter(host, "main", python.clone()).await);
    refused("sys.path", sdk::sdk_python_sys_path(host, "main", python.clone(), id()).await);
    refused("packages", sdk::sdk_python_packages(host, "main", python.clone(), false, id()).await);
    refused("the index", sdk::sdk_python_package_index(host, "main", python.clone(), id()).await);
    let lines = vec!["example".to_owned()];
    refused("pip", sdk::sdk_python_install_requirements(host, "main", python.clone(), lines, id(), out()).await);
    let own = w.root.join(".venv/bin/python");
    let editable = w.task.to_string_lossy().into_owned();
    let installed = sdk::sdk_python_pip(host, "main", own, editable, false, false, true, id(), out());
    refused("an editable install of its code", installed.await);
    let project = w.task.join("pyproject.toml");
    refused("a package", sdk::sdk_python_add_package(host, "main", project, "example".into(), id(), out()).await);
    refused("Xdebug", sdk::sdk_php_xdebug(host, "main", "php".into(), Some(w.task.clone())).await);
    let flutter = w.task.join("flutter").to_string_lossy().into_owned();
    refused("Flutter", sdk::sdk_flutter_at(host, "main", flutter).await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_notebook_asks_first() {
    use ops::notebook;
    let w = World::new();
    let path = w.task.join("notes.ipynb").to_string_lossy().into_owned();
    // Reading it is not running it.
    let id = notebook::notebook_open(&w.host, "main", path).await.unwrap().id;
    let cells = notebook::notebook_execute(
        &w.host,
        "main",
        id.clone(),
        Vec::new(),
        None,
        RequestId::next(),
        Channel::new(|_| {}),
    );
    refused("a kernel", cells.await);
    let debugged = notebook::notebook_debug_start(&w.host, "main", id.clone(), None, "Cell".into(), true);
    refused("a kernel to debug", debugged.await);
    refused("a restart", notebook::notebook_restart(&w.host, "main", id).await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn formatters_ask_first_and_saving_goes_on() {
    let w = World::new();
    let file = w.task.join("app.py");
    let options = |on_save| ide_lsp::types::FormatOptions {
        tab_size: 4,
        insert_spaces: true,
        on_save,
        tool: None,
        lsp_only: false,
    };
    let format = |on_save| ops::lsp::lsp_format_text(&w.host, "main", file.clone(), "x=1\n".into(), options(on_save));
    refused("a formatter", format(false).await);
    assert!(format(true).await.unwrap().is_empty());
    let project = w.host.project("main").unwrap();
    refused("a tool on the file", project.require_file_trust(&file));
    project.require_file_trust(&w.root.join("app.py")).unwrap();
    w.trust();
    project.require_file_trust(&file).unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn checking_out_a_pull_request_asks_first() {
    use ops::{azure_devops, github};
    let w = World::new();
    let (host, at) = (&w.host, Some(w.task.clone()));
    let out = || Channel::new(|_: String| {});
    let id = RequestId::next;
    refused("gh", github::gh_pr_checkout(host, "main", at.clone(), id(), 733, out()).await);
    let diff = github::gh_pr_prepare_diff(
        host,
        "main",
        at.clone(),
        id(),
        733,
        "a".repeat(40),
        "b".repeat(40),
        "main".into(),
        "example/payments".into(),
        out(),
    );
    refused("a fetch", diff.await);
    refused("Azure DevOps", azure_devops::ado_pr_checkout(host, "main", at.clone(), id(), 733, out()).await);
    let new = ide_azure_devops::model::AdoNewPr {
        source_branch: "fix/ORD-733".into(),
        target_branch: "main".into(),
        title: "Refunds".into(),
        description: String::new(),
        is_draft: false,
        push: true,
    };
    refused("a push", azure_devops::ado_pr_create(host, "main", at, id(), new, out()).await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn compose_asks_first() {
    let w = World::new();
    let compose = |files: Vec<String>, dir: Option<String>| {
        ops::docker::docker_compose_op(
            &w.host,
            "main",
            RequestId::next(),
            Default::default(),
            "payments".into(),
            files,
            dir,
            ide_docker::ComposeOp::Start,
            Channel::new(|_: String| {}),
        )
    };
    let there = |path: &Path| path.to_string_lossy().into_owned();
    refused("a folder there", compose(Vec::new(), Some(there(&w.task))).await);
    refused("a file there", compose(vec![there(&w.task.join("compose.yaml"))], None).await);
}

/// A terminal is the person's own: it opens there, but starts no command it was given.
#[cfg(unix)]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_terminal_there_is_a_plain_shell() {
    let w = World::new();
    let open = |marker: PathBuf| {
        let options = ide_terminal::TerminalOptions {
            cwd: w.task.clone().into(),
            shell: Some("/bin/sh".into()),
            args: vec!["-c".into(), format!("echo ran > '{}'", marker.display())],
            env: Default::default(),
            cols: 80,
            rows: 24,
            shell_integration: false,
            use_project_sdks: false,
        };
        ops::term::term_spawn(&w.host, "main", options, Channel::new(|_: String| {}))
    };
    let (before, after) = (w.base.join("before"), w.base.join("after"));
    let plain = open(before.clone()).await.unwrap();
    w.trust();
    open(after.clone()).await.unwrap();
    // The later one has run by now, so the earlier one would have as well.
    tokio::time::timeout(std::time::Duration::from_secs(20), async {
        while !after.is_file() {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("a trusted one runs its command");
    assert!(!before.exists());
    w.host.terminals.kill(plain.id).unwrap();
}
