//! `prepare_push`: an agent session opens the IDE's Push dialog filled in (repository, branch,
//! remote) and leaves the push to the user, as `prepare_commit` leaves the commit. There is no
//! tool that pushes, and the git guard still refuses `git push` in the agent's commands.

use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use ide_core::event::McpUiRequest;
use ide_core::{IdeError, IdeResult};
use serde_json::{Value, json};
use std::path::PathBuf;
use std::time::Duration;

/// As `prepare_commit`: well below Claude Code's MCP tool timeout. The user's later push or
/// close reaches the session as its next message instead.
const DEFAULT_WAIT_SECS: i64 = 60;
const MAX_WAIT_SECS: i64 = 120;

pub fn tools() -> Vec<Tool> {
    vec![prepare_push()]
}

/// A remote or branch name as given: refused when git would read it as an option.
fn name(call: &Call, arg: &str) -> IdeResult<Option<String>> {
    match call.opt_str(arg)?.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty()) {
        Some(s) if s.starts_with('-') || s.contains(char::is_whitespace) => {
            Err(IdeError::invalid(format!("{arg} must be a {arg} name")))
        }
        other => Ok(other),
    }
}

/// The repository root `repository` names (a folder inside it), or `None`: the selected one.
async fn repository(call: &Call) -> IdeResult<Option<PathBuf>> {
    let Some(raw) = call.opt_str("repository")?.filter(|r| !r.trim().is_empty()) else { return Ok(None) };
    let path = call.resolve_inside(&raw)?;
    let roots = crate::ops::vcs::vcs_roots(&call.host(), call.window()).await?;
    roots
        .into_iter()
        .map(|r| r.root.0)
        .filter(|root| path.starts_with(dunce::canonicalize(root).unwrap_or_else(|_| root.clone())))
        .max_by_key(|root| root.components().count())
        .map(Some)
        .ok_or_else(|| IdeError::not_found(format!("{raw} is in none of the project's repositories")))
}

fn prepare_push() -> Tool {
    Tool::new(
        "prepare_push",
        "Opens the IDE's Push dialog filled in for the user, who reviews the outgoing commits and presses Push or \
closes it. You cannot push yourself. Call it only when the user asked for a push, after their commit.
Returns one outcome: `pushed` with what went where, `failed` (the IDE showed the user why), `declined` when the user \
closed the dialog, or `awaitingUser` when the user has not acted within `waitSeconds`; their push or close then \
comes as your next message. Stop and wait after `awaitingUser`: don't call it again.",
        |call| async move {
            let caller = call.caller_session.as_ref().filter(|_| call.interactive_agent()).ok_or_else(|| {
                IdeError::invalid("prepare_push serves OpenIDEA's own agent sessions in a turn the user runs")
            })?;
            call.needs_window()?;
            if !call.has_window() {
                return Err(IdeError::unavailable("prepare_push needs the project open in a window"));
            }
            call.project().require_trust()?;
            let remote = name(&call, "remote")?;
            let branch = name(&call, "branch")?;
            let wait = wait_secs(call.opt_i64("waitSeconds")?)?;
            let repo = repository(&call).await?.map(ide_core::IpcPath);
            let agent = crate::mcp::run::exec::run_agent(&call).unwrap_or_else(|| ide_core::event::McpRunAgent {
                task_id: caller.task_id.clone(),
                title: caller.title.clone(),
                provider: caller.provider.clone(),
                branch: caller.branch.clone(),
            });
            let request = McpUiRequest::PreparePush { repo, remote, branch, agent };
            let answer =
                call.host.mcp_requests.ask_value_within(&call, request, Duration::from_secs(wait as u64)).await?;
            outcome(answer).map(Output::text)
        },
    )
    .write()
    .param(Param::optional("remote", ParamType::String, "The remote to push to; default: the branch's"))
    .param(Param::optional("branch", ParamType::String, "The local branch to push; default: the current one"))
    .param(Param::optional(
        "repository",
        ParamType::String,
        "A folder of the repository, for a project with several; default: the selected repository",
    ))
    .param(Param::optional(
        "waitSeconds",
        ParamType::Integer,
        "How long to wait for the user before answering awaitingUser (1 to 120, default 60; more is taken as 120)",
    ))
}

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
            "note": "The Push dialog is open for the user. Their push or close comes as your next message: stop here.",
        })
        .to_string());
    };
    let value: Value = answer
        .as_deref()
        .and_then(|text| serde_json::from_str(text).ok())
        .ok_or_else(|| IdeError::internal("the Push dialog answered without an outcome"))?;
    match value.get("outcome").and_then(Value::as_str) {
        Some("pushed" | "failed" | "declined") => Ok(value.to_string()),
        _ => Err(IdeError::internal(format!("the Push dialog answered an unknown outcome: {value}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_wait_stays_below_claude_codes_tool_timeout() {
        assert_eq!(wait_secs(None).unwrap(), DEFAULT_WAIT_SECS);
        assert_eq!(wait_secs(Some(500)).unwrap(), MAX_WAIT_SECS);
        assert!(wait_secs(Some(0)).is_err());
    }

    #[test]
    fn the_dialogs_outcomes_are_passed_on_and_silence_is_awaiting_the_user() {
        let pushed = json!({ "outcome": "pushed", "detail": "main → origin/main" }).to_string();
        assert_eq!(outcome(Some(Some(pushed.clone()))).unwrap(), pushed);
        let waiting: Value = serde_json::from_str(&outcome(None).unwrap()).unwrap();
        assert_eq!(waiting["outcome"], "awaitingUser");
        assert!(outcome(Some(Some(json!({ "outcome": "forced" }).to_string()))).is_err());
        assert!(outcome(Some(None)).is_err());
    }
}
