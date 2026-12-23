//! Runs checks and keeps what happened. The host runs the command or takes the picture itself:
//! what an agent says about a run is never proof.

use ide_core::sandbox::Sandbox;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::ProofKind;
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const TIMEOUT: Duration = Duration::from_secs(20 * 60);
/// Output kept of one run: its start and its end.
const KEPT_OUTPUT: usize = 2 << 20;
const RUNS: &str = "runs.jsonl";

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

    /// The last lines, for a message.
    pub fn tail(&self, lines: usize) -> String {
        let all: Vec<&str> = self.output.trim_end().lines().collect();
        all[all.len().saturating_sub(lines)..].join("\n")
    }

    /// The proof as a file anyone can read.
    pub fn log(&self, command: &str, commit: &str) -> Vec<u8> {
        format!(
            "Command: {command}\nCommit: {commit}\nResult: {}\nTime: {:.1} s\n\n{}",
            self.how(),
            self.duration.as_secs_f64(),
            self.output
        )
        .into_bytes()
    }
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
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(data.join(RUNS))?;
    let mut line = serde_json::to_vec(run).map_err(|e| IdeError::internal(e.to_string()))?;
    line.push(b'\n');
    file.write_all(&line)?;
    file.sync_data()?;
    Ok(())
}

/// The recorded runs of a task, oldest first. A line cut off by a crash is no run.
pub fn runs(data: &Path, task: u32) -> IdeResult<Vec<Run>> {
    let text = match std::fs::read_to_string(data.join(RUNS)) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.into()),
    };
    Ok(text.lines().filter_map(|l| serde_json::from_str::<Run>(l).ok()).filter(|r| r.task == task).collect())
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

/// How the project tests itself as a whole, from the files that say so.
pub fn suite(dir: &Path) -> Option<String> {
    let has = |name: &str| dir.join(name).is_file();
    let text = |name: &str| std::fs::read_to_string(dir.join(name)).unwrap_or_default();
    if let Ok(text) = std::fs::read_to_string(dir.join("package.json"))
        && let Ok(package) = serde_json::from_str::<serde_json::Value>(&text)
        && let Some(test) = package.pointer("/scripts/test").and_then(|t| t.as_str())
        // What `npm init` writes.
        && !test.contains("no test specified")
    {
        let manager = match () {
            () if has("pnpm-lock.yaml") => "pnpm",
            () if has("yarn.lock") => "yarn",
            () if has("bun.lock") || has("bun.lockb") => "bun run",
            () => "npm",
        };
        return Some(format!("{manager} test"));
    }
    // What the project itself calls testing comes before what its language usually does.
    if let Some(make) = ["Makefile", "makefile", "GNUmakefile"].into_iter().find(|m| has(m))
        && text(make).lines().any(|l| l.strip_prefix("test").is_some_and(|rest| rest.trim_start().starts_with(':')))
    {
        return Some("make test".to_owned());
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
    if let Some((_, command)) = by_file.iter().find(|(file, _)| has(file)) {
        return Some((*command).to_owned());
    }
    let settings = ["pyproject.toml", "setup.cfg", "tox.ini", "requirements.txt", "requirements-dev.txt"];
    let places = ["tests", "test", "."];
    let python = |n: &str| n.ends_with(".py") && (n.starts_with("test_") || n.ends_with("_test.py"));
    if any_file(dir, &places, python) {
        if settings.iter().any(|s| text(s).contains("pytest")) {
            return Some("python3 -m pytest".to_owned());
        }
        // Python's own runner takes a top folder only when the tests are a package in it.
        let at = places.into_iter().find(|p| any_file(dir, &[p], python)).unwrap_or(".");
        return Some(match at {
            "." => "python3 -m unittest discover".to_owned(),
            at if has(&format!("{at}/__init__.py")) => format!("python3 -m unittest discover -s {at} -t ."),
            at => format!("python3 -m unittest discover -s {at}"),
        });
    }
    let node = |n: &str| [".test.js", ".test.mjs", ".test.cjs"].iter().any(|end| n.ends_with(end));
    if any_file(dir, &places, node) {
        return Some("node --test".to_owned());
    }
    if let Some(script) = ["test.sh", "tests/run.sh", "tests/test.sh", "scripts/test.sh"].into_iter().find(|s| has(s)) {
        return Some(format!("sh {script}"));
    }
    // .NET names the tests that passed only when asked; its newer test platform has no such option.
    let plain = text("global.json").contains("Microsoft.Testing.Platform");
    let dotnet = if plain { "dotnet test" } else { "dotnet test --logger \"console;verbosity=normal\"" };
    any_file(dir, &["."], |n| n.ends_with(".sln") || n.ends_with(".slnx")).then(|| dotnet.to_owned())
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
    fn a_run_recorded_before_coverage_was_kept_is_read() {
        let dir = tempfile::tempdir().unwrap();
        let line = r#"{"digest":"d","task":4,"candidate":"A","commit":"c","by":"Tester-1","checks":["1"],"kind":"log","title":"t","command":"npm test","passed":true,"atMs":1.0,"durationMs":1.0,"bytes":1.0,"tree":"t"}"#;
        std::fs::write(dir.path().join(RUNS), format!("{line}\n")).unwrap();
        let read = runs(dir.path(), 4).unwrap();
        assert_eq!((read.len(), read[0].coverage.as_deref()), (1, None));
    }
}
