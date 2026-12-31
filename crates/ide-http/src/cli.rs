//! `openidea flows`: runs API flows from a script. A flow that fails makes the command fail, as a
//! test runner does.

use crate::flow::{Holds, Runner};
use crate::{History, HttpRunRequest, Sessions};
use ide_core::http_run::{HttpRunResult, HttpStepResult, HttpStepState};
use ide_core::{CancellationToken, IdeResult};
use parking_lot::Mutex;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;

const USAGE: &str = "\
[options] [<flow.http> | <folder>]...

Runs API flows against the running API, one after the other. Without paths, runs
the flows of every http/flows folder below this one. Exits with 1 when a flow
fails and with 2 when none could be run.

Options:
  --env <name>      The environment of http-client.env.json
  --address <url>   Where the API answers, over what the project's files say
  --junit <file>    Also write the results as JUnit XML
  -h, --help        Show this help
";

#[derive(Debug, Default, PartialEq)]
struct Args {
    paths: Vec<PathBuf>,
    env: Option<String>,
    address: Option<String>,
    junit: Option<PathBuf>,
    help: bool,
}

fn parse(args: &[String]) -> Result<Args, String> {
    let mut out = Args::default();
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        let mut value = || args.next().cloned().ok_or(format!("{arg} needs a value"));
        match arg.as_str() {
            "-h" | "--help" => out.help = true,
            "--env" => out.env = Some(value()?),
            "--address" => out.address = Some(value()?.trim_end_matches('/').to_owned()),
            "--junit" => out.junit = Some(value()?.into()),
            a if a.starts_with('-') => return Err(format!("unknown option: {a}")),
            path => out.paths.push(path.into()),
        }
    }
    Ok(out)
}

fn is_flow(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("http") || e.eq_ignore_ascii_case("rest"))
}

/// The flows below `dir`; `named` takes only those of `http/flows` folders.
fn flows_below(dir: &Path, named: bool) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = ignore::WalkBuilder::new(dir)
        .build()
        .flatten()
        .map(ignore::DirEntry::into_path)
        .filter(|p| is_flow(p) && p.is_file() && (!named || p.parent().is_some_and(|d| d.ends_with("http/flows"))))
        .collect();
    found.sort();
    found
}

fn flows(cwd: &Path, paths: &[PathBuf]) -> Result<Vec<PathBuf>, String> {
    if paths.is_empty() {
        return Ok(flows_below(cwd, true));
    }
    let mut out = Vec::new();
    for path in paths {
        let full = cwd.join(path);
        if full.is_dir() {
            out.extend(flows_below(&full, false));
        } else if full.is_file() {
            out.push(full);
        } else {
            return Err(format!("{}: no such file or directory", path.display()));
        }
    }
    Ok(out)
}

/// The project around `file`: the closest folder with `.git` or `.openidea`, else `cwd`.
fn root_of(file: &Path, cwd: &Path) -> PathBuf {
    let project = file.ancestors().skip(1).find(|d| d.join(".git").exists() || d.join(".openidea").exists());
    project.or_else(|| file.starts_with(cwd).then_some(cwd)).or(file.parent()).unwrap_or(cwd).to_path_buf()
}

/// Why a step failed, a line each.
fn reasons(step: &HttpStepResult) -> Vec<String> {
    let checks = step.checks.iter().filter(|c| !c.passed).map(|c| match &c.message {
        Some(message) => format!("{}: {message}", c.name),
        None => c.name.clone(),
    });
    checks.chain(step.error.clone()).chain(step.script_error.clone()).collect()
}

fn describe(result: &HttpRunResult) -> String {
    let mut out = String::new();
    let mark = if result.passed { "PASS" } else { "FAIL" };
    let _ = writeln!(out, "{mark} {} ({:.0} ms)", result.run.title, result.total_ms);
    for (step, planned) in result.results.iter().zip(&result.run.steps) {
        let name = planned.title.clone().unwrap_or_else(|| format!("{} {}", planned.method, planned.url));
        match step.state {
            HttpStepState::Passed => {}
            HttpStepState::Skipped => {
                let _ = writeln!(out, "  - {name}: not reached");
            }
            HttpStepState::Failed => {
                let file = planned.file.as_ref().map(|f| f.to_path_buf().display().to_string()).unwrap_or_default();
                let _ = writeln!(out, "  x {name}\n    {file}:{}", planned.line + 1);
                for reason in reasons(step) {
                    let _ = writeln!(out, "    {reason}");
                }
            }
        }
    }
    out
}

fn xml(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\n' | '\t' => out.push(c),
            c if c.is_control() => {}
            c => out.push(c),
        }
    }
    out
}

fn junit(results: &[HttpRunResult]) -> String {
    let mut out = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<testsuites>\n");
    for r in results {
        let of = |state| r.results.iter().filter(|s| s.state == state).count();
        let _ = writeln!(
            out,
            "  <testsuite name=\"{}\" tests=\"{}\" failures=\"{}\" skipped=\"{}\" time=\"{:.3}\">",
            xml(&r.run.title),
            r.results.len(),
            of(HttpStepState::Failed),
            of(HttpStepState::Skipped),
            r.total_ms / 1000.0
        );
        for (step, planned) in r.results.iter().zip(&r.run.steps) {
            let name = planned.title.clone().unwrap_or_else(|| format!("{} {}", planned.method, planned.url));
            let _ = write!(
                out,
                "    <testcase classname=\"{}\" name=\"{}\" time=\"{:.3}\"",
                xml(&r.run.title),
                xml(&name),
                step.total_ms / 1000.0
            );
            let _ = match step.state {
                HttpStepState::Passed => writeln!(out, "/>"),
                HttpStepState::Skipped => writeln!(out, "><skipped/></testcase>"),
                HttpStepState::Failed => {
                    let why = reasons(step).join("\n");
                    let first = why.lines().next().unwrap_or("failed").to_owned();
                    writeln!(out, "><failure message=\"{}\">{}</failure></testcase>", xml(&first), xml(&why))
                }
            };
        }
        out.push_str("  </testsuite>\n");
    }
    out.push_str("</testsuites>\n");
    out
}

async fn run_flow(file: &Path, cwd: &Path, args: &Args, history: Arc<History>) -> IdeResult<HttpRunResult> {
    let root = root_of(file, cwd);
    let text = std::fs::read_to_string(file)?;
    let (sessions, globals, holds) = (Sessions::default(), Mutex::default(), Holds::default());
    let runner = Runner {
        root: &root,
        env_mount: None,
        sessions: &sessions,
        history,
        globals: &globals,
        agent: None,
        holds: &holds,
        report: &|_| {},
    };
    let request = HttpRunRequest {
        path: Some(file.into()),
        text,
        env: args.env.clone(),
        overrides: args.address.iter().map(|a| ("host".to_owned(), a.clone())).collect(),
        address: args.address.clone(),
        title: file.file_stem().map(|s| s.to_string_lossy().into_owned()),
        ..Default::default()
    };
    crate::flow::run(&runner, request, &CancellationToken::new()).await
}

/// Runs the command and returns its exit code; `name` is how it was called, for its help.
pub fn run(args: &[String], name: &str) -> i32 {
    let args = match parse(args) {
        Ok(args) => args,
        Err(message) => {
            eprintln!("{name}: {message}");
            return 2;
        }
    };
    if args.help {
        print!("Usage: {name} {USAGE}");
        return 0;
    }
    match run_all(&args) {
        Ok(true) => 0,
        Ok(false) => 1,
        Err(message) => {
            eprintln!("{name}: {message}");
            2
        }
    }
}

fn run_all(args: &Args) -> Result<bool, String> {
    let cwd = std::env::current_dir().map_err(|e| e.to_string())?;
    let files = flows(&cwd, &args.paths)?;
    if files.is_empty() {
        return Err("no flows found".into());
    }
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().map_err(|e| e.to_string())?;
    // What was sent and answered is only for this run.
    let kept = std::env::temp_dir().join(format!("openidea-flows-{}", uuid::Uuid::new_v4().simple()));
    let history = Arc::new(History::new(kept.clone()));
    let mut results = Vec::new();
    let mut broken = 0;
    for file in &files {
        match runtime.block_on(Box::pin(run_flow(file, &cwd, args, history.clone()))) {
            Ok(result) => {
                print!("{}", describe(&result));
                results.push(result);
            }
            Err(e) => {
                println!("FAIL {}\n    {e}", file.display());
                broken += 1;
            }
        }
    }
    drop(history);
    let _ = std::fs::remove_dir_all(&kept);
    if let Some(path) = &args.junit {
        std::fs::write(cwd.join(path), junit(&results)).map_err(|e| format!("{}: {e}", path.display()))?;
    }
    let failed = results.iter().filter(|r| !r.passed).count() + broken;
    println!("\n{} passed, {failed} failed", files.len() - failed);
    Ok(failed == 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read as _, Write as _};

    /// Answers every request with `status`.
    fn api(status: &'static str) -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let _ = stream.read(&mut [0; 4096]);
                let _ = write!(stream, "HTTP/1.1 {status}\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{{}}");
            }
        });
        address
    }

    const FLOW: &str = "### Read the order\nGET {{host}}/orders/1\n\n> {%\n  client.test(\"status is 200\", () => client.assert(response.status === 200, \"it was \" + response.status));\n%}\n\n### Read it again\nGET {{host}}/orders/1\n";

    fn args(dir: &Path, address: String) -> Args {
        Args {
            paths: vec![dir.to_path_buf()],
            address: Some(address),
            junit: Some(dir.join("out.xml")),
            ..Args::default()
        }
    }

    #[test]
    fn a_flow_that_fails_fails_the_command() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("orders.http"), FLOW).unwrap();
        assert_eq!(run_all(&args(tmp.path(), api("200 OK"))), Ok(true));
        assert_eq!(run_all(&args(tmp.path(), api("404 Not Found"))), Ok(false));
        let report = std::fs::read_to_string(tmp.path().join("out.xml")).unwrap();
        assert!(report.contains("failures=\"1\""), "{report}");
        assert!(report.contains("it was 404"), "{report}");
    }

    #[test]
    fn finds_the_flows_of_a_project_and_refuses_what_is_not_there() {
        let tmp = tempfile::tempdir().unwrap();
        let folder = tmp.path().join("api/http/flows");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("a.http"), FLOW).unwrap();
        std::fs::write(tmp.path().join("api/http/other.http"), FLOW).unwrap();
        assert_eq!(flows(tmp.path(), &[]).unwrap(), [folder.join("a.http")]);
        assert!(flows(tmp.path(), &["missing.http".into()]).is_err());
        assert!(parse(&["--what".into()]).is_err());
    }
}
