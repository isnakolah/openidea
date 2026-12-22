//! Past agent sessions of the project: what they were asked, what they changed and what their
//! last test run said. Only the machine's own transcripts are read.

use super::history::relative;
use ide_agent::ExternalSession;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::setup::{SessionFact, refs, scrub, short};
use serde_json::Value;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};

const MOST_READ: usize = 80;
const MOST_BYTES: u64 = 24 << 20;
const MOST_LINE: usize = 4 << 20;

/// Where the agents keep their transcripts.
#[derive(Clone, Debug, Default)]
pub(super) struct Homes {
    pub claude: Option<PathBuf>,
    pub codex: Option<PathBuf>,
}

impl Homes {
    pub(super) fn find(home: Option<PathBuf>) -> Self {
        let set = |name: &str| ide_core::process::host_var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from);
        Self {
            claude: set("CLAUDE_CONFIG_DIR").or_else(|| home.as_ref().map(|h| h.join(".claude"))),
            codex: set("CODEX_HOME").or_else(|| home.as_ref().map(|h| h.join(".codex"))),
        }
    }

    fn transcript(&self, provider: &str, id: &str) -> Option<PathBuf> {
        if id.is_empty() || !id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) {
            return None;
        }
        match provider {
            "claude" => {
                let file = format!("{id}.jsonl");
                std::fs::read_dir(self.claude.as_ref()?.join("projects"))
                    .ok()?
                    .flatten()
                    .map(|d| d.path().join(&file))
                    .find(|p| p.is_file())
            }
            "codex" => {
                let end = format!("-{id}.jsonl");
                ignore::WalkBuilder::new(self.codex.as_ref()?.join("sessions"))
                    .standard_filters(false)
                    .max_depth(Some(5))
                    .build()
                    .flatten()
                    .find(|e| e.file_name().to_string_lossy().ends_with(&end))
                    .map(ignore::DirEntry::into_path)
            }
            _ => None,
        }
    }
}

fn provider_name(id: &str) -> String {
    match id {
        "claude" => "Claude Code",
        "codex" => "Codex",
        "copilot" => "Copilot",
        "jcode" => "Jcode",
        other => other,
    }
    .to_owned()
}

/// Reads the newest sessions; older ones keep only their dates and title.
pub(super) fn read(
    sessions: &[ExternalSession],
    homes: &Homes,
    checkouts: &[PathBuf],
    mut progress: impl FnMut(u32, u32),
    cancel: &CancellationToken,
) -> IdeResult<Vec<SessionFact>> {
    let mut out = Vec::new();
    for (i, s) in sessions.iter().enumerate() {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        progress(i as u32, sessions.len() as u32);
        let mut fact = SessionFact {
            id: s.session_id.clone(),
            provider: provider_name(&s.provider),
            title: short(&s.title, 120),
            from_ms: s.created_ms.unwrap_or(s.updated_ms),
            to_ms: s.updated_ms,
            ..Default::default()
        };
        if i < MOST_READ
            && let Some(path) = homes.transcript(&s.provider, &s.session_id)
        {
            fact.transcript = transcript(&path, checkouts, &mut fact, cancel)?;
        }
        // What an earlier factory did is on its own board, not work of the person's.
        if crate::factory::prompts::is_role(&fact.opening) {
            continue;
        }
        out.push(fact);
    }
    Ok(out)
}

/// Whether the transcript could be read.
fn transcript(
    path: &Path,
    checkouts: &[PathBuf],
    fact: &mut SessionFact,
    cancel: &CancellationToken,
) -> IdeResult<bool> {
    let Ok(file) = std::fs::File::open(path) else { return Ok(false) };
    let mut reader = BufReader::new(file.take(MOST_BYTES));
    let mut line = Vec::new();
    let mut read = false;
    loop {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        line.clear();
        match reader.read_until(b'\n', &mut line) {
            Ok(0) => break,
            Ok(_) => {}
            Err(_) => return Ok(read),
        }
        if line.len() > MOST_LINE {
            continue;
        }
        let Ok(entry) = serde_json::from_slice::<Value>(&line) else { continue };
        read = true;
        if let Some(branch) = entry["gitBranch"].as_str().filter(|b| !b.is_empty() && *b != "HEAD") {
            fact.branch = Some(branch.to_owned());
        }
        if let Some(branch) = entry.pointer("/payload/git/branch").and_then(Value::as_str) {
            fact.branch = Some(branch.to_owned());
        }
        match entry["type"].as_str() {
            Some("user" | "assistant") if entry["isSidechain"] != true => claude(&entry, checkouts, fact),
            Some("response_item") => codex(&entry["payload"], checkouts, fact),
            _ => {}
        }
    }
    fact.files.truncate(200);
    Ok(read)
}

fn claude(entry: &Value, checkouts: &[PathBuf], fact: &mut SessionFact) {
    let user = entry["type"] == "user";
    let content = &entry["message"]["content"];
    if let Some(text) = content.as_str().filter(|_| user && entry["isMeta"] != true) {
        request(text, fact);
    }
    for block in content.as_array().into_iter().flatten() {
        match block["type"].as_str() {
            Some("text") if user && entry["isMeta"] != true => {
                request(block["text"].as_str().unwrap_or_default(), fact)
            }
            Some("tool_use") => {
                let tool = block["name"].as_str().unwrap_or_default();
                if matches!(tool, "Edit" | "Write" | "MultiEdit" | "NotebookEdit") {
                    let path =
                        block["input"]["file_path"].as_str().or_else(|| block["input"]["notebook_path"].as_str());
                    changed(path.unwrap_or_default(), checkouts, fact);
                }
            }
            Some("tool_result") => match &block["content"] {
                Value::String(text) => result(text, fact),
                Value::Array(parts) => parts.iter().filter_map(|p| p["text"].as_str()).for_each(|t| result(t, fact)),
                _ => {}
            },
            _ => {}
        }
    }
}

fn codex(item: &Value, checkouts: &[PathBuf], fact: &mut SessionFact) {
    match item["type"].as_str() {
        Some("message") if item["role"] == "user" => {
            for part in item["content"].as_array().into_iter().flatten() {
                request(part["text"].as_str().unwrap_or_default(), fact);
            }
        }
        Some("custom_tool_call" | "function_call") => {
            let input = item["input"].as_str().or_else(|| item["arguments"].as_str()).unwrap_or_default();
            // Arguments are JSON in a string, so its line breaks may be written out.
            for line in input.split('\n').flat_map(|l| l.split("\\n")) {
                for mark in ["*** Update File: ", "*** Add File: ", "*** Delete File: "] {
                    if let Some(path) = line.trim_start().strip_prefix(mark) {
                        changed(path.trim(), checkouts, fact);
                    }
                }
            }
        }
        Some("custom_tool_call_output" | "function_call_output") => match &item["output"] {
            Value::String(text) => result(text, fact),
            other => result(other["content"].as_str().unwrap_or_default(), fact),
        },
        _ => {}
    }
}

/// Something the person wrote; the first one says what the session was for.
fn request(text: &str, fact: &mut SessionFact) {
    let text = text.trim();
    // Context the tools add by themselves.
    if text.is_empty() || text.starts_with('<') || text.starts_with("Caveat:") || text.starts_with("# AGENTS.md") {
        return;
    }
    if fact.opening.is_empty() {
        fact.opening = short(text, 240);
    }
    for r in refs(&scrub(text)) {
        if !fact.refs.contains(&r) {
            fact.refs.push(r);
        }
    }
}

fn changed(path: &str, checkouts: &[PathBuf], fact: &mut SessionFact) {
    let path = if Path::new(path).is_absolute() { relative(path, checkouts) } else { Some(path.to_owned()) };
    if let Some(path) = path.filter(|p| !p.is_empty() && !p.starts_with(".."))
        && !fact.files.contains(&path)
    {
        fact.files.push(path);
    }
}

/// What a tool printed: commits it made and how a test run ended.
fn result(text: &str, fact: &mut SessionFact) {
    let tail_from = text.char_indices().rev().nth(20_000).map_or(0, |(i, _)| i);
    let mut passed = None;
    let mut failed = false;
    for line in text[tail_from..].lines() {
        // "[main 1a2b3c4] Subject"
        if let Some((head, _)) = line.strip_prefix('[').and_then(|l| l.split_once(']'))
            && let Some(id) = head.rsplit(' ').next()
            && head.contains(' ')
            && (7..=40).contains(&id.len())
            && id.bytes().all(|b| b.is_ascii_hexdigit())
            && !fact.commits.iter().any(|c| c == id)
        {
            fact.commits.push(id.to_owned());
        }
        if let Some((ok, bad)) = test_line(line) {
            passed = Some(passed.unwrap_or(0) + ok);
            failed |= bad > 0;
        }
    }
    if passed.is_some() || failed {
        fact.tests = passed.filter(|n| *n > 0 && !failed);
    }
}

/// Passed and failed tests of a runner's summary line.
fn test_line(line: &str) -> Option<(u32, u32)> {
    let line = line.trim();
    let lower = line.to_lowercase();
    let summary = lower.starts_with("test result:")
        || lower.starts_with("tests ")
        || lower.starts_with("tests:")
        || lower.starts_with("summary [")
        || lower.ends_with(" passing")
        || lower.contains(" passing (")
        || (lower.contains(" in ") && (lower.contains(" passed") || lower.contains(" failed")));
    if !summary || line.len() > 300 {
        return None;
    }
    let words: Vec<&str> = lower.split(|c: char| c.is_whitespace() || c == ',' || c == ';' || c == '|').collect();
    let words: Vec<&str> = words.into_iter().filter(|w| !w.is_empty()).collect();
    let (mut ok, mut bad, mut any) = (0, 0, false);
    for pair in words.windows(2) {
        let Ok(n) = pair[0].trim_matches(['=', '(', ')']).parse::<u32>() else { continue };
        match pair[1].trim_matches(['.', '=', '(', ')']) {
            "passed" | "passing" => (ok, any) = (n, true),
            "failed" | "failing" => (bad, any) = (n, true),
            _ => {}
        }
    }
    any.then_some((ok, bad))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_summaries_are_read() {
        assert_eq!(test_line("test result: ok. 13 passed; 0 failed; 0 ignored"), Some((13, 0)));
        assert_eq!(test_line("      Tests  2 failed | 40 passed (42)"), Some((40, 2)));
        assert_eq!(test_line("===== 12 passed in 0.31s ====="), Some((12, 0)));
        assert_eq!(test_line("5 passing (2s)"), Some((5, 0)));
        assert_eq!(test_line("I think 12 passed"), None);
    }

    #[test]
    fn the_last_run_counts_and_a_failed_one_proves_nothing() {
        let mut fact = SessionFact::default();
        result("[main 1a2b3c4] Add the booking form\n1 file changed", &mut fact);
        result("test result: ok. 13 passed; 0 failed", &mut fact);
        assert_eq!((fact.tests, fact.commits.len()), (Some(13), 1));
        result("just some output", &mut fact);
        assert_eq!(fact.tests, Some(13));
        result("test result: FAILED. 12 passed; 1 failed", &mut fact);
        assert_eq!(fact.tests, None);
    }

    #[test]
    fn a_factory_members_own_session_is_not_past_work() {
        let is_role = crate::factory::prompts::is_role;
        assert!(is_role("You are Builder 1 in the software factory of “Shop”: a team of agents that builds this"));
        assert!(!is_role("You are right, build the software factory page"));
    }

    #[test]
    fn a_transcript_gives_the_request_files_and_branch() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("app");
        let file = dir.path().join("s.jsonl");
        let edit = root.join("src/form.ts");
        let lines = [
            serde_json::json!({"type":"user","gitBranch":"form","message":{"content":"<system>context</system>"}}),
            serde_json::json!({"type":"user","gitBranch":"form","message":{"content":"Build the booking form for #27, token=abcdef123456"}}),
            serde_json::json!({"type":"assistant","message":{"content":[{"type":"tool_use","name":"Edit","input":{"file_path":edit}}]}}),
            serde_json::json!({"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read","input":{"file_path":"/etc/hosts"}}]}}),
        ];
        std::fs::write(&file, lines.map(|l| l.to_string()).join("\n") + "\nnot json").unwrap();
        let mut fact = SessionFact::default();
        assert!(transcript(&file, &[root], &mut fact, &CancellationToken::new()).unwrap());
        assert_eq!(fact.files, ["src/form.ts"]);
        assert_eq!((fact.branch.as_deref(), fact.refs.as_slice()), (Some("form"), ["#27".to_owned()].as_slice()));
        assert!(fact.opening.starts_with("Build the booking form") && !fact.opening.contains("abcdef123456"));
    }
}
