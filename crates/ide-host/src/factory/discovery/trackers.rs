//! Tickets of the trackers the person has already connected. Everything here only reads.

use super::look;
use crate::Host;
use crate::factory::made::{self, MadeSite};
use crate::factory::{mirror, review};
use crate::ops::jira::SiteSource;
use ide_agent::automation::parse_iso_timestamp_ms;
use ide_azure_devops::api::{self, PrRole};
use ide_azure_devops::{
    AdoAvailability, AdoClient, AdoCommentKind, AdoIdentity, AdoPrStatus, AdoPrSummary, AdoRepoRef, AdoThread,
    AdoThreadStatus, AdoWorkItem,
};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::engine::mirror::MirroredTicket;
use ide_factory::setup::{OFFERED, TicketFact, Tie, closes, refs, scrub, short};
use ide_factory::{MirrorKind, Setup, SetupFile, TaskState};
use ide_github::GhApiRequest;
use ide_jira::{JiraClient, JiraSite, is_issue_key};
use ide_workspace::workflow::{self, Workflow};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::sync::Arc;

/// The newest pull requests of each of the four lists asked for.
const MOST_ADO_PULLS: u32 = 50;
const MOST_ADO_ITEMS: usize = 40;
/// Jira projects that are looked up when none of the person's tickets is in one of them.
const MOST_LOOKED_UP: usize = 5;
/// The person's own open pull requests whose comments are read.
pub(in crate::factory) const MOST_OWN_PULLS: usize = 20;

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

/// Finished tickets are read this far back.
const CLOSED_MS: f64 = 30.0 * 86_400_000.0;
/// The most GitHub gives in one answer; the person's own newest are enough.
const MOST_FOUND: usize = 100;

/// The tickets, and who the person is there when that is known.
pub(super) fn github(root: &Path, cancel: &CancellationToken) -> IdeResult<(Read, Option<String>)> {
    // `origin`'s, on purpose: `gh` alone would pick `upstream` in a fork.
    let Some((server, repo)) = look::github_repository(&look::origin(root)) else {
        return Ok((Read::NotUsed("The project is not on GitHub".into()), None));
    };
    if ide_github::gh_executable().is_none() {
        let why = "GitHub's command line tool (gh) is not installed here";
        return Ok((Read::NotSignedIn(why.into()), None));
    }
    let host = (server != "github.com").then_some(server);
    let login = match ide_github::login(root, host.as_deref()) {
        Ok(login) => login,
        Err(e) if e.kind == ErrorKind::Cancelled => return Err(e),
        Err(e) => return Ok((Read::Failed(short(&e.message, 200)), None)),
    };
    let read = read_github(&repo, login.as_deref(), super::now_ms(), cancel, |endpoint| {
        let request = GhApiRequest {
            method: "GET".into(),
            endpoint: endpoint.into(),
            body: None,
            paginate: false,
            host: host.clone(),
        };
        let text = ide_github::api(root, &request)?;
        serde_json::from_str(&text).map_err(|e| IdeError::internal(format!("GitHub's answer: {e}")))
    })?;
    Ok((read, login))
}

/// The searches for the tickets of `me` in `repo`, the last one for reviews they were asked for.
/// `involves` is who opened it, has it, is mentioned or commented. One search can't say all of it:
/// `involves` leaves out a requested review, and only closed tickets have to be recent. Each is one
/// page at most.
fn searches(repo: &str, me: &str, now_ms: f64) -> [String; 3] {
    let since = ide_factory::limits::day(now_ms - CLOSED_MS);
    [
        format!("involves:{me}+is:open"),
        format!("involves:{me}+is:closed+updated:%3E%3D{since}"),
        format!("review-requested:{me}+is:pr+is:open"),
    ]
    .map(|what| format!("search/issues?q=repo:{repo}+{what}&sort=updated&order=desc&per_page={MOST_FOUND}"))
}

/// `ask` gets one endpoint of GitHub's API.
fn read_github(
    repo: &str,
    login: Option<&str>,
    now_ms: f64,
    cancel: &CancellationToken,
    ask: impl Fn(&str) -> IdeResult<Value>,
) -> IdeResult<Read> {
    // Nobody's tickets can be told from the others', so nothing is asked for.
    let Some(me) = login else { return Ok(Read::NotSignedIn("Not signed in to GitHub here".into())) };
    let mut found: Vec<(Value, bool)> = Vec::new();
    let mut cut = false;
    for (n, search) in searches(repo, me, now_ms).iter().enumerate() {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let mut answer = match ask(search) {
            Ok(answer) => answer,
            Err(e) if e.kind == ErrorKind::Cancelled => return Err(e),
            // Half of them would read as if the others were gone.
            Err(e) => return Ok(Read::Failed(short(&e.message, 200))),
        };
        let Some(items) = answer.get_mut("items").and_then(Value::as_array_mut).map(std::mem::take) else {
            return Ok(Read::Failed("GitHub's answer has no list of tickets".into()));
        };
        // GitHub gives up on a slow search and answers with what it had.
        cut |= items.len() >= MOST_FOUND || answer["incomplete_results"] == true;
        let asked = n == 2;
        for item in items {
            match found.iter_mut().find(|(known, _)| known["number"] == item["number"]) {
                Some((_, known)) => *known |= asked,
                None => found.push((item, asked)),
            }
        }
    }
    let mut tickets = Vec::new();
    let mut looked_up = 0;
    for (item, asked) in &found {
        let mut ticket = github_ticket(item, None, me, *asked);
        // A search says nothing of the branch, which only their own open ones need.
        if ticket.merged == Some(false) && ticket.open && ticket.mine && looked_up < MOST_OWN_PULLS {
            if cancel.is_cancelled() {
                return Err(IdeError::cancelled());
            }
            looked_up += 1;
            match ask(&format!("repos/{repo}/pulls/{}", item["number"])) {
                Ok(details) => ticket = github_ticket(item, Some(&details), me, *asked),
                Err(e) if e.kind == ErrorKind::Cancelled => return Err(e),
                Err(e) => tracing::info!("setup: reading {} of GitHub: {}", ticket.label, e.message),
            }
        }
        tickets.push(ticket);
    }
    Ok(Read::Tickets { tickets, cut, total: None })
}

/// `i`: an issue or pull request from a search for those of `me`. `details`: the same pull request
/// by itself, which has its branch. `asked`: it waits for the review of `me`.
fn github_ticket(i: &Value, details: Option<&Value>, me: &str, asked: bool) -> TicketFact {
    let open = i["state"] == "open";
    let body = i["body"].as_str().unwrap_or_default();
    let title = i["title"].as_str().unwrap_or_default();
    let pull = i["pull_request"].is_object();
    let merged = pull.then(|| i.pointer("/pull_request/merged_at").is_some_and(|m| !m.is_null()));
    let is_me = |login: &str| me.eq_ignore_ascii_case(login);
    let logins = |of: Option<&Value>| -> Vec<String> {
        let all = of.and_then(Value::as_array).into_iter().flatten();
        all.filter_map(|p| p["login"].as_str()).map(str::to_owned).collect()
    };
    let author = i.pointer("/user/login").and_then(Value::as_str).map(str::to_owned);
    let assignees = logins(i.get("assignees"));
    let opened = author.as_deref().is_some_and(is_me);
    let assigned = assignees.iter().any(|p| is_me(p));
    let mut ties: Vec<Tie> = [(assigned, Tie::Assigned), (opened, Tie::Author), (asked, Tie::Reviewer)]
        .into_iter()
        .filter_map(|(yes, tie)| yes.then_some(tie))
        .collect();
    if ties.is_empty() {
        // It was found for them, so they are mentioned or commented.
        ties.push(Tie::Involved);
    }
    let mine = if pull { opened } else { assigned };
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
        assignee: if pull { author } else { assignees.into_iter().next() },
        mine,
        ties,
        comments: i["comments"].as_u64().map(|n| n as u32),
        asks_review: pull && open && !mine && asked,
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

/// Where the project's Jira site comes from: its workflow file, else the person's settings.
pub(super) async fn jira_site(host: &Host, window: &str) -> IdeResult<Option<SiteSource>> {
    Ok(crate::ops::jira::site_for(host, Some(window), None).await?.map(|(_, from)| from))
}

/// The tickets the board shows, read the way the board reads them. `keys`: tickets the project
/// names. A site from the person's settings has the tickets of all their work, and only those of
/// the Jira projects in `keys` belong here. Without any it is only offered, and nothing is asked of
/// it, unless the person `added` it: then without keys all their tickets there belong here.
pub(super) async fn jira(
    host: &Arc<Host>,
    window: &str,
    root: &Path,
    keys: &[String],
    added: bool,
    cancel: &CancellationToken,
) -> IdeResult<Read> {
    let not_used = || Read::NotUsed("No Jira site is set for this project".into());
    let Some(from) = jira_site(host, window).await? else { return Ok(not_used()) };
    let own = from != SiteSource::Workflow;
    let status = crate::ops::jira::jira_auth_status(host, window, None).await?;
    if !status.pat_saved && !status.env_pat {
        return Ok(Read::NotSignedIn("Not signed in to Jira here".into()));
    }
    if own && !added && !keys.iter().any(|k| is_issue_key(k)) {
        return Ok(Read::NotUsed(OFFERED.into()));
    }
    let read = async {
        if own {
            let client = crate::ops::jira::client_for(host, Some(window), None).await?;
            return own_site(&client, keys, added, cancel).await;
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

/// The board's lists from the site of the person's settings, without the tickets of other work. A
/// site that has none of the projects in `keys` is not the one they name.
async fn own_site(client: &JiraClient, keys: &[String], added: bool, cancel: &CancellationToken) -> IdeResult<Read> {
    let projects: BTreeSet<&str> = keys.iter().filter_map(|k| project_of(k)).collect();
    let assigned = ide_jira::api::search_commented(client, mirror::ASSIGNED, mirror::MOST, cancel).await?;
    // As on the board, a site that refuses this one still shows the person's own.
    let following =
        ide_jira::api::search_commented(client, mirror::FOLLOWING, mirror::MOST, cancel).await.unwrap_or_default();
    let mut tickets: Vec<TicketFact> = Vec::new();
    for (issues, kind) in [(assigned, MirrorKind::Assigned), (following, MirrorKind::Following)] {
        for issue in issues {
            let here = projects.is_empty() || project_of(&issue.key).is_some_and(|p| projects.contains(p));
            if here && !tickets.iter().any(|t| t.label == issue.key) {
                tickets.push(jira_ticket(&mirror::ticket(&issue, kind, None, &[])));
            }
        }
    }
    let total = match main_project(tickets.iter().map(|t| t.label.as_str())) {
        Some(project) => open_in_project(client, project, cancel).await,
        // Perhaps none is theirs, or the keys are of another site or made up.
        None => {
            let mut total = None;
            for project in projects.iter().take(MOST_LOOKED_UP) {
                total = open_in_project(client, project, cancel).await;
                if total.is_some() {
                    break;
                }
            }
            if total.is_none() && !added {
                return Ok(Read::NotUsed(OFFERED.into()));
            }
            total
        }
    };
    Ok(Read::Tickets { tickets, cut: false, total })
}

/// `ORD` of `ORD-733`.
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

/// Jira keys in the name of a branch, such as `feature/ORD-815-allergens`.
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
        ties: vec![if t.mirror.kind == MirrorKind::Assigned { Tie::Assigned } else { Tie::Following }],
        column: Some(t.state),
        comments: t.mirror.comments,
        comment_by,
        comment,
        ..Default::default()
    }
}

// ---------------------------------------------------------------------------------------------
// Azure DevOps

/// The person's pull requests, those they review and the work items these name; no other work items.
pub(super) async fn azure(host: &Arc<Host>, window: &str, root: &Path, cancel: &CancellationToken) -> IdeResult<Read> {
    use crate::ops::azure_devops as ado;
    if ado::ado_detect(host, window).await?.is_empty() {
        return Ok(Read::NotUsed("The project is not on Azure DevOps".into()));
    }
    let me = match ado::ado_connect(host, window, None).await? {
        AdoAvailability::Ready { connection } => connection.me,
        AdoAvailability::NoRemote => return Ok(Read::NotUsed("The project is not on Azure DevOps".into())),
        AdoAvailability::NoAuth { .. } | AdoAvailability::Unauthorized { .. } => {
            return Ok(Read::NotSignedIn("Not signed in to Azure DevOps here".into()));
        }
        AdoAvailability::Error { message } => return Ok(Read::Failed(short(&message, 200))),
    };
    let read = async {
        let (host, root) = (host.clone(), root.to_path_buf());
        let (client, repo) = crate::factory::blocking(move || review::ado(&host, &root)).await?;
        read_azure(&client, &repo, &me, cancel).await
    };
    match read.await {
        Err(e) if e.kind != ErrorKind::Cancelled => Ok(Read::Failed(short(&e.message, 200))),
        read => read,
    }
}

async fn read_azure(
    client: &AdoClient,
    repo: &AdoRepoRef,
    me: &AdoIdentity,
    cancel: &CancellationToken,
) -> IdeResult<Read> {
    let mut pulls: Vec<(AdoPrSummary, Vec<Tie>)> = Vec::new();
    let mut cut = false;
    for completed in [false, true] {
        for (role, tie) in [(PrRole::Author, Tie::Author), (PrRole::Reviewer, Tie::Reviewer)] {
            let found = api::pr_list_of_me(client, repo, role, completed, MOST_ADO_PULLS, cancel).await?;
            cut |= found.len() as u32 >= MOST_ADO_PULLS;
            for pull in found {
                match pulls.iter_mut().find(|(known, _)| known.id == pull.id) {
                    Some((_, ties)) => ties.push(tie),
                    None => pulls.push((pull, vec![tie])),
                }
            }
        }
    }
    let mut tickets: Vec<TicketFact> = Vec::new();
    for (n, (pull, ties)) in pulls.into_iter().enumerate() {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let mut ticket = TicketFact { ties, ..azure_pull(&pull, &me.id) };
        if n < MOST_ADO_ITEMS {
            for item in api::pr_work_items(client, repo, pull.id, cancel).await.unwrap_or_default() {
                let label = format!("#{}", item.id);
                ticket.refs.push(label.clone());
                if item.title.is_empty() || tickets.iter().any(|t| t.label == label) {
                    continue;
                }
                let item =
                    TicketFact { created_ms: ticket.created_ms, updated_ms: ticket.updated_ms, ..azure_item(item, me) };
                if item.is_related() {
                    tickets.push(item);
                }
            }
        } else {
            cut = true;
        }
        tickets.push(ticket);
    }
    let own = tickets.iter_mut().filter(|t| t.merged == Some(false) && t.mine).take(MOST_OWN_PULLS);
    if let Err(e) = own_pulls(client, repo, own, &me.id, cancel).await {
        if e.kind == ErrorKind::Cancelled {
            return Err(e);
        }
        tracing::info!("setup: reading the comments on the person's pull requests: {}", e.message);
    }
    Ok(Read::Tickets { tickets, cut, total: None })
}

/// A work item, with whose it is. It has no dates of its own.
fn azure_item(item: AdoWorkItem, me: &AdoIdentity) -> TicketFact {
    // Work items and pull requests may know the same person by different ids.
    let is_me = |who: &AdoIdentity| {
        let same_name = !me.unique_name.is_empty() && who.unique_name.eq_ignore_ascii_case(&me.unique_name);
        same_name || (!me.id.is_empty() && who.id == me.id)
    };
    let mine = item.assigned_to.as_ref().is_some_and(is_me);
    let opened = item.created_by.as_ref().is_some_and(is_me);
    let state = item.state.to_lowercase();
    let done = matches!(state.as_str(), "done" | "closed" | "completed" | "resolved");
    TicketFact {
        provider: "Azure DevOps".into(),
        label: format!("#{}", item.id),
        title: short(&item.title, 200),
        open: !done && state != "removed",
        done,
        state: item.state,
        url: Some(item.web_url),
        labels: vec![item.kind],
        assignee: item.assigned_to.map(|who| who.display_name),
        mine,
        ties: [(mine, Tie::Assigned), (opened, Tie::Author)]
            .into_iter()
            .filter_map(|(yes, tie)| yes.then_some(tie))
            .collect(),
        ..Default::default()
    }
}

/// The newest commit of the person's open pull requests, and what still waits for an answer there.
async fn own_pulls(
    client: &AdoClient,
    repo: &AdoRepoRef,
    pulls: impl Iterator<Item = &mut TicketFact>,
    me: &str,
    cancel: &CancellationToken,
) -> IdeResult<()> {
    for pull in pulls {
        let Some(id) = pull.label.strip_prefix("PR ").and_then(|id| id.parse().ok()) else { continue };
        pull.commit = api::pr_get(client, repo, id, cancel).await?.source_commit;
        pull.threads = unanswered(&api::pr_threads(client, repo, id, None, cancel).await?, me);
    }
    Ok(())
}

/// Open threads in which somebody else spoke last.
pub(in crate::factory) fn unanswered(threads: &[AdoThread], me: &str) -> u32 {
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
    use ide_azure_devops::AdoReviewer;
    use ide_factory::Mirror;
    use serde_json::json;
    use std::cell::RefCell;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    const NAMED: &str = "version = 1\n\n[jira]\nbase_url = \"https://jira.example.org\"\nproject = \"ORD\"\n";

    fn issue(key: &str, summary: &str, assignee: &str) -> Value {
        json!({ "key": key, "fields": {
            "summary": summary,
            "status": { "name": "In Progress", "statusCategory": { "key": "indeterminate" } },
            "issuetype": { "name": "Bug" },
            "assignee": { "displayName": assignee },
            "updated": "2026-12-14T10:00:00.000+0000",
        }})
    }

    /// A Jira site on this computer: the person's tickets, those they follow and the count of the
    /// project; `None`: it has no such project.
    async fn site(assigned: Vec<Value>, following: Vec<Value>, open: Option<u32>) -> JiraSite {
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
                    (Vec::new(), open.unwrap_or(0))
                };
                let is_count = !line.contains("watcher") && !line.contains("currentUser");
                let status = if is_count && open.is_none() { "400 Bad Request" } else { "200 OK" };
                let body = json!({ "startAt": 0, "total": total, "issues": issues }).to_string();
                let head = format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nConnection: close");
                let answer = format!("{head}\r\nContent-Length: {}\r\n\r\n{body}", body.len());
                let _ = stream.write_all(answer.as_bytes()).await;
            }
        });
        site
    }

    #[tokio::test]
    async fn without_a_workflow_file_the_tickets_come_from_the_persons_own_site() {
        let assigned = vec![
            issue("ORD-733", "Refuse orders after closing", "Ida Holm"),
            issue("HR-12", "Plan the holidays", "Ida Holm"),
        ];
        let following = vec![issue("ORD-806", "Show the queue", "Noor Bakr")];
        let site = site(assigned, following, Some(31)).await;
        let client = JiraClient::new(site.clone(), ide_jira::Auth::only_pat("made-up".into()));
        let read = own_site(&client, &["ORD-1".into()], false, &CancellationToken::new()).await.unwrap();
        let Read::Tickets { tickets, total, .. } = read else { panic!("{read:?}") };
        let seen: Vec<_> = tickets.iter().map(|t| (t.label.as_str(), t.mine, t.column)).collect();
        let building = Some(TaskState::Building);
        assert_eq!(seen, [("ORD-733", true, building), ("ORD-806", false, building)], "other work stays out");
        assert_eq!(total, Some(31));
        assert_eq!(tickets[0].url, Some(site.browse_url("ORD-733")));

        // Added by the person, and nothing names a project of it.
        let read = own_site(&client, &[], true, &CancellationToken::new()).await.unwrap();
        let Read::Tickets { tickets, .. } = read else { panic!("{read:?}") };
        assert_eq!(tickets.len(), 3, "all of theirs");
    }

    #[tokio::test]
    async fn a_site_without_the_named_project_is_only_offered() {
        // It answers no search about a project it does not have.
        let site = site(vec![issue("HR-12", "Plan the holidays", "Ida Holm")], Vec::new(), None).await;
        let client = JiraClient::new(site, ide_jira::Auth::only_pat("made-up".into()));
        let read = own_site(&client, &["ORD-123".into()], false, &CancellationToken::new()).await.unwrap();
        assert_eq!(read, Read::NotUsed(OFFERED.into()));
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
        let keys = ["ORD-733".to_owned()];

        assert_eq!(jira_site(&host, "main").await.unwrap(), None);
        let read = jira(&host, "main", &root, &keys, false, &cancel).await.unwrap();
        assert_eq!(read, Read::NotUsed("No Jira site is set for this project".into()));

        host.jira_pats.set("tickets.example.org", "made-up").unwrap();
        assert_eq!(jira_site(&host, "main").await.unwrap(), Some(SiteSource::Saved));
        let read = jira(&host, "main", &root, &[], false, &cancel).await.unwrap();
        assert_eq!(read, Read::NotUsed(OFFERED.into()), "nothing says that the project uses it");

        std::fs::create_dir_all(root.join(".openidea")).unwrap();
        std::fs::write(root.join(workflow::FILE), NAMED).unwrap();
        assert_eq!(jira_site(&host, "main").await.unwrap(), Some(SiteSource::Workflow));
        let client = crate::ops::jira::client_for(&host, Some("main"), None).await.unwrap();
        assert_eq!(client.site().base_url(), "https://jira.example.org");
        host.close_project("main");
    }

    #[test]
    fn a_branch_names_its_ticket() {
        assert_eq!(branch_keys("feature/ORD-815-allergens"), ["ORD-815"]);
        assert_eq!(branch_keys("refs/remotes/origin/ORD-806"), ["ORD-806"]);
        for name in ["staff-view", "release-2", "fix-22", "pr-18", "layout-418", "feature/gaps-24"] {
            assert!(branch_keys(name).is_empty(), "{name}");
        }
    }

    #[test]
    fn the_project_most_tickets_are_in_is_the_projects_own() {
        assert_eq!(main_project(["OPS-1", "ORD-1", "ORD-2"].into_iter()), Some("ORD"));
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
            "ida-holm",
            false,
        );
        assert_eq!((issue.assignee.as_deref(), issue.mine, issue.comments), (Some("sam-okoro"), false, Some(2)));
        assert_eq!(issue.ties, [Tie::Involved], "the search found it for them");
        assert_eq!((issue.label.as_str(), issue.open, issue.done), ("#27", false, false));
        assert_eq!((issue.asks, issue.labels), (vec!["Narrow screens".to_owned()], vec!["bug".to_owned()]));
        assert!(issue.created_ms > 0.0 && issue.merged.is_none());

        let merged = json!({
            "number": 30, "title": "Form (TFT-3)", "state": "closed", "body": "Closes #27",
            "pull_request": {"merged_at": "2026-12-02T10:00:00Z"}, "user": {"login": "ida-holm"},
        });
        let pull = github_ticket(&merged, None, "Ida-Holm", false);
        assert!(pull.mine && !pull.asks_review);
        assert_eq!(pull.ties, [Tie::Author]);
        assert_eq!((pull.merged, pull.done, pull.refs), (Some(true), true, vec!["#27".to_owned(), "TFT-3".to_owned()]));

        let waits = json!({
            "number": 31, "title": "Show allergens", "state": "open", "pull_request": {}, "user": {"login": "noor-bakr"},
        });
        let details = json!({ "number": 31, "head": {"ref": "allergens", "sha": "a1b2c3"} });
        let pull = github_ticket(&waits, Some(&details), "ida-holm", true);
        assert_eq!(pull.ties, [Tie::Reviewer]);
        assert_eq!((pull.assignee.as_deref(), pull.mine, pull.asks_review), (Some("noor-bakr"), false, true));
        assert_eq!((pull.branch.as_deref(), pull.commit.as_deref()), (Some("allergens"), Some("a1b2c3")));
        assert!(!github_ticket(&waits, Some(&details), "ida-holm", false).asks_review, "nobody asked them");
    }

    #[test]
    fn github_is_asked_only_for_the_persons_own() {
        // 28 December 2026, 12:00 UTC.
        let now = parse_iso_timestamp_ms("2026-12-28T12:00:00Z").unwrap();
        let since = ide_factory::limits::day(now - CLOSED_MS);
        let rest = "&sort=updated&order=desc&per_page=100";
        let expected = [
            format!("search/issues?q=repo:ida/orders+involves:noor+is:open{rest}"),
            format!("search/issues?q=repo:ida/orders+involves:noor+is:closed+updated:%3E%3D{since}{rest}"),
            format!("search/issues?q=repo:ida/orders+review-requested:noor+is:pr+is:open{rest}"),
        ];
        assert_eq!(searches("ida/orders", "noor", now), expected);

        let pull = |number: u32, author: &str| {
            json!({
                "number": number, "title": "Show allergens", "state": "open", "pull_request": {},
                "user": {"login": author},
            })
        };
        let asked = RefCell::new(Vec::new());
        let cancel = CancellationToken::new();
        let read = read_github("ida/orders", Some("noor"), now, &cancel, |endpoint| {
            let n = asked.borrow().len();
            asked.borrow_mut().push(endpoint.to_owned());
            Ok(match n {
                0 => json!({ "total_count": 2, "items": [pull(12, "noor"), pull(31, "ida-holm")] }),
                1 => json!({ "total_count": 0, "items": [] }),
                2 => json!({ "total_count": 2, "items": [pull(31, "ida-holm"), pull(32, "ida-holm")] }),
                _ => json!({ "number": 12, "head": {"ref": "allergens", "sha": "a1b2c3"} }),
            })
        });
        let Read::Tickets { tickets, cut, total } = read.unwrap() else { panic!("no tickets") };
        let seen: Vec<_> = tickets.iter().map(|t| (t.label.as_str(), t.asks_review, t.branch.as_deref())).collect();
        assert_eq!(seen, [("#12", false, Some("allergens")), ("#31", true, None), ("#32", true, None)]);
        assert_eq!((cut, total), (false, None));
        let asked = asked.into_inner();
        assert_eq!(asked[..3], expected);
        assert_eq!(asked[3..], ["repos/ida/orders/pulls/12"], "only their own is looked up");
    }

    #[test]
    fn github_is_asked_nothing_without_a_sign_in() {
        let cancel = CancellationToken::new();
        let nothing = |endpoint: &str| -> IdeResult<Value> { panic!("asked for {endpoint}") };
        let read = read_github("ida/orders", None, 0.0, &cancel, nothing).unwrap();
        assert_eq!(read, Read::NotSignedIn("Not signed in to GitHub here".into()));
        let failed = |_: &str| Err(IdeError::internal("HTTP 403"));
        let read = read_github("ida/orders", Some("noor"), 0.0, &cancel, failed).unwrap();
        assert_eq!(read, Read::Failed("HTTP 403".into()));
    }

    #[test]
    fn a_search_that_finds_nothing_is_an_answer_and_one_github_gave_up_on_is_cut() {
        for incomplete in [false, true] {
            let answer = json!({
                "total_count": 0, "incomplete_results": incomplete, "search_type": "lexical", "items": []
            });
            let cancel = CancellationToken::new();
            let read = read_github("ida/orders", Some("noor"), 0.0, &cancel, |_| Ok(answer.clone())).unwrap();
            assert_eq!(read, Read::Tickets { tickets: vec![], cut: incomplete, total: None });
        }
    }

    #[test]
    fn a_work_item_says_whose_it_is() {
        let me = AdoIdentity { unique_name: "ida@example.com".into(), ..identity("ida", "Ida Holm") };
        let item = |assigned_to: Option<AdoIdentity>, created_by: Option<AdoIdentity>| {
            let item = AdoWorkItem {
                id: 9,
                title: "Store the round".into(),
                kind: "User Story".into(),
                state: "Closed".into(),
                web_url: "https://dev.azure.com/example/orders/_workitems/edit/9".into(),
                assigned_to,
                created_by,
            };
            azure_item(item, &me)
        };
        // Another id, the same sign-in name.
        let same = AdoIdentity { unique_name: "Ida@Example.com".into(), ..identity("a-9", "Ida Holm") };
        let noor = identity("noor", "Noor Bakr");
        let own = item(Some(same), None);
        assert!(own.mine && own.is_related() && own.done && !own.open);
        let opened = item(Some(noor.clone()), Some(me.clone()));
        assert_eq!((opened.mine, opened.ties), (false, vec![Tie::Author]));
        assert!(!item(Some(noor), None).is_related() && !item(None, None).is_related());
    }

    #[cfg(debug_assertions)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn azure_devops_is_asked_only_for_the_persons_pull_requests() {
        use crate::factory::review::stand_in::{Pr, StandIn};
        let there = StandIn::start("tickets");
        let me = json!({ "id": "me", "displayName": "Ida Holm", "uniqueName": "" });
        let item = |id: u32, title: &str, who: &str| {
            json!({ "id": id, "fields": {
                "System.Title": title, "System.WorkItemType": "Bug", "System.State": "Active",
                "System.AssignedTo": { "id": who, "displayName": who, "uniqueName": "" },
            }})
        };
        there.add(
            "orders",
            Pr {
                author: me.clone(),
                items: vec![item(7, "Refuse late orders", "me"), item(8, "Print receipts", "noor")],
                ..Pr::new(12, "feature/late-orders", "c1")
            },
        );
        there.add("orders", Pr { reviewers: vec![me], ..Pr::new(13, "feature/allergens", "c2") });
        there.add("orders", Pr::new(14, "feature/of-others", "c3"));
        let (client, repo) = (there.client(), there.repo("orders"));
        let cancel = CancellationToken::new();
        let read = read_azure(&client, &repo, &identity("me", "Ida Holm"), &cancel).await.unwrap();
        let Read::Tickets { tickets, .. } = read else { panic!("{read:?}") };
        let seen: Vec<_> = tickets.iter().map(|t| (t.label.as_str(), t.mine)).collect();
        assert_eq!(seen, [("#7", true), ("PR 12", true), ("PR 13", false)]);
        assert_eq!(tickets[1].refs, ["#7", "#8"], "the pull request still names both");
        assert!(tickets[2].asks_review && tickets[2].ties == [Tie::Reviewer]);

        let lists: Vec<String> = there.asked().into_iter().filter(|p| p.contains("/pullrequests?")).collect();
        assert_eq!(lists.len(), 4, "{lists:?}");
        assert!(lists.iter().all(|l| l.contains("creatorId=me") || l.contains("reviewerId=me")), "{lists:?}");
    }

    fn identity(id: &str, name: &str) -> AdoIdentity {
        AdoIdentity { id: id.into(), display_name: name.into(), unique_name: String::new() }
    }

    fn azure_request(author: AdoIdentity) -> AdoPrSummary {
        AdoPrSummary {
            id: 8790,
            title: "Show allergens on the menu".into(),
            author,
            source_branch: "feature/ORD-815-allergens".into(),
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
        assert_eq!((others.label.as_str(), others.refs), ("PR 8790", vec!["ORD-815".to_owned()]));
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
                parent: None,
            },
            last_comment: Some(("Ida Holm".into(), "When does it open again?".into())),
        };
        let own = jira_ticket(&board(MirrorKind::Assigned, "ORD-733", "To Do", TaskState::Planned, Some("Sam Okoro")));
        assert_eq!(
            (own.label.as_str(), own.state.as_str(), own.column),
            ("ORD-733", "To Do", Some(TaskState::Planned))
        );
        assert!(own.mine && own.open && !own.done && own.updated_ms > 0.0);
        assert_eq!((own.comments, own.comment_by.as_deref()), (Some(1), Some("Ida Holm")));

        let followed =
            jira_ticket(&board(MirrorKind::Following, "ORD-806", "In Progress", TaskState::Building, Some("Ida Holm")));
        assert_eq!((followed.mine, followed.assignee.as_deref()), (false, Some("Ida Holm")));
        assert_eq!((own.ties, followed.ties), (vec![Tie::Assigned], vec![Tie::Following]));
        let given_up = jira_ticket(&board(MirrorKind::Assigned, "ORD-1", "Cancelled", TaskState::Done, None));
        assert!(!given_up.open && !given_up.done, "given up is not finished");
    }
}
