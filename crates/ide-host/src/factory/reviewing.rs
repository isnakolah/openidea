//! Reviewing somebody else's pull request on the host ([`ide_factory::engine::reviewing`]): finds
//! those that ask for the person's review, reads and checks them out, and posts what the person
//! sends. It goes through the same Azure DevOps client as the pull requests the team opens
//! ([`super::review`]). Only [`send`] and [`write`] post, both on the person's own click.

use super::resources::Places;
use super::{git, review};
use crate::Host;
use ide_agent::automation::parse_iso_timestamp_ms;
use ide_azure_devops::{
    AdoCheckState, AdoClient, AdoCommentKind, AdoNewThread, AdoPolicyCheck, AdoPrQuery, AdoPrScope, AdoPrStatus,
    AdoRepoRef, AdoThread, AdoThreadStatus, AdoWorkItem, api,
};
use ide_core::{CancellationToken, IdeError, IdeResult, IpcPath};
use ide_factory::engine::reviewing::{self, ReviewRequest};
use ide_factory::state::{EffectOutcome, PullRequestReading, ReviewCheckout};
use ide_factory::{
    Factory, FactoryAction, MergeCheck, MergeCheckState, PullRequestComment, PullRequestReview, PullRequestReviewer,
    PullRequestThread, ReviewFinding, ReviewThreadState, ReviewVote, Ticket, Workspace, WorkspaceState,
};
use std::path::{Path, PathBuf};
use std::sync::Arc;

const REMOTE: &str = "origin";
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
    let me = api::connection(&client, &repo, cancel).await?.me.id;
    let details = api::pr_get(&client, &repo, id, cancel).await?;
    let threads = api::pr_threads(&client, &repo, id, None, cancel).await?;
    // Without these the review is still a review: the repository may hide its policies.
    let policies = match api::pr_checks(&client, &repo, id, cancel).await {
        Ok(found) => found.policies,
        Err(e) => {
            tracing::info!("factory: reading the checks of pull request {id}: {}", e.message);
            Vec::new()
        }
    };
    let items = api::pr_work_items(&client, &repo, id, cancel).await.unwrap_or_default();
    let pr = details.pr;
    let key = ticket_key(&pr.source_branch).or_else(|| ticket_key(&pr.title));
    let (ticket, ticket_status) = match key.as_deref().filter(|_| with_ticket) {
        Some(key) => ticket(host, root, key).await,
        None => (None, None),
    };
    let people: Vec<_> = pr.reviewers.iter().filter(|r| !r.is_container).collect();
    let required = people.iter().filter(|r| r.is_required).count() as u32;
    Ok(PullRequestReading {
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
        ticket,
        ticket_status,
    })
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
            let ticket =
                Ticket { key: issue.key, title: issue.summary, kind: issue.issue_type, url: Some(issue.url) };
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

fn state_of(status: AdoThreadStatus) -> ReviewThreadState {
    match status {
        AdoThreadStatus::Active | AdoThreadStatus::Unknown => ReviewThreadState::Active,
        AdoThreadStatus::Pending => ReviewThreadState::Pending,
        AdoThreadStatus::Fixed => ReviewThreadState::Resolved,
        AdoThreadStatus::WontFix | AdoThreadStatus::ByDesign => ReviewThreadState::WontFix,
        AdoThreadStatus::Closed => ReviewThreadState::Closed,
    }
}

fn wire_state(state: ReviewThreadState) -> AdoThreadStatus {
    match state {
        ReviewThreadState::Active => AdoThreadStatus::Active,
        ReviewThreadState::Pending => AdoThreadStatus::Pending,
        ReviewThreadState::Resolved => AdoThreadStatus::Fixed,
        ReviewThreadState::WontFix => AdoThreadStatus::WontFix,
        ReviewThreadState::Closed => AdoThreadStatus::Closed,
    }
}

/// What people wrote; the service's own entries (pushes, votes) are left out.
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
        state: state_of(t.status),
        path: t.anchor.as_ref().map(|a| a.path.clone()),
        line: t.anchor.as_ref().and_then(|a| a.right.or(a.left)).map(|range| range.line),
        url: t.web_url.clone(),
        comments,
    })
}

/// The most approvals a blocking policy asks for.
fn approvals(policies: &[AdoPolicyCheck]) -> Option<u32> {
    policies.iter().filter(|p| p.blocking).filter_map(|p| p.approvals).max()
}

fn check_state(p: &AdoPolicyCheck) -> MergeCheckState {
    match p.state {
        AdoCheckState::Succeeded | AdoCheckState::NotApplicable if !p.expired => MergeCheckState::Passed,
        AdoCheckState::Failed | AdoCheckState::Error => MergeCheckState::Failed,
        _ => MergeCheckState::Running,
    }
}

/// The build that holds the merge up most, of those that have to pass.
fn build(policies: &[AdoPolicyCheck]) -> Option<MergeCheck> {
    let builds = policies.iter().filter(|p| p.blocking && p.kind == "Build");
    let worst = builds.max_by_key(|p| check_state(p))?;
    Some(MergeCheck { name: worst.name.clone(), state: check_state(worst) })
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
    (name.is_some() || policy.is_some()).then(|| MergeCheck { name: name.unwrap_or_default(), state })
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
    let checkout = super::blocking(move || {
        let commit = commit.ok_or_else(|| IdeError::unavailable("The pull request has no pushes yet"))?;
        check_out(&places, id, (&source, &target, &commit), &cancel)
    });
    Ok(EffectOutcome::ReviewPrepared { reading: Box::new(reading), checkout: checkout.await? })
}

async fn record(factory: &Factory, task: Option<u32>) -> IdeResult<(u32, PullRequestReview, Workspace)> {
    let task = task.ok_or_else(|| IdeError::internal("the effect names no task"))?;
    let found = factory
        .read(|s| s.tasks.get(&task).and_then(|t| Some((task, t.review.clone()?, t.workspace.clone()))))
        .await?;
    found.ok_or_else(|| IdeError::not_found(format!("There is no review #{task}")))
}

fn check_out(
    places: &Places,
    id: u32,
    (source, target, commit): (&str, &str, &str),
    cancel: &CancellationToken,
) -> IdeResult<ReviewCheckout> {
    let root = &places.root;
    // The branch of a pull request that was just merged may be gone: its commit may still be here.
    if let Err(e) = ide_azure_devops::git::fetch_branch(root, REMOTE, source, cancel)
        && git::commit_of(root, commit)?.is_none()
    {
        return Err(e);
    }
    ide_azure_devops::git::fetch_branch(root, REMOTE, target, cancel)?;
    if git::commit_of(root, commit)?.is_none() {
        return Err(IdeError::unavailable(format!("The commit {commit} could not be fetched")));
    }
    let base = git::text(root, &["merge-base", &format!("refs/remotes/{REMOTE}/{target}"), commit])?;
    let base = base.trim().to_owned();
    let stat = git::text(root, &["diff", "--shortstat", "--no-ext-diff", "-M", &base, commit])?;
    let (files, added, removed) = shortstat(&stat);
    let at = places.worktrees.join(format!("pr-{id}"));
    let mut note = None;
    // What the person tried in it is theirs.
    if at.is_dir() && !git::changed(&at, "", git::says_nothing).is_ok_and(|c| c.is_empty()) {
        note = Some("It has changes of yours, so it was not moved to the newest push.".to_owned());
    } else {
        git::moved(root, &at, commit, false)?;
    }
    let workspace = Workspace {
        state: WorkspaceState::Ready,
        path: Some(IpcPath(at.join(git::project_folder(root)?))),
        branch: Some(source.to_owned()),
        note,
        running: None,
    };
    Ok(ReviewCheckout { workspace, base: Some(base), files, added, removed })
}

/// ` 6 files changed, 142 insertions(+), 18 deletions(-)`; what is zero is left out by Git.
fn shortstat(line: &str) -> (u32, u32, u32) {
    let of = |word: &str| {
        let part = line.split(',').find(|p| p.contains(word))?;
        part.split_whitespace().next()?.parse().ok()
    };
    (of("file").unwrap_or(0), of("insertion").unwrap_or(0), of("deletion").unwrap_or(0))
}

/// Posts the kept comments and the vote. A comment that is there already, from an attempt that was
/// cut off, is found again instead of posted twice.
pub async fn send(
    host: &Arc<Host>,
    factory: &Factory,
    places: &Places,
    task: Option<u32>,
    cancel: &CancellationToken,
) -> IdeResult<EffectOutcome> {
    let (task, review, _) = record(factory, task).await?;
    let (client, repo) = connect(host, &places.root).await?;
    let kept: Vec<&ReviewFinding> = review.findings.iter().filter(|f| f.keep && f.thread.is_none()).collect();
    if !kept.is_empty() {
        let me = api::connection(&client, &repo, cancel).await?.me.id;
        let threads = api::pr_threads(&client, &repo, review.id, None, cancel).await?;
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
                    api::thread_create(&client, &repo, review.id, &new, cancel).await?.id
                }
            };
            let finding = f.id.clone();
            factory.record(move |c| reviewing::posted(c, task, &finding, thread)).await?;
        }
    }
    api::pr_vote(&client, &repo, review.id, wire_vote(review.vote), cancel).await?;
    let reading = read(host, &places.root, review.id, false, cancel).await?;
    Ok(EffectOutcome::ReviewSent { reading: Box::new(reading) })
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
    let at: PathBuf = places.worktrees.join(format!("pr-{}", review.id));
    let open = workspace.path.as_ref().is_some_and(|p| host.window_project(&p.0).is_some());
    let root = places.root.clone();
    let workspace = super::blocking(move || {
        if at.is_dir() {
            let why = if open {
                Some("It is kept because you have it open.")
            } else if !git::changed(&at, "", git::says_nothing).is_ok_and(|c| c.is_empty()) {
                Some("It is kept because it has changes of yours.")
            } else {
                None
            };
            if let Some(why) = why {
                return Ok(Workspace { note: Some(why.into()), ..workspace });
            }
            git::drop_checkout(&root, &at)?;
        }
        Ok(Workspace { state: WorkspaceState::Reclaimed, path: None, note: None, running: None, ..workspace })
    });
    Ok(EffectOutcome::Workspace { workspace: workspace.await? })
}

/// Whether `action` writes on somebody else's pull request, so that [`write`] comes first.
pub fn writes(action: &FactoryAction) -> bool {
    matches!(
        action,
        FactoryAction::ReviewComment { .. }
            | FactoryAction::ReviewThreadReply { .. }
            | FactoryAction::SetReviewThread { .. }
    )
}

/// Writes on the pull request as the person. The record takes it in once it is there.
pub async fn write(host: &Arc<Host>, factory: &Factory, root: &Path, action: &FactoryAction) -> IdeResult<()> {
    let asked = action.clone();
    let id = factory.read(move |s| reviewing::may_write(s, &asked)).await??;
    let cancel = CancellationToken::new();
    let (client, repo) = connect(host, root).await?;
    match action {
        FactoryAction::ReviewComment { text, .. } => {
            let new = AdoNewThread { content: text.trim().into(), path: None, line: None, end_line: None };
            api::thread_create(&client, &repo, id, &new, &cancel).await.map(drop)
        }
        FactoryAction::ReviewThreadReply { thread, text, .. } => {
            api::thread_reply(&client, &repo, id, *thread, text.trim(), &cancel).await.map(drop)
        }
        FactoryAction::SetReviewThread { thread, state, .. } => {
            api::thread_set_status(&client, &repo, id, *thread, wire_state(*state), &cancel).await.map(drop)
        }
        _ => Err(IdeError::internal("This writes nothing on a pull request")),
    }
}

/// Reads the pull request of card `task` again, for the board. A failure is only logged: it is
/// read again in a few minutes anyway.
pub async fn refresh(host: &Arc<Host>, factory: &Factory, root: &Path, task: u32) {
    let again = async {
        let (_, review, _) = record(factory, Some(task)).await?;
        let reading = read(host, root, review.id, false, &CancellationToken::new()).await?;
        factory.record(move |c| reviewing::seen(c, task, reading)).await
    };
    if let Err(e) = again.await {
        tracing::info!("factory: reading the review #{task} again: {}", e.message);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ide_factory::ReviewTag;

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
        assert_eq!(build(&policies[..1]).unwrap().state, MergeCheckState::Passed);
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
            state: ReviewThreadState::Active,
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
            ReviewThreadState::Active,
            ReviewThreadState::Pending,
            ReviewThreadState::Resolved,
            ReviewThreadState::WontFix,
            ReviewThreadState::Closed,
        ] {
            assert_eq!(state_of(wire_state(state)), state);
        }
    }

    #[test]
    fn a_pull_request_is_checked_out_beside_the_project_and_removed_again() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let (origin, root) = (base.join("origin.git"), base.join("shop"));
        git::text(&base, &["init", "-q", "--bare", "-b", "main", origin.to_str().unwrap()]).unwrap();
        git::text(&base, &["clone", "-q", origin.to_str().unwrap(), root.to_str().unwrap()]).unwrap();
        let run = |args: &[&str]| git::text(&root, args).unwrap();
        run(&["config", "user.email", "a@example.com"]);
        run(&["config", "user.name", "A"]);
        run(&["checkout", "-q", "-b", "main"]);
        std::fs::write(root.join("a.txt"), "one\n").unwrap();
        git::commit_all(&root, "first").unwrap();
        run(&["push", "-q", "origin", "main"]);
        run(&["checkout", "-q", "-b", "feature/x"]);
        std::fs::write(root.join("a.txt"), "one\ntwo\n").unwrap();
        git::commit_all(&root, "second").unwrap();
        run(&["push", "-q", "origin", "feature/x"]);
        let commit = run(&["rev-parse", "HEAD"]).trim().to_owned();
        run(&["checkout", "-q", "main"]);
        run(&["branch", "-q", "-D", "feature/x"]);

        let places = Places { root: root.clone(), data: base.join("data"), worktrees: base.join("worktrees") };
        let cancel = CancellationToken::new();
        let made = check_out(&places, 7, ("feature/x", "main", &commit), &cancel).unwrap();
        assert_eq!((made.files, made.added, made.removed), (1, 1, 0));
        let at = places.worktrees.join("pr-7");
        assert_eq!(std::fs::read_to_string(at.join("a.txt")).unwrap(), "one\ntwo\n");
        // No branch of the person's is made or moved for it.
        assert!(git::commit_of(&root, "refs/heads/feature/x").unwrap().is_none());
        // What they tried in it is not overwritten by the next push.
        std::fs::write(at.join("a.txt"), "mine\n").unwrap();
        let again = check_out(&places, 7, ("feature/x", "main", &commit), &cancel).unwrap();
        assert!(again.workspace.note.is_some());
        assert_eq!(std::fs::read_to_string(at.join("a.txt")).unwrap(), "mine\n");
    }
}
