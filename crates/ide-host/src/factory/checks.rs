//! Runs checks and keeps what happened. The host runs the command or takes the picture itself:
//! what an agent says about a run is never proof.

use ide_core::sandbox::Sandbox;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::secrets::{self, Hidden};
use ide_factory::{FailingTest, ProofKind};
use serde::{Deserialize, Serialize};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const TIMEOUT: Duration = Duration::from_secs(20 * 60);
const WATCHED: Duration = Duration::from_secs(2);
/// Output kept of one run: its start and its end.
const KEPT_OUTPUT: usize = 2 << 20;
const RUNS: &str = "runs.jsonl";
/// Two runs can end at once, and each looks at how the file ends before it writes.
static RECORDING: Mutex<()> = Mutex::new(());

/// One recorded run, tied to the exact commit it ran on.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    /// The proof it left ([`ide_factory::Factory::keep_proof`]).
    pub digest: String,
    pub task: u32,
    pub candidate: String,
    pub commit: String,
    pub by: String,
    /// The checks it is about.
    pub checks: Vec<String>,
    pub kind: ProofKind,
    pub title: String,
    /// `None` for a file the run left.
    pub command: Option<String>,
    /// How the run ended; `None` when it ended without an answer.
    pub passed: Option<bool>,
    pub at_ms: f64,
    pub duration_ms: f64,
    pub bytes: f64,
    /// The Git tree of the commit: what was shown about one holds for every commit of the same files.
    #[serde(default)]
    pub tree: String,
    /// What the run covered, when it left a report ([`super::coverage`]).
    #[serde(default)]
    pub coverage: Option<String>,
}

#[derive(Clone, Debug, Default)]
pub struct Ran {
    /// `None` when it was stopped by a signal, the time limit or a pause.
    pub code: Option<i32>,
    pub output: String,
    pub duration: Duration,
    pub timed_out: bool,
}

impl Ran {
    pub fn passed(&self) -> bool {
        self.code == Some(0)
    }

    pub fn how(&self) -> String {
        match self.code {
            Some(code) => format!("exit code {code}"),
            None if self.timed_out => format!("stopped after {} minutes", TIMEOUT.as_secs() / 60),
            None => "stopped".into(),
        }
    }

    /// The last lines, for a message, with the secrets in them hidden. What tells a secret may stand
    /// above them, so the whole output is masked.
    pub fn tail(&self, lines: usize) -> String {
        let output = clean(&self.output);
        let all: Vec<&str> = output.trim_end().lines().collect();
        all[all.len().saturating_sub(lines)..].join("\n")
    }

    /// The proof as a file anyone can read: its secrets are hidden. `output` stays as it was.
    pub fn log(&self, command: &str, commit: &str) -> Vec<u8> {
        format!(
            "Command: {}\nCommit: {commit}\nResult: {}\nTime: {:.1} s\n\n{}",
            clean(command),
            self.how(),
            self.duration.as_secs_f64(),
            clean(&self.output)
        )
        .into_bytes()
    }
}

fn clean(text: &str) -> String {
    secrets::mask_output(text, &Hidden::default()).text
}

/// Runs `line` in `dir` and waits for it. Its whole process tree ends with it, and can't write
/// where `sandbox` doesn't let it.
pub fn run(
    dir: &Path,
    line: &str,
    sandbox: Option<&Sandbox>,
    limit: Duration,
    cancel: &CancellationToken,
) -> IdeResult<Ran> {
    run_watched(dir, line, sandbox, limit, cancel, None)
}

/// [`run`] that shows `watch` the output so far, every [`WATCHED`].
pub fn run_watched(
    dir: &Path,
    line: &str,
    sandbox: Option<&Sandbox>,
    limit: Duration,
    cancel: &CancellationToken,
    watch: Option<&(dyn Fn(&str) + Sync)>,
) -> IdeResult<Ran> {
    let mut cmd = if let Some(sandbox) = sandbox {
        let (program, args) = sandbox
            .wrap("sh", &["-c", line])
            .ok_or_else(|| IdeError::unavailable("This computer's sandbox stopped working"))?;
        let mut cmd = Command::new(program);
        cmd.args(args);
        cmd
    } else if cfg!(windows) {
        let mut cmd = Command::new("cmd");
        cmd.args(["/C", line]);
        cmd
    } else {
        let mut cmd = Command::new("sh");
        cmd.args(["-c", line]);
        cmd
    };
    cmd.current_dir(dir)
        .env("CI", "1")
        .env("NO_COLOR", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // The factory pushes, never a check.
    cmd.envs(super::permit::without_push(dir, &[]));
    ide_core::process::prepare(&mut cmd);
    ide_core::process::own_group(&mut cmd);
    let started = Instant::now();
    let mut child = cmd.spawn()?;
    let kept = Arc::new(Mutex::new(Kept::default()));
    let readers: Vec<_> = [
        child.stdout.take().map(|s| Box::new(s) as Box<dyn Read + Send>),
        child.stderr.take().map(|s| Box::new(s) as Box<dyn Read + Send>),
    ]
    .into_iter()
    .flatten()
    .map(|mut stream| {
        let kept = kept.clone();
        std::thread::spawn(move || {
            let mut buffer = [0; 16 << 10];
            while let Ok(n) = stream.read(&mut buffer) {
                if n == 0 {
                    break;
                }
                kept.lock().unwrap_or_else(|e| e.into_inner()).add(&buffer[..n]);
            }
        })
    })
    .collect();
    let mut timed_out = false;
    let mut shown = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break Some(status);
        }
        timed_out = started.elapsed() >= limit;
        if timed_out || cancel.is_cancelled() {
            ide_core::process::kill_tree(&mut child);
            let _ = child.wait();
            break None;
        }
        if let Some(watch) = watch.filter(|_| shown.elapsed() >= WATCHED) {
            let output = kept.lock().unwrap_or_else(|e| e.into_inner()).text();
            watch(&output);
            shown = Instant::now();
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let duration = started.elapsed();
    // A program it left behind may hold the pipes open.
    let patience = Instant::now();
    while readers.iter().any(|r| !r.is_finished()) && patience.elapsed() < Duration::from_secs(2) {
        std::thread::sleep(Duration::from_millis(20));
    }
    if cancel.is_cancelled() {
        return Err(IdeError::cancelled());
    }
    let output = kept.lock().unwrap_or_else(|e| e.into_inner()).text();
    Ok(Ran { code: status.and_then(|s| s.code()), output, duration, timed_out })
}

/// The simple commands of a line, each with what joins it to the one before (`&&`, `||`, `|`, `;`,
/// `&`). What stands in quotes is an argument, whatever signs are in it.
fn commands(line: &str) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    let (mut joined, mut text) = (String::new(), String::new());
    let mut quote: Option<char> = None;
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        match quote {
            Some(open) => {
                text.push(ch);
                if ch == '\\' && open == '"' {
                    text.extend(chars.next());
                } else if ch == open {
                    quote = None;
                }
            }
            None if ch == '\\' => {
                text.push(ch);
                text.extend(chars.next());
            }
            None if matches!(ch, '\'' | '"' | '`') => {
                quote = Some(ch);
                text.push(ch);
            }
            // `2>&1` and `&>file` join nothing.
            None if ch == '&' && (text.ends_with('>') || chars.peek() == Some(&'>')) => text.push(ch),
            None if matches!(ch, ';' | '\n' | '|' | '&') => {
                let mut sign = ch.to_string();
                if matches!(ch, '|' | '&') && chars.peek() == Some(&ch) {
                    sign.extend(chars.next());
                }
                if !text.trim().is_empty() {
                    out.push((std::mem::take(&mut joined), text.trim().to_owned()));
                    joined = sign;
                }
                text.clear();
            }
            None => text.push(ch),
        }
    }
    if !text.trim().is_empty() {
        out.push((joined, text.trim().to_owned()));
    }
    out
}

/// Whether a command passes whatever the work is like: nothing in it can fail, or its end hides
/// that something did.
pub fn proves_nothing(line: &str) -> bool {
    const SAYS_ONLY: &[&str] = &["true", ":", "echo", "printf", "exit", "sleep", "cd", "pwd", "date", "set", "export"];
    let parts = commands(line);
    let program = |part: &str| part.split_whitespace().next().unwrap_or_default().to_owned();
    if parts.iter().all(|(_, part)| SAYS_ONLY.contains(&program(part).as_str())) {
        return true;
    }
    let Some((joined, last)) = parts.last() else { return true };
    let harmless = matches!(last.as_str(), "true" | ":" | "exit 0") || program(last) == "echo";
    // `a && echo ok` still fails with `a`; `a || true` and `a; true` never do.
    harmless && joined != "&&"
}

#[derive(Default)]
struct Kept {
    start: Vec<u8>,
    end: std::collections::VecDeque<u8>,
    dropped: usize,
}

impl Kept {
    fn add(&mut self, bytes: &[u8]) {
        let room = (KEPT_OUTPUT / 4).saturating_sub(self.start.len()).min(bytes.len());
        self.start.extend_from_slice(&bytes[..room]);
        self.end.extend(&bytes[room..]);
        let over = self.end.len().saturating_sub(KEPT_OUTPUT * 3 / 4);
        self.end.drain(..over);
        self.dropped += over;
    }

    fn text(&self) -> String {
        let end: Vec<u8> = self.end.iter().copied().collect();
        let (start, end) = (String::from_utf8_lossy(&self.start), String::from_utf8_lossy(&end));
        match self.dropped {
            0 => format!("{start}{end}"),
            n => format!("{start}\n[{n} bytes left out]\n{end}"),
        }
    }
}

/// Remembers a run so that a result can be tied to it later.
pub fn record(data: &Path, run: &Run) -> IdeResult<()> {
    let _one = RECORDING.lock().unwrap_or_else(|e| e.into_inner());
    let mut file = std::fs::OpenOptions::new().create(true).read(true).append(true).open(data.join(RUNS))?;
    let mut line = Vec::new();
    if file.metadata()?.len() > 0 {
        let mut last = [0];
        file.seek(SeekFrom::End(-1))?;
        file.read_exact(&mut last)?;
        if last != *b"\n" {
            // A line cut off by a crash stays a line of its own.
            line.push(b'\n');
        }
    }
    serde_json::to_writer(&mut line, run).map_err(|e| IdeError::internal(e.to_string()))?;
    line.push(b'\n');
    file.write_all(&line)?;
    file.sync_data()?;
    Ok(())
}

/// The recorded runs of a task, oldest first. A line cut off by a crash is no run.
pub fn runs(data: &Path, task: u32) -> IdeResult<Vec<Run>> {
    let bytes = match std::fs::read(data.join(RUNS)) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.into()),
    };
    let lines = bytes.split(|b| *b == b'\n');
    Ok(lines.filter_map(|l| serde_json::from_slice::<Run>(l).ok()).filter(|r| r.task == task).collect())
}

/// Whether a run says nothing about the work: the program was not there, could not be started or
/// took its whole time.
pub fn could_not_run(ran: &Ran) -> bool {
    ran.code.is_none() || matches!(ran.code, Some(126 | 127))
}

/// What brings the packages of a project to where its files say, for a copy that was made fresh.
pub fn install(dir: &Path) -> Option<&'static str> {
    let text = std::fs::read_to_string(dir.join("package.json")).ok()?;
    let package: serde_json::Value = serde_json::from_str(&text).ok()?;
    let any = |key: &str| package.get(key).and_then(|d| d.as_object()).is_some_and(|d| !d.is_empty());
    if !any("dependencies") && !any("devDependencies") {
        return None;
    }
    let has = |name: &str| dir.join(name).is_file();
    Some(match () {
        () if has("pnpm-lock.yaml") => "pnpm install --prefer-offline",
        () if has("yarn.lock") => "yarn install",
        () if has("bun.lock") || has("bun.lockb") => "bun install",
        () => "npm install --prefer-offline --no-audit --no-fund",
    })
}

/// Files in `dir` or one folder below it, by their names.
fn any_file(dir: &Path, folders: &[&str], like: impl Fn(&str) -> bool) -> bool {
    let names = |d: PathBuf| std::fs::read_dir(d).into_iter().flatten().flatten();
    folders.iter().any(|f| names(dir.join(f)).any(|e| like(&e.file_name().to_string_lossy())))
}

/// A command the project's own files name.
#[derive(Clone, Debug, PartialEq)]
pub struct Named {
    pub command: String,
    /// The file or folder that says so, such as `orders.sln`.
    pub from: String,
}

impl Named {
    fn new(command: impl Into<String>, from: impl Into<String>) -> Self {
        Self { command: command.into(), from: from.into() }
    }
}

const MAKEFILES: [&str; 3] = ["Makefile", "makefile", "GNUmakefile"];

/// The makefile in `dir` that has `target`.
fn make_target(dir: &Path, target: &str) -> Option<&'static str> {
    let has = |file: &str| {
        let text = std::fs::read_to_string(dir.join(file)).unwrap_or_default();
        // `build := x` sets a variable.
        text.lines().any(|l| {
            let rest = l.strip_prefix(target).map(str::trim_start).and_then(|rest| rest.strip_prefix(':'));
            rest.is_some_and(|rest| !rest.starts_with('=') && !rest.starts_with(":="))
        })
    };
    MAKEFILES.into_iter().find(|file| has(file))
}

/// The script `name` of `package.json`, and the package manager that runs it.
fn script(dir: &Path, name: &str) -> Option<(String, &'static str)> {
    let has = |name: &str| dir.join(name).is_file();
    let text = std::fs::read_to_string(dir.join("package.json")).ok()?;
    let package: serde_json::Value = serde_json::from_str(&text).ok()?;
    let line = package.get("scripts")?.get(name)?.as_str()?.to_owned();
    let manager = match () {
        () if has("pnpm-lock.yaml") => "pnpm",
        () if has("yarn.lock") => "yarn",
        () if has("bun.lock") || has("bun.lockb") => "bun run",
        () => "npm",
    };
    Some((line, manager))
}

/// The .NET solution or project commands are about.
struct Dotnet {
    /// Relative to the project, with `/`.
    file: String,
    /// `dotnet` finds it by itself.
    alone: bool,
}

/// The solution at the top, else the one project there, else a solution one folder down.
fn dotnet(dir: &Path) -> Option<Dotnet> {
    let named = |at: &Path, ends: &[&str]| -> Vec<String> {
        let mut all: Vec<String> = std::fs::read_dir(at)
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| ends.iter().any(|end| n.ends_with(end)))
            .collect();
        all.sort();
        all
    };
    for ends in [&[".sln", ".slnx"][..], &[".csproj", ".fsproj", ".vbproj"][..]] {
        let mut found = named(dir, ends);
        if !found.is_empty() {
            let alone = found.len() == 1;
            return Some(Dotnet { file: found.swap_remove(0), alone });
        }
    }
    let mut folders: Vec<String> = std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| !n.starts_with('.') && !matches!(n.as_str(), "node_modules" | "bin" | "obj"))
        .collect();
    // The usual place first.
    folders.sort_by_key(|n| (n != "src", n.clone()));
    folders.into_iter().find_map(|folder| {
        let file = named(&dir.join(&folder), &[".sln", ".slnx"]).into_iter().next()?;
        Some(Dotnet { file: format!("{folder}/{file}"), alone: false })
    })
}

/// A path as one word of a command line.
fn word(path: &str) -> String {
    let plain = path.chars().all(|c| c.is_alphanumeric() || "/._-+".contains(c)) && !path.starts_with('-');
    match () {
        () if plain => path.to_owned(),
        () if cfg!(windows) => format!("\"{path}\""),
        () => format!("'{}'", path.replace('\'', "'\\''")),
    }
}

/// How the project tests itself as a whole, from the files that say so.
pub fn suite(dir: &Path) -> Option<String> {
    test_command(dir).map(|named| named.command)
}

/// [`suite`] with the file that says so.
pub fn test_command(dir: &Path) -> Option<Named> {
    let has = |name: &str| dir.join(name).is_file();
    let text = |name: &str| std::fs::read_to_string(dir.join(name)).unwrap_or_default();
    // Not what `npm init` writes.
    if let Some((_, manager)) = script(dir, "test").filter(|(line, _)| !line.contains("no test specified")) {
        return Some(Named::new(format!("{manager} test"), "package.json"));
    }
    // What the project itself calls testing comes before what its language usually does.
    if let Some(file) = make_target(dir, "test") {
        return Some(Named::new("make test", file));
    }
    let by_file = [
        ("Cargo.toml", "cargo test --workspace"),
        ("go.mod", "go test ./..."),
        ("gradlew", "./gradlew test"),
        ("pom.xml", "mvn -q test"),
        ("Package.swift", "swift test"),
        ("pytest.ini", "python3 -m pytest"),
        ("conftest.py", "python3 -m pytest"),
        ("tests/conftest.py", "python3 -m pytest"),
        ("mix.exs", "mix test"),
    ];
    if let Some((file, command)) = by_file.into_iter().find(|(file, _)| has(file)) {
        return Some(Named::new(command, file));
    }
    let settings = ["pyproject.toml", "setup.cfg", "tox.ini", "requirements.txt", "requirements-dev.txt"];
    let places = ["tests", "test", "."];
    let python = |n: &str| n.ends_with(".py") && (n.starts_with("test_") || n.ends_with("_test.py"));
    if any_file(dir, &places, python) {
        if let Some(file) = settings.into_iter().find(|s| text(s).contains("pytest")) {
            return Some(Named::new("python3 -m pytest", file));
        }
        // Python's own runner takes a top folder only when the tests are a package in it.
        let at = places.into_iter().find(|p| any_file(dir, &[p], python)).unwrap_or(".");
        return Some(match at {
            "." => Named::new("python3 -m unittest discover", "test_*.py"),
            at if has(&format!("{at}/__init__.py")) => {
                Named::new(format!("python3 -m unittest discover -s {at} -t ."), at)
            }
            at => Named::new(format!("python3 -m unittest discover -s {at}"), at),
        });
    }
    let node = |n: &str| [".test.js", ".test.mjs", ".test.cjs"].iter().any(|end| n.ends_with(end));
    if let Some(at) = places.into_iter().find(|p| any_file(dir, &[p], node)) {
        return Some(Named::new("node --test", if at == "." { "*.test.js" } else { at }));
    }
    if let Some(script) = ["test.sh", "tests/run.sh", "tests/test.sh", "scripts/test.sh"].into_iter().find(|s| has(s)) {
        return Some(Named::new(format!("sh {script}"), script));
    }
    let found = dotnet(dir)?;
    // .NET names the tests that passed only when asked; its newer test platform has no such option,
    // and takes the file behind a name.
    let platform = text("global.json").contains("Microsoft.Testing.Platform");
    let mut command = "dotnet test".to_owned();
    if !found.alone {
        let option = match () {
            () if !platform => "",
            () if found.file.ends_with("proj") => "--project ",
            () => "--solution ",
        };
        command.push_str(&format!(" {option}{}", word(&found.file)));
    }
    if !platform {
        command.push_str(" --logger \"console;verbosity=normal\"");
    }
    Some(Named::new(command, found.file))
}

/// How the project is built as a whole; `None` when nothing says so, as for a language without a build.
pub fn build_command(dir: &Path) -> Option<Named> {
    if let Some((_, manager)) = script(dir, "build") {
        // `npm build` is another command.
        let run = if manager == "npm" { "npm run" } else { manager };
        return Some(Named::new(format!("{run} build"), "package.json"));
    }
    if let Some(file) = make_target(dir, "build") {
        return Some(Named::new("make build", file));
    }
    let by_file = [
        ("Cargo.toml", "cargo build --workspace"),
        ("go.mod", "go build ./..."),
        ("gradlew", "./gradlew assemble"),
        ("pom.xml", "mvn -q compile"),
        ("Package.swift", "swift build"),
        ("mix.exs", "mix compile"),
    ];
    if let Some((file, command)) = by_file.into_iter().find(|(file, _)| dir.join(file).is_file()) {
        return Some(Named::new(command, file));
    }
    let found = dotnet(dir)?;
    let command = if found.alone { "dotnet build".to_owned() } else { format!("dotnet build {}", word(&found.file)) };
    Some(Named::new(command, found.file))
}

/// `text` without the codes that colour a terminal.
pub fn plain(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' && chars.peek() == Some(&'[') {
            chars.next();
            // Ends with its letter.
            while chars.next().is_some_and(|c| !('@'..='~').contains(&c)) {}
        } else {
            out.push(c);
        }
    }
    out
}

/// The tests that fail, with why, from the output of .NET, Jest, Vitest or Cargo; empty for any other.
pub fn failing(output: &str) -> Vec<FailingTest> {
    let output = plain(output);
    let lines: Vec<&str> = output.lines().collect();
    let mut found: Vec<(String, Option<String>)> = Vec::new();
    for read in [cargo_failing, dotnet_failing, vitest_failing, jest_failing] {
        found = read(&lines);
        if !found.is_empty() {
            break;
        }
    }
    let mut out: Vec<(String, Option<String>)> = Vec::new();
    for (name, why) in found {
        match out.iter_mut().find(|(known, _)| *known == name) {
            // Named once where it failed and once more in the summary.
            Some((_, known)) => *known = known.take().or(why),
            None => out.push((name, why)),
        }
    }
    let brief: Vec<String> = out.iter().map(|(name, _)| last_part(name).to_owned()).collect();
    out.into_iter()
        .zip(&brief)
        .map(|((name, why), short)| {
            let alone = brief.iter().filter(|b| *b == short).count() == 1;
            FailingTest { name: if alone { short.clone() } else { name }, why }
        })
        .collect()
}

/// The test itself of `Orders.Tests.Refunds.Rounds(amount: 1.5)`, `totals > rounds` or `totals::rounds`.
fn last_part(name: &str) -> &str {
    for between in [" > ", " \u{203a} ", "::"] {
        if let Some((_, last)) = name.rsplit_once(between) {
            return last;
        }
    }
    let end = name.find('(').unwrap_or(name.len());
    match name[..end].rfind('.') {
        Some(at) if !name[..end].contains([' ', '/']) => &name[at + 1..],
        _ => name,
    }
}

/// What came instead of what was expected.
fn instead(got: Option<&str>, expected: Option<&str>) -> Option<String> {
    let (got, expected) = (got?.trim(), expected?.trim());
    (!got.is_empty() && !expected.is_empty()).then(|| format!("{got}, not {expected}"))
}

/// The value after `name` at the start of one of the lines.
fn value<'a>(lines: &[&'a str], name: &str) -> Option<&'a str> {
    lines.iter().find_map(|l| l.trim().strip_prefix(name)).map(str::trim)
}

fn first_text(lines: &[&str]) -> Option<String> {
    lines.iter().map(|l| l.trim()).find(|l| !l.is_empty()).map(str::to_owned)
}

/// "  Failed Orders.Refunds.Rounds [12 ms]", then "Error Message:" and the message.
fn dotnet_failing(lines: &[&str]) -> Vec<(String, Option<String>)> {
    let head = |i: usize| -> Option<&str> {
        let rest = lines[i].trim().strip_prefix("Failed ")?;
        if let Some((name, _)) = rest.rsplit_once(" [").filter(|_| rest.ends_with(']')) {
            return Some(name);
        }
        lines.get(i + 1).filter(|next| next.trim() == "Error Message:").map(|_| rest)
    };
    let mut out = Vec::new();
    for i in 0..lines.len() {
        let Some(name) = head(i) else { continue };
        let block: Vec<&str> = lines[i + 1..]
            .iter()
            .take(40)
            .copied()
            .take_while(|l| !l.trim().starts_with("Stack Trace:") && !l.trim().starts_with("Failed "))
            .filter(|l| l.trim() != "Error Message:")
            .collect();
        let why = instead(value(&block, "Actual:"), value(&block, "Expected:")).or_else(|| first_text(&block));
        out.push((name.trim().to_owned(), why));
    }
    out
}

/// " FAIL  src/total.test.ts > totals > rounds", then "AssertionError: expected 1 to be 2".
fn vitest_failing(lines: &[&str]) -> Vec<(String, Option<String>)> {
    let head = |line: &str| -> Option<String> {
        let rest = line.trim().strip_prefix("FAIL ")?.trim();
        // A file that could not be read at all is named twice.
        let file = rest.split_once(" [ ").map(|(file, _)| file.to_owned());
        file.or_else(|| rest.contains(" > ").then(|| rest.to_owned()))
    };
    let mut out = Vec::new();
    for (i, line) in lines.iter().enumerate() {
        let Some(name) = head(line) else { continue };
        let block: Vec<&str> = lines[i + 1..].iter().take(20).copied().skip_while(|l| head(l).is_some()).collect();
        let why = first_text(&block).map(|w| {
            let w = w.split(" // ").next().unwrap_or(&w);
            w.strip_prefix("AssertionError: ").unwrap_or(w).to_owned()
        });
        out.push((name, why));
    }
    out
}

/// "  ● Totals › rounds", an empty line, then the message with "Expected:" and "Received:".
fn jest_failing(lines: &[&str]) -> Vec<(String, Option<String>)> {
    let head = |line: &str| -> Option<String> {
        let name = line.trim().strip_prefix("\u{25cf} ")?.trim();
        (!name.is_empty() && !matches!(name, "Console" | "Cannot log after tests are done.")).then(|| name.to_owned())
    };
    let mut out = Vec::new();
    for (i, line) in lines.iter().enumerate() {
        let Some(name) = head(line) else { continue };
        let block: Vec<&str> = lines[i + 1..].iter().take(30).copied().take_while(|l| head(l).is_none()).collect();
        let why = instead(value(&block, "Received:"), value(&block, "Expected:")).or_else(|| first_text(&block));
        out.push((name, why));
    }
    out
}

/// "test totals::rounds ... FAILED", and further down what it said when it stopped.
fn cargo_failing(lines: &[&str]) -> Vec<(String, Option<String>)> {
    let names = lines.iter().filter_map(|l| {
        let name = l.trim().strip_prefix("test ")?.strip_suffix(" ... FAILED")?;
        // `test x - should panic ... FAILED`
        Some(name.strip_suffix(" - should panic").unwrap_or(name))
    });
    names
        .map(|name| {
            let head = format!("---- {name} stdout ----");
            let from = lines.iter().position(|l| l.trim() == head).map_or(lines.len(), |i| i + 1);
            let block: Vec<&str> =
                lines[from..].iter().take(60).copied().take_while(|l| !l.starts_with("---- ")).collect();
            let why = block.iter().position(|l| l.contains(" panicked at ")).and_then(|i| {
                // Before Rust 1.73 the message stood in quotes on the same line.
                let quoted = block[i].split_once(" panicked at '").and_then(|(_, m)| m.rsplit_once("', "));
                let said = quoted.map(|(m, _)| m.to_owned()).or_else(|| first_text(&block[i + 1..]))?;
                match (value(&block[i..], "left:"), value(&block[i..], "right:")) {
                    (Some(left), Some(right)) if said.starts_with("assertion `left == right` failed") => {
                        Some(format!("{left} is not {right}"))
                    }
                    _ => Some(said),
                }
            });
            (name.to_owned(), why)
        })
        .collect()
}

/// Tests that an output which is not at its end says have passed. One that names only what fails counts none.
pub fn passed_so_far(output: &str) -> u32 {
    plain(output).lines().map(passed_in).sum()
}

fn passed_in(line: &str) -> u32 {
    let line = line.trim();
    if let Some(rest) = line.strip_prefix(['\u{2713}', '\u{2714}']) {
        // Vitest gives a file one line: "✓ src/total.test.ts (3 tests) 12ms".
        let of_file = rest.rsplit_once(" (").and_then(|(_, n)| n.split_once(" test")?.0.parse().ok());
        return of_file.unwrap_or(1);
    }
    let cargo = line.starts_with("test ") && line.ends_with(" ... ok");
    let dotnet = line.starts_with("Passed ") && line.ends_with(']');
    let tap = line.strip_prefix("ok ").is_some_and(|rest| rest.starts_with(|c: char| c.is_ascii_digit()));
    let pytest = line.contains("::") && line.contains(" PASSED");
    u32::from(cargo || dotnet || tap || pytest || line.starts_with("--- PASS: "))
}

/// Passed and all tests, when the output says so in a form that is known; never guessed.
pub fn counts(output: &str) -> Option<(u32, u32)> {
    let number_before = |line: &str, word: &str| -> Option<u32> {
        let words: Vec<&str> = line.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect();
        let at = words.iter().position(|w| *w == word)?;
        words.get(at.checked_sub(1)?)?.parse().ok()
    };
    // cargo: one line for each test program.
    let cargo: Vec<(u32, u32)> = output
        .lines()
        .filter(|l| l.trim_start().starts_with("test result:"))
        .filter_map(|l| Some((number_before(l, "passed")?, number_before(l, "failed")?)))
        .collect();
    if !cargo.is_empty() {
        let passed = cargo.iter().map(|c| c.0).sum();
        return Some((passed, passed + cargo.iter().map(|c| c.1).sum::<u32>()));
    }
    // Node's own runner ("ℹ pass 17", "# fail 0"), each on a line of its own.
    let node = |word: &str| {
        output.lines().rev().find_map(|l| {
            let mut words = l.split_whitespace();
            let marked = matches!(words.next()?, "ℹ" | "#") && words.next()? == word;
            words.next().filter(|_| marked)?.parse::<u32>().ok()
        })
    };
    if let (Some(passed), Some(failed)) = (node("pass"), node("fail")) {
        return Some((passed, passed + failed));
    }
    // .NET, for each test project: "Total tests: 12", then "Passed: 11" and "Failed: 1" on lines of
    // their own, or "Failed!  - Failed: 1, Passed: 11, Skipped: 0, Total: 12, …" on one.
    let mut dotnet: Option<(u32, u32)> = None;
    let mut totals = false;
    for line in output.lines().map(str::trim) {
        totals |= line.starts_with("Total tests:");
        let one = line.starts_with("Passed!") || line.starts_with("Failed!");
        for part in line.split([',', '-']).map(str::trim) {
            let Some((word, n)) = part.split_once(':') else { continue };
            let (Ok(n), true) = (n.trim().parse::<u32>(), one || (totals && line == part)) else { continue };
            let so_far = dotnet.unwrap_or_default();
            match word {
                "Passed" => dotnet = Some((so_far.0 + n, so_far.1 + n)),
                "Failed" => dotnet = Some((so_far.0, so_far.1 + n)),
                _ => {}
            }
        }
        totals &= !line.starts_with("Total time:");
    }
    if dotnet.is_some() {
        return dotnet;
    }
    // Python's own runner: "Ran 12 tests in 0.1s", then "OK" or "FAILED (failures=1, errors=2)".
    if let Some(ran) = output.lines().rev().find(|l| l.starts_with("Ran ") && l.contains(" test")) {
        let all = ran.split_whitespace().nth(1)?.parse::<u32>().ok()?;
        let failed: u32 = output
            .lines()
            .rev()
            .find_map(|l| l.trim().strip_prefix("FAILED ("))
            .map(|l| {
                l.trim_end_matches(')')
                    .split(", ")
                    .filter_map(|part| part.split_once('='))
                    .filter(|(what, _)| matches!(*what, "failures" | "errors"))
                    .filter_map(|(_, n)| n.parse::<u32>().ok())
                    .sum()
            })
            .unwrap_or(0);
        return Some((all.saturating_sub(failed), all));
    }
    // Jest and Vitest ("Tests  1 failed | 41 passed (42)"), pytest ("== 41 passed, 1 failed in 2.1s ==").
    output.lines().rev().find_map(|line| {
        let line = line.trim();
        let counted = line.starts_with("Tests") || (line.starts_with('=') && line.contains(" in "));
        let passed = number_before(line, "passed").filter(|_| counted)?;
        Some((passed, passed + number_before(line, "failed").unwrap_or(0)))
    })
}

/// A file a run left in the checkout, as proof: only one written after `since`, inside `dir`.
pub fn left_file(dir: &Path, path: &str, since: std::time::SystemTime) -> IdeResult<(PathBuf, Vec<u8>, &'static str)> {
    const MOST: u64 = 64 << 20;
    let at =
        dunce::canonicalize(dir.join(path)).map_err(|_| IdeError::not_found(format!("The run left no file {path}")))?;
    if !at.starts_with(dunce::canonicalize(dir)?) {
        return Err(IdeError::invalid(format!("{path} is outside the checkout")));
    }
    let meta = std::fs::metadata(&at)?;
    // File systems keep times to the second at worst.
    if meta.modified()? + Duration::from_secs(1) < since {
        return Err(IdeError::invalid(format!("{path} was there before this run, so it proves nothing about it")));
    }
    if meta.len() > MOST {
        return Err(IdeError::invalid(format!("{path} is larger than 64 MB")));
    }
    let mime = mime_of(&at);
    Ok((at.clone(), std::fs::read(&at)?, mime))
}

pub fn mime_of(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or_default().to_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "webm" => "video/webm",
        "mp4" => "video/mp4",
        "json" => "application/json",
        "html" => "text/html",
        _ => "text/plain",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_come_only_from_known_reports() {
        let cargo =
            "test result: ok. 12 passed; 0 failed; 1 ignored\ntest result: FAILED. 3 passed; 2 failed; 0 ignored";
        assert_eq!(counts(cargo), Some((15, 17)));
        assert_eq!(counts(" Tests  1 failed | 41 passed (42)"), Some((41, 42)));
        assert_eq!(counts("Tests:       2 failed, 40 passed, 42 total"), Some((40, 42)));
        assert_eq!(counts("===== 7 passed in 0.12s ====="), Some((7, 7)));
        assert_eq!(counts("3 passed the river"), None);
        assert_eq!(counts("ℹ tests 18\nℹ suites 4\nℹ pass 16\nℹ fail 1\nℹ skipped 1"), Some((16, 17)));
        assert_eq!(counts("# pass 3\n# fail 0"), Some((3, 3)));
        assert_eq!(counts("Ran 12 tests in 0.1s\n\nOK"), Some((12, 12)));
        assert_eq!(counts("Ran 12 tests in 0.1s\n\nFAILED (failures=1, errors=2)"), Some((9, 12)));
        let one = "Test Run Failed.\nTotal tests: 12\n     Passed: 11\n     Failed: 1\n Total time: 4.2 Seconds";
        assert_eq!(counts(one), Some((11, 12)));
        assert_eq!(counts(&format!("{one}\n{one}")), Some((22, 24)));
        assert_eq!(counts("Failed!  - Failed:     1, Passed:    11, Skipped:     0, Total:    12"), Some((11, 12)));
        assert_eq!(counts("Passed: 3"), None);
    }

    #[test]
    fn tests_that_passed_are_counted_while_they_run() {
        for (output, passed) in [
            ("running 3 tests\ntest late::opens ... ok\ntest late::refuses ... FAILED\ntest late::closes ... ok\n", 2),
            ("  Passed Orders.Late.Opens [3 ms]\n  Failed Orders.Late.Refuses [12 ms]\n", 1),
            (" \u{2713} src/late.test.ts (12 tests) 40ms\n \u{2713} src/menu.test.ts > menu > has soup\n", 13),
            ("  \u{2714} opens (4ms)\n", 1),
            ("ok 1 - opens\nnot ok 2 - refuses\nok, that was it\n", 1),
            ("tests/late.py::test_opens PASSED [ 50%]\ntests/late.py::test_refuses FAILED [100%]\n", 1),
            ("--- PASS: TestOpens (0.00s)\n--- FAIL: TestRefuses (0.00s)\n", 1),
            ("Compiling orders\n", 0),
        ] {
            assert_eq!(passed_so_far(output), passed, "{output}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_run_shows_its_output_while_it_goes_on() {
        let dir = tempfile::tempdir().unwrap();
        let seen = Mutex::new(Vec::new());
        let watch = |output: &str| seen.lock().unwrap().push(output.to_owned());
        let line = "echo one; sleep 3; echo two";
        let ran = run_watched(dir.path(), line, None, TIMEOUT, &CancellationToken::new(), Some(&watch)).unwrap();
        assert_eq!(ran.output, "one\ntwo\n");
        assert_eq!(*seen.lock().unwrap(), ["one\n"]);
    }

    #[test]
    fn what_is_kept_of_a_run_holds_no_secret() {
        // In two pieces, so that nothing takes this file for one that holds a secret.
        let token = ["ghp_", "4Kd9Xz2Lq7Rm5Tn8Vb3W"].concat();
        let output = format!("fetching with {token}\n12 passed; 0 failed\nagain {token}\n");
        let ran = Ran { code: Some(0), output: output.clone(), duration: Duration::from_secs(1), timed_out: false };
        let log = String::from_utf8(ran.log(&format!("fetch --token {token}"), "abc123")).unwrap();
        assert!(!log.contains(&token[..8]) && !ran.tail(1).contains(&token[..8]), "{log}");
        assert!(log.contains("Commit: abc123") && log.contains("12 passed; 0 failed"));
        assert_eq!(log.lines().count(), 5 + output.lines().count());
        assert_eq!(ran.output, output, "the counts are read from the output as it was");
    }

    #[cfg(unix)]
    #[test]
    fn a_check_can_fetch_and_not_push() {
        use super::super::git;
        let dir = tempfile::tempdir().unwrap();
        let (origin, own, other) = (dir.path().join("origin.git"), dir.path().join("orders"), dir.path().join("other"));
        let git = |at: &Path, args: &[&str]| git::text(at, args).unwrap().trim().to_owned();
        let commit = |at: &Path, message: &str| {
            let me = ["-c", "user.name=Ida Holm", "-c", "user.email=ida@example.org", "-c", "commit.gpgsign=false"];
            git(at, &[&me[..], &["commit", "-q", "--allow-empty", "-m", message]].concat());
        };
        git(dir.path(), &["init", "-q", "--bare", "-b", "main", "origin.git"]);
        git(dir.path(), &["clone", "-q", "origin.git", "orders"]);
        commit(&own, "Orders");
        git(&own, &["push", "-q", "origin", "HEAD:main"]);
        git(dir.path(), &["clone", "-q", "origin.git", "other"]);
        let before = git(&origin, &["rev-parse", "main"]);
        let check = |line: &str| run(&own, line, None, TIMEOUT, &CancellationToken::new()).unwrap();

        commit(&own, "Refuse late orders");
        std::fs::write(own.join("release.sh"), "git push origin HEAD:main\n").unwrap();
        let address = format!("git push '{}' HEAD:main", git(&own, &["remote", "get-url", "origin"]));
        for line in ["git push origin HEAD:main", "sh release.sh", address.as_str()] {
            let ran = check(line);
            assert!(!ran.passed() && ran.output.contains("openidea-factory-no-push"), "{line}: {}", ran.output);
            assert_eq!(git(&origin, &["rev-parse", "main"]), before, "{line}");
        }

        commit(&other, "Show the queue");
        git(&other, &["push", "-q", "origin", "HEAD:main"]);
        let ran = check("git fetch origin");
        assert!(ran.passed(), "{}", ran.output);
        assert_eq!(git(&own, &["rev-parse", "origin/main"]), git(&other, &["rev-parse", "HEAD"]));
    }

    #[cfg(unix)]
    #[test]
    fn a_run_is_kept_with_its_end_and_its_exit_code() {
        let dir = tempfile::tempdir().unwrap();
        let none = CancellationToken::new();
        let ran = run(dir.path(), "echo out; echo err >&2; exit 3", None, TIMEOUT, &none).unwrap();
        assert_eq!(ran.code, Some(3));
        assert!(ran.output.contains("out") && ran.output.contains("err"));
        let slow = run(dir.path(), "sleep 30 & sleep 30", None, Duration::from_millis(200), &none).unwrap();
        assert!(slow.timed_out && !slow.passed() && slow.duration < Duration::from_secs(10));
        none.cancel();
        assert!(run(dir.path(), "sleep 30", None, TIMEOUT, &none).is_err());
    }

    #[test]
    fn a_command_that_cannot_fail_is_no_proof() {
        for line in [
            "true",
            "exit 0",
            "echo ok",
            ":",
            "npm test || true",
            "npm test; true",
            "npm test; echo done",
            "cd x && echo ok",
        ] {
            assert!(proves_nothing(line), "{line}");
        }
        for line in [
            "npm test",
            "npm test && echo ok",
            "test -f a.txt",
            "echo a | grep b",
            "grep -q x y",
            "cd web && npm test",
            // Signs in quotes join nothing.
            "node -e 'process.exit(run() ? 0 : 1); true'",
            "python3 -c \"import sys; sys.exit(main() or 0); echo\"",
            "npm test 2>&1",
            "grep -q 'a | true' notes.txt",
        ] {
            assert!(!proves_nothing(line), "{line}");
        }
    }

    #[test]
    fn a_project_says_how_it_is_tested() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            let at = dir.path().join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, text).unwrap();
        };
        assert_eq!(suite(dir.path()), None);
        write("Shop.sln", "");
        assert_eq!(suite(dir.path()).as_deref(), Some("dotnet test --logger \"console;verbosity=normal\""));
        write("global.json", r#"{"test":{"runner":"Microsoft.Testing.Platform"}}"#);
        assert_eq!(suite(dir.path()).as_deref(), Some("dotnet test"));
        write("scripts/test.sh", "");
        assert_eq!(suite(dir.path()).as_deref(), Some("sh scripts/test.sh"));
        write("tests/test_notes.py", "");
        assert_eq!(suite(dir.path()).as_deref(), Some("python3 -m unittest discover -s tests"));
        write("pyproject.toml", "[tool.pytest.ini_options]");
        assert_eq!(suite(dir.path()).as_deref(), Some("python3 -m pytest"));
        write("Makefile", "build:\n\ttrue\ntest: build\n\ttrue\n");
        assert_eq!(suite(dir.path()).as_deref(), Some("make test"));
        write("package.json", r#"{"scripts":{"test":"vitest"}}"#);
        assert_eq!(suite(dir.path()).as_deref(), Some("npm test"));
    }

    #[test]
    fn a_solution_is_found_one_folder_down() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            let at = dir.path().join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, text).unwrap();
        };
        assert_eq!((build_command(dir.path()), test_command(dir.path())), (None, None));
        write("src/orders.sln", "");
        write("web/shop.sln", "");
        let named = |command: &str| Some(Named::new(command, "src/orders.sln"));
        assert_eq!(build_command(dir.path()), named("dotnet build src/orders.sln"));
        assert_eq!(test_command(dir.path()), named("dotnet test src/orders.sln --logger \"console;verbosity=normal\""));
        write("global.json", r#"{"test":{"runner":"Microsoft.Testing.Platform"}}"#);
        assert_eq!(test_command(dir.path()), named("dotnet test --solution src/orders.sln"));
        // One at the top is found by `dotnet` itself.
        write("orders.csproj", "");
        assert_eq!(build_command(dir.path()), Some(Named::new("dotnet build", "orders.csproj")));
        write("orders.sln", "");
        assert_eq!(build_command(dir.path()), Some(Named::new("dotnet build", "orders.sln")));
        write("orders all.sln", "");
        assert!(build_command(dir.path()).unwrap().command.contains("orders all.sln"));
    }

    #[test]
    fn a_project_says_how_it_is_built() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| std::fs::write(dir.path().join(path), text).unwrap();
        let command = || build_command(dir.path()).map(|n| n.command);
        write("package.json", r#"{"scripts":{"test":"vitest"}}"#);
        assert_eq!(command(), None);
        write("Cargo.toml", "");
        assert_eq!(command().as_deref(), Some("cargo build --workspace"));
        write("Makefile", "build := out\n");
        assert_eq!(command().as_deref(), Some("cargo build --workspace"));
        write("Makefile", "build: a.c\n\ttrue\n");
        assert_eq!(command().as_deref(), Some("make build"));
        write("package.json", r#"{"scripts":{"build":"vite build"}}"#);
        assert_eq!(command().as_deref(), Some("npm run build"));
        write("pnpm-lock.yaml", "");
        assert_eq!(command().as_deref(), Some("pnpm build"));
    }

    fn failed(output: &str) -> Vec<(String, Option<String>)> {
        failing(output).into_iter().map(|f| (f.name, f.why)).collect()
    }

    fn one(name: &str, why: &str) -> (String, Option<String>) {
        (name.to_owned(), Some(why.to_owned()))
    }

    #[test]
    fn failing_tests_of_dotnet_are_named() {
        let output = "  Passed Orders.Tests.Menu.Lists_dishes [3 ms]
  Failed Orders.Tests.Refunds.Refund_rounds_half_a_cent [12 ms]
  Error Message:
   Assert.Equal() Failure: Values differ
Expected: 12.35
Actual:   12.34
  Stack Trace:
     at Orders.Tests.Refunds.Refund_rounds_half_a_cent() in Refunds.cs:line 20
  Failed Orders.Tests.Hours.Closes_early(day: \"Dec. 24\") [30 s]
  Error Message:
   The test took longer than 30 seconds
  Stack Trace:

Test Run Failed.
Total tests: 3
     Passed: 1
     Failed: 2
";
        assert_eq!(
            failed(output),
            [
                one("Refund_rounds_half_a_cent", "12.34, not 12.35"),
                one("Closes_early(day: \"Dec. 24\")", "The test took longer than 30 seconds"),
            ]
        );
    }

    #[test]
    fn failing_tests_of_vitest_and_jest_are_named() {
        let vitest = " \u{1b}[31mFAIL\u{1b}[39m  src/total.test.ts > totals > rounds half a cent
AssertionError: expected 12.34 to be 12.35 // Object.is equality
 ❯ src/total.test.ts:8:20

 FAIL  src/menu.test.ts [ src/menu.test.ts ]
Error: Failed to resolve import \"./dish\"

 Tests  1 failed | 41 passed (42)
";
        assert_eq!(
            failed(vitest),
            [
                one("rounds half a cent", "expected 12.34 to be 12.35"),
                one("src/menu.test.ts", "Error: Failed to resolve import \"./dish\""),
            ]
        );
        let jest = "FAIL src/total.test.js
  ● totals › rounds half a cent

    expect(received).toBe(expected) // Object.is equality

    Expected: 12.35
    Received: 12.34

Summary of all failing tests
FAIL src/total.test.js
  ● totals › rounds half a cent

Tests:       1 failed, 41 passed, 42 total
";
        assert_eq!(failed(jest), [one("rounds half a cent", "12.34, not 12.35")]);
    }

    #[test]
    fn failing_tests_of_cargo_are_named() {
        let output = "running 4 tests
test menu::lists_dishes ... ok
test refunds::rounds ... FAILED
test totals::rounds ... FAILED
test hours::closes_early ... FAILED

failures:

---- refunds::rounds stdout ----
thread 'refunds::rounds' panicked at src/lib.rs:8:9:
assertion `left == right` failed
  left: 12.34
 right: 12.35

---- totals::rounds stdout ----
thread 'totals::rounds' panicked at 'no total', src/lib.rs:20:5

---- hours::closes_early stdout ----
thread 'hours::closes_early' (7) panicked at src/lib.rs:30:5:
still open

failures:
    refunds::rounds

test result: FAILED. 1 passed; 3 failed; 0 ignored
";
        assert_eq!(
            failed(output),
            [
                // Two of the same name keep their whole one.
                one("refunds::rounds", "12.34 is not 12.35"),
                one("totals::rounds", "no total"),
                one("closes_early", "still open"),
            ]
        );
    }

    #[test]
    fn output_that_is_not_known_names_nothing() {
        for output in [
            "",
            "Failed to compile",
            "Failed!  - Failed:     1, Passed:    11, Skipped:     0, Total:    12",
            "FAIL src/total.test.js",
            "\u{1b}[",
            "\u{0}\u{fffd} ● \n---- stdout ----\ntest  ... ok",
            "error: test failed, to rerun pass `--lib`",
        ] {
            assert!(failed(output).is_empty(), "{output:?}");
        }
    }

    #[test]
    fn a_line_cut_off_by_a_crash_is_no_run() {
        let dir = tempfile::tempdir().unwrap();
        let one = Run {
            digest: "d".into(),
            task: 4,
            candidate: "A".into(),
            commit: "c".into(),
            by: "Tester-1".into(),
            checks: vec!["1".into()],
            kind: ProofKind::Log,
            title: "t".into(),
            command: None,
            passed: None,
            at_ms: 1.0,
            duration_ms: 1.0,
            bytes: 1.0,
            tree: String::new(),
            coverage: None,
        };
        record(dir.path(), &one).unwrap();
        std::fs::OpenOptions::new()
            .append(true)
            .open(dir.path().join(RUNS))
            .unwrap()
            .write_all(b"{\"digest\":")
            .unwrap();
        assert_eq!(runs(dir.path(), 4).unwrap(), [one]);
        assert!(runs(dir.path(), 5).unwrap().is_empty());
    }

    #[test]
    fn a_line_cut_off_inside_a_letter_hides_no_other_run() {
        let dir = tempfile::tempdir().unwrap();
        let run = |digest: &str| Run {
            digest: digest.into(),
            task: 4,
            candidate: "A".into(),
            commit: "c".into(),
            by: "Tester-1".into(),
            checks: vec!["1".into()],
            kind: ProofKind::Log,
            title: "t".into(),
            command: None,
            passed: None,
            at_ms: 1.0,
            duration_ms: 1.0,
            bytes: 1.0,
            tree: String::new(),
            coverage: None,
        };
        record(dir.path(), &run("before")).unwrap();
        let mut file = std::fs::OpenOptions::new().append(true).open(dir.path().join(RUNS)).unwrap();
        // The first of the two bytes of an "é".
        file.write_all(b"{\"digest\":\"d\",\"title\":\"caf\xc3").unwrap();
        drop(file);
        record(dir.path(), &run("after")).unwrap();
        assert_eq!(runs(dir.path(), 4).unwrap(), [run("before"), run("after")]);
    }

    #[test]
    fn a_run_recorded_before_coverage_was_kept_is_read() {
        let dir = tempfile::tempdir().unwrap();
        let line = r#"{"digest":"d","task":4,"candidate":"A","commit":"c","by":"Tester-1","checks":["1"],"kind":"log","title":"t","command":"npm test","passed":true,"atMs":1.0,"durationMs":1.0,"bytes":1.0,"tree":"t"}"#;
        std::fs::write(dir.path().join(RUNS), format!("{line}\n")).unwrap();
        let read = runs(dir.path(), 4).unwrap();
        assert_eq!((read.len(), read[0].coverage.as_deref()), (1, None));
    }
}
