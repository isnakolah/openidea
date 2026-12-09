//! The project's ticket-to-PR workflow (`.openidea/workflow.toml`, `ide-workspace::workflow`) and
//! the worktree a session started from a ticket works in.

use super::blocking;
use crate::Host;
use ide_agent::{
    AgentManager, TicketWorktreeMove, WorkflowCard, WorkflowCardAction, WorkflowCardKind, WorkflowCardState,
    WorktreeLeave,
};
use ide_command::command;
use ide_core::{IdeError, IdeResult};
use ide_jira::normalize_issue_key;
use ide_workspace::workflow::{TicketWorktreeNames, Workflow, WorkflowWorktree};
use serde_json::json;
use std::path::Path;
use std::sync::Arc;

/// The workflow of the window's project, read from its file each time (the UI asks again
/// when the file changes); `None` when the project has no workflow file.
#[command(trust = always)]
pub async fn workflow_get(host: &Host, window: &str) -> IdeResult<Option<Workflow>> {
    let root = host.project(window)?.root.clone();
    blocking(move || Workflow::load(&root)).await
}

/// The repository's folder name: `{repo}` in the workflow's worktree rule.
fn repo_name(root: &Path) -> String {
    let main = ide_agent::canonical_repo_root(root).ok().flatten().unwrap_or_else(|| root.to_path_buf());
    main.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "repo".into())
}

async fn ticket_names(
    host: &Host,
    window: &str,
    key: &str,
    summary: &str,
    issue_type: Option<&str>,
) -> IdeResult<TicketWorktreeNames> {
    let key = normalize_issue_key(key)?;
    let root = host.project(window)?.root.clone();
    let (summary, issue_type) = (summary.to_owned(), issue_type.map(str::to_owned));
    blocking(move || {
        let rule = Workflow::load(&root)?.map(|w| w.worktree).unwrap_or_else(WorkflowWorktree::default);
        rule.names(&repo_name(&root), &key, issue_type.as_deref(), &summary)
    })
    .await
}

/// The worktree folder (inside the managed worktrees folder), branch and base a session started
/// from ticket `key` would get, by the workflow's worktree rule.
#[command(trust = trusted)]
pub async fn workflow_ticket_worktree(
    host: &Host,
    window: &str,
    key: String,
    summary: String,
    issue_type: Option<String>,
) -> IdeResult<TicketWorktreeNames> {
    ticket_names(host, window, &key, &summary, issue_type.as_deref()).await
}

fn manager(host: &Host, window: &str, task: &str) -> IdeResult<Arc<AgentManager>> {
    host.require_trust_if_project(window)?;
    match host.automations.authorized_local_manager(host, window, task, true)? {
        Some(mgr) => Ok(mgr),
        None => {
            host.require_trust(window)?;
            Ok(host.project(window)?.agents.clone())
        }
    }
}

fn now_ms() -> f64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0.0, |d| d.as_millis() as f64)
}

/// The card id of ticket `key`'s worktree card.
pub fn worktree_card_id(key: &str) -> String {
    format!("worktree-{key}")
}

fn worktree_card(key: &str, data: serde_json::Value, state: WorkflowCardState) -> IdeResult<WorkflowCard> {
    let actions = if state == WorkflowCardState::Active {
        vec![
            WorkflowCardAction { id: "undo".into(), label: "Undo, stay in main checkout".into(), primary: false },
            WorkflowCardAction { id: "openWindow".into(), label: "Open in new window".into(), primary: false },
        ]
    } else {
        Vec::new()
    };
    let mut card = WorkflowCard {
        id: worktree_card_id(key),
        kind: WorkflowCardKind::Worktree,
        stage: None,
        title: Some(format!("Switched to a worktree for {key}")),
        state,
        data,
        actions,
        updated_ms: now_ms(),
    };
    card.validate()?;
    Ok(card)
}

/// Start task's "Work in a worktree": moves session `task` from the project's checkout into the
/// worktree of ticket `key` (by the workflow's rule; an existing one is reused) and posts the
/// worktree card into its conversation. Runs only from the user's click.
#[command(trust = trusted)]
pub async fn agent_move_to_ticket_worktree(
    host: &Host,
    window: &str,
    task: String,
    key: String,
    summary: String,
    issue_type: Option<String>,
) -> IdeResult<TicketWorktreeMove> {
    let key = normalize_issue_key(&key)?;
    let names = ticket_names(host, window, &key, &summary, issue_type.as_deref()).await?;
    let mgr = manager(host, window, &task)?;
    let moved = mgr.move_to_ticket_worktree(&task, &names.folder, &names.branch, &names.base).await?;
    let data = json!({
        "path": moved.path, "branch": moved.branch, "base": moved.base,
        "ticketKey": key, "mainBranch": moved.main_branch,
    });
    mgr.upsert_card(&task, worktree_card(&key, data, WorkflowCardState::Active)?)?;
    Ok(moved)
}

/// The start point of a worktree for existing branch `branch`: its remote-tracking branch on
/// `origin` when there is one (the new local branch then tracks it), else the local branch.
fn branch_base(root: &Path, branch: &str) -> IdeResult<String> {
    let repo = ide_vcs::Repo::discover(root)?.ok_or_else(|| IdeError::invalid("worktrees need a git repository"))?;
    let has = |r: &str| repo.merge_base(r, r).ok().flatten().is_some();
    if has(&format!("refs/remotes/origin/{branch}")) {
        Ok(format!("origin/{branch}"))
    } else if has(&format!("refs/heads/{branch}")) {
        Ok(branch.to_owned())
    } else {
        Err(IdeError::not_found(format!("no branch {branch} here or on origin")))
    }
}

/// Switching to a session that is attached to existing branch `branch` (its pull request's)
/// while it runs in the project's checkout: moves it into a worktree of its own, `folder` inside
/// the managed worktrees folder, on that branch (from `origin/<branch>` when the remote has it;
/// an existing worktree in `folder` is reused). The project's checkout and its uncommitted
/// changes stay as they are.
#[command(trust = trusted)]
pub async fn agent_move_to_branch_worktree(
    host: &Host,
    window: &str,
    task: String,
    branch: String,
    folder: String,
) -> IdeResult<TicketWorktreeMove> {
    let branch = branch.trim().to_owned();
    if branch.is_empty() || branch.starts_with('-') {
        return Err(IdeError::invalid(format!("\"{branch}\" is not a branch name")));
    }
    let root = host.project(window)?.root.clone();
    let b = branch.clone();
    let base = blocking(move || branch_base(&root, &b)).await?;
    let mgr = manager(host, window, &task)?;
    mgr.move_to_ticket_worktree(&task, &folder, &branch, &base).await
}

/// The worktree card's Undo: moves session `task` back to the project's checkout and removes the
/// worktree only when nothing changed in it; the card of ticket `key` then shows it is done.
#[command(trust = trusted)]
pub async fn agent_leave_worktree(
    host: &Host,
    window: &str,
    task: String,
    key: Option<String>,
) -> IdeResult<WorktreeLeave> {
    let mgr = manager(host, window, &task)?;
    let before = mgr.task_snapshot(&task).ok_or_else(|| IdeError::not_found("no such session"))?;
    let left = mgr.leave_worktree(&task).await?;
    if let Some(key) = key.as_deref().map(normalize_issue_key).transpose()? {
        let data = json!({
            "path": left.path, "branch": before.branch.unwrap_or_default(), "base": before.base,
            "ticketKey": key, "undone": true, "removed": left.removed,
        });
        mgr.upsert_card(&task, worktree_card(&key, data, WorkflowCardState::Dismissed)?)?;
    }
    Ok(left)
}

ide_command::domain!(
    workflow:
    agent_leave_worktree,
    agent_move_to_branch_worktree,
    agent_move_to_ticket_worktree,
    workflow_get,
    workflow_ticket_worktree,
);
