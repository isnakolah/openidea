//! Reviewing somebody else's pull request on the host ([`ide_factory::engine::reviewing`]): finds
//! those that ask for the person's review, reads and checks them out, and posts what the person
//! sends. It goes through the same Azure DevOps client as the pull requests the team opens
//! ([`super::review`]). Only [`send`] posts, on the person's own click; what they write on the pull
//! request afterwards goes the way of every comment ([`super::comments`]).

use super::comments::status_of;
use super::resources::Places;
use super::{git, names, review, saved, undo_start};
use crate::Host;
use ide_agent::automation::parse_iso_timestamp_ms;
use ide_azure_devops::{
    AdoCheckState, AdoClient, AdoCommentKind, AdoNewThread, AdoPolicyCheck, AdoPrQuery, AdoPrScope, AdoPrStatus,
    AdoRepoRef, AdoThread, AdoWorkItem, api,
};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult, IpcPath};
use ide_factory::engine::reviewing::{self, ReviewRequest};
use ide_factory::state::{EffectOutcome, PullRequestReading, ReviewCheckout};
use ide_factory::{
    Factory, MergeCheck, MergeCheckState, PullRequestComment, PullRequestReview, PullRequestReviewer,
    PullRequestThread, ReviewFinding, ReviewVote, State, Ticket, Workspace, WorkspaceState,
};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The commit the factory brought a copy to. Git keeps such a ref with the worktree alone. After a
/// forced push no branch has that commit any more, and it is still nobody's work.
const GIVEN: &str = "refs/worktree/openidea/given";
/// Requests that are read at once; older ones stay in the pull requests window.
const REQUESTS: u32 = 50;

async fn connect(host: &Arc<Host>, root: &Path) -> IdeResult<(AdoClient, AdoRepoRef)> {
    let (host, root) = (host.clone(), root.to_path_buf());
    super::blocking(move || review::ado(&host, &root)).await
}

/// Open pull requests of others that wait for the person's vote.
pub async fn requests(host: &Arc<Host>, root: &Path, cancel: &CancellationToken) -> IdeResult<Vec<ReviewRequest>> {
    let (client, repo) = connect(host, root).await?;
    let me = api::connection(&client, &repo, cancel).await?.me.id;
    let query = AdoPrQuery { scope: AdoPrScope::ReviewRequested, skip: 0, top: REQUESTS };
    let waits = |pr: &ide_azure_devops::AdoPrSummary| {
        let mut mine = pr.reviewers.iter().filter(|r| r.identity.id == me);
        !pr.is_draft && pr.author.id != me && mine.any(|r| r.vote == 0 && !r.has_declined)
    };
    let found = api::pr_list(&client, &repo, &query, cancel).await?;
    let request = |pr: ide_azure_devops::AdoPrSummary| ReviewRequest {
        id: pr.id,
        url: pr.web_url,
        title: pr.title,
        author: pr.author.display_name,
        source: pr.source_branch,
        target: pr.target_branch,
    };
    Ok(found.into_iter().filter(waits).map(request).collect())
}

/// Whether the person can review pull request `id`; the reason when they can't.
pub async fn reviewable(host: &Arc<Host>, root: &Path, id: u32) -> IdeResult<()> {
    let cancel = CancellationToken::new();
    let (client, repo) = connect(host, root).await?;
    let me = api::connection(&client, &repo, &cancel).await?.me.id;
    let pr = api::pr_get(&client, &repo, id, &cancel).await?.pr;
    if pr.author.id == me {
        return Err(IdeError::invalid(format!("Pull request {id} is yours. Somebody else has to review it.")));
    }
    if matches!(pr.status, AdoPrStatus::Completed | AdoPrStatus::Abandoned) {
        return Err(IdeError::invalid(format!("Pull request {id} is closed already.")));
    }
    Ok(())
}

/// The pull request as it is now. Its ticket is looked up in Jira only `with_ticket`.
pub async fn read(
    host: &Arc<Host>,
    root: &Path,
    id: u32,
    with_ticket: bool,
    cancel: &CancellationToken,
) -> IdeResult<PullRequestReading> {
    let (client, repo) = connect(host, root).await?;
    let (mut reading, key) = read_from(&client, &repo, id, cancel).await?;
    if let Some(key) = key.filter(|_| with_ticket) {
        (reading.ticket, reading.ticket_status) = ticket(host, root, &key).await;
    }
    Ok(reading)
}

/// The pull request without its ticket, and the key it names.
async fn read_from(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    cancel: &CancellationToken,
) -> IdeResult<(PullRequestReading, Option<String>)> {
    let me = api::connection(client, repo, cancel).await?.me.id;
    let details = api::pr_get(client, repo, id, cancel).await?;
    let threads = api::pr_threads(client, repo, id, None, cancel).await?;
    // Without these the review is still a review: the repository may hide its policies.
    let policies = match api::pr_checks(client, repo, id, cancel).await {
        Ok(found) => found.policies,
        Err(e) => {
            tracing::info!("factory: reading the checks of pull request {id}: {}", e.message);
            Vec::new()
        }
    };
    let items = api::pr_work_items(client, repo, id, cancel).await.unwrap_or_default();
    let pr = details.pr;
    let key = ticket_key(&pr.source_branch).or_else(|| ticket_key(&pr.title));
    let people: Vec<_> = pr.reviewers.iter().filter(|r| !r.is_container).collect();
    let required = people.iter().filter(|r| r.is_required).count() as u32;
    let reading = PullRequestReading {
        url: pr.web_url.clone(),
        title: pr.title.clone(),
        author: pr.author.display_name.clone(),
        description: details.description,
        source: pr.source_branch.clone(),
        target: pr.target_branch.clone(),
        commit: details.source_commit,
        state: review::state_of(pr.status),
        reviewers: people
            .iter()
            .map(|r| PullRequestReviewer {
                name: r.identity.display_name.clone(),
                me: r.identity.id == me,
                required: r.is_required,
                vote: vote_of(r.vote),
            })
            .collect(),
        approvals_needed: approvals(&policies).unwrap_or(required),
        build: build(&policies),
        work_item: work_item(&policies, &items, key.as_deref()),
        threads: threads.iter().filter_map(|t| thread(t, &me)).collect(),
        ticket: None,
        ticket_status: None,
    };
    Ok((reading, key))
}

/// The ticket as Jira has it; one that can't be read is only missing on the page.
async fn ticket(host: &Arc<Host>, root: &Path, key: &str) -> (Option<Ticket>, Option<String>) {
    let read = async {
        let (client, _) = review::jira(host, root).await?;
        ide_jira::api::issue(&client, key, &CancellationToken::new()).await
    };
    match read.await {
        Ok(issue) => {
            let status = issue.status.map(|s| s.name);
            let ticket = Ticket { key: issue.key, title: issue.summary, kind: issue.issue_type, url: Some(issue.url) };
            (Some(ticket), status)
        }
        Err(e) => {
            tracing::info!("factory: reading {key} in Jira: {}", e.message);
            (None, None)
        }
    }
}

/// The first ticket key in a branch or a title: `CRT-752`.
fn ticket_key(text: &str) -> Option<String> {
    let mut words = text.split(|c: char| !(c.is_ascii_alphanumeric() || c == '-'));
    words.find_map(|word| {
        let mut parts = word.split('-');
        let (project, number) = (parts.next()?, parts.next()?);
        let named = project.len() >= 2
            && project.starts_with(|c: char| c.is_ascii_uppercase())
            && project.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
        let numbered = !number.is_empty() && number.chars().all(|c| c.is_ascii_digit());
        (named && numbered).then(|| format!("{project}-{number}"))
    })
}

fn vote_of(vote: i8) -> Option<ReviewVote> {
    match vote {
        10 => Some(ReviewVote::Approve),
        5 => Some(ReviewVote::ApproveWithSuggestions),
        -5 => Some(ReviewVote::WaitForAuthor),
        -10 => Some(ReviewVote::Reject),
        _ => None,
    }
}

fn wire_vote(vote: ReviewVote) -> i8 {
    match vote {
        ReviewVote::Approve => 10,
        ReviewVote::ApproveWithSuggestions => 5,
        ReviewVote::WaitForAuthor => -5,
        ReviewVote::Reject => -10,
    }
}

fn thread(t: &AdoThread, me: &str) -> Option<PullRequestThread> {
    let comments: Vec<PullRequestComment> = t
        .comments
        .iter()
        .filter(|c| c.kind == AdoCommentKind::Text)
        .map(|c| PullRequestComment {
            id: c.id,
            author: c.author.display_name.clone(),
            me: c.author.id == me,
            text: c.content.clone(),
            at_ms: parse_iso_timestamp_ms(&c.published_at).ok(),
        })
        .collect();
    (!t.system && !comments.is_empty()).then(|| PullRequestThread {
        id: t.id,
        state: status_of(t.status),
        path: t.anchor.as_ref().map(|a| a.path.clone()),
        line: t.anchor.as_ref().and_then(|a| a.right.or(a.left)).map(|range| range.line),
        url: t.web_url.clone(),
        comments,
    })
}

/// The most approvals a blocking policy asks for.
pub(super) fn approvals(policies: &[AdoPolicyCheck]) -> Option<u32> {
    policies.iter().filter(|p| p.blocking).filter_map(|p| p.approvals).max()
}

pub(super) fn check_state(p: &AdoPolicyCheck) -> MergeCheckState {
    match p.state {
        AdoCheckState::Succeeded | AdoCheckState::NotApplicable if !p.expired => MergeCheckState::Passed,
        AdoCheckState::Failed | AdoCheckState::Error => MergeCheckState::Failed,
        _ => MergeCheckState::Running,
    }
}

/// The build that holds the merge up most, of those that have to pass.
pub(super) fn worst_build(policies: &[AdoPolicyCheck]) -> Option<&AdoPolicyCheck> {
    policies.iter().filter(|p| p.blocking && p.kind == "Build").max_by_key(|p| check_state(p))
}

fn build(policies: &[AdoPolicyCheck]) -> Option<MergeCheck> {
    let worst = worst_build(policies)?;
    let state = check_state(worst);
    // The time of a build for an older commit says nothing of this one.
    let ended = worst.completed_at.as_deref().filter(|_| state != MergeCheckState::Running);
    Some(MergeCheck { name: worst.name.clone(), state, at_ms: ended.and_then(|t| parse_iso_timestamp_ms(t).ok()) })
}

/// The linked work: an item of Azure DevOps, or the ticket the branch names. `None` when neither
/// is there and no policy asks for one.
fn work_item(policies: &[AdoPolicyCheck], items: &[AdoWorkItem], key: Option<&str>) -> Option<MergeCheck> {
    let policy = policies.iter().find(|p| p.blocking && p.kind == "Work item linking");
    let name = items.first().map(|i| format!("#{}", i.id)).or_else(|| key.map(str::to_owned));
    let state = policy.map_or(MergeCheckState::Passed, |p| match check_state(p) {
        // Linking takes no time: what is not linked yet is missing.
        MergeCheckState::Running => MergeCheckState::Failed,
        done => done,
    });
    (name.is_some() || policy.is_some()).then(|| MergeCheck { name: name.unwrap_or_default(), state, at_ms: None })
}

/// Reads the pull request and checks its newest commit out beside the project.
pub async fn prepare(
    host: &Arc<Host>,
    factory: &Factory,
    places: &Places,
    task: Option<u32>,
    cancel: &CancellationToken,
) -> IdeResult<EffectOutcome> {
    let (_, review, _) = record(factory, task).await?;
    let reading = read(host, &places.root, review.id, true, cancel).await?;
    let (places, cancel, id) = (places.clone(), cancel.clone(), review.id);
    let (source, target, commit) = (reading.source.clone(), reading.target.clone(), reading.commit.clone());
    let known = factory.read(undo_start::known).await?;
    let checkout = super::blocking(move || {
        let commit = commit.ok_or_else(|| IdeError::unavailable("The pull request has no pushes yet"))?;
        check_out(&places, id, (&source, &target, &commit), &known, &cancel)
    });
    Ok(EffectOutcome::ReviewPrepared { reading: Box::new(reading), checkout: checkout.await? })
}

async fn record(factory: &Factory, task: Option<u32>) -> IdeResult<(u32, PullRequestReview, Workspace)> {
    let task = task.ok_or_else(|| IdeError::internal("the effect names no task"))?;
    let found =
        factory.read(|s| s.tasks.get(&task).and_then(|t| Some((task, t.review.clone()?, t.workspace.clone())))).await?;
    found.ok_or_else(|| IdeError::not_found(format!("There is no review #{task}")))
}

fn check_out(
    places: &Places,
    id: u32,
    (source, target, commit): (&str, &str, &str),
    known: &BTreeSet<String>,
    cancel: &CancellationToken,
) -> IdeResult<ReviewCheckout> {
    let root = &places.root;
    let remote = &review::remote(root);
    // The branch of a pull request that was just merged may be gone: its commit may still be here.
    if let Err(e) = ide_azure_devops::git::fetch_branch(root, remote, source, cancel)
        && git::commit_of(root, commit)?.is_none()
    {
        return Err(e);
    }
    ide_azure_devops::git::fetch_branch(root, remote, target, cancel)?;
    if git::commit_of(root, commit)?.is_none() {
        return Err(IdeError::unavailable(format!("The commit {commit} could not be fetched")));
    }
    let base = git::text(root, &["merge-base", &format!("refs/remotes/{remote}/{target}"), commit])?;
    let base = base.trim().to_owned();
    let stat = git::text(root, &["diff", "--shortstat", "--no-ext-diff", "-M", &base, commit])?;
    let (files, added, removed) = shortstat(&stat);
    let at = places.worktrees.join(names::review_folder(places, id));
    let mut note = None;
    // What the person tried in it is theirs.
    if at.is_dir()
        && let Some(what) = theirs(places, &at, known)
    {
        note = Some(format!("It {what}, so it was not moved to the newest push."));
    } else {
        if at.is_dir() && matches!(git::commit_of(&at, GIVEN), Ok(None)) && lead_to(&at, known, &git::head(&at)?) {
            note = Some("It was made by the previous version and has no changes of yours.".to_owned());
        }
        git::moved(root, &at, commit, false)?;
        git::text(&at, &["update-ref", GIVEN, commit])?;
    }
    let workspace = Workspace {
        state: WorkspaceState::Ready,
        path: Some(IpcPath(git::in_checkout(&at, &git::project_folder(root)?))),
        branch: Some(source.to_owned()),
        note,
        running: None,
        on: None,
    };
    Ok(ReviewCheckout { workspace, base: Some(base), files, added, removed })
}

/// Why the copy at `at` has to stay as it is. What nobody can tell counts as the person's own, but
/// is not said to be: the previous version did not note which commit it had put there.
fn theirs(places: &Places, at: &Path, known: &BTreeSet<String>) -> Option<&'static str> {
    const CHANGES: &str = "has changes of yours";
    let given = git::commit_of(at, GIVEN).ok().flatten();
    let (commit, unclear) = match given {
        Some(_) => ("has a commit of yours", CHANGES),
        None => {
            let unclear = "was made by the previous version and what is in it can't be told apart from your work";
            (unclear, unclear)
        }
    };
    match saved::needed(&places.data, at, &[]) {
        Ok(None) => {}
        Ok(Some(_)) => return Some(CHANGES),
        Err(_) => return Some(unclear),
    }
    let Ok(head) = git::head(at) else { return Some(unclear) };
    if known.contains(&head) || given.as_ref() == Some(&head) || (given.is_none() && lead_to(at, known, &head)) {
        return None;
    }
    match saved::is_on_a_ref(at, &head, &[]) {
        Ok(true) => None,
        Ok(false) => Some(commit),
        Err(_) => Some(unclear),
    }
}

/// Whether `commit` is in the history of one of those the record knows.
fn lead_to(at: &Path, known: &BTreeSet<String>, commit: &str) -> bool {
    let mut args = vec!["rev-list", "--count", "--ignore-missing", commit, "--not"];
    args.extend(known.iter().map(String::as_str));
    !known.is_empty() && git::text(at, &args).is_ok_and(|count| count.trim() == "0")
}

/// ` 6 files changed, 142 insertions(+), 18 deletions(-)`; what is zero is left out by Git.
fn shortstat(line: &str) -> (u32, u32, u32) {
    let of = |word: &str| {
        let part = line.split(',').find(|p| p.contains(word))?;
        part.split_whitespace().next()?.parse().ok()
    };
    (of("file").unwrap_or(0), of("insertion").unwrap_or(0), of("deletion").unwrap_or(0))
}

/// Posts the kept comments and the vote on the commit that was read, and on no other. When there is a
/// newer one it ends with [`ErrorKind::OutOfSync`], which trying again can't change.
pub async fn send(
    host: &Arc<Host>,
    factory: &Factory,
    places: &Places,
    task: Option<u32>,
    cancel: &CancellationToken,
) -> IdeResult<EffectOutcome> {
    let (task, review, _) = record(factory, task).await?;
    let (client, repo) = connect(host, &places.root).await?;
    post(&client, &repo, factory, task, &review, cancel).await?;
    let reading = read(host, &places.root, review.id, false, cancel).await?;
    Ok(EffectOutcome::ReviewSent { reading: Box::new(reading) })
}

/// Refuses when the pull request has another commit than the one the review was read at.
async fn still_read(
    client: &AdoClient,
    repo: &AdoRepoRef,
    review: &PullRequestReview,
    cancel: &CancellationToken,
) -> IdeResult<()> {
    let now = api::pr_get(client, repo, review.id, cancel).await?.source_commit;
    let Some(now) = now else {
        let why = format!("Azure DevOps does not say which commit pull request {} is at", review.id);
        return Err(IdeError::unavailable(why));
    };
    if review.commit.as_ref() == Some(&now) {
        return Ok(());
    }
    let which = match &review.ticket {
        Some(ticket) => format!("{}'s pull request", ticket.key),
        None => format!("Pull request {}", review.id),
    };
    let why = format!("{which} has new commits since it was read. Look at them, then send the review.");
    Err(IdeError::new(ErrorKind::OutOfSync, why))
}

/// A comment that is there already, from an attempt that was cut off, is found again instead of
/// posted twice.
async fn post(
    client: &AdoClient,
    repo: &AdoRepoRef,
    factory: &Factory,
    task: u32,
    review: &PullRequestReview,
    cancel: &CancellationToken,
) -> IdeResult<()> {
    still_read(client, repo, review, cancel).await?;
    let kept: Vec<&ReviewFinding> = review.findings.iter().filter(|f| f.keep && f.thread.is_none()).collect();
    if !kept.is_empty() {
        let me = api::connection(client, repo, cancel).await?.me.id;
        let threads = api::pr_threads(client, repo, review.id, None, cancel).await?;
        let mut there: Vec<PullRequestThread> = threads.iter().filter_map(|t| thread(t, &me)).collect();
        for f in kept {
            let known = there.iter().position(|t| is_posted(t, f)).map(|at| there.swap_remove(at).id);
            let thread = match known {
                Some(thread) => thread,
                None => {
                    let new = AdoNewThread {
                        content: f.text.clone(),
                        path: f.path.clone(),
                        line: f.path.as_ref().map(|_| f.line.unwrap_or(0)),
                        end_line: None,
                    };
                    api::thread_create(client, repo, review.id, &new, cancel).await?.id
                }
            };
            let finding = f.id.clone();
            factory.record(move |c| reviewing::posted(c, task, &finding, thread)).await?;
        }
        // Somebody may have pushed while the comments were posted.
        still_read(client, repo, review, cancel).await?;
    }
    api::pr_vote(client, repo, review.id, wire_vote(review.vote), cancel).await
}

fn is_posted(t: &PullRequestThread, f: &ReviewFinding) -> bool {
    let same_place = t.path == f.path && (f.path.is_none() || t.line == Some(f.line.unwrap_or(0)));
    same_place && t.comments.first().is_some_and(|c| c.me && c.text.trim() == f.text.trim())
}

/// Removes the checkout of a review that is over, unless something in it would be lost or the
/// person has it open.
pub async fn drop_checkout(
    host: &Arc<Host>,
    factory: &Factory,
    places: &Places,
    task: Option<u32>,
) -> IdeResult<EffectOutcome> {
    let (_, review, workspace) = record(factory, task).await?;
    let at: PathBuf = places.worktrees.join(names::review_folder(places, review.id));
    let open = workspace.path.as_ref().is_some_and(|p| host.window_project(&p.0).is_some());
    let known = factory.read(undo_start::known).await?;
    let places = places.clone();
    let workspace = super::blocking(move || remove(&places, &at, &known, open, workspace));
    Ok(EffectOutcome::Workspace { workspace: workspace.await? })
}

fn remove(
    places: &Places,
    at: &Path,
    known: &BTreeSet<String>,
    open: bool,
    workspace: Workspace,
) -> IdeResult<Workspace> {
    if at.is_dir() {
        let why = if open {
            Some("It is kept because you have it open.".to_owned())
        } else {
            theirs(places, at, known).map(|what| format!("It is kept because it {what}."))
        };
        if why.is_some() {
            return Ok(Workspace { note: why, ..workspace });
        }
        git::drop_checkout(&places.root, at)?;
    }
    Ok(Workspace { state: WorkspaceState::Reclaimed, path: None, note: None, running: None, ..workspace })
}

/// Reads the pull request of card `task` again, for the board. A failure is only logged: it is
/// read again in a few minutes anyway. `home` is where it is read for a card of no other repository.
pub async fn refresh(host: &Arc<Host>, factory: &Factory, home: &Path, task: u32) {
    let again = async {
        let (_, review, _) = record(factory, Some(task)).await?;
        let of = |s: &State| {
            let repository = s.tasks.get(&task).and_then(|t| t.card.repository.as_deref());
            review::root_of(s, home, repository)
        };
        let root = factory.read(of).await??;
        let reading = read(host, &root, review.id, false, &CancellationToken::new()).await?;
        factory.record(move |c| reviewing::seen(c, task, reading)).await
    };
    if let Err(e) = again.await {
        tracing::info!("factory: reading the review #{task} again: {}", e.message);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::comments::wire_status;
    use ide_factory::ReviewTag;
    use ide_factory::TaskThreadStatus;

    fn policy(kind: &str, state: AdoCheckState) -> AdoPolicyCheck {
        AdoPolicyCheck {
            id: kind.into(),
            name: format!("{kind} policy"),
            kind: kind.into(),
            state,
            blocking: true,
            expired: false,
            build_id: None,
            approvals: None,
            completed_at: Some("2026-12-22T14:52:00Z".into()),
        }
    }

    #[test]
    fn a_ticket_is_named_by_the_branch() {
        assert_eq!(ticket_key("feature/CRT-752-menu-allergens").as_deref(), Some("CRT-752"));
        assert_eq!(ticket_key("[CRT-7] Show the menu").as_deref(), Some("CRT-7"));
        assert_eq!(ticket_key("feature/show-752-menus"), None);
        assert_eq!(ticket_key("fix/A-1"), None);
    }

    #[test]
    fn git_counts_the_change() {
        assert_eq!(shortstat(" 6 files changed, 142 insertions(+), 18 deletions(-)\n"), (6, 142, 18));
        assert_eq!(shortstat(" 1 file changed, 1 deletion(-)\n"), (1, 0, 1));
        assert_eq!(shortstat(""), (0, 0, 0));
    }

    #[test]
    fn the_merge_waits_for_what_the_policies_ask() {
        let mut two = policy("Minimum number of reviewers", AdoCheckState::Running);
        two.approvals = Some(2);
        let policies = [
            policy("Build", AdoCheckState::Succeeded),
            policy("Build", AdoCheckState::Running),
            two,
            policy("Work item linking", AdoCheckState::Running),
        ];
        assert_eq!(approvals(&policies), Some(2));
        assert_eq!(build(&policies).unwrap().state, MergeCheckState::Running);
        assert_eq!(work_item(&policies, &[], None).unwrap().state, MergeCheckState::Failed);
        assert_eq!(build(&policies).unwrap().at_ms, None, "a build that runs has not ended");
        let passed = build(&policies[..1]).unwrap();
        assert_eq!((passed.state, passed.at_ms), (MergeCheckState::Passed, Some(1_797_951_120_000.0)));
        let linked = work_item(&policies[..1], &[], Some("CRT-752")).unwrap();
        assert_eq!((linked.name.as_str(), linked.state), ("CRT-752", MergeCheckState::Passed));
        assert_eq!((approvals(&[]), build(&[]), work_item(&[], &[], None)), (None, None, None));
    }

    #[test]
    fn a_comment_that_is_there_already_is_found_again() {
        let finding = ReviewFinding {
            id: "f1".into(),
            path: Some("src/Menu.cs".into()),
            line: Some(40),
            text: "Return an empty list.".into(),
            tag: ReviewTag::MustFix,
            why: None,
            keep: true,
            own: false,
            edited: false,
            thread: None,
        };
        let thread = PullRequestThread {
            id: 7,
            state: TaskThreadStatus::Active,
            path: Some("src/Menu.cs".into()),
            line: Some(40),
            url: String::new(),
            comments: vec![PullRequestComment {
                id: 1,
                author: "Me".into(),
                me: true,
                text: "Return an empty list.\n".into(),
                at_ms: None,
            }],
        };
        assert!(is_posted(&thread, &finding));
        assert!(!is_posted(&PullRequestThread { line: Some(41), ..thread.clone() }, &finding));
        let mut others = thread;
        others.comments[0].me = false;
        assert!(!is_posted(&others, &finding));
    }

    #[test]
    fn votes_and_states_go_there_and_back() {
        for vote in
            [ReviewVote::Approve, ReviewVote::ApproveWithSuggestions, ReviewVote::WaitForAuthor, ReviewVote::Reject]
        {
            assert_eq!(vote_of(wire_vote(vote)), Some(vote));
        }
        assert_eq!(vote_of(0), None);
        for state in [
            TaskThreadStatus::Active,
            TaskThreadStatus::Pending,
            TaskThreadStatus::Resolved,
            TaskThreadStatus::WontFix,
            TaskThreadStatus::Closed,
        ] {
            assert_eq!(status_of(wire_status(state)), state);
        }
    }

    /// The project `orders` with the pull request 7, checked out.
    struct Reviewed {
        _dir: tempfile::TempDir,
        places: Places,
        at: PathBuf,
        commit: String,
        /// The commits the record knows.
        known: BTreeSet<String>,
    }

    impl Reviewed {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let base = dunce::canonicalize(dir.path()).unwrap();
            let (origin, root) = (base.join("origin.git"), base.join("orders"));
            git::text(&base, &["init", "-q", "--bare", "-b", "main", origin.to_str().unwrap()]).unwrap();
            git::text(&base, &["clone", "-q", origin.to_str().unwrap(), root.to_str().unwrap()]).unwrap();
            let run = |args: &[&str]| git::text(&root, args).unwrap();
            run(&["config", "user.email", "ida@example.com"]);
            run(&["config", "user.name", "Ida Holm"]);
            run(&["checkout", "-q", "-b", "main"]);
            std::fs::write(root.join("a.txt"), "one\n").unwrap();
            git::commit_all(&root, "first").unwrap();
            run(&["push", "-q", "origin", "main"]);
            let places =
                Places { root, data: base.join("data"), worktrees: base.join("worktrees"), tag: String::new() };
            std::fs::create_dir_all(&places.data).unwrap();
            let at = places.worktrees.join("pr-7");
            let mut copy = Self { _dir: dir, places, at, commit: String::new(), known: BTreeSet::new() };
            copy.push("one\ntwo\n");
            let made = copy.check_out();
            assert_eq!((made.files, made.added, made.removed, made.workspace.note), (1, 1, 0, None));
            copy
        }

        /// It did not note which commit it had put there.
        fn of_the_previous_version() -> Self {
            let copy = Self::new();
            git::text(&copy.at, &["update-ref", "-d", GIVEN]).unwrap();
            copy
        }

        /// The pull request is one commit with this text, whatever it was before.
        fn push(&mut self, text: &str) {
            let run = |args: &[&str]| git::text(&self.places.root, args).unwrap();
            run(&["checkout", "-q", "-b", "feature/x", "main"]);
            std::fs::write(self.places.root.join("a.txt"), text).unwrap();
            git::commit_all(&self.places.root, "second").unwrap();
            run(&["push", "-q", "--force", "origin", "feature/x"]);
            let commit = run(&["rev-parse", "HEAD"]).trim().to_owned();
            run(&["checkout", "-q", "main"]);
            run(&["branch", "-q", "-D", "feature/x"]);
            self.commit = commit;
        }

        fn check_out(&self) -> ReviewCheckout {
            let change = ("feature/x", "main", self.commit.as_str());
            check_out(&self.places, 7, change, &self.known, &CancellationToken::new()).unwrap()
        }

        fn remove(&self, open: bool) -> Workspace {
            let workspace = Workspace {
                state: WorkspaceState::Ready,
                path: Some(IpcPath(self.at.clone())),
                branch: Some("feature/x".into()),
                note: None,
                running: None,
                on: None,
            };
            remove(&self.places, &self.at, &self.known, open, workspace).unwrap()
        }

        fn text(&self) -> String {
            std::fs::read_to_string(self.at.join("a.txt")).unwrap()
        }
    }

    #[test]
    fn a_pull_request_is_checked_out_beside_the_project_and_removed_again() {
        let copy = Reviewed::new();
        assert_eq!(copy.text(), "one\ntwo\n");
        // No branch of the person's is made or moved for it.
        assert!(git::commit_of(&copy.places.root, "refs/heads/feature/x").unwrap().is_none());
        // What they tried in it is not overwritten by the next push.
        std::fs::write(copy.at.join("a.txt"), "mine\n").unwrap();
        assert!(copy.check_out().workspace.note.is_some());
        assert_eq!(copy.text(), "mine\n");

        std::fs::write(copy.at.join("a.txt"), "one\ntwo\n").unwrap();
        assert_eq!(copy.remove(true).note.as_deref(), Some("It is kept because you have it open."));
        assert!(copy.at.is_dir());
        let gone = copy.remove(false);
        assert_eq!((gone.state, gone.path, gone.note), (WorkspaceState::Reclaimed, None, None));
        assert!(!copy.at.exists());
    }

    #[test]
    fn an_untouched_copy_follows_a_forced_push() {
        let mut copy = Reviewed::new();
        copy.push("one\nthree\n");
        assert_eq!(copy.check_out().workspace.note, None);
        assert_eq!(copy.text(), "one\nthree\n");
        // Its commit is on no branch any more, and still nobody's work.
        copy.push("one\nfour\n");
        assert_eq!(copy.remove(false).state, WorkspaceState::Reclaimed);
        assert!(!copy.at.exists());
    }

    #[test]
    fn a_copy_of_the_previous_version_moves_when_the_record_leads_to_its_commit() {
        for later in [false, true] {
            let mut copy = Reviewed::of_the_previous_version();
            let mut known = copy.commit.clone();
            if later {
                let tree = format!("{known}^{{tree}}");
                let args: [&str; 6] = ["commit-tree", &tree, "-p", &known, "-m", "third"];
                let made = git::text(&copy.places.root, &args).unwrap();
                known = made.trim().to_owned();
            }
            copy.known = BTreeSet::from([known, "0123456789abcdef0123456789abcdef01234567".to_owned()]);
            copy.push("one\nthree\n");
            let note = copy.check_out().workspace.note;
            assert_eq!(note.as_deref(), Some("It was made by the previous version and has no changes of yours."));
            assert_eq!(copy.text(), "one\nthree\n");
            // From now on it is a copy like any other.
            copy.push("one\nfour\n");
            assert_eq!(copy.check_out().workspace.note, None);
            assert_eq!(copy.text(), "one\nfour\n");
        }
    }

    #[test]
    fn a_copy_of_the_previous_version_that_the_record_knows_is_removed() {
        let mut copy = Reviewed::of_the_previous_version();
        copy.known = BTreeSet::from([copy.commit.clone()]);
        copy.push("one\nthree\n");
        assert_eq!(copy.remove(false).state, WorkspaceState::Reclaimed);
        assert!(!copy.at.exists());
    }

    #[test]
    fn a_copy_of_the_previous_version_stays_when_nobody_can_tell_whose_its_commit_is() {
        for by_hand in [false, true] {
            let mut copy = Reviewed::of_the_previous_version();
            if by_hand {
                std::fs::write(copy.at.join("a.txt"), "mine\n").unwrap();
                git::commit_all(&copy.at, "a try").unwrap();
                copy.known = BTreeSet::from([copy.commit.clone()]);
            }
            let text = copy.text();
            copy.push("one\nthree\n");
            let note = copy.check_out().workspace.note;
            assert_eq!(
                note.as_deref(),
                Some(
                    "It was made by the previous version and what is in it can't be told apart from your work, \
                     so it was not moved to the newest push."
                )
            );
            let kept = copy.remove(false);
            assert_eq!(kept.state, WorkspaceState::Ready);
            assert_eq!(
                kept.note.as_deref(),
                Some(
                    "It is kept because it was made by the previous version and what is in it can't be told apart \
                     from your work."
                )
            );
            assert_eq!(copy.text(), text);
        }
    }

    #[test]
    fn changes_in_a_copy_of_the_previous_version_are_the_persons() {
        let mut copy = Reviewed::of_the_previous_version();
        copy.known = BTreeSet::from([copy.commit.clone()]);
        std::fs::write(copy.at.join("a.txt"), "mine\n").unwrap();
        copy.push("one\nthree\n");
        let note = copy.check_out().workspace.note;
        assert_eq!(note.as_deref(), Some("It has changes of yours, so it was not moved to the newest push."));
        assert_eq!(copy.text(), "mine\n");
    }

    #[test]
    fn a_copy_with_changes_stays_where_it_is() {
        let mut copy = Reviewed::new();
        std::fs::write(copy.at.join("notes.txt"), "ask Noor\n").unwrap();
        copy.push("one\nthree\n");
        let note = copy.check_out().workspace.note;
        assert_eq!(note.as_deref(), Some("It has changes of yours, so it was not moved to the newest push."));
        let kept = copy.remove(false);
        assert_eq!((kept.state, kept.path), (WorkspaceState::Ready, Some(IpcPath(copy.at.clone()))));
        assert_eq!(kept.note.as_deref(), Some("It is kept because it has changes of yours."));
        assert_eq!(copy.text(), "one\ntwo\n");
        assert_eq!(std::fs::read_to_string(copy.at.join("notes.txt")).unwrap(), "ask Noor\n");
        assert!(!copy.places.data.join(saved::FOLDER).exists());
    }

    #[test]
    fn a_commit_made_by_hand_in_a_copy_stays() {
        let mut copy = Reviewed::new();
        std::fs::write(copy.at.join("a.txt"), "mine\n").unwrap();
        git::commit_all(&copy.at, "a try").unwrap();
        copy.push("one\nthree\n");
        let note = copy.check_out().workspace.note;
        assert_eq!(note.as_deref(), Some("It has a commit of yours, so it was not moved to the newest push."));
        let kept = copy.remove(false);
        assert_eq!(kept.state, WorkspaceState::Ready);
        assert_eq!(kept.note.as_deref(), Some("It is kept because it has a commit of yours."));
        assert_eq!(copy.text(), "mine\n");
    }

    /// A review of pull request 7 that is on its way out, read at `c1`.
    #[cfg(debug_assertions)]
    struct Sending {
        _dir: tempfile::TempDir,
        there: review::stand_in::StandIn,
        factory: Factory,
        task: u32,
    }

    #[cfg(debug_assertions)]
    impl Sending {
        async fn new(org: &str) -> Self {
            use review::stand_in::{Pr, StandIn};
            let there = StandIn::start(org);
            there.add("orders", Pr::new(7, "feature/CRT-840-menu", "c1"));
            let dir = tempfile::tempdir().unwrap();
            let (root, data) = (dir.path().join("orders"), dir.path().join("data"));
            std::fs::create_dir_all(&root).unwrap();
            let setup = crate::factory::on_word::tests::setup();
            let factory = Factory::activate(ide_factory::FactoryPaths { root, data }, setup).await.unwrap();
            let request = ReviewRequest {
                id: 7,
                url: String::new(),
                title: "Show allergens on the menu".into(),
                author: "Noor Bakr".into(),
                source: "feature/CRT-840-menu".into(),
                target: "main".into(),
            };
            let finding = |id: &str, text: &str| ReviewFinding {
                id: id.into(),
                path: Some("src/Menu.cs".into()),
                line: Some(40),
                text: text.into(),
                tag: ReviewTag::MustFix,
                why: None,
                keep: true,
                own: false,
                edited: false,
                thread: None,
            };
            let findings = vec![finding("f1", "Return an empty list."), finding("f2", "Name the dish.")];
            let task = factory
                .record(move |c| {
                    reviewing::asked(c, vec![request])?;
                    let task = reviewing::card_of(c.state, 7).unwrap();
                    let review = c.state.tasks.get_mut(&task).unwrap().review.as_mut().unwrap();
                    review.commit = Some("c1".into());
                    review.stage = ide_factory::ReviewStage::Sending;
                    review.vote = ReviewVote::Approve;
                    review.findings = findings;
                    let ticket = Ticket { key: "CRT-840".into(), title: "Menu".into(), kind: None, url: None };
                    review.ticket = Some(ticket);
                    Ok(task)
                })
                .await
                .unwrap();
            Self { _dir: dir, there, factory, task }
        }

        async fn post(&self) -> IdeResult<()> {
            let (task, review, _) = record(&self.factory, Some(self.task)).await?;
            let (client, repo) = (self.there.client(), self.there.repo("orders"));
            post(&client, &repo, &self.factory, task, &review, &CancellationToken::new()).await
        }

        async fn posted(&self) -> Vec<bool> {
            let (_, review, _) = record(&self.factory, Some(self.task)).await.unwrap();
            review.findings.iter().map(|f| f.thread.is_some()).collect()
        }
    }

    #[cfg(debug_assertions)]
    const NEWER: &str = "CRT-840's pull request has new commits since it was read. Look at them, then send the review.";

    #[cfg(debug_assertions)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_review_is_sent_for_the_commit_that_was_read() {
        let review = Sending::new("review-sent").await;
        review.post().await.unwrap();
        let sent = ["orders comment 7 Return an empty list.", "orders comment 7 Name the dish.", "orders vote 7 10"];
        assert_eq!(review.there.writes(), sent);
        assert_eq!(review.posted().await, [true, true]);
    }

    #[cfg(debug_assertions)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_review_of_an_older_commit_posts_nothing_and_votes_nothing() {
        let review = Sending::new("review-older").await;
        review.there.change("orders", 7, |pr| pr.commit = "c2".into());
        let refused = review.post().await.unwrap_err();
        assert_eq!((refused.kind, refused.message.as_str()), (ErrorKind::OutOfSync, NEWER));
        // The background reading that sees the new commit does not make it read.
        let (client, repo) = (review.there.client(), review.there.repo("orders"));
        let (reading, _) = read_from(&client, &repo, 7, &CancellationToken::new()).await.unwrap();
        assert_eq!(reading.commit.as_deref(), Some("c2"));
        let task = review.task;
        review.factory.record(move |c| reviewing::seen(c, task, reading)).await.unwrap();
        assert_eq!(review.post().await.unwrap_err().message, NEWER);
        assert_eq!(review.there.writes(), Vec::<String>::new());
        assert_eq!(review.posted().await, [false, false]);
    }

    #[cfg(debug_assertions)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_push_while_the_comments_go_out_stops_the_vote() {
        let review = Sending::new("review-meanwhile").await;
        review.there.push_after_comment("c2");
        assert_eq!(review.post().await.unwrap_err().message, NEWER);
        assert_eq!(review.posted().await, [true, true], "what is posted is known to be");
        assert!(review.there.writes().iter().all(|w| !w.contains("vote")), "{:?}", review.there.writes());
    }
}
