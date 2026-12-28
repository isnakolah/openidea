//! Reads the person's Jira tickets and the pull requests that name them, for the board's Jira
//! cards ([`ide_factory::engine::mirror`]). Only a project whose `.openidea/workflow.toml` names a
//! Jira site has them. Nothing here writes to Jira or Azure DevOps.

use super::resources::Places;
use super::review;
use crate::Host;
use ide_azure_devops::{AdoClient, AdoPrQuery, AdoPrScope, AdoPrStatus, AdoPrSummary, AdoRepoRef};
use ide_core::{CancellationToken, IdeResult};
use ide_factory::engine::mirror::{MirroredTicket, MovedTicket, SeenMove, moved_since, moves_seen};
use ide_factory::{Mirror, MirrorKind, MirrorPullRequest, RepositoryId, State, TaskState, TicketMover};
use ide_jira::{JiraActivity, JiraActivityKind, JiraClient, JiraIssueSummary, JiraTransitionOutcome};
use ide_workspace::workflow::Workflow;
use parking_lot::Mutex;
use std::collections::HashMap;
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

/// The recent pull requests of one repository on Azure DevOps.
#[derive(Clone, Debug)]
pub struct Pulls {
    /// `None` is home.
    pub repository: Option<RepositoryId>,
    at: AdoRepoRef,
    /// As they were last read. `None` when that never worked or is not wanted: what the board has of them stays.
    pub all: Option<Vec<AdoPrSummary>>,
}

impl Pulls {
    /// Home's; `None` also when it is not on Azure DevOps.
    pub fn of_home(pulls: &[Pulls]) -> Option<&[AdoPrSummary]> {
        pulls.iter().find(|p| p.repository.is_none())?.all.as_deref()
    }
}

/// What was last read of each repository, so that one that can't be read keeps what it had.
static LAST: Mutex<Option<HashMap<AdoRepoRef, Vec<AdoPrSummary>>>> = Mutex::new(None);

/// The tickets now, or `None` when the project names no Jira site.
pub async fn read(
    host: &Arc<Host>,
    root: &Path,
    prs: &[Pulls],
    cancel: &CancellationToken,
) -> IdeResult<Option<Vec<MirroredTicket>>> {
    let (client, workflow) = review::jira(host, root).await?;
    let Some(workflow) = workflow.filter(|w| w.jira.is_some()) else { return Ok(None) };
    let assigned = ide_jira::api::search_commented(&client, ASSIGNED, MOST, cancel).await?;
    // Following is an extra: a site that refuses the query still shows the person's own.
    let following = ide_jira::api::search_commented(&client, FOLLOWING, MOST, cancel).await.unwrap_or_default();
    let known: Vec<AdoPrSummary> = prs.iter().filter_map(|p| p.all.as_deref()).flatten().cloned().collect();
    let kept = kept(host, root, prs).await;
    let mut out: Vec<MirroredTicket> = Vec::new();
    for (issues, kind) in [(assigned, MirrorKind::Assigned), (following, MirrorKind::Following)] {
        for issue in issues {
            if !out.iter().any(|t| t.mirror.key == issue.key) {
                let mut found = ticket(&issue, kind, Some(&workflow), &known);
                found.mirror.pull_requests.extend(kept.get(&issue.key).into_iter().flatten().cloned());
                out.push(found);
            }
        }
    }
    if let Err(e) = who_moved(host, root, &client, &workflow, &out, cancel).await {
        tracing::info!("factory: reading who moved tickets: {}", e.message);
    }
    Ok(Some(out))
}

/// What the board has, by ticket, of the repositories that could not be read.
async fn kept(host: &Arc<Host>, root: &Path, prs: &[Pulls]) -> HashMap<String, Vec<MirrorPullRequest>> {
    let unread: Vec<AdoRepoRef> = prs.iter().filter(|p| p.all.is_none()).map(|p| p.at.clone()).collect();
    if unread.is_empty() {
        return HashMap::new();
    }
    let found = async {
        let Some((window, _)) = host.window_project(root) else { return Ok(HashMap::new()) };
        let Some(factory) = host.factory.of(host, &window).await? else { return Ok(HashMap::new()) };
        factory.read(move |s| on_the_board(s, &unread)).await
    };
    let found: IdeResult<_> = found.await;
    found.unwrap_or_else(|e| {
        tracing::info!("factory: reading the pull requests on the board: {}", e.message);
        HashMap::new()
    })
}

fn on_the_board(state: &State, of: &[AdoRepoRef]) -> HashMap<String, Vec<MirrorPullRequest>> {
    let is_of = |p: &&MirrorPullRequest| {
        review::repository_of(&p.url).is_some_and(|at| of.iter().any(|of| review::is_same(of, &at)))
    };
    let mirrors = state.tasks.values().filter_map(|t| t.card.mirror.as_ref());
    mirrors.map(|m| (m.key.clone(), m.pull_requests.iter().filter(is_of).cloned().collect())).collect()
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

/// The recent pull requests of each repository that is on Azure DevOps; the others are left out.
/// With `asks` false nothing is asked for, and the board keeps the pull requests it has.
pub async fn pull_requests(
    host: &Arc<Host>,
    places: &[(Option<RepositoryId>, Places)],
    asks: bool,
    cancel: &CancellationToken,
) -> Vec<Pulls> {
    let mut out = Vec::new();
    for (repository, places) in places {
        let (services, root) = (host.clone(), places.root.clone());
        let Ok((client, at)) = super::blocking(move || review::ado(&services, &root)).await else { continue };
        out.push(match asks {
            true => pulls(&client, at, repository.clone(), cancel).await,
            false => Pulls { repository: repository.clone(), at, all: None },
        });
    }
    out
}

async fn pulls(
    client: &AdoClient,
    at: AdoRepoRef,
    repository: Option<RepositoryId>,
    cancel: &CancellationToken,
) -> Pulls {
    match recent(client, &at, cancel).await {
        Ok(all) => {
            LAST.lock().get_or_insert_default().insert(at.clone(), all.clone());
            Pulls { repository, at, all: Some(all) }
        }
        Err(e) => {
            let of = repository.as_deref().unwrap_or("home");
            tracing::info!("factory: reading the pull requests of {of} for Jira tickets: {}", e.message);
            let all = LAST.lock().as_ref().and_then(|last| last.get(&at).cloned());
            Pulls { repository, at, all }
        }
    }
}

/// All of them or an error: half a list would read as if the others were gone.
async fn recent(client: &AdoClient, repo: &AdoRepoRef, cancel: &CancellationToken) -> IdeResult<Vec<AdoPrSummary>> {
    let mut out = Vec::new();
    for scope in [AdoPrScope::Active, AdoPrScope::Completed] {
        let query = AdoPrQuery { scope, skip: 0, top: PULL_REQUESTS };
        out.extend(ide_azure_devops::api::pr_list(client, repo, &query, cancel).await?);
    }
    Ok(out)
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
            parent: issue.parent.clone(),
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
            "version = 1\n[jira]\nbase_url = \"https://jira.example.org\"\nproject = \"ORD\"\n\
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
    fn a_sub_task_on_the_board_names_its_parent() {
        let issue = |parent: Option<&str>| JiraIssueSummary {
            key: "ORD-831".into(),
            url: "https://jira.example.org/browse/ORD-831".into(),
            summary: "Points per guest".into(),
            issue_type: Some("Sub-task".into()),
            status: None,
            priority: None,
            assignee: None,
            updated: None,
            comments: None,
            last_comment: None,
            parent: parent.map(str::to_owned),
        };
        let of = |parent| ticket(&issue(parent), MirrorKind::Assigned, None, &[]).mirror.parent;
        assert_eq!(of(Some("ORD-820")).as_deref(), Some("ORD-820"));
        assert_eq!(of(None), None);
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
        let of = |me| last_move("ORD-733", "Review", &events, me).map(|m| (m.by, m.who, m.at_ms));
        assert_eq!(of(None), Some((TicketMover::Outside, Some("Noor Bakr".into()), 1000.0)));
        assert_eq!(of(Some("Sam Okoro")), of(None));
        assert_eq!(of(Some("Noor Bakr")), Some((TicketMover::Lead, None, 1000.0)));
        assert_eq!(last_move("ORD-733", "Done", &events, None), None);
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
        assert!(names(&pr("feature/ORD-692-validate", "x"), "ORD-692"));
        assert!(names(&pr("main", "[ORD-692] Validate on save"), "ord-692"));
        assert!(!names(&pr("feature/ORD-6920-other", "x"), "ORD-692"));
        assert!(!names(&pr("feature/XORD-692", "x"), "ORD-692"));
    }

    /// What the board shows of a repository that can't be read is what it had, and only of that one.
    #[test]
    fn the_board_keeps_the_pull_requests_of_a_repository_that_can_not_be_read() {
        let mut state = State::new("p", "Orders", "web");
        let mut task = ide_factory::state::TaskRecord::new(1, "Refuse late orders", 0.0);
        let page = |repo: &str| MirrorPullRequest {
            url: format!("https://dev.azure.com/acme/shop/_git/{repo}/pullrequest/12"),
            id: 12,
            ..pull_request(&pr("feature/ORD-733", "x"))
        };
        task.card.mirror = Some(Mirror {
            kind: MirrorKind::Assigned,
            key: "ORD-733".into(),
            status: "Review".into(),
            category: None,
            issue_type: None,
            assignee: None,
            updated: None,
            pull_requests: vec![page("orders"), page("payments")],
            comments: None,
            gone: false,
            parent: None,
        });
        state.tasks.insert(1, task);
        let payments = AdoRepoRef { org: "Acme".into(), project: "shop".into(), repo: "payments".into() };
        assert_eq!(on_the_board(&state, &[payments])["ORD-733"], [page("payments")]);
    }

    #[cfg(debug_assertions)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn each_repository_keeps_its_own_when_one_can_not_be_read() {
        use crate::factory::review::stand_in::{Pr, StandIn};
        let there = StandIn::start("mirror");
        there.add("orders", Pr::new(12, "feature/ORD-733-a", "c1"));
        there.add("payments", Pr::new(12, "feature/ORD-733-b", "c2"));
        let cancel = CancellationToken::new();
        let read = async |repo: &str| {
            let of = (repo != "orders").then(|| repo.to_owned());
            pulls(&there.client(), there.repo(repo), of, &cancel).await
        };
        let sources =
            |p: &Pulls| p.all.as_deref().map(|all| all.iter().map(|pr| pr.source_branch.clone()).collect::<Vec<_>>());
        let a = Some(vec!["feature/ORD-733-a".to_owned()]);
        assert_eq!(sources(&read("orders").await), a.clone());

        there.refuse("orders");
        there.refuse("payments");
        let all = [read("orders").await, read("payments").await];
        assert_eq!(sources(&all[0]), a);
        assert_eq!(sources(&all[1]), None, "it was never read, so nothing is said of it");
        assert_eq!(Pulls::of_home(&all).map(<[_]>::len), Some(1));
        assert!(Pulls::of_home(&all[1..]).is_none());
    }
}
