//! The commits and pull requests for one Jira ticket with when each thing happened, however old: from
//! Git, and from Azure DevOps or GitHub for what Git no longer has (a branch that was squashed and deleted).
//! Read when somebody opens the ticket's page, not with the board.

mod github;

use super::{git, review};
use crate::Host;
use ide_azure_devops::{AdoClient, AdoPrStatus, AdoPrSummary, AdoRepoRef, AdoThread, api};
use ide_core::{CancellationToken, IdeResult, error::ErrorKind};
use ide_factory::engine::comments;
use ide_factory::engine::worked::{self, WorkKnown, time_ms};
use ide_factory::repositories::elsewhere;
use ide_factory::secrets::mask;
use ide_factory::{RepositoryId, State, TaskRecord};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

/// The newest of what is shown.
const MOST_COMMITS: usize = 200;
const MOST_PULL_REQUESTS: usize = 10;
/// Branches whose commits need not name the ticket.
const MOST_BRANCHES: usize = 5;
/// Settled pull requests that are kept in memory.
const MOST_KEPT: usize = 100;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TicketWorkHistory {
    /// Newest first, each piece of work once.
    pub commits: Vec<WorkCommit>,
    pub pull_requests: Vec<WorkPullRequest>,
    /// How the host of the repository shows the person.
    pub me: Option<String>,
    /// Why the pull requests, or some of them, could not be read.
    pub missing: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkCommit {
    pub commit: String,
    pub subject: String,
    pub who: String,
    /// It is the person's own.
    pub own: bool,
    #[specta(type = u32)]
    pub at_ms: f64,
    /// Where it was made, as far as that is still known.
    pub branch: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkPullRequest {
    pub host: WorkHost,
    /// GitHub's in the same shape.
    pub pr: AdoPrSummary,
    /// Who merged it, where the host says so.
    pub merged_by: Option<String>,
    pub votes: Vec<WorkVote>,
    /// What people wrote on it.
    pub threads: Vec<AdoThread>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum WorkHost {
    AzureDevOps,
    GitHub,
}

/// 10 approved, 5 approved with suggestions, 0 taken back, -5 waits for the author, -10 rejected.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkVote {
    pub who: String,
    pub vote: i32,
    #[specta(type = u32)]
    pub at_ms: f64,
}

#[derive(Clone)]
struct Read {
    of: WorkPullRequest,
    commits: Vec<WorkCommit>,
}

/// Pull requests nothing happens to any more, by repository and number.
static SETTLED: Mutex<Option<HashMap<(AdoRepoRef, u32), Read>>> = Mutex::new(None);

/// `again`: also what is settled is read anew. `root` is home's; what was done for the ticket in
/// another repository is read there.
pub async fn read(
    host: &Arc<Host>,
    root: &Path,
    state: State,
    key: String,
    again: bool,
) -> IdeResult<TicketWorkHistory> {
    let mut commits = Vec::new();
    let mut out = TicketWorkHistory { commits: Vec::new(), pull_requests: Vec::new(), me: None, missing: None };
    for repository in repositories_of(&state, &key) {
        let one = match review::root_of(&state, root, repository.as_deref()) {
            Ok(root) => read_in(host, &root, &state, &key, repository.as_deref(), again).await,
            Err(e) => Err(e),
        };
        let one = match (one, &repository) {
            (Ok(one), _) => one,
            // What is known of the others is still true.
            (Err(e), Some(id)) => {
                out.missing.get_or_insert(format!("{id}: {}", e.message));
                continue;
            }
            (Err(e), None) => return Err(e),
        };
        commits.extend(one.commits);
        out.pull_requests.extend(one.pull_requests);
        out.me = out.me.or(one.me);
        out.missing = out.missing.or(one.missing);
    }
    out.commits = distinct(commits, None);
    Ok(out)
}

/// Home, and each other repository the ticket has a task or work in.
fn repositories_of(state: &State, key: &str) -> Vec<Option<RepositoryId>> {
    let is_for = |t: &&TaskRecord| {
        let outside = || t.card.external.as_ref().is_some_and(|e| e.label == key);
        !t.is_review() && comments::ticket_of(t).map_or_else(outside, |of| of == key)
    };
    let tasks = state.tasks.values().filter(is_for).map(|t| t.card.repository.as_deref());
    let notes = state.book.tickets.iter().filter(|t| t.key == key);
    let work = notes.flat_map(|t| t.work.iter().map(|w| w.repository.as_deref()));
    let others: BTreeSet<&str> = tasks.chain(work).filter_map(elsewhere).collect();
    std::iter::once(None).chain(others.into_iter().map(|id| Some(id.to_owned()))).collect()
}

/// `state` with only the work on tickets that is in `repository`, which is `at` on Azure DevOps:
/// the number of a pull request says nothing in another one.
fn only_in(state: &State, repository: Option<&str>, at: Option<&AdoRepoRef>) -> State {
    let mut state = state.clone();
    let is_here = |id: &Option<RepositoryId>| elsewhere(id.as_deref()) == repository;
    for task in state.tasks.values_mut() {
        if task.card.pull_request.as_ref().is_some_and(|pr| !is_here(&pr.repository)) {
            task.card.pull_request = None;
        }
        if let Some(mirror) = &mut task.card.mirror {
            mirror.pull_requests.retain(|pr| match review::repository_of(&pr.url) {
                Some(of) => at.is_some_and(|at| review::is_same(at, &of)),
                None => repository.is_none(),
            });
        }
    }
    for ticket in &mut state.book.tickets {
        ticket.work.retain(|w| is_here(&w.repository));
    }
    state
}

async fn read_in(
    host: &Arc<Host>,
    root: &Path,
    state: &State,
    key: &str,
    repository: Option<&str>,
    again: bool,
) -> IdeResult<TicketWorkHistory> {
    let (services, at) = (host.clone(), root.to_path_buf());
    // A project whose repository is hosted elsewhere has no pull requests to miss.
    let ado = super::blocking(move || review::ado(&services, &at)).await.ok();
    let known = if state.has_others() {
        worked::known_work(&only_in(state, repository, ado.as_ref().map(|(_, at)| at)), key)
    } else {
        worked::known_work(state, key)
    };
    let (at, about, of) = (root.to_path_buf(), key.to_owned(), known.clone());
    let (mut commits, email) = super::blocking(move || {
        let email = git::text(&at, &["config", "user.email"]).unwrap_or_default();
        Ok((commits(&at, &about, &of, &email)?, email))
    })
    .await?;

    let mut out = TicketWorkHistory { commits: Vec::new(), pull_requests: Vec::new(), me: None, missing: None };
    let merged_by = if ado.is_some() { merged_by } else { github::squashed };
    let mut ids: BTreeSet<u32> = commits.iter().filter_map(|c| merged_by(&c.subject)).collect();
    ids.extend(&known.pull_requests);
    ids.retain(|id| !known.dropped.contains(id));
    let found = match ado {
        Some((client, repo)) => {
            if ids.is_empty() && known.branches.is_empty() {
                Vec::new()
            } else {
                pull_requests(&client, &repo, ids, &known, &email, again, &mut out).await
            }
        }
        None => {
            let (at, about, of) = (root.to_path_buf(), key.to_owned(), known.clone());
            let (read, found) = super::blocking(move || {
                let found = github::pull_requests(&at, &about, &ids, &of, &email, &mut out);
                Ok((out, found))
            })
            .await?;
            out = read;
            found
        }
    };
    // Its own commits come first: they know their branch.
    commits.splice(0..0, found);
    let read: HashSet<u32> = out.pull_requests.iter().map(|p| p.pr.id).collect();
    // The pull request says itself that it was merged.
    commits.retain(|c| !merged_by(&c.subject).is_some_and(|id| read.contains(&id)));
    out.commits = distinct(commits, known.commits_since);
    Ok(out)
}

/// The number in "Merged PR 8790: …", as Azure DevOps names the commit of a merge.
fn merged_by(subject: &str) -> Option<u32> {
    subject.strip_prefix("Merged PR ")?.split_once(':')?.0.trim().parse().ok()
}

/// Newest first, a rebased, picked or squashed commit once, and none from before the person took them off.
fn distinct(mut commits: Vec<WorkCommit>, since: Option<f64>) -> Vec<WorkCommit> {
    let mut ids = HashSet::new();
    let mut same = HashSet::new();
    commits.retain(|c| {
        since.is_none_or(|at| c.at_ms > at)
            && ids.insert(c.commit.clone())
            && same.insert((c.who.clone(), c.at_ms.to_bits(), c.subject.clone()))
    });
    commits.sort_by(|a, b| b.at_ms.total_cmp(&a.at_ms));
    commits.truncate(MOST_COMMITS);
    commits
}

const FORMAT: &str = "--format=%x1e%H%x1f%an%x1f%ae%x1f%at%x1f%S%x1f%B";

/// Every commit whose message is for the ticket, and those of its own branches whatever they say.
fn commits(root: &Path, key: &str, known: &WorkKnown, email: &str) -> IdeResult<Vec<WorkCommit>> {
    let named = format!("--grep={key}");
    let log = git::text(root, &["log", "--branches", "--remotes", "--no-merges", "-i", "-F", &named, FORMAT])?;
    let mut out: Vec<WorkCommit> = parsed(&log, email, |message| worked::is_for(message, key));
    let head = format!("{}/HEAD", review::remote(root));
    let base = [head.as_str(), "main", "master"]
        .into_iter()
        .find(|b| git::text(root, &["rev-parse", "--verify", "--quiet", &format!("{b}^{{commit}}")]).is_ok());
    if let Some(base) = base {
        let most = format!("--max-count={MOST_COMMITS}");
        for branch in known.branches.iter().take(MOST_BRANCHES) {
            // One that is gone, or a name Git does not take, has nothing to add.
            let args = ["log", "--no-merges", &most, FORMAT, "--end-of-options", branch, &format!("^{base}"), "--"];
            if let Ok(log) = git::text(root, &args) {
                out.extend(parsed(&log, email, |_| true));
            }
        }
    }
    Ok(out)
}

fn parsed(log: &str, email: &str, wanted: impl Fn(&str) -> bool) -> Vec<WorkCommit> {
    let commit = |record: &str| {
        let mut f = record.splitn(6, '\u{1f}');
        let (id, who, mail, at, from) = (f.next()?, f.next()?, f.next()?, f.next()?, f.next()?);
        let message = f.next()?.trim();
        let on_a_remote = from.strip_prefix("refs/remotes/").and_then(|name| name.split_once('/'));
        let from = on_a_remote.map_or_else(|| from.trim_start_matches("refs/heads/"), |(_, name)| name);
        wanted(message).then(|| {
            Some(WorkCommit {
                commit: id.to_owned(),
                subject: mask(message.lines().next().unwrap_or_default().trim()),
                who: who.to_owned(),
                own: is_own(mail, email),
                at_ms: at.parse::<f64>().ok()? * 1000.0,
                branch: Some(from.to_owned()).filter(|b| !b.is_empty() && b != "HEAD"),
            })
        })?
    };
    log.split('\u{1e}').skip(1).filter_map(commit).collect()
}

fn is_own(mail: &str, own: &str) -> bool {
    !own.trim().is_empty() && mail.trim().eq_ignore_ascii_case(own.trim())
}

/// Fills in the pull requests, and answers with the commits they had.
async fn pull_requests(
    client: &AdoClient,
    repo: &AdoRepoRef,
    mut ids: BTreeSet<u32>,
    known: &WorkKnown,
    email: &str,
    again: bool,
    out: &mut TicketWorkHistory,
) -> Vec<WorkCommit> {
    let cancel = CancellationToken::new();
    let mut commits = Vec::new();
    match api::connection(client, repo, &cancel).await {
        Ok(c) => out.me = Some(c.me.display_name).filter(|n| !n.is_empty()),
        Err(e) => {
            out.missing = Some(e.message);
            return commits;
        }
    }
    // An old branch may have one the board's reading no longer reaches.
    for branch in known.branches.iter().take(MOST_BRANCHES) {
        let name = branch.strip_prefix("origin/").unwrap_or(branch);
        match api::pr_for_branch(client, repo, name, &cancel).await {
            Ok(Some(pr)) if !known.dropped.contains(&pr.id) => _ = ids.insert(pr.id),
            Ok(_) => {}
            Err(e) => out.missing = Some(e.message),
        }
    }
    for id in ids.into_iter().rev().take(MOST_PULL_REQUESTS) {
        let at = (repo.clone(), id);
        let kept = SETTLED.lock().as_ref().and_then(|all| all.get(&at).cloned()).filter(|_| !again);
        let read = match kept {
            Some(read) => read,
            None => match pull_request(client, repo, id, email, &cancel).await {
                Ok(read) => read,
                // It is of another repository, or gone.
                Err(e) if e.kind == ErrorKind::NotFound => continue,
                Err(e) => {
                    out.missing = Some(e.message);
                    continue;
                }
            },
        };
        if matches!(read.of.pr.status, AdoPrStatus::Completed | AdoPrStatus::Abandoned) {
            let mut settled = SETTLED.lock();
            let all = settled.get_or_insert_default();
            if all.len() >= MOST_KEPT {
                all.clear();
            }
            all.insert(at, read.clone());
        }
        commits.extend(read.commits);
        out.pull_requests.push(read.of);
    }
    commits
}

async fn pull_request(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    email: &str,
    cancel: &CancellationToken,
) -> IdeResult<Read> {
    let (details, threads, commits) = tokio::try_join!(
        api::pr_get(client, repo, id, cancel),
        api::pr_threads(client, repo, id, None, cancel),
        api::pr_commits(client, repo, id, cancel),
    )?;
    let pr = details.pr;
    let commits = commits
        .into_iter()
        .filter_map(|c| {
            Some(WorkCommit {
                own: is_own(&c.email, email),
                at_ms: time_ms(&c.at)?,
                commit: c.id,
                subject: mask(&c.subject),
                who: c.author,
                branch: Some(pr.source_branch.clone()),
            })
        })
        .collect();
    let votes = threads.iter().filter(|t| t.system).filter_map(vote).collect();
    let threads = threads.into_iter().filter(|t| !t.system).collect();
    Ok(Read { of: WorkPullRequest { host: WorkHost::AzureDevOps, pr, merged_by: None, votes, threads }, commits })
}

/// "Noor Bakr voted 10", which Azure DevOps writes on the pull request itself.
fn vote(thread: &AdoThread) -> Option<WorkVote> {
    let said = thread.comments.first()?;
    let (who, vote) = said.content.trim().rsplit_once(" voted ")?;
    Some(WorkVote { who: who.trim().to_owned(), vote: vote.trim().parse().ok()?, at_ms: time_ms(&said.published_at)? })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        for args in [
            &["init", "-q", "-b", "main"][..],
            &["config", "user.email", "noor@example.test"],
            &["config", "user.name", "Noor Bakr"],
            &["commit", "-q", "--allow-empty", "-m", "first"],
        ] {
            git::text(&root, args).unwrap();
        }
        (dir, root)
    }

    fn known(branches: &[&str]) -> WorkKnown {
        WorkKnown { branches: branches.iter().map(|b| (*b).to_owned()).collect(), ..WorkKnown::default() }
    }

    #[test]
    fn old_commits_are_found_by_the_key_and_by_their_branch() {
        let (_dir, root) = repo();
        let run = |args: &[&str]| git::text(&root, args).unwrap();
        run(&[
            "commit",
            "-q",
            "--allow-empty",
            "--date=2019-03-04T10:00:00Z",
            "-m",
            "fix(crt-733): refuse late orders",
        ]);
        run(&["commit", "-q", "--allow-empty", "-m", "Merge CRT-733 into CRT-740"]);
        run(&["commit", "-q", "--allow-empty", "-m", "CRT-7331 something else"]);
        run(&["checkout", "-q", "-b", "feature/late"]);
        run(&["commit", "-q", "--allow-empty", "-m", "Say when the kitchen opens"]);
        run(&["checkout", "-q", "main"]);

        let all =
            distinct(commits(&root, "CRT-733", &known(&["feature/late", "gone"]), "NOOR@example.test").unwrap(), None);
        let said: Vec<_> = all.iter().map(|c| (c.subject.as_str(), c.branch.as_deref(), c.own)).collect();
        assert_eq!(
            said,
            [
                ("Say when the kitchen opens", Some("feature/late"), true),
                ("fix(crt-733): refuse late orders", Some("main"), true),
            ]
        );
    }

    #[test]
    fn a_picked_commit_is_told_once_and_nothing_from_before_it_was_taken_off() {
        let commit = |id: &str, at_ms: f64| WorkCommit {
            commit: id.into(),
            subject: "CRT-733 x".into(),
            who: "Noor Bakr".into(),
            own: false,
            at_ms,
            branch: None,
        };
        let all = vec![commit("a", 1.0), commit("b", 2.0), commit("c", 2.0), commit("b", 2.0)];
        let ids = |since| distinct(all.clone(), since).into_iter().map(|c| c.commit).collect::<Vec<_>>();
        assert_eq!(ids(None), ["b", "a"]);
        assert_eq!(ids(Some(1.0)), ["b"]);
    }

    /// Number 12 is a pull request in each of them.
    #[test]
    fn what_was_done_in_another_repository_is_asked_about_there() {
        let mut state = State::new("p", "Orders", "web");
        let page = |repo: &str| format!("https://dev.azure.com/acme/shop/_git/{repo}/pullrequest/12");
        for (id, repository) in [(1, None), (2, Some("payments"))] {
            let mut task = ide_factory::state::TaskRecord::new(id, "Refuse late orders", 0.0);
            task.card.repository = repository.map(str::to_owned);
            task.ticket = Some(ide_factory::Ticket { key: "CRT-733".into(), title: "x".into(), kind: None, url: None });
            let number = if repository.is_some() { 31 } else { 30 };
            task.card.pull_request = Some(super::review::tests::opened(number, repository));
            task.card.mirror = Some(ide_factory::Mirror {
                kind: ide_factory::MirrorKind::Assigned,
                key: "CRT-733".into(),
                status: "Review".into(),
                category: None,
                issue_type: None,
                assignee: None,
                updated: None,
                pull_requests: vec![ide_factory::MirrorPullRequest {
                    id: if repository.is_some() { 12 } else { 14 },
                    title: "x".into(),
                    url: page(repository.unwrap_or("orders")),
                    status: "active".into(),
                    draft: false,
                    source: "feature/CRT-733".into(),
                    target: "main".into(),
                    approvals: 0,
                }],
                comments: None,
                gone: false,
                parent: None,
            });
            state.tasks.insert(id, task);
        }
        assert_eq!(repositories_of(&state, "CRT-733"), [None, Some("payments".to_owned())]);
        assert_eq!(repositories_of(&state, "CRT-1"), [None]);

        let at = |repo: &str| AdoRepoRef { org: "acme".into(), project: "Shop".into(), repo: repo.into() };
        let ids = |repository: Option<&str>, at: Option<&AdoRepoRef>| {
            let mut ids = worked::known_work(&only_in(&state, repository, at), "CRT-733").pull_requests;
            ids.sort_unstable();
            ids
        };
        assert_eq!(ids(None, Some(&at("orders"))), [14, 30]);
        assert_eq!(ids(Some("payments"), Some(&at("payments"))), [12, 31]);
    }

    #[test]
    fn a_vote_is_read_from_the_line_azure_devops_writes() {
        let thread = |content: &str| -> AdoThread {
            let who = serde_json::json!({ "id": "s", "displayName": "Azure DevOps", "uniqueName": "" });
            let at = "2026-01-02T00:00:00Z";
            serde_json::from_value(serde_json::json!({
                "id": 1, "status": "unknown", "anchor": null, "system": true, "publishedAt": at, "updatedAt": at,
                "iterations": null, "webUrl": "u",
                "comments": [{ "id": 1, "parentId": 0, "author": who, "content": content, "kind": "system",
                    "publishedAt": at, "updatedAt": at }]
            }))
            .unwrap()
        };
        let read = vote(&thread("Ida Holm voted -5")).unwrap();
        assert_eq!((read.who.as_str(), read.vote), ("Ida Holm", -5));
        assert!(vote(&thread("The reference refs/heads/a was updated.")).is_none());
        assert_eq!(merged_by("Merged PR 8790: CRT-733 x"), Some(8790));
        assert_eq!(merged_by("Merged PR notes"), None);
    }
}
