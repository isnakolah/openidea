//! Tickets of the trackers the person has already connected. Everything here only reads.

use crate::Host;
use ide_agent::automation::parse_iso_timestamp_ms;
use ide_azure_devops::{AdoAvailability, AdoPrQuery, AdoPrScope, AdoPrStatus, AdoPrSummary};
use ide_core::{CancellationToken, IdeError, IdeResult, RequestId};
use ide_factory::setup::{TicketFact, closes, refs, scrub, short};
use ide_github::{GhApiRequest, GhAvailability};
use serde_json::Value;
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};

const PAGES: u32 = 5;
const MOST_JIRA: u32 = 300;
const MOST_ADO_ITEMS: usize = 40;

/// How reading a tracker ended.
#[derive(Debug, PartialEq)]
pub(super) enum Read {
    Tickets {
        tickets: Vec<TicketFact>,
        /// There are more, older ones.
        cut: bool,
    },
    NotUsed(String),
    NotSignedIn(String),
    Failed(String),
}

fn time(value: &Value) -> f64 {
    value.as_str().and_then(|t| parse_iso_timestamp_ms(t).ok()).unwrap_or(0.0)
}

/// Unticked boxes of a ticket's text.
fn asks(body: &str) -> Vec<String> {
    scrub(body)
        .lines()
        .filter_map(|l| l.trim().trim_start_matches(['-', '*', '+']).trim_start().strip_prefix("[ ] "))
        .map(|t| short(t, 160))
        .take(20)
        .collect()
}

// ---------------------------------------------------------------------------------------------
// GitHub

pub(super) fn github(root: &Path, cancel: &CancellationToken) -> IdeResult<Read> {
    let repo = match ide_github::availability(root) {
        GhAvailability::Ready { repo, .. } => repo,
        GhAvailability::NotInstalled => {
            return Ok(Read::NotSignedIn("GitHub's command line tool (gh) is not installed here".into()));
        }
        GhAvailability::NotLoggedIn { .. } => return Ok(Read::NotSignedIn("Not signed in to GitHub here".into())),
        GhAvailability::NotGitHub { .. } => return Ok(Read::NotUsed("The project is not on GitHub".into())),
        GhAvailability::Error { message } => return Ok(Read::Failed(short(&message, 200))),
    };
    let host = repo.url.split('/').nth(2).filter(|h| *h != "github.com").map(str::to_owned);
    let mut tickets = Vec::new();
    let mut cut = false;
    for page in 1..=PAGES {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let list = |what: &str| -> IdeResult<Vec<Value>> {
            let text = ide_github::api(
                root,
                &GhApiRequest {
                    method: "GET".into(),
                    endpoint: format!(
                        "repos/{}/{what}?state=all&per_page=100&sort=updated&direction=desc&page={page}",
                        repo.name_with_owner
                    ),
                    body: None,
                    paginate: false,
                    host: host.clone(),
                },
            )?;
            serde_json::from_str(&text).map_err(|e| IdeError::internal(format!("GitHub's answer: {e}")))
        };
        let issues = match list("issues") {
            Ok(issues) => issues,
            Err(e) if page == 1 => return Ok(Read::Failed(short(&e.message, 200))),
            Err(_) => {
                cut = true;
                break;
            }
        };
        let pulls = if issues.iter().any(|i| i["pull_request"].is_object()) { list("pulls")? } else { Vec::new() };
        tickets.extend(issues.iter().map(|i| {
            let mut t = github_ticket(i);
            if t.merged.is_some() {
                t.branch = pulls
                    .iter()
                    .find(|p| p["number"] == i["number"])
                    .and_then(|p| p.pointer("/head/ref")?.as_str())
                    .map(Into::into);
            }
            t
        }));
        cut = issues.len() == 100;
        if !cut {
            break;
        }
    }
    Ok(Read::Tickets { tickets, cut })
}

fn github_ticket(i: &Value) -> TicketFact {
    let open = i["state"] == "open";
    let body = i["body"].as_str().unwrap_or_default();
    let title = i["title"].as_str().unwrap_or_default();
    let pull = i["pull_request"].is_object();
    let merged = pull.then(|| i.pointer("/pull_request/merged_at").is_some_and(|m| !m.is_null()));
    let abandoned = i["state_reason"].as_str() == Some("not_planned");
    let state = match (open, merged) {
        (true, _) => "Open",
        (false, Some(true)) => "Merged",
        (false, _) if abandoned => "Closed as not planned",
        (false, _) => "Closed",
    };
    TicketFact {
        provider: "GitHub".into(),
        label: format!("#{}", i["number"].as_u64().unwrap_or(0)),
        title: short(title, 200),
        state: state.into(),
        open,
        done: !open && merged.unwrap_or(!abandoned),
        url: i["html_url"].as_str().map(Into::into),
        created_ms: time(&i["created_at"]),
        updated_ms: time(&i["updated_at"]),
        asks: asks(body),
        labels: i["labels"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|l| l["name"].as_str())
            .map(Into::into)
            .collect(),
        merged,
        branch: None,
        refs: if pull {
            let mut all = closes(body);
            all.extend(refs(title).into_iter().filter(|r| !all.contains(r)).collect::<Vec<_>>());
            all
        } else {
            Vec::new()
        },
    }
}

// ---------------------------------------------------------------------------------------------
// Jira

fn request() -> RequestId {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    // Far from the ids the windows give out.
    RequestId(u32::MAX - 1_000_000 + NEXT.fetch_add(1, Ordering::Relaxed) % 1_000_000)
}

/// Ends the tracker's request when reading is cancelled.
async fn asked<T>(
    host: &Host,
    cancel: &CancellationToken,
    id: RequestId,
    work: impl Future<Output = IdeResult<T>>,
) -> IdeResult<T> {
    tokio::pin!(work);
    loop {
        tokio::select! {
            done = &mut work => return done,
            () = tokio::time::sleep(std::time::Duration::from_millis(100)) => {
                if cancel.is_cancelled() {
                    host.cancel_request(id);
                    return Err(IdeError::cancelled());
                }
            }
        }
    }
}

/// `keys`: ticket keys the history names, so only this project's Jira projects are read.
pub(super) async fn jira(host: &Host, window: &str, keys: &[String], cancel: &CancellationToken) -> IdeResult<Read> {
    let status = crate::ops::jira::jira_auth_status(host, window, None).await?;
    let mut projects: Vec<&str> = keys.iter().filter_map(|k| Some(k.split_once('-')?.0)).collect();
    projects.sort_unstable();
    projects.dedup();
    let named = status.base_url_source.as_deref() == Some("workflow");
    if status.base_url.is_none() || (!named && projects.is_empty()) {
        return Ok(Read::NotUsed("No Jira site is set for this project".into()));
    }
    if !status.pat_saved && !status.env_pat {
        return Ok(Read::NotSignedIn("Not signed in to Jira here".into()));
    }
    if projects.is_empty() {
        return Ok(Read::NotUsed("No commit or session names a Jira ticket, so there is nothing to look up".into()));
    }
    let jql = format!("project in ({}) ORDER BY updated DESC", projects.join(", "));
    let mut tickets: Vec<TicketFact> = Vec::new();
    loop {
        let id = request();
        let at = tickets.len() as u32;
        let search = crate::ops::jira::jira_search(host, window, None, id, jql.clone(), Some(at), Some(100));
        let page = match asked(host, cancel, id, search).await {
            Ok(page) => page,
            Err(e) if e.kind == ide_core::error::ErrorKind::Cancelled => return Err(e),
            Err(e) if tickets.is_empty() => return Ok(Read::Failed(short(&e.message, 200))),
            Err(_) => return Ok(Read::Tickets { tickets, cut: true }),
        };
        let empty = page.issues.is_empty();
        tickets.extend(page.issues.into_iter().map(|i| {
            let updated = i.updated.as_deref().and_then(|t| parse_iso_timestamp_ms(t).ok()).unwrap_or(0.0);
            let (state, category) = i.status.map_or((String::new(), None), |s| (s.name, s.category));
            let done = category.is_some_and(|c| c.eq_ignore_ascii_case("done"));
            TicketFact {
                provider: "Jira".into(),
                label: i.key,
                title: short(&i.summary, 200),
                open: !done,
                done: done
                    && !["won't do", "rejected", "cancelled", "canceled"].contains(&state.to_lowercase().as_str()),
                state,
                url: Some(i.url),
                created_ms: updated,
                updated_ms: updated,
                labels: i.priority.into_iter().chain(i.issue_type).collect(),
                ..Default::default()
            }
        }));
        let all = tickets.len() as u32 >= page.total || empty;
        if all || tickets.len() as u32 >= MOST_JIRA {
            return Ok(Read::Tickets { tickets, cut: !all });
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Azure DevOps

/// Pull requests and the work items they name; the project's other work items are not listed.
pub(super) async fn azure(host: &Host, window: &str, cancel: &CancellationToken) -> IdeResult<Read> {
    use crate::ops::azure_devops as ado;
    if ado::ado_detect(host, window).await?.is_empty() {
        return Ok(Read::NotUsed("The project is not on Azure DevOps".into()));
    }
    match ado::ado_connect(host, window, None).await? {
        AdoAvailability::Ready { .. } => {}
        AdoAvailability::NoRemote => return Ok(Read::NotUsed("The project is not on Azure DevOps".into())),
        AdoAvailability::NoAuth { .. } | AdoAvailability::Unauthorized { .. } => {
            return Ok(Read::NotSignedIn("Not signed in to Azure DevOps here".into()));
        }
        AdoAvailability::Error { message } => return Ok(Read::Failed(short(&message, 200))),
    }
    let mut tickets: Vec<TicketFact> = Vec::new();
    let mut cut = false;
    let mut asked_items = 0;
    for scope in [AdoPrScope::Active, AdoPrScope::Completed] {
        let id = request();
        let list = ado::ado_pr_list(host, window, None, id, AdoPrQuery { scope, skip: 0, top: 50 });
        let pulls = match asked(host, cancel, id, list).await {
            Ok(pulls) => pulls,
            Err(e) if e.kind == ide_core::error::ErrorKind::Cancelled => return Err(e),
            Err(e) => return Ok(Read::Failed(short(&e.message, 200))),
        };
        cut |= pulls.len() == 50;
        for pull in pulls {
            if cancel.is_cancelled() {
                return Err(IdeError::cancelled());
            }
            let mut ticket = azure_pull(&pull);
            if asked_items < MOST_ADO_ITEMS {
                asked_items += 1;
                for item in ado::ado_pr_work_items(host, window, None, pull.id).await.unwrap_or_default() {
                    let label = format!("#{}", item.id);
                    ticket.refs.push(label.clone());
                    if item.title.is_empty() || tickets.iter().any(|t| t.label == label) {
                        continue;
                    }
                    let state = item.state.to_lowercase();
                    let done = matches!(state.as_str(), "done" | "closed" | "completed" | "resolved");
                    tickets.push(TicketFact {
                        provider: "Azure DevOps".into(),
                        label,
                        title: short(&item.title, 200),
                        open: !done && state != "removed",
                        done,
                        state: item.state,
                        url: Some(item.web_url),
                        created_ms: ticket.created_ms,
                        updated_ms: ticket.updated_ms,
                        labels: vec![item.kind],
                        ..Default::default()
                    });
                }
            } else {
                cut = true;
            }
            tickets.push(ticket);
        }
    }
    Ok(Read::Tickets { tickets, cut })
}

fn azure_pull(p: &AdoPrSummary) -> TicketFact {
    let at = |t: &str| parse_iso_timestamp_ms(t).unwrap_or(0.0);
    let merged = p.status == AdoPrStatus::Completed;
    TicketFact {
        provider: "Azure DevOps".into(),
        label: format!("PR {}", p.id),
        title: short(&p.title, 200),
        state: if merged { "Merged" } else { "Open" }.into(),
        open: !merged,
        done: merged,
        url: Some(p.web_url.clone()),
        created_ms: at(&p.created_at),
        updated_ms: at(p.closed_at.as_deref().unwrap_or(&p.created_at)),
        labels: p.labels.clone(),
        merged: Some(merged),
        branch: Some(p.source_branch.clone()),
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn github_issues_and_pull_requests_become_tickets() {
        let issue = github_ticket(&json!({
            "number": 27, "title": "Booking form", "state": "closed", "state_reason": "not_planned",
            "html_url": "https://github.com/a/b/issues/27", "created_at": "2026-12-01T10:00:00Z",
            "updated_at": "2026-12-02T10:00:00Z", "body": "- [ ] Narrow screens\n- [x] Date", "labels": [{"name": "bug"}],
        }));
        assert_eq!((issue.label.as_str(), issue.open, issue.done), ("#27", false, false));
        assert_eq!((issue.asks, issue.labels), (vec!["Narrow screens".to_owned()], vec!["bug".to_owned()]));
        assert!(issue.created_ms > 0.0 && issue.merged.is_none());

        let pull = github_ticket(&json!({
            "number": 30, "title": "Form (TFT-3)", "state": "closed", "body": "Closes #27",
            "pull_request": {"merged_at": "2026-12-02T10:00:00Z"},
        }));
        assert_eq!((pull.merged, pull.done, pull.refs), (Some(true), true, vec!["#27".to_owned(), "TFT-3".to_owned()]));
    }
}
