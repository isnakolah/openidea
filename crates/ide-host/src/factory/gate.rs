//! Where everything the factory starts passes: a member's session, a check run, a landing's tests,
//! and the builds and dev servers members start in their shell. A start that the limits have no
//! room for waits in the project's one [`Line`], whichever worktree it is for.

use super::permit;
use super::runner::Running;
use crate::Host;
use ide_agent::{AgentTaskFactory, FactoryCall};
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::line::{Line, Start, StartNow, Yours};
use ide_factory::{StartKind, State, limits};
use parking_lot::Mutex;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Notify;

/// Without other news, one in line looks again this often.
const LOOK_AGAIN: Duration = Duration::from_secs(5);
/// An agent's hook waits this long for an answer; its gate gives up after 20 seconds.
const HOOK_WAITS: Duration = Duration::from_secs(10);
/// A command shown in the line.
const SHOWN: usize = 80;

#[derive(Debug, Default)]
pub struct Gate {
    line: Mutex<Line>,
    moved: Notify,
}

impl Gate {
    /// Reads or changes the line, and wakes who waits when `change` says that somebody moved.
    pub fn with<R>(&self, change: impl FnOnce(&mut Line) -> (R, bool)) -> R {
        let (answer, moved) = change(&mut self.line.lock());
        if moved {
            self.moved.notify_waiters();
        }
        answer
    }

    pub fn is_waiting(&self) -> bool {
        self.line.lock().is_waiting()
    }

    pub fn look(&self) -> u64 {
        self.line.lock().look()
    }

    pub fn looked(&self, look: u64) {
        self.with(|line| (line.looked(look), true));
    }
}

/// The room one start has. It is given back when this is dropped.
#[derive(Debug)]
pub struct Room {
    gate: Arc<Gate>,
    id: u64,
}

impl Drop for Room {
    fn drop(&mut self) {
        self.gate.with(|line| (line.leave(self.id), true));
    }
}

/// Waits until the limits have room for `start`. `None`: it is not `wanted` any more.
pub async fn room(
    running: &Running,
    start: Start,
    wanted: impl Fn(&State) -> bool + Send + Sync,
    cancel: &CancellationToken,
) -> IdeResult<Option<Room>> {
    let id = running.gate.with(|line| (line.join(start, super::now_ms()), false));
    wait(running, Room { gate: running.gate.clone(), id }, wanted, cancel).await
}

/// A start the person asks for.
#[derive(Clone, Debug)]
pub struct PersonStart {
    /// The name of the run configuration.
    pub config: String,
    /// The task in whose place it runs; none for the project's own folder.
    pub task: Option<u32>,
}

/// Waits until the limits have room for a start of the person, before all that wait for agents.
/// `None`: no factory keeps limits for the project at `root` now, so it starts as always. The room
/// is kept for as long as the process runs.
pub async fn person_start(
    host: &Host,
    root: &Path,
    wanted: PersonStart,
    cancel: &CancellationToken,
) -> IdeResult<Option<Room>> {
    let home = ide_vcs::ref_state::linked_worktree_main(root).unwrap_or_else(|| root.to_path_buf());
    let home = ide_core::canonicalize(&home).unwrap_or(home);
    let Some(running) = host.factory.running(&home) else { return Ok(None) };
    // A paused factory holds nothing back, also when it is paused while the start waits.
    let on = |state: &State| !state.paused;
    if !running.factory.read(on).await.unwrap_or(false) {
        return Ok(None);
    }
    let place = match wanted.task {
        Some(task) => format!("#{task}"),
        None => home.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
    };
    let start = Start { kind: StartKind::Server, task: wanted.task, member: None, what: None };
    let yours = Yours { config: wanted.config, place };
    let id = running.gate.with(|line| (line.join_yours(start, yours, super::now_ms()), false));
    let waited = super::erase(wait(&running, Room { gate: running.gate.clone(), id }, on, cancel)).await;
    match waited {
        Err(e) => {
            show(&running).await;
            if cancel.is_cancelled() {
                return Err(e);
            }
            // The factory is closing: it must not keep the person from their work.
            tracing::debug!("factory: a start of the person goes on without the limits: {}", e.message);
            Ok(None)
        }
        there => there,
    }
}

/// Lets one start in line go past the limits of the machine, this once.
pub async fn start_now(running: &Running, id: &str) -> IdeResult<()> {
    let gate = &running.gate;
    let answer = match id.parse() {
        Ok(id) => gate.with(|line| (line.start_now(id), false)),
        Err(_) => StartNow::Unknown,
    };
    match answer {
        StartNow::Goes => {}
        StartNow::Held(why) => return Err(IdeError::unavailable(format!("It can't start now. {why}"))),
        StartNow::Unknown => return Err(IdeError::not_found("This start does not wait any more.")),
    }
    running.factory.read(|state| gate.with(|line| ((), line.let_in(state, super::now_ms())))).await?;
    show(running).await;
    Ok(())
}

/// Waits in the place that `room` has in the line.
async fn wait(
    running: &Running,
    room: Room,
    wanted: impl Fn(&State) -> bool + Send + Sync,
    cancel: &CancellationToken,
) -> IdeResult<Option<Room>> {
    let (gate, id) = (running.gate.clone(), room.id);
    loop {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let moved = gate.moved.notified();
        let still = running
            .factory
            .read(|state| {
                let still = wanted(state);
                if still {
                    gate.with(|line| ((), line.let_in(state, super::now_ms())));
                }
                still
            })
            .await?;
        let went = gate.with(|line| (line.went(id), false));
        if !still {
            drop(room);
            show(running).await;
            return Ok(None);
        }
        show(running).await;
        if went {
            return Ok(Some(room));
        }
        tokio::select! {
            () = cancel.cancelled() => return Err(IdeError::cancelled()),
            () = moved => {}
            () = tokio::time::sleep(LOOK_AGAIN) => {}
        }
    }
}

/// Puts the line on record, where the popup and the cards read it.
pub async fn show(running: &Running) {
    let now = running.gate.with(|line| (line.shown(), false));
    let known = running
        .factory
        .read(|s| s.usage.queue.iter().filter(|q| q.kind != StartKind::Task).eq(now.iter()))
        .await
        .unwrap_or(true);
    if known {
        return;
    }
    let shown = running.factory.record(|change| {
        limits::in_line(change, now);
        Ok(())
    });
    if let Err(e) = shown.await {
        tracing::warn!("factory: recording what waits: {}", e.message);
    }
}

/// Whether a shell command of a member may start now. An agent can't be kept waiting for long
/// before a call, so after a moment it is turned away and its place in line is kept.
pub async fn shell(running: &Running, seat: &AgentTaskFactory, call: &FactoryCall) -> IdeResult<()> {
    let shell = matches!(call.tool.as_deref(), Some("Bash" | "PowerShell" | "Monitor"));
    if !shell && (call.tool.is_some() || call.kind.as_deref() != Some("execute")) {
        return Ok(());
    }
    let Some(line) = permit::line_of(call) else { return Ok(()) };
    let Some(kind) = permit::programs(&line).iter().find_map(|words| starts(words)) else { return Ok(()) };
    let start = Start {
        kind,
        task: seat.task,
        member: Some(seat.member.clone()),
        what: Some(line.lines().next().unwrap_or_default().chars().take(SHOWN).collect()),
    };
    let gate = running.gate.clone();
    // The permission request of a call that its hook has let through.
    if call.kind.is_some() && gate.with(|l| (l.just_went(&start, super::now_ms()), false)) {
        return Ok(());
    }
    let id = gate.with(|l| (l.join(start, super::now_ms()), false));
    let until = Instant::now() + HOOK_WAITS;
    loop {
        let moved = gate.moved.notified();
        running.factory.read(|state| gate.with(|l| ((), l.let_in(state, super::now_ms())))).await?;
        if gate.with(|l| (l.went(id), false)) {
            show(running).await;
            return Ok(());
        }
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        let _ = tokio::time::timeout(left.min(LOOK_AGAIN), moved).await;
    }
    let (why, before) = gate.with(|l| {
        let said = (l.why(id), l.before(id));
        l.step_aside(id, super::now_ms());
        (said, true)
    });
    show(running).await;
    let why = why.map(|(_, text)| text).unwrap_or_default();
    let place = if before == 0 { "It is the first in line.".to_owned() } else { format!("{before} wait before it.") };
    Err(IdeError::unavailable(format!(
        "This waits for room; nothing is wrong with it. {why} {place} Go on with something that starts no program and run the \
         same command again in a minute or two: its place is kept. If there is nothing else to do, end your turn, and you \
         are told when there is room."
    )))
}

/// Subcommands that keep running and serve something.
const SERVES: &[&str] = &["dev", "serve", "server", "start", "preview", "watch", "runserver", "develop"];
/// Programs that are a build or a test run whatever they are told.
const BUILDERS: &[&str] = &[
    "make",
    "gmake",
    "cmake",
    "ctest",
    "ninja",
    "meson",
    "gradle",
    "gradlew",
    "mvn",
    "mvnw",
    "ant",
    "sbt",
    "bazel",
    "bazelisk",
    "xcodebuild",
    "swiftc",
    "rustc",
    "gcc",
    "g++",
    "clang",
    "clang++",
    "tsc",
    "webpack",
    "rollup",
    "esbuild",
    "parcel",
    "next",
    "nuxt",
    "vite",
    "astro",
    "turbo",
    "nx",
    "vitest",
    "jest",
    "mocha",
    "ava",
    "playwright",
    "cypress",
    "pytest",
    "tox",
    "nox",
    "rspec",
    "rake",
    "phpunit",
    "docker-compose",
];
const SERVERS: &[&str] =
    &["nodemon", "http-server", "live-server", "webpack-dev-server", "uvicorn", "gunicorn", "flask", "serve"];
/// What package managers only look up.
const LOOKUPS: &[&str] = &[
    "ls", "list", "why", "view", "info", "show", "outdated", "config", "root", "bin", "prefix", "pkg", "help",
    "version", "search",
];

/// Whether a process may be a build, a test run or a server, by its program and the script or
/// package it `runs`. For one whose command line is not known in full, so it errs on that side.
pub(super) fn may_build(program: &str, runs: Option<&str>) -> bool {
    let any = |name: &str| {
        let name = [".js", ".mjs", ".cjs", ".py"].iter().find_map(|end| name.strip_suffix(end)).unwrap_or(name);
        starts(&[name.to_owned(), "build".to_owned()]).is_some()
    };
    any(program) || runs.is_some_and(any)
}

/// Whether these words start a build, a test run or a server: what takes the machine for a while.
fn starts(words: &[String]) -> Option<StartKind> {
    let program = words.first()?.rsplit(['/', '\\']).next()?.to_ascii_lowercase();
    let program = [".exe", ".cmd", ".bat"].iter().find_map(|end| program.strip_suffix(end)).unwrap_or(&program);
    let args: Vec<&str> = words[1..].iter().map(String::as_str).collect();
    let verb = args.iter().copied().find(|a| !a.starts_with(['-', '+'])).unwrap_or_default();
    // `npm run dev`, `pnpm --filter web dev:app`
    let serves = args.iter().any(|a| SERVES.contains(&a.split(':').next().unwrap_or(a)));
    let run = |yes: bool| yes.then_some(if serves { StartKind::Server } else { StartKind::Build });
    if !args.is_empty() && args.iter().all(|a| matches!(*a, "--version" | "-V" | "-v" | "--help" | "-h")) {
        return None;
    }
    match program {
        "npm" | "pnpm" | "yarn" | "bun" => {
            run(!LOOKUPS.contains(&verb) && (!verb.is_empty() || args.is_empty() && program == "yarn"))
        }
        "npx" | "pnpx" | "bunx" => run(!verb.is_empty()),
        "cargo" => run(!matches!(
            verb,
            "" | "fmt"
                | "metadata"
                | "tree"
                | "add"
                | "remove"
                | "search"
                | "locate-project"
                | "pkgid"
                | "help"
                | "version"
        )),
        "go" => run(matches!(verb, "build" | "test" | "run" | "vet" | "install" | "generate" | "tool")),
        "dotnet" => run(matches!(verb, "build" | "test" | "run" | "restore" | "publish" | "pack" | "watch")),
        "swift" => run(matches!(verb, "build" | "test" | "run" | "package")),
        "flutter" | "dart" | "mix" | "deno" | "zig" | "stack" | "cabal" => {
            run(matches!(verb, "build" | "test" | "run" | "compile" | "task" | "bench" | "deps.get" | "pub") || serves)
        }
        "docker" | "podman" => run(matches!(verb, "build" | "buildx" | "compose" | "run")),
        "pip" | "pip3" | "uv" | "poetry" | "pipenv" | "bundle" | "composer" => {
            run(matches!(verb, "install" | "sync" | "run" | "exec" | "update" | "require") || serves)
        }
        "python" | "python3" | "py" => {
            let module = args.iter().position(|a| *a == "-m").and_then(|at| args.get(at + 1)).copied();
            match module {
                Some("http.server" | "uvicorn" | "flask") => Some(StartKind::Server),
                Some("pytest" | "unittest" | "tox" | "build" | "pip") => Some(StartKind::Build),
                _ => run(serves),
            }
        }
        "node" => run(args.contains(&"--test")),
        "rails" | "php" | "hugo" | "jekyll" => run(serves || matches!(verb, "s" | "test" | "build")),
        _ if program.starts_with("godot") => Some(StartKind::Build),
        _ if SERVERS.contains(&program) => Some(StartKind::Server),
        _ => run(BUILDERS.contains(&program)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kind(line: &str) -> Option<StartKind> {
        permit::programs(line).iter().find_map(|words| starts(words))
    }

    #[test]
    fn builds_tests_and_servers_are_told_from_the_rest() {
        for line in [
            "cargo test -p shop",
            "cd web && pnpm install",
            "npm test",
            "yarn",
            "CI=1 timeout 60 npx vitest run",
            "bash -lc 'make all'",
            "./gradlew :app:build",
            "python3 -m pytest -q",
            "go build ./...",
            "node --test",
            "docker build .",
        ] {
            assert_eq!(kind(line), Some(StartKind::Build), "{line}");
        }
        for line in
            ["npm run dev", "pnpm --filter web dev:app", "npx vite preview", "python -m http.server 8000", "npm start"]
        {
            assert_eq!(kind(line), Some(StartKind::Server), "{line}");
        }
        for line in [
            "git status",
            "ls -la && cat package.json",
            "cargo fmt --all",
            "cargo --version",
            "npm ls react",
            "pnpm -v",
            "rg 'cargo build' docs",
            "node -e 'console.log(1)'",
            "python3 tools/count.py",
        ] {
            assert_eq!(kind(line), None, "{line}");
        }
    }

    #[test]
    fn a_process_that_may_build_is_told_by_its_program_or_script() {
        for (program, runs) in [
            ("cargo", None),
            ("dotnet", Some("exec")),
            ("node", Some("vitest.mjs")),
            ("npm exec", Some("playwright")),
            ("make", None),
        ] {
            assert!(may_build(program, runs), "{program} {runs:?}");
        }
        for (program, runs) in [("claude", None), ("node", Some("notes-mcp.js")), ("npm exec", Some("@acme/notes-mcp"))]
        {
            assert!(!may_build(program, runs), "{program} {runs:?}");
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn without_a_factory_the_person_waits_for_nothing() {
        let temp = tempfile::tempdir().unwrap();
        let base = ide_core::canonicalize(temp.path()).unwrap();
        let root = base.join("orders");
        std::fs::create_dir(&root).unwrap();
        let config = crate::HostConfig { local_data_dir: base.join("local"), ..crate::HostConfig::for_test(&base) };
        let host = Host::new(config);
        let wanted = PersonStart { config: "Orders API".into(), task: None };
        let cancel = CancellationToken::new();
        let asked = person_start(&host, &root, wanted, &cancel);
        let room = tokio::time::timeout(Duration::from_secs(5), asked).await.expect("it waits").unwrap();
        assert!(room.is_none());
    }

    #[test]
    fn room_is_given_back_when_it_is_dropped() {
        let gate = Arc::new(Gate::default());
        let start = Start { kind: StartKind::Check, task: Some(1), member: None, what: None };
        let id = gate.with(|line| (line.join(start, 0.0), false));
        assert!(gate.is_waiting());
        drop(Room { gate: gate.clone(), id });
        assert!(!gate.is_waiting());
    }
}
