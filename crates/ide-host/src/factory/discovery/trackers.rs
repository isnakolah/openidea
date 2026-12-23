//! Tickets of the trackers the person has already connected. Everything here only reads.

use crate::Host;
use crate::factory::made::{self, MadeSite};
use crate::factory::{mirror, review};
use crate::ops::jira::SiteSource;
use ide_agent::automation::parse_iso_timestamp_ms;
use ide_azure_devops::{
    AdoAvailability, AdoCommentKind, AdoPrQuery, AdoPrScope, AdoPrStatus, AdoPrSummary, AdoThread, AdoThreadStatus, api,
};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult, RequestId};
use ide_factory::engine::mirror::MirroredTicket;
use ide_factory::setup::{TicketFact, closes, refs, scrub, short};
use ide_factory::{Mirror, MirrorKind, Setup, SetupFile, TaskState};
use ide_github::{GhApiRequest, GhAvailability};
use ide_jira::{JiraClient, JiraIssueSummary, JiraSite, is_issue_key};
use ide_workspace::workflow::{self, Workflow};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};

const PAGES: u32 = 5;
const MOST_ADO_ITEMS: usize = 40;
/// The two lists of the board (`mirror::read`), for a project that names no Jira site yet.
const ASSIGNED: &str = "assignee = currentUser() ORDER BY updated DESC";
const FOLLOWING: &str = "(watcher = currentUser() OR reporter = currentUser()) AND (assignee != currentUser() OR \
                         assignee is EMPTY) AND statusCategory != Done AND updated >= -30d ORDER BY updated DESC";
const MOST_JIRA: u32 = 200;
/// The person's own open pull requests whose comments are read.
const MOST_OWN_PULLS: usize = 20;

/// How reading a tracker ended.
#[derive(Debug, PartialEq)]
pub(super) enum Read {
    Tickets {
        tickets: Vec<TicketFact>,
        /// There are more, older ones.
        cut: bool,
        /// Open tickets the tracker has for the project, also those that are not shown.
        total: Option<u32>,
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
    let (repo, login) = match ide_github::availability(root) {
        GhAvailability::Ready { repo, login } => (repo, login),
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
            let pull = pulls.iter().find(|p| p["number"] == i["number"]);
            github_ticket(i, pull, login.as_deref())
        }));
        cut = issues.len() == 100;
        if !cut {
            break;
        }
    }
    Ok(Read::Tickets { tickets, cut, total: None })
}

/// `details`: the same pull request from the list of pull requests. `me`: the person's login.
fn github_ticket(i: &Value, details: Option<&Value>, me: Option<&str>) -> TicketFact {
    let open = i["state"] == "open";
    let body = i["body"].as_str().unwrap_or_default();
    let title = i["title"].as_str().unwrap_or_default();
    let pull = i["pull_request"].is_object();
    let merged = pull.then(|| i.pointer("/pull_request/merged_at").is_some_and(|m| !m.is_null()));
    let is_me = |login: &str| me.is_some_and(|me| me.eq_ignore_ascii_case(login));
    let logins = |of: Option<&Value>| -> Vec<String> {
        let all = of.and_then(Value::as_array).into_iter().flatten();
        all.filter_map(|p| p["login"].as_str()).map(str::to_owned).collect()
    };
    let people: Vec<String> = if pull {
        i.pointer("/user/login").and_then(Value::as_str).map(str::to_owned).into_iter().collect()
    } else {
        logins(i.get("assignees"))
    };
    let mine = people.iter().any(|p| is_me(p));
    let asked = logins(details.and_then(|d| d.get("requested_reviewers")));
    let head = |key: &str| details?.get("head")?.get(key)?.as_str().map(str::to_owned);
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
        branch: head("ref"),
        assignee: people.into_iter().next(),
        mine,
        comments: i["comments"].as_u64().map(|n| n as u32),
        asks_review: pull && open && !mine && asked.iter().any(|p| is_me(p)),
        commit: head("sha"),
        refs: if pull {
            let mut all = closes(body);
            all.extend(refs(title).into_iter().filter(|r| !all.contains(r)).collect::<Vec<_>>());
            all
        } else {
            Vec::new()
        },
        ..Default::default()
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

/// Where the project's Jira site comes from: its workflow file, else the person's settings.
pub(super) async fn jira_site(host: &Host, window: &str) -> IdeResult<Option<SiteSource>> {
    Ok(crate::ops::jira::site_for(host, Some(window), None).await?.map(|(_, from)| from))
}

/// The tickets the board shows, read the way the board reads them. `keys`: tickets the project
/// names. A site from the person's settings has the tickets of all their work, and only those of
/// the Jira projects in `keys` belong here.
pub(super) async fn jira(
    host: &Arc<Host>,
    window: &str,
    root: &Path,
    keys: &[String],
    cancel: &CancellationToken,
) -> IdeResult<Read> {
    let not_used = || Read::NotUsed("No Jira site is set for this project".into());
    let Some(from) = jira_site(host, window).await? else { return Ok(not_used()) };
    let own = from != SiteSource::Workflow;
    if own && !keys.iter().any(|k| is_issue_key(k)) {
        return Ok(Read::NotUsed("No commit or session names a Jira ticket, so there is nothing to look up".into()));
    }
    let status = crate::ops::jira::jira_auth_status(host, window, None).await?;
    if !status.pat_saved && !status.env_pat {
        return Ok(Read::NotSignedIn("Not signed in to Jira here".into()));
    }
    let read = async {
        if own {
            let client = crate::ops::jira::client_for(host, Some(window), None).await?;
            return own_site(&client, keys, cancel).await;
        }
        let Some(board) = mirror::read(host, root, &[], cancel).await? else { return Ok(not_used()) };
        let (client, workflow) = review::jira(host, root).await?;
        let total = match workflow.and_then(|w| w.jira) {
            Some(jira) => open_in_project(&client, &jira.project, cancel).await,
            None => None,
        };
        Ok(Read::Tickets { tickets: board.iter().map(jira_ticket).collect(), cut: false, total })
    };
    let read = read.await;
    if cancel.is_cancelled() {
        return Err(IdeError::cancelled());
    }
    match read {
        Err(e) if e.kind != ErrorKind::Cancelled => Ok(Read::Failed(short(&e.message, 200))),
        read => read,
    }
}

/// The board's lists from the site of the person's settings, without the tickets of other work.
async fn own_site(client: &JiraClient, keys: &[String], cancel: &CancellationToken) -> IdeResult<Read> {
    let projects: BTreeSet<&str> = keys.iter().filter_map(|k| project_of(k)).collect();
    let assigned = ide_jira::api::search_commented(client, ASSIGNED, MOST_JIRA, cancel).await?;
    // As on the board, a site that refuses this one still shows the person's own.
    let following = ide_jira::api::search_commented(client, FOLLOWING, MOST_JIRA, cancel).await.unwrap_or_default();
    let mut tickets: Vec<TicketFact> = Vec::new();
    for (issues, kind) in [(assigned, MirrorKind::Assigned), (following, MirrorKind::Following)] {
        for issue in issues {
            let here = project_of(&issue.key).is_some_and(|p| projects.contains(p));
            if here && !tickets.iter().any(|t| t.label == issue.key) {
                tickets.push(jira_ticket(&on_board(issue, kind)));
            }
        }
    }
    let total = match main_project(tickets.iter().map(|t| t.label.as_str())) {
        Some(project) => open_in_project(client, project, cancel).await,
        None => None,
    };
    Ok(Read::Tickets { tickets, cut: false, total })
}

/// `CRT` of `CRT-733`.
fn project_of(key: &str) -> Option<&str> {
    is_issue_key(key).then(|| key.split_once('-').map(|(project, _)| project)).flatten()
}

/// The Jira project most of `keys` are in.
fn main_project<'a>(keys: impl Iterator<Item = &'a str>) -> Option<&'a str> {
    let mut counts: BTreeMap<&str, u32> = BTreeMap::new();
    for project in keys.filter_map(project_of) {
        *counts.entry(project).or_default() += 1;
    }
    counts.into_iter().max_by_key(|(_, count)| *count).map(|(project, _)| project)
}

/// Jira keys in the name of a branch, such as `feature/CRT-815-allergens`.
pub(super) fn branch_keys(name: &str) -> Vec<String> {
    let mut out = Vec::new();
    for part in name.split('/') {
        let words: Vec<&str> = part.split('-').collect();
        out.extend(words.windows(2).map(|pair| pair.join("-")).flat_map(|key| refs(&key)));
    }
    out.retain(|key| is_issue_key(key));
    out
}

/// What the start writes into the workflow file, so that the board goes on with the tickets on the
/// cards of `setup`: their site. `None` when no card has one, or when the file names a site already
/// or can't be read, which is the person's to mend.
pub(super) fn site_change(root: &Path, setup: &Setup) -> Option<MadeSite> {
    let tickets = || setup.found.iter().flat_map(|f| &f.sources).filter(|s| s.provider == "Jira");
    let site = tickets().find_map(|t| JiraSite::parse(t.url.as_deref()?).ok())?.base_url();
    let project = main_project(tickets().map(|t| t.label.as_str()))?;
    let before = made::workflow_file(root).ok()?;
    let start = match &before {
        Some(text) if Workflow::parse(text).ok()?.jira.is_some() => return None,
        Some(text) => text.trim_end().to_owned(),
        None => format!("version = {}", workflow::VERSION),
    };
    let text = format!("{start}\n\n[jira]\nbase_url = \"{site}\"\nproject = \"{project}\"\n");
    // Never a file the board could not read.
    Workflow::parse(&text).ok()?;
    Some(MadeSite { before, text })
}

/// The workflow file among those the start writes.
pub(super) fn workflow_file(site: MadeSite) -> SetupFile {
    SetupFile { path: workflow::FILE.into(), exists: site.before.is_some(), text: site.text }
}

/// How many open tickets `project` has in Jira, whoever has them. Only counted.
async fn open_in_project(client: &JiraClient, project: &str, cancel: &CancellationToken) -> Option<u32> {
    if project.is_empty() || !project.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    let jql = format!("project = \"{project}\" AND statusCategory != Done");
    ide_jira::api::search(client, &jql, 0, 1, cancel).await.ok().map(|found| found.total)
}

/// An issue as the board has it before the project says what its statuses mean.
fn on_board(issue: JiraIssueSummary, kind: MirrorKind) -> MirroredTicket {
    let (status, category) = issue.status.map_or_else(|| ("Unknown".to_owned(), None), |s| (s.name, s.category));
    MirroredTicket {
        title: issue.summary,
        url: issue.url,
        state: mirror::column(&status, category.as_deref(), None),
        mirror: Mirror {
            kind,
            key: issue.key,
            status,
            category,
            issue_type: issue.issue_type,
            assignee: issue.assignee,
            updated: issue.updated,
            pull_requests: Vec::new(),
            comments: issue.comments,
            gone: false,
        },
        last_comment: issue.last_comment.map(|c| (c.author, c.text)),
    }
}

/// A ticket of the board as setup keeps it.
pub(super) fn jira_ticket(t: &MirroredTicket) -> TicketFact {
    let updated = t.mirror.updated.as_deref().and_then(|at| parse_iso_timestamp_ms(at).ok()).unwrap_or(0.0);
    let open = t.state != TaskState::Done;
    let given_up = ["cancel", "won't", "wont", "reject", "duplicate"];
    let status = t.mirror.status.to_lowercase();
    let (comment_by, comment) = match &t.last_comment {
        Some((who, what)) => (Some(who.clone()), Some(short(what, 400))),
        None => (None, None),
    };
    TicketFact {
        provider: "Jira".into(),
        label: t.mirror.key.clone(),
        title: short(&t.title, 200),
        state: t.mirror.status.clone(),
        open,
        done: !open && !given_up.iter().any(|w| status.contains(w)),
        url: Some(t.url.clone()),
        created_ms: updated,
        updated_ms: updated,
        labels: t.mirror.issue_type.iter().cloned().collect(),
        assignee: t.mirror.assignee.clone(),
        mine: t.mirror.kind == MirrorKind::Assigned,
        column: Some(t.state),
        comments: t.mirror.comments,
        comment_by,
        comment,
        ..Default::default()
    }
}

// ---------------------------------------------------------------------------------------------
// Azure DevOps

/// Pull requests and the work items they name; the project's other work items are not listed.
pub(super) async fn azure(host: &Arc<Host>, window: &str, root: &Path, cancel: &CancellationToken) -> IdeResult<Read> {
    use crate::ops::azure_devops as ado;
    if ado::ado_detect(host, window).await?.is_empty() {
        return Ok(Read::NotUsed("The project is not on Azure DevOps".into()));
    }
    let me = match ado::ado_connect(host, window, None).await? {
        AdoAvailability::Ready { connection } => connection.me.id,
        AdoAvailability::NoRemote => return Ok(Read::NotUsed("The project is not on Azure DevOps".into())),
        AdoAvailability::NoAuth { .. } | AdoAvailability::Unauthorized { .. } => {
            return Ok(Read::NotSignedIn("Not signed in to Azure DevOps here".into()));
        }
        AdoAvailability::Error { message } => return Ok(Read::Failed(short(&message, 200))),
    };
    let mut tickets: Vec<TicketFact> = Vec::new();
    let mut cut = false;
    let mut asked_items = 0;
    for scope in [AdoPrScope::Active, AdoPrScope::Completed] {
        let id = request();
        let list = ado::ado_pr_list(host, window, None, id, AdoPrQuery { scope, skip: 0, top: 50 });
        let pulls = match asked(host, cancel, id, list).await {
            Ok(pulls) => pulls,
            Err(e) if e.kind == ErrorKind::Cancelled => return Err(e),
            Err(e) => return Ok(Read::Failed(short(&e.message, 200))),
        };
        cut |= pulls.len() == 50;
        for pull in pulls {
            if cancel.is_cancelled() {
                return Err(IdeError::cancelled());
            }
            let mut ticket = azure_pull(&pull, &me);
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
    let own = tickets.iter_mut().filter(|t| t.merged == Some(false) && t.mine).take(MOST_OWN_PULLS);
    if let Err(e) = own_pulls(host, root, own, &me, cancel).await {
        if e.kind == ErrorKind::Cancelled {
            return Err(e);
        }
        tracing::info!("setup: reading the comments on the person's pull requests: {}", e.message);
    }
    Ok(Read::Tickets { tickets, cut, total: None })
}

/// The newest commit of the person's open pull requests, and what still waits for an answer there.
async fn own_pulls(
    host: &Arc<Host>,
    root: &Path,
    pulls: impl Iterator<Item = &mut TicketFact>,
    me: &str,
    cancel: &CancellationToken,
) -> IdeResult<()> {
    let (client, repo) = {
        let (host, root) = (host.clone(), root.to_path_buf());
        crate::factory::blocking(move || review::ado(&host, &root)).await?
    };
    for pull in pulls {
        let Some(id) = pull.label.strip_prefix("PR ").and_then(|id| id.parse().ok()) else { continue };
        pull.commit = api::pr_get(&client, &repo, id, cancel).await?.source_commit;
        pull.threads = unanswered(&api::pr_threads(&client, &repo, id, None, cancel).await?, me);
    }
    Ok(())
}

/// Open threads in which somebody else spoke last.
fn unanswered(threads: &[AdoThread], me: &str) -> u32 {
    let waits = |t: &&AdoThread| {
        let open = matches!(t.status, AdoThreadStatus::Active | AdoThreadStatus::Pending | AdoThreadStatus::Unknown);
        let last = t.comments.iter().rfind(|c| c.kind == AdoCommentKind::Text);
        !t.system && open && last.is_some_and(|c| c.author.id != me)
    };
    threads.iter().filter(waits).count() as u32
}

/// `me`: the person's id in Azure DevOps.
fn azure_pull(p: &AdoPrSummary, me: &str) -> TicketFact {
    let at = |t: &str| parse_iso_timestamp_ms(t).unwrap_or(0.0);
    let merged = p.status == AdoPrStatus::Completed;
    let mine = p.author.id == me;
    // As the board asks for reviews (`reviewing::requests`).
    let waits = p.reviewers.iter().any(|r| r.identity.id == me && r.vote == 0 && !r.has_declined);
    // Jira's keys; numbers here are Azure DevOps's own and come with the work items.
    let mut named = branch_keys(&p.source_branch);
    named.extend(refs(&p.title).into_iter().filter(|r| !r.starts_with('#')));
    named.dedup();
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
        refs: named,
        assignee: Some(p.author.display_name.clone()),
        mine,
        asks_review: !merged && !mine && !p.is_draft && waits,
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::HostConfig;
    use ide_azure_devops::{AdoIdentity, AdoReviewer};
    use serde_json::json;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    const NAMED: &str = "version = 1\n\n[jira]\nbase_url = \"https://jira.example.org\"\nproject = \"CRT\"\n";

    fn issue(key: &str, summary: &str, assignee: &str) -> Value {
        json!({ "key": key, "fields": {
            "summary": summary,
            "status": { "name": "In Progress", "statusCategory": { "key": "indeterminate" } },
            "issuetype": { "name": "Bug" },
            "assignee": { "displayName": assignee },
            "updated": "2026-12-14T10:00:00.000+0000",
        }})
    }

    /// A Jira site on this computer: the person's tickets, those they follow and the count.
    async fn site(assigned: Vec<Value>, following: Vec<Value>, open: u32) -> JiraSite {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let site = JiraSite::parse(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                let mut asked = Vec::new();
                let mut part = [0; 4096];
                while !asked.windows(4).any(|end| end == b"\r\n\r\n") {
                    match stream.read(&mut part).await {
                        Ok(read) if read > 0 => asked.extend_from_slice(&part[..read]),
                        _ => break,
                    }
                }
                let asked = String::from_utf8_lossy(&asked).into_owned();
                let line = asked.lines().next().unwrap_or_default();
                let (issues, total) = if line.contains("watcher") {
                    (following.clone(), following.len() as u32)
                } else if line.contains("currentUser") {
                    (assigned.clone(), assigned.len() as u32)
                } else {
                    (Vec::new(), open)
                };
                let body = json!({ "startAt": 0, "total": total, "issues": issues }).to_string();
                let head = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close";
                let answer = format!("{head}\r\nContent-Length: {}\r\n\r\n{body}", body.len());
                let _ = stream.write_all(answer.as_bytes()).await;
            }
        });
        site
    }

    #[tokio::test]
    async fn without_a_workflow_file_the_tickets_come_from_the_persons_own_site() {
        let assigned = vec![
            issue("CRT-733", "Refuse orders after closing", "Ida Holm"),
            issue("HR-12", "Plan the holidays", "Ida Holm"),
        ];
        let following = vec![issue("CRT-806", "Show the queue", "Noor Bakr")];
        let site = site(assigned, following, 31).await;
        let client = JiraClient::new(site.clone(), ide_jira::Auth::only_pat("made-up".into()));
        let read = own_site(&client, &["CRT-1".into()], &CancellationToken::new()).await.unwrap();
        let Read::Tickets { tickets, total, .. } = read else { panic!("{read:?}") };
        let seen: Vec<_> = tickets.iter().map(|t| (t.label.as_str(), t.mine, t.column)).collect();
        let building = Some(TaskState::Building);
        assert_eq!(seen, [("CRT-733", true, building), ("CRT-806", false, building)], "other work stays out");
        assert_eq!(total, Some(31));
        assert_eq!(tickets[0].url, Some(site.browse_url("CRT-733")));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_workflow_files_site_wins_over_the_persons_own() {
        ide_ssh::secrets::testing::use_memory_store();
        let dir = tempfile::tempdir().unwrap();
        let base = ide_core::canonicalize(dir.path()).unwrap();
        let root = base.join("orders");
        std::fs::create_dir(&root).unwrap();
        let config = HostConfig { local_data_dir: base.join("local"), ..HostConfig::for_test(&base) };
        let host = Arc::new(Host::new(config));
        host.open_project("main", &root).unwrap();
        let cancel = CancellationToken::new();
        let keys = ["CRT-733".to_owned()];

        assert_eq!(jira_site(&host, "main").await.unwrap(), None);
        let read = jira(&host, "main", &root, &keys, &cancel).await.unwrap();
        assert_eq!(read, Read::NotUsed("No Jira site is set for this project".into()));

        host.jira_pats.set("tickets.example.org", "made-up").unwrap();
        assert_eq!(jira_site(&host, "main").await.unwrap(), Some(SiteSource::Saved));
        let read = jira(&host, "main", &root, &[], &cancel).await.unwrap();
        assert!(matches!(read, Read::NotUsed(_)), "nothing says that the project uses it: {read:?}");

        std::fs::create_dir_all(root.join(".openidea")).unwrap();
        std::fs::write(root.join(workflow::FILE), NAMED).unwrap();
        assert_eq!(jira_site(&host, "main").await.unwrap(), Some(SiteSource::Workflow));
        let client = crate::ops::jira::client_for(&host, Some("main"), None).await.unwrap();
        assert_eq!(client.site().base_url(), "https://jira.example.org");
        host.close_project("main");
    }

    #[test]
    fn a_branch_names_its_ticket() {
        assert_eq!(branch_keys("feature/CRT-815-allergens"), ["CRT-815"]);
        assert_eq!(branch_keys("refs/remotes/origin/CRT-806"), ["CRT-806"]);
        assert!(branch_keys("staff-view").is_empty() && branch_keys("release-2").is_empty());
    }

    #[test]
    fn the_project_most_tickets_are_in_is_the_projects_own() {
        assert_eq!(main_project(["OPS-1", "CRT-1", "CRT-2"].into_iter()), Some("CRT"));
        assert_eq!(main_project(["#12"].into_iter()), None);
    }

    #[test]
    fn github_issues_and_pull_requests_become_tickets() {
        let issue = github_ticket(
            &json!({
            "number": 27, "title": "Booking form", "state": "closed", "state_reason": "not_planned",
            "html_url": "https://github.com/a/b/issues/27", "created_at": "2026-12-01T10:00:00Z",
            "updated_at": "2026-12-02T10:00:00Z", "body": "- [ ] Narrow screens\n- [x] Date", "labels": [{"name": "bug"}],
                "assignees": [{"login": "sam-okoro"}], "comments": 2,
            }),
            None,
            Some("ida-holm"),
        );
        assert_eq!((issue.assignee.as_deref(), issue.mine, issue.comments), (Some("sam-okoro"), false, Some(2)));
        assert_eq!((issue.label.as_str(), issue.open, issue.done), ("#27", false, false));
        assert_eq!((issue.asks, issue.labels), (vec!["Narrow screens".to_owned()], vec!["bug".to_owned()]));
        assert!(issue.created_ms > 0.0 && issue.merged.is_none());

        let merged = json!({
            "number": 30, "title": "Form (TFT-3)", "state": "closed", "body": "Closes #27",
            "pull_request": {"merged_at": "2026-12-02T10:00:00Z"}, "user": {"login": "ida-holm"},
        });
        let pull = github_ticket(&merged, None, Some("Ida-Holm"));
        assert!(pull.mine && !pull.asks_review);
        assert_eq!((pull.merged, pull.done, pull.refs), (Some(true), true, vec!["#27".to_owned(), "TFT-3".to_owned()]));

        let waits = json!({
            "number": 31, "title": "Show allergens", "state": "open", "pull_request": {}, "user": {"login": "noor-bakr"},
        });
        let details = json!({
            "number": 31, "requested_reviewers": [{"login": "ida-holm"}], "head": {"ref": "allergens", "sha": "a1b2c3"},
        });
        let pull = github_ticket(&waits, Some(&details), Some("ida-holm"));
        assert_eq!((pull.assignee.as_deref(), pull.mine, pull.asks_review), (Some("noor-bakr"), false, true));
        assert_eq!((pull.branch.as_deref(), pull.commit.as_deref()), (Some("allergens"), Some("a1b2c3")));
        assert!(!github_ticket(&waits, Some(&details), None).asks_review, "nobody is signed in");
    }

    fn identity(id: &str, name: &str) -> AdoIdentity {
        AdoIdentity { id: id.into(), display_name: name.into(), unique_name: String::new() }
    }

    fn azure_request(author: AdoIdentity) -> AdoPrSummary {
        AdoPrSummary {
            id: 8790,
            title: "Show allergens on the menu".into(),
            author,
            source_branch: "feature/CRT-815-allergens".into(),
            target_branch: "main".into(),
            status: AdoPrStatus::Active,
            is_draft: false,
            merge_status: None,
            created_at: "2026-12-14T10:00:00Z".into(),
            closed_at: None,
            reviewers: vec![AdoReviewer {
                identity: identity("ida", "Ida Holm"),
                vote: 0,
                is_required: true,
                is_container: false,
                has_declined: false,
            }],
            labels: Vec::new(),
            web_url: "https://dev.azure.com/example/orders/_git/orders/pullrequest/8790".into(),
        }
    }

    #[test]
    fn a_pull_request_says_whose_it_is_and_who_has_to_look() {
        let others = azure_pull(&azure_request(identity("noor", "Noor Bakr")), "ida");
        assert_eq!((others.assignee.as_deref(), others.mine, others.asks_review), (Some("Noor Bakr"), false, true));
        assert_eq!((others.label.as_str(), others.refs), ("PR 8790", vec!["CRT-815".to_owned()]));
        let own = azure_pull(&azure_request(identity("ida", "Ida Holm")), "ida");
        assert!(own.mine && !own.asks_review);
    }

    #[test]
    fn a_ticket_is_the_same_as_on_the_board() {
        let board = |kind, key: &str, status: &str, state, assignee: Option<&str>| MirroredTicket {
            title: "Refuse orders after closing".into(),
            url: format!("https://jira.example.org/browse/{key}"),
            state,
            mirror: Mirror {
                kind,
                key: key.into(),
                status: status.into(),
                category: None,
                issue_type: Some("Bug".into()),
                assignee: assignee.map(Into::into),
                updated: Some("2026-12-14T10:00:00.000+0000".into()),
                pull_requests: Vec::new(),
                comments: Some(1),
                gone: false,
            },
            last_comment: Some(("Ida Holm".into(), "When does it open again?".into())),
        };
        let own = jira_ticket(&board(MirrorKind::Assigned, "CRT-733", "To Do", TaskState::Planned, Some("Sam Okoro")));
        assert_eq!(
            (own.label.as_str(), own.state.as_str(), own.column),
            ("CRT-733", "To Do", Some(TaskState::Planned))
        );
        assert!(own.mine && own.open && !own.done && own.updated_ms > 0.0);
        assert_eq!((own.comments, own.comment_by.as_deref()), (Some(1), Some("Ida Holm")));

        let followed =
            jira_ticket(&board(MirrorKind::Following, "CRT-806", "In Progress", TaskState::Building, Some("Ida Holm")));
        assert_eq!((followed.mine, followed.assignee.as_deref()), (false, Some("Ida Holm")));
        let given_up = jira_ticket(&board(MirrorKind::Assigned, "CRT-1", "Cancelled", TaskState::Done, None));
        assert!(!given_up.open && !given_up.done, "given up is not finished");
    }
}
