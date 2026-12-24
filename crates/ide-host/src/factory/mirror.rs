//! Reads the person's Jira tickets and the pull requests that name them, for the board's Jira
//! cards ([`ide_factory::engine::mirror`]). Only a project whose `.openidea/workflow.toml` names a
//! Jira site has them. Nothing here writes to Jira or Azure DevOps.

use super::review;
use crate::Host;
use ide_azure_devops::{AdoPrQuery, AdoPrScope, AdoPrStatus, AdoPrSummary};
use ide_core::{CancellationToken, IdeResult};
use ide_factory::engine::mirror::{MirroredTicket, MovedTicket, SeenMove, moved_since, moves_seen};
use ide_factory::{Mirror, MirrorKind, MirrorPullRequest, TaskState, TicketMover};
use ide_jira::{JiraActivity, JiraActivityKind, JiraClient, JiraIssueSummary, JiraTransitionOutcome};
use ide_workspace::workflow::Workflow;
use std::path::Path;
use std::sync::Arc;

/// Every ticket of the person's, the finished ones too.
pub(super) const ASSIGNED: &str = "assignee = currentUser() ORDER BY updated DESC";
/// Tickets the person watches or reported that are someone else's and still open.
pub(super) const FOLLOWING: &str = "(watcher = currentUser() OR reporter = currentUser()) AND (assignee != currentUser() OR assignee is EMPTY) \
     AND statusCategory != Done AND updated >= -30d ORDER BY updated DESC";
/// Tickets read of each list.
pub(super) const MOST: u32 = 200;
/// Pull requests read per state; older ones are not matched.
const PULL_REQUESTS: u32 = 200;
/// Tickets whose history is read at once to see who moved them.
const HISTORIES: usize = 20;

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
                out.push(ticket(&issue, kind, Some(&workflow), prs));
            }
        }
    }
    if let Err(e) = who_moved(host, root, &client, &workflow, &out, cancel).await {
        tracing::info!("factory: reading who moved tickets: {}", e.message);
    }
    Ok(Some(out))
}

/// Writes down who moved the tickets that are in another status than the board knows. Without it
/// their moves are still seen, only nobody is named.
async fn who_moved(
    host: &Arc<Host>,
    root: &Path,
    client: &JiraClient,
    workflow: &Workflow,
    tickets: &[MirroredTicket],
    cancel: &CancellationToken,
) -> IdeResult<()> {
    let Some((window, _)) = host.window_project(root) else { return Ok(()) };
    let Some(factory) = host.factory.of(host, &window).await? else { return Ok(()) };
    let now: Vec<(String, String)> = tickets.iter().map(|t| (t.mirror.key.clone(), t.mirror.status.clone())).collect();
    let moved = {
        let now = now.clone();
        factory.read(move |s| moved_since(s, &now)).await?
    };
    if moved.is_empty() {
        return Ok(());
    }
    let me = ide_jira::api::myself(client, cancel).await?.display_name;
    let mut seen = Vec::new();
    for (key, may_be_ours) in moved.into_iter().take(HISTORIES) {
        let Some((_, status)) = now.iter().find(|(k, _)| *k == key) else { continue };
        let ours = may_be_ours && is_step(workflow, status);
        match ide_jira::api::activity(client, &key, ide_jira::activity::MAX_ACTIVITY, cancel).await {
            Ok(events) => seen.extend(last_move(&key, status, &events, ours.then_some(me.as_str()))),
            Err(e) => tracing::info!("factory: reading the history of {key}: {}", e.message),
        }
    }
    if seen.is_empty() {
        return Ok(());
    }
    factory.record(move |c| moves_seen(c, &seen)).await
}

/// Whether the factory moves tickets to `status` by itself.
fn is_step(workflow: &Workflow, status: &str) -> bool {
    let steps = workflow.jira.as_ref().map(|j| &j.transitions);
    ["review", "merged"]
        .iter()
        .any(|step| steps.and_then(|t| t.get(*step)).is_some_and(|s| s.eq_ignore_ascii_case(status)))
}

/// How ticket `key` came to `status`, from its history, newest first. The factory uses the sign-in
/// of `me`: what they did then was its own step.
fn last_move(key: &str, status: &str, events: &[JiraActivity], me: Option<&str>) -> Option<SeenMove> {
    let of = events.iter().find(|e| e.kind == JiraActivityKind::Status && e.to.as_deref() == Some(status))?;
    let by = if me.is_some() && of.author.as_deref() == me { TicketMover::Lead } else { TicketMover::Outside };
    Some(SeenMove {
        key: key.to_owned(),
        from: of.from.clone(),
        to: status.to_owned(),
        by,
        who: of.author.clone().filter(|_| by == TicketMover::Outside),
        at_ms: ide_factory::engine::comments::time_ms(&of.at)?,
    })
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

/// An issue as the board has it. Without a `workflow` nothing says what the project means by its statuses.
pub(super) fn ticket(
    issue: &JiraIssueSummary,
    kind: MirrorKind,
    workflow: Option<&Workflow>,
    prs: &[AdoPrSummary],
) -> MirroredTicket {
    let status = issue.status.as_ref();
    let name = status.map_or_else(|| "Unknown".to_owned(), |s| s.name.clone());
    let category = status.and_then(|s| s.category.clone());
    MirroredTicket {
        title: issue.summary.clone(),
        url: issue.url.clone(),
        state: column(&name, category.as_deref(), workflow),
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

    fn orders() -> Workflow {
        Workflow::parse(
            "version = 1\n[jira]\nbase_url = \"https://jira.example.org\"\nproject = \"CRT\"\n\
             transitions = { start = \"In Progress\", review = \"Review\", merged = \"Testing\" }\n",
        )
        .unwrap()
    }

    #[test]
    fn each_status_has_its_column() {
        let w = orders();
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

    #[test]
    fn a_move_is_the_factorys_only_when_it_made_that_step() {
        let event = |kind, author: &str, to: &str| JiraActivity {
            kind,
            author: Some(author.into()),
            at: "1970-01-01T01:00:01.000+0100".into(),
            from: Some("In Progress".into()),
            to: Some(to.into()),
            text: None,
            url: String::new(),
        };
        let events = [
            event(JiraActivityKind::Priority, "Ida Holm", "High"),
            event(JiraActivityKind::Status, "Noor Bakr", "Review"),
            event(JiraActivityKind::Status, "Ida Holm", "In Progress"),
        ];
        let of = |me| last_move("CRT-733", "Review", &events, me).map(|m| (m.by, m.who, m.at_ms));
        assert_eq!(of(None), Some((TicketMover::Outside, Some("Noor Bakr".into()), 1000.0)));
        assert_eq!(of(Some("Sam Okoro")), of(None));
        assert_eq!(of(Some("Noor Bakr")), Some((TicketMover::Lead, None, 1000.0)));
        assert_eq!(last_move("CRT-733", "Done", &events, None), None);
        assert!(is_step(&orders(), "review") && !is_step(&orders(), "In Progress"));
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
