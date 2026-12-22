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

/// Whether a command passes whatever the work is like: nothing in it can fail, or its end hides
/// that something did.
pub fn proves_nothing(line: &str) -> bool {
    const SAYS_ONLY: &[&str] = &["true", ":", "echo", "printf", "exit", "sleep", "cd", "pwd", "date", "set", "export"];
    let parts: Vec<&str> = line.split([';', '\n', '|', '&']).map(str::trim).filter(|p| !p.is_empty()).collect();
    let program = |part: &str| part.split_whitespace().next().unwrap_or_default().to_owned();
    if parts.iter().all(|part| SAYS_ONLY.contains(&program(part).as_str())) {
        return true;
    }
    let end = line.trim_end().trim_end_matches(';').trim_end();
    let last = parts.last().copied().unwrap_or_default();
    let harmless = matches!(last, "true" | ":" | "exit 0") || program(last) == "echo";
    // `a && echo ok` still fails with `a`; `a || true` and `a; true` never do.
    harmless && !end[..end.len() - last.len()].trim_end().ends_with("&&")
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

/// How the project tests itself as a whole, from the files that say so.
pub fn suite(dir: &Path) -> Option<String> {
    let has = |name: &str| dir.join(name).is_file();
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
    let by_file = [
        ("Cargo.toml", "cargo test --workspace"),
        ("go.mod", "go test ./..."),
        ("gradlew", "./gradlew test"),
        ("pom.xml", "mvn -q test"),
        ("pytest.ini", "python3 -m pytest"),
        ("conftest.py", "python3 -m pytest"),
        ("mix.exs", "mix test"),
    ];
    if let Some((_, command)) = by_file.iter().find(|(file, _)| has(file)) {
        return Some((*command).to_owned());
    }
    let names = std::fs::read_dir(dir).ok()?.flatten().map(|e| e.file_name().to_string_lossy().into_owned());
    names.into_iter().any(|n| n.ends_with(".sln") || n.ends_with(".slnx")).then(|| "dotnet test".to_owned())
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
        for line in
            ["npm test", "npm test && echo ok", "test -f a.txt", "echo a | grep b", "grep -q x y", "cd web && npm test"]
        {
            assert!(!proves_nothing(line), "{line}");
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
}
