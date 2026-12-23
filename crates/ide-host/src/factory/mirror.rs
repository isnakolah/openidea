//! Reads the person's Jira tickets and the pull requests that name them, for the board's Jira
//! cards ([`ide_factory::engine::mirror`]). Only a project whose `.openidea/workflow.toml` names a
//! Jira site has them. Nothing here writes to Jira or Azure DevOps.

use super::review;
use crate::Host;
use ide_azure_devops::{AdoPrQuery, AdoPrScope, AdoPrStatus, AdoPrSummary};
use ide_core::{CancellationToken, IdeResult};
use ide_factory::engine::mirror::{MirroredTicket, MovedTicket};
use ide_factory::{Mirror, MirrorKind, MirrorPullRequest, TaskState};
use ide_jira::{JiraIssueSummary, JiraTransitionOutcome};
use ide_workspace::workflow::Workflow;
use std::path::Path;
use std::sync::Arc;

/// Every ticket of the person's, the finished ones too.
const ASSIGNED: &str = "assignee = currentUser() ORDER BY updated DESC";
/// Tickets the person watches or reported that are someone else's and still open.
const FOLLOWING: &str = "(watcher = currentUser() OR reporter = currentUser()) AND (assignee != currentUser() OR \
                         assignee is EMPTY) AND statusCategory != Done AND updated >= -30d ORDER BY updated DESC";
const MOST: u32 = 200;
/// Pull requests read per state; older ones are not matched.
const PULL_REQUESTS: u32 = 200;

/// The tickets now, or `None` when the project names no Jira site.
pub async fn read(
    host: &Arc<Host>,
    root: &Path,
    prs: &[AdoPrSummary],
    cancel: &CancellationToken,
) -> IdeResult<Option<Vec<MirroredTicket>>> {
    let (client, workflow) = review::jira(host, root).await?;
    let Some(workflow) = workflow.filter(|w| w.jira.is_some()) else { return Ok(None) };
    let assigned = ide_jira::api::search_commented(&client, ASSIGNED, MOST, cancel).await?;
    // Following is an extra: a site that refuses the query still shows the person's own.
    let following = ide_jira::api::search_commented(&client, FOLLOWING, MOST, cancel).await.unwrap_or_default();
    let mut out: Vec<MirroredTicket> = Vec::new();
    for (issues, kind) in [(assigned, MirrorKind::Assigned), (following, MirrorKind::Following)] {
        for issue in issues {
            if !out.iter().any(|t| t.mirror.key == issue.key) {
                out.push(ticket(&issue, kind, &workflow, prs));
            }
        }
    }
    Ok(Some(out))
}

/// Recent pull requests of the project's repository; `None` when it is not on Azure DevOps.
pub async fn pull_requests(host: &Arc<Host>, root: &Path, cancel: &CancellationToken) -> Option<Vec<AdoPrSummary>> {
    let found = {
        let (host, root) = (host.clone(), root.to_path_buf());
        super::blocking(move || review::ado(&host, &root)).await
    };
    let Ok((client, repo)) = found else { return None };
    let mut out = Vec::new();
    for scope in [AdoPrScope::Active, AdoPrScope::Completed] {
        let query = AdoPrQuery { scope, skip: 0, top: PULL_REQUESTS };
        match ide_azure_devops::api::pr_list(&client, &repo, &query, cancel).await {
            Ok(list) => out.extend(list),
            Err(e) => tracing::info!("factory: reading pull requests for Jira tickets: {}", e.message),
        }
    }
    Some(out)
}

fn ticket(issue: &JiraIssueSummary, kind: MirrorKind, workflow: &Workflow, prs: &[AdoPrSummary]) -> MirroredTicket {
    let status = issue.status.as_ref();
    let name = status.map_or_else(|| "Unknown".to_owned(), |s| s.name.clone());
    let category = status.and_then(|s| s.category.clone());
    MirroredTicket {
        title: issue.summary.clone(),
        url: issue.url.clone(),
        state: column(&name, category.as_deref(), Some(workflow)),
        mirror: Mirror {
            kind,
            key: issue.key.clone(),
            status: name,
            category,
            issue_type: issue.issue_type.clone(),
            assignee: issue.assignee.clone(),
            updated: issue.updated.clone(),
            pull_requests: prs.iter().filter(|pr| names(pr, &issue.key)).map(pull_request).collect(),
            comments: issue.comments,
            gone: false,
        },
        last_comment: issue.last_comment.clone().map(|c| (c.author, c.text)),
    }
}

/// The person moved ticket `key` from this window: the board shows it now, not at the next read.
/// A window without a factory has nothing to show, and the move itself is done either way.
pub async fn moved(host: &Arc<Host>, window: &str, key: &str, outcome: &JiraTransitionOutcome) {
    let shown = async {
        let Some(factory) = host.factory.of(host, window).await? else { return Ok(()) };
        let root = host.factory.paths(host, window)?.root;
        let Some(workflow) = super::blocking(move || Ok(review::workflow(&root))).await? else { return Ok(()) };
        let ticket = moved_ticket(&ide_jira::normalize_issue_key(key)?, outcome, Some(&workflow));
        factory.record(move |c| ide_factory::engine::mirror::moved(c, &ticket)).await
    };
    let shown: IdeResult<()> = shown.await;
    if let Err(e) = shown {
        tracing::info!("factory: showing where {key} was moved to: {}", e.message);
    }
}

/// Where ticket `key` stands after `outcome`, for its cards.
pub fn moved_ticket(key: &str, outcome: &JiraTransitionOutcome, workflow: Option<&Workflow>) -> MovedTicket {
    let category = outcome.transition.as_ref().and_then(|t| t.to.as_ref()).and_then(|s| s.category.clone());
    MovedTicket {
        key: key.to_owned(),
        status: outcome.status.clone(),
        state: column(&outcome.status, category.as_deref(), workflow),
        category,
    }
}

/// The board's column for a Jira status: the workflow's own steps first (`start`, `review`,
/// `merged`), then the status's words, then its category.
pub fn column(status: &str, category: Option<&str>, workflow: Option<&Workflow>) -> TaskState {
    let is = |step: &str| {
        workflow
            .and_then(|w| w.jira.as_ref())
            .and_then(|j| j.transitions.get(step))
            .is_some_and(|s| s.eq_ignore_ascii_case(status))
    };
    if is("review") {
        return TaskState::Review;
    }
    if is("merged") {
        return TaskState::Testing;
    }
    if is("start") {
        return TaskState::Building;
    }
    let words = status.to_lowercase();
    if category == Some("done") || ["done", "closed", "resolved", "cancel"].iter().any(|w| words.contains(w)) {
        return TaskState::Done;
    }
    if words.contains("review") {
        return TaskState::Review;
    }
    if ["test", "qa", "verif"].iter().any(|w| words.contains(w)) {
        return TaskState::Testing;
    }
    if ["block", "wait", "hold"].iter().any(|w| words.contains(w)) {
        return TaskState::NeedsYou;
    }
    match category {
        Some("indeterminate") => TaskState::Building,
        _ => TaskState::Planned,
    }
}

/// Whether the pull request's branch or title names `key` as a whole word.
pub fn names(pr: &AdoPrSummary, key: &str) -> bool {
    let key = key.to_lowercase();
    [&pr.source_branch, &pr.title].iter().any(|text| {
        let text = text.to_lowercase();
        text.match_indices(&key).any(|(at, _)| {
            let before = text[..at].chars().next_back();
            let after = text[at + key.len()..].chars().next();
            !before.is_some_and(|c| c.is_ascii_alphanumeric()) && !after.is_some_and(|c| c.is_ascii_digit())
        })
    })
}

fn pull_request(pr: &AdoPrSummary) -> MirrorPullRequest {
    MirrorPullRequest {
        id: pr.id,
        title: pr.title.clone(),
        url: pr.web_url.clone(),
        status: match pr.status {
            AdoPrStatus::Completed => "completed",
            AdoPrStatus::Abandoned => "abandoned",
            _ => "active",
        }
        .into(),
        draft: pr.is_draft,
        source: pr.source_branch.clone(),
        target: pr.target_branch.clone(),
        approvals: pr.reviewers.iter().filter(|r| !r.is_container && r.vote >= 5).count() as u32,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn certmngr() -> Workflow {
        Workflow::parse(
            "version = 1\n[jira]\nbase_url = \"https://jira.example.org\"\nproject = \"CRT\"\n\
             transitions = { start = \"In Progress\", review = \"Review\", merged = \"Testing\" }\n",
        )
        .unwrap()
    }

    #[test]
    fn each_status_has_its_column() {
        let w = certmngr();
        let at = |s: &str, c: Option<&str>| column(s, c, Some(&w));
        assert_eq!(at("ToDo", Some("new")), TaskState::Planned);
        assert_eq!(at("Backlog", Some("new")), TaskState::Planned);
        assert_eq!(at("In Progress", Some("indeterminate")), TaskState::Building);
        assert_eq!(at("Review", Some("indeterminate")), TaskState::Review);
        assert_eq!(at("Testing", Some("indeterminate")), TaskState::Testing);
        assert_eq!(at("Done", Some("done")), TaskState::Done);
        assert_eq!(at("Cancelled", None), TaskState::Done);
        assert_eq!(at("Blocked", Some("indeterminate")), TaskState::NeedsYou);
    }

    fn pr(branch: &str, title: &str) -> AdoPrSummary {
        serde_json::from_value(serde_json::json!({
            "id": 1, "title": title, "author": { "id": "a", "displayName": "A", "uniqueName": "" },
            "sourceBranch": branch, "targetBranch": "main", "status": "active", "isDraft": false,
            "mergeStatus": null, "createdAt": "", "closedAt": null, "reviewers": [], "labels": [], "webUrl": "u"
        }))
        .unwrap()
    }

    #[test]
    fn a_pull_request_names_a_ticket_by_its_whole_key() {
        assert!(names(&pr("feature/CRT-692-validate", "x"), "CRT-692"));
        assert!(names(&pr("main", "[CRT-692] Validate on save"), "crt-692"));
        assert!(!names(&pr("feature/CRT-6920-other", "x"), "CRT-692"));
        assert!(!names(&pr("feature/XCRT-692", "x"), "CRT-692"));
    }
}
