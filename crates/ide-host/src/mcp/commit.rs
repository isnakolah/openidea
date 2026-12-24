//! `prepare_commit`: an agent working in the project checkout fills the IDE's Commit window and
//! leaves the commit to the user. There is no tool that commits or pushes.

use crate::mcp::tool::{Output, Param, ParamType, Tool};
use ide_core::event::McpUiRequest;
use ide_core::{IdeError, IdeResult};
use serde_json::{Value, json};
use std::time::Duration;

/// How long the tool waits for the user by default, and at most, in seconds: well below Claude
/// Code's MCP tool timeout (over 200 s measured), so the tool always answers itself. The user's
/// later commit or decline reaches the session as its next message instead.
const DEFAULT_WAIT_SECS: i64 = 60;
const MAX_WAIT_SECS: i64 = 120;

pub fn tools() -> Vec<Tool> {
    vec![prepare_commit()]
}

fn prepare_commit() -> Tool {
    Tool::new(
        "prepare_commit",
        "Prepares a commit of your work in the IDE's Commit window and leaves it to the user, who presses Commit or \
Decline. The files are collected into your session's changelist and ticked, the message is set (a draft the user \
edited is kept), and the IDE's commit checks run. You cannot commit or push yourself.
Returns one outcome: `checksFailed` with `findings` (fix them and call again), `committed` with the commit `hash`, the \
final `message` and what the user changed, `declined` with a `reason`, or `awaitingUser` when the user has not acted \
within `waitSeconds`; the user's commit or decline then comes as your next message. Stop and wait after \
`awaitingUser`: don't call it again for the same work.",
        |call| async move {
            let caller = call.caller_session.as_ref().filter(|_| call.interactive_agent()).ok_or_else(|| {
                IdeError::invalid("prepare_commit serves OpenIDEA's own agent sessions in a turn the user runs")
            })?;
            call.needs_window()?;
            if !call.has_window() {
                return Err(IdeError::unavailable("prepare_commit needs the project open in a window"));
            }
            call.require_trust()?;
            let message = call.str("message")?;
            if message.trim().is_empty() {
                return Err(IdeError::invalid("message must not be empty"));
            }
            let mut files = Vec::new();
            for raw in call.str_list("files")? {
                let raw = raw.trim();
                if raw.is_empty() {
                    return Err(IdeError::invalid("files must not contain blank paths"));
                }
                // A deleted file is a change too: only its place must be inside the project.
                files.push(ide_core::IpcPath(call.resolve_inside(raw)?));
            }
            let wait = wait_secs(call.opt_i64("waitSeconds")?)?;
            let agent = super::run::exec::run_agent(&call).unwrap_or_else(|| ide_core::event::McpRunAgent {
                task_id: caller.task_id.clone(),
                title: caller.title.clone(),
                provider: caller.provider.clone(),
                branch: caller.branch.clone(),
            });
            let request = McpUiRequest::PrepareCommit { message, files, agent };
            let answer =
                call.host.mcp_requests.ask_value_within(&call, request, Duration::from_secs(wait as u64)).await?;
            outcome(answer).map(Output::text)
        },
    )
    .write()
    .param(Param::required(
        "message",
        ParamType::String,
        "The commit message: a summary line, a blank line and the body",
    ))
    .param(Param::optional(
        "files",
        ParamType::StringList,
        "Files to commit, absolute or relative to the project root; default: every file your session changed",
    ))
    .param(Param::optional(
        "waitSeconds",
        ParamType::Integer,
        "How long to wait for the user before answering awaitingUser (1 to 120, default 60; more is taken as 120)",
    ))
}

/// The wait `asked` for, in seconds: the default, or at most [`MAX_WAIT_SECS`].
fn wait_secs(asked: Option<i64>) -> IdeResult<i64> {
    match asked {
        None => Ok(DEFAULT_WAIT_SECS),
        Some(n) if n >= 1 => Ok(n.min(MAX_WAIT_SECS)),
        Some(_) => Err(IdeError::invalid(format!("waitSeconds must be 1 to {MAX_WAIT_SECS}"))),
    }
}

/// What the tool answers for the window's answer: the outcome it reported, or `awaitingUser`
/// when it reported none in time (`None`).
fn outcome(answer: Option<Option<String>>) -> IdeResult<String> {
    let Some(answer) = answer else {
        return Ok(json!({
            "outcome": "awaitingUser",
            "note": "The Commit window is ready for the user. Their commit or decline comes as your next message: stop here.",
        })
        .to_string());
    };
    let value: Value = answer
        .as_deref()
        .and_then(|text| serde_json::from_str(text).ok())
        .ok_or_else(|| IdeError::internal("the Commit window answered without an outcome"))?;
    match value.get("outcome").and_then(Value::as_str) {
        Some("checksFailed" | "committed" | "declined") => Ok(value.to_string()),
        _ => Err(IdeError::internal(format!("the Commit window answered an unknown outcome: {value}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::tool::Call;
    use crate::{Host, HostConfig};
    use ide_core::{CancellationToken, IdeEvent};
    use parking_lot::Mutex;
    use std::path::Path;
    use std::sync::Arc;

    type Events = Arc<Mutex<Vec<(String, IdeEvent)>>>;

    struct Fixture {
        host: Arc<Host>,
        root: std::path::PathBuf,
        events: Events,
        _temp: tempfile::TempDir,
    }

    impl Fixture {
        async fn new() -> Self {
            let temp = tempfile::tempdir().unwrap();
            let base = dunce::canonicalize(temp.path()).unwrap();
            let root = base.join("project");
            std::fs::create_dir_all(root.join("src")).unwrap();
            std::fs::write(root.join("src/a.txt"), "a\n").unwrap();
            let events = Events::default();
            let sink = events.clone();
            let host = Arc::new(Host::new(HostConfig {
                local_data_dir: base.join("local"),
                sink_for: Box::new(move |window| {
                    let (window, events) = (window.to_owned(), sink.clone());
                    Arc::new(move |e| events.lock().push((window.clone(), e)))
                }),
                ..HostConfig::for_test(&base)
            }));
            host.open_project("main", &root).unwrap();
            host.set_project_trust(&root, true, false).await.unwrap();
            host.mcp_requests.set_ready("main", true);
            Self { host, root, events, _temp: temp }
        }

        fn call(&self, args: Value, caller: Option<ide_agent::McpCallerSession>) -> Call {
            Call {
                client: "claude-code".into(),
                caller_session: caller,
                tool: "prepare_commit".into(),
                host: self.host.clone(),
                root: self.host.project("main").unwrap().root.clone(),
                project: self.host.project("main").unwrap(),
                window: "main".into(),
                args,
                cancel: CancellationToken::new(),
                confirm_wait_ms: Default::default(),
            }
        }

        /// The prepare-commit requests shown in `main`, with their ids.
        fn asked(&self) -> Vec<(u32, McpUiRequest)> {
            let events = self.events.lock();
            events
                .iter()
                .filter_map(|(w, e)| match e {
                    IdeEvent::McpRequest { id, request: r @ McpUiRequest::PrepareCommit { .. } } if w == "main" => {
                        Some((*id, r.clone()))
                    }
                    _ => None,
                })
                .collect()
        }

        /// Runs the tool, answering its request with `answer` (`None`: never).
        async fn run(&self, args: Value, answer: Option<Value>) -> IdeResult<Value> {
            let tool = prepare_commit();
            let call = self.call(args, Some(session(false)));
            let run = (tool.handler)(call);
            tokio::pin!(run);
            let id = loop {
                tokio::select! {
                    out = &mut run => return out.map(|o| serde_json::from_str(&o.0).unwrap()),
                    _ = tokio::time::sleep(Duration::from_millis(10)) => {}
                }
                if let Some((id, _)) = self.asked().pop() {
                    break id;
                }
            };
            if let Some(answer) = answer {
                self.host.mcp_requests.answer_with("main", id, true, None, Some(answer.to_string())).unwrap();
            }
            run.await.map(|o| serde_json::from_str(&o.0).unwrap())
        }
    }

    fn session(scheduled: bool) -> ide_agent::McpCallerSession {
        ide_agent::McpCallerSession {
            is_automation_session: false,
            task_automation_id: None,
            in_scheduled_turn: scheduled,
            active_automation_id: None,
            task_id: "t1".into(),
            title: "Fix the parser".into(),
            provider: "Claude Code".into(),
            branch: None,
            cwd: Path::new("/").into(),
            workbench: true,
            factory: false,
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_window_reports_what_the_user_did() {
        let f = Fixture::new().await;
        let committed = json!({ "outcome": "committed", "hash": "abc123", "message": "Fix it", "changed": [] });
        let args = json!({ "message": "Fix it", "files": ["src/a.txt"] });
        assert_eq!(f.run(args.clone(), Some(committed.clone())).await.unwrap(), committed);
        let McpUiRequest::PrepareCommit { message, files, agent } = f.asked().pop().unwrap().1 else { unreachable!() };
        assert_eq!(message, "Fix it");
        assert_eq!(files, [ide_core::IpcPath(f.root.join("src/a.txt"))]);
        assert_eq!((agent.task_id.as_str(), agent.title.as_str()), ("t1", "Fix the parser"));

        let failed = json!({ "outcome": "checksFailed", "findings": [{ "title": "TODO", "text": "1 TODO" }] });
        assert_eq!(f.run(args.clone(), Some(failed.clone())).await.unwrap(), failed);
        let declined = json!({ "outcome": "declined", "reason": "The user declined." });
        assert_eq!(f.run(args.clone(), Some(declined.clone())).await.unwrap(), declined);
        let unknown = f.run(args, Some(json!({ "outcome": "pushed" }))).await.unwrap_err();
        assert!(unknown.message.contains("unknown outcome"), "{}", unknown.message);
    }

    #[test]
    fn the_wait_stays_below_claude_codes_tool_timeout() {
        assert_eq!(wait_secs(None).unwrap(), 60);
        assert_eq!(wait_secs(Some(5)).unwrap(), 5);
        assert_eq!(wait_secs(Some(600)).unwrap(), 120);
        assert!(wait_secs(Some(0)).is_err());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_user_who_has_not_acted_yet_leaves_the_agent_waiting() {
        let f = Fixture::new().await;
        let out = f.run(json!({ "message": "Fix it", "waitSeconds": 1 }), None).await.unwrap();
        assert_eq!(out["outcome"], "awaitingUser");
        // The request closed: the window keeps its notice and reports the outcome later itself.
        let (id, _) = f.asked().pop().unwrap();
        assert!(f.events.lock().iter().any(|(_, e)| matches!(e, IdeEvent::McpRequestClosed { id: c } if *c == id)));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn only_an_interactive_session_of_the_ide_prepares_commits() {
        let f = Fixture::new().await;
        let tool = prepare_commit();
        let error = (tool.handler)(f.call(json!({ "message": "x" }), None)).await.err().unwrap();
        assert!(error.message.contains("OpenIDEA's own agent sessions"), "{}", error.message);
        let error = (tool.handler)(f.call(json!({ "message": "x" }), Some(session(true)))).await.err().unwrap();
        assert!(error.message.contains("a turn the user runs"), "{}", error.message);
        let error = (tool.handler)(f.call(json!({ "message": " " }), Some(session(false)))).await.err().unwrap();
        assert!(error.message.contains("message"), "{}", error.message);
        let args = json!({ "message": "x", "waitSeconds": 0 });
        let error = (tool.handler)(f.call(args, Some(session(false)))).await.err().unwrap();
        assert!(error.message.contains("waitSeconds"), "{}", error.message);
        let args = json!({ "message": "x", "files": ["../outside.txt"] });
        let error = (tool.handler)(f.call(args, Some(session(false)))).await.err().unwrap();
        assert!(error.message.contains("outside"), "{}", error.message);
        assert!(f.asked().is_empty());
    }
}
