//! Landing by pull request on the host: names a task's branch after its ticket, pushes it, opens
//! its pull request in Azure DevOps, moves the ticket in Jira and reads the pull request until it
//! is merged or abandoned. Only the host pushes; the agents still can't.

use super::resources::Places;
use super::{committer, git, mirror, reviewing};
use crate::Host;
use ide_azure_devops::{
    AdoCheckState, AdoClient, AdoCommentKind, AdoPolicyCheck, AdoPrStatus, AdoPrSummary, AdoRepoRef, AdoThreadStatus,
};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::engine::comments::ticket_of;
use ide_factory::engine::mirror::{SeenMove, moved, moves_seen};
use ide_factory::repositories::elsewhere;
use ide_factory::state::{EffectOutcome, ReviewComment, ReviewUpdate, TaskRecord};
use ide_factory::{
    BuildState, Factory, LandingMode, MergeCheckState, PullRequest, PullRequestState, State, TaskState, Ticket,
    TicketMover, secrets,
};
use ide_jira::{JiraClient, JiraSite};
use ide_workspace::workflow::{Workflow, WorkflowWorktree};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

/// The remote a repository is worked with when it has it ([`remote`]).
const ORIGIN: &str = "origin";
/// How often an open pull request is read until it shows the commit that was just pushed.
const LOOKS: u32 = 5;
const BETWEEN_LOOKS: Duration = Duration::from_millis(400);
/// A diff shown with the question is cut here; the whole one is in the candidate's view.
const MAX_DIFF: usize = 200 * 1024;

/// Whether work in `repository` (`None`: home) lands by pull request.
pub fn by_pull_request(state: &State, repository: Option<&str>) -> bool {
    matches!(state.terms(repository).landing, LandingMode::PullRequest { .. })
}

/// The main checkout of `repository` as the record has it; that of home is `home`. One without a
/// folder is an error and never home.
pub(super) fn root_of(state: &State, home: &Path, repository: Option<&str>) -> IdeResult<PathBuf> {
    let Some(id) = elsewhere(repository) else { return Ok(home.to_path_buf()) };
    let root = state.repository(Some(id)).and_then(|r| r.root.as_ref()).map(|r| r.0.clone());
    root.ok_or_else(|| IdeError::unavailable(format!("{id} has no folder on this computer")))
}

pub(super) fn workflow(root: &Path) -> Option<Workflow> {
    match Workflow::load(root) {
        Ok(found) => found,
        Err(e) => {
            tracing::warn!("factory: {}", e.message);
            None
        }
    }
}

/// The branch and the worktree folder of a task for `ticket`, by the project's workflow rules.
pub fn names(root: &Path, ticket: &Ticket) -> IdeResult<(String, String)> {
    let rules = workflow(root).map(|w| w.worktree).unwrap_or_default();
    let top = git::text(root, &["rev-parse", "--show-toplevel"])?;
    let repo = Path::new(top.trim()).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let named = rules.names(&repo, &ticket.key, ticket.kind.as_deref(), &ticket.title)?;
    Ok((named.branch, named.folder))
}

/// What a task's work is measured from and starts on: in pull request mode the workflow's base
/// (`origin/main`), fetched first when `fetch`, else the factory's `branch`.
pub fn base_ref(root: &Path, pull_request: bool, branch: &str, fetch: bool) -> String {
    let own = git::branch_ref(branch);
    if !pull_request {
        return own;
    }
    let mut base = workflow(root).map(|w| w.worktree.base).unwrap_or_else(|| WorkflowWorktree::default().base);
    // The workflow means the remote the work goes to, whatever it is called here.
    if let Some(name) = base.strip_prefix(ORIGIN).and_then(|name| name.strip_prefix('/')) {
        base = format!("{}/{name}", remote(root));
    }
    known_base(root, base, fetch).unwrap_or(own)
}

/// [`base_ref`] in the repository of `places`: beside home its terms name the branch, not a workflow.
pub fn base_in(places: &Places, pull_request: bool, branch: &str, fetch: bool) -> String {
    if places.tag.is_empty() {
        return base_ref(&places.root, pull_request, branch, fetch);
    }
    let base = format!("{}/{branch}", remote(&places.root));
    known_base(&places.root, base, fetch).unwrap_or_else(|| git::branch_ref(branch))
}

/// `base` (`origin/main`), fetched first when `fetch`, when Git knows it then.
fn known_base(root: &Path, base: String, fetch: bool) -> Option<String> {
    if fetch
        && let Some((remote, name)) = base.split_once('/')
        && let Err(e) = git::text(root, &["fetch", "--quiet", remote, name])
    {
        tracing::info!("factory: fetching {base}: {}", e.message);
    }
    git::commit_of(root, &base).ok().flatten().map(|_| base)
}

/// The candidate's changes, for the question whether to open its pull request. An earlier commit of
/// it may hold a secret: it is masked before the text is cut, or half of one could stay.
pub fn describe(root: &Path, base: &str, commit: &str) -> IdeResult<String> {
    let stat = secrets::mask(&git::text(root, &["diff", "--stat", base, commit])?);
    let mut diff = committer::masked_diff(root, &git::text(root, &["diff", "--no-ext-diff", "-M", base, commit])?)?;
    if diff.len() > MAX_DIFF {
        let mut end = MAX_DIFF;
        while !diff.is_char_boundary(end) {
            end -= 1;
        }
        diff.truncate(end);
        diff.push_str("\n… The rest is in the candidate's changes.\n");
    }
    Ok(format!("{stat}\n{diff}"))
}

/// The remote the repository at `root` is worked with: `origin`, else the one that is on Azure
/// DevOps, else the first.
pub fn remote(root: &Path) -> String {
    let all = ide_vcs::Repo::discover(root).and_then(|repo| repo.map_or_else(|| Ok(Vec::new()), |r| r.remotes()));
    let all = all.unwrap_or_else(|e| {
        tracing::info!("factory: reading the remotes of {}: {}", root.display(), e.message);
        Vec::new()
    });
    worked_with(&all).map_or_else(|| ORIGIN.to_owned(), |r| r.name.clone())
}

fn worked_with(all: &[ide_vcs::Remote]) -> Option<&ide_vcs::Remote> {
    let mut there = all.iter().filter(|r| ado_of(r).is_some());
    let only = there.next().filter(|_| there.next().is_none());
    all.iter().find(|r| r.name == ORIGIN).or(only).or(all.first())
}

fn ado_of(remote: &ide_vcs::Remote) -> Option<AdoRepoRef> {
    ide_azure_devops::parse_remote(remote.resolved_url.as_deref().unwrap_or(&remote.url))
}

/// The repository a pull request's page is in: a number alone names one in every repository.
pub(super) fn repository_of(page: &str) -> Option<AdoRepoRef> {
    ide_azure_devops::parse_remote(page.split_once("/pullrequest/")?.0)
}

/// Azure DevOps does not mind the case of a name.
pub(super) fn is_same(a: &AdoRepoRef, b: &AdoRepoRef) -> bool {
    let same = |a: &str, b: &str| a.to_lowercase() == b.to_lowercase();
    same(&a.org, &b.org) && same(&a.project, &b.project) && same(&a.repo, &b.repo)
}

/// Pushes `commit` as `branch` to `remote`, hooks and all, and makes it the branch's upstream.
/// The factory works only in a trusted project, so its hooks and transports may run.
pub fn push(root: &Path, remote: &str, branch: &str, commit: &str, cancel: &CancellationToken) -> IdeResult<()> {
    let repo = ide_vcs::Repo::discover(root)?
        .ok_or_else(|| IdeError::unavailable("The project is not in a Git repository"))?;
    repo.set_execution_allowed(true);
    let options = ide_vcs::PushBranchOptions {
        revision: Some(commit),
        target: Some(branch),
        remote: Some(remote),
        set_upstream: true,
        ..Default::default()
    };
    repo.push_branch_to(branch, options, cancel, &|line| tracing::debug!("factory: push: {line}")).map(drop)
}

/// The Azure DevOps repository of the project's [`remote`], with the host's sign-ins.
pub fn ado(host: &Host, root: &Path) -> IdeResult<(AdoClient, AdoRepoRef)> {
    let repo = ide_vcs::Repo::discover(root)?
        .ok_or_else(|| IdeError::unavailable("The project is not in a Git repository"))?;
    let remotes = repo.remotes()?;
    let found = worked_with(&remotes).and_then(ado_of).ok_or_else(|| {
        IdeError::unavailable("The project's origin is not an Azure DevOps repository: pull requests are opened there")
    })?;
    #[cfg(all(test, debug_assertions))]
    if let Some(client) = stand_in::client_of(&found.org) {
        return Ok((client, found));
    }
    let pats = host.ado_pats.clone();
    let auth = ide_azure_devops::Auth::new(Arc::new(move |org| pats.get(org)));
    Ok((AdoClient::new(found.org.clone(), auth), found))
}

/// The pull request as the board keeps it.
pub fn pull_request(pr: &AdoPrSummary, candidate: &str, commit: &str, opened_ms: f64) -> PullRequest {
    PullRequest {
        provider: "azureDevOps".into(),
        id: pr.id,
        url: Some(pr.web_url.clone()),
        title: pr.title.clone(),
        source: pr.source_branch.clone(),
        target: pr.target_branch.clone(),
        state: state_of(pr.status),
        approvals: 0,
        rejections: 0,
        checks: None,
        threads: 0,
        candidate: candidate.into(),
        pushed: commit.into(),
        merge_commit: None,
        opened_ms,
        checked_ms: None,
        required: None,
        build: None,
        build_url: None,
        // Whoever knows the task knows its repository.
        repository: None,
    }
}

pub(super) fn state_of(status: AdoPrStatus) -> PullRequestState {
    match status {
        AdoPrStatus::Completed => PullRequestState::Merged,
        AdoPrStatus::Abandoned => PullRequestState::Abandoned,
        AdoPrStatus::Active | AdoPrStatus::NotSet => PullRequestState::Open,
    }
}

/// The pull request of a task whose `commit` was pushed as `branch`: the `known` one, whatever became
/// of it; else the open one a cut-off attempt made; else a new one. The name of the branch alone says
/// nothing: an earlier task of the same ticket had the same.
#[allow(clippy::too_many_arguments)]
pub async fn open(
    client: &AdoClient,
    repo: &AdoRepoRef,
    known: Option<u32>,
    branch: &str,
    commit: &str,
    target: &str,
    (title, description): (&str, &str),
    cancel: &CancellationToken,
) -> IdeResult<AdoPrSummary> {
    use ide_azure_devops::api;
    if let Some(id) = known {
        return Ok(api::pr_get(client, repo, id, cancel).await?.pr);
    }
    let Some(pr) = api::open_pr_for_branch(client, repo, branch, cancel).await? else {
        return api::pr_create(client, repo, branch, target, title, description, false, cancel).await;
    };
    for look in 1..=LOOKS {
        let now = api::pr_get(client, repo, pr.id, cancel).await?;
        if now.source_commit.as_deref() == Some(commit) {
            return Ok(now.pr);
        }
        // Azure DevOps takes a moment to see a push.
        if look < LOOKS {
            tokio::select! {
                () = cancel.cancelled() => return Err(IdeError::cancelled()),
                () = tokio::time::sleep(BETWEEN_LOOKS) => {}
            }
        }
    }
    let why = format!("Another pull request is open from `{branch}`: !{}. Close it, or take its branch.", pr.id);
    Err(IdeError::new(ErrorKind::AlreadyExists, why))
}

/// What the pull request says now. `merge_commit` is looked for only once it is merged.
pub async fn read(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    cancel: &CancellationToken,
) -> IdeResult<(ReviewUpdate, Option<String>)> {
    use ide_azure_devops::api;
    let details = api::pr_get(client, repo, id, cancel).await?;
    let state = state_of(details.pr.status);
    let people = details.pr.reviewers.iter().filter(|r| !r.is_container);
    let approvals = people.clone().filter(|r| r.vote >= 5).count() as u32;
    let rejections = people.filter(|r| r.vote == -10).count() as u32;
    let found = match api::pr_checks(client, repo, id, cancel).await {
        Ok(found) => Some(found),
        Err(e) => {
            tracing::info!("factory: reading the checks of pull request {id}: {}", e.message);
            None
        }
    };
    let checks = found.as_ref().and_then(checks_line);
    let policies = found.map(|f| f.policies).unwrap_or_default();
    let (build, build_url) = build_of(&policies, &details.pr.web_url);
    let threads = api::pr_threads(client, repo, id, None, cancel).await?;
    let comments: Vec<ReviewComment> = threads
        .into_iter()
        .filter(|t| t.status == AdoThreadStatus::Active && !t.system)
        .filter_map(|t| {
            let first = t.comments.iter().find(|c| c.parent_id == 0 && c.kind == AdoCommentKind::Text)?;
            let replies: Vec<String> = t
                .comments
                .iter()
                .filter(|c| c.id != first.id && c.kind == AdoCommentKind::Text)
                .map(|c| format!("{}: {}", c.author.display_name, c.content.trim()))
                .collect();
            let mut text = first.content.trim().to_owned();
            if !replies.is_empty() {
                text.push_str(&format!(" (then {})", replies.join("; ")));
            }
            let place = t.anchor.as_ref().map(|a| match a.right.or(a.left) {
                Some(range) => format!("{}:{}", a.path, range.line + 1),
                None => a.path.clone(),
            });
            Some(ReviewComment { thread: t.id, author: first.author.display_name.clone(), text, place })
        })
        .collect();
    let update = ReviewUpdate {
        state,
        approvals,
        rejections,
        checks,
        threads: comments.len() as u32,
        comments,
        merge_commit: None,
        note: None,
        required: reviewing::approvals(&policies),
        build,
        build_url,
        conflict: details.source_commit.filter(|_| details.pr.merge_status.as_deref() == Some("conflicts")),
    };
    let merged = (state == PullRequestState::Merged).then_some(details.merge_commit).flatten();
    Ok((update, merged))
}

/// How the build the merge waits for stands, and its page: a pull request's page and its builds are
/// in the same project.
fn build_of(policies: &[AdoPolicyCheck], pull_request: &str) -> (Option<BuildState>, Option<String>) {
    let Some(build) = reviewing::worst_build(policies) else { return (None, None) };
    let state = match reviewing::check_state(build) {
        MergeCheckState::Running => BuildState::Running,
        MergeCheckState::Passed => BuildState::Passed,
        MergeCheckState::Failed => BuildState::Failed,
    };
    let project = pull_request.split_once("/_git/").map(|(project, _)| project);
    let page = build.build_id.zip(project).map(|(id, project)| format!("{project}/_build/results?buildId={id}"));
    (Some(state), page)
}

/// "build running", "Build failed", "checks passed".
fn checks_line(found: &ide_azure_devops::AdoPrChecks) -> Option<String> {
    let blocking: Vec<_> = found.policies.iter().filter(|p| p.blocking).collect();
    let failed = blocking.iter().find(|p| matches!(p.state, AdoCheckState::Failed | AdoCheckState::Error));
    if let Some(p) = failed {
        return Some(format!("{} failed", p.name));
    }
    let running = blocking.iter().find(|p| matches!(p.state, AdoCheckState::Running | AdoCheckState::Pending));
    if let Some(p) = running {
        return Some(format!("{} running", p.name));
    }
    (!blocking.is_empty()).then(|| "checks passed".into())
}

/// The commit the target branch has the work in: the merge Azure DevOps made, else the target's
/// tip, after fetching it.
pub fn merged_commit(root: &Path, remote: &str, target: &str, merge: Option<&str>) -> IdeResult<String> {
    git::text(root, &["fetch", "--quiet", remote, target])?;
    if let Some(commit) = merge
        && git::commit_of(root, commit)?.is_some()
    {
        return Ok(commit.to_owned());
    }
    git::commit_of(root, &format!("refs/remotes/{remote}/{target}"))?
        .ok_or_else(|| IdeError::unavailable(format!("{remote}/{target} can't be read after the merge")))
}

/// Deletes the local branch of a merged task once no worktree has it, also none that can't be reached
/// now. `tip` is what was looked at: a branch that has moved since stays, with an error.
pub fn forget_branch(root: &Path, branch: &str, tip: &str) -> IdeResult<()> {
    let name = git::branch_ref(branch);
    let used = format!("branch {name}");
    if git::text(root, &["worktree", "list", "--porcelain"])?.lines().any(|l| l == used)
        || git::commit_of(root, &name)?.is_none()
    {
        return Ok(());
    }
    git::text(root, &["update-ref", "-d", &name, tip])?;
    // Its settings, when it had any.
    git::run(root, &["config", "--local", "--remove-section", &format!("branch.{branch}")]).map(drop)
}

/// A Jira client for the project's site: the workflow's, else the one a token is saved for.
pub(super) async fn jira(host: &Host, root: &Path) -> IdeResult<(JiraClient, Option<Workflow>)> {
    let found = {
        let root = root.to_path_buf();
        super::blocking(move || Ok(workflow(&root))).await?
    };
    let site = match found.as_ref().and_then(|w| w.jira.as_ref()) {
        Some(jira) => JiraSite::parse(&jira.base_url)?,
        None => {
            let pats = host.jira_pats.clone();
            let keys = super::blocking(move || Ok(pats.keys())).await?;
            keys.first().and_then(|k| JiraSite::from_pat_key(k).ok()).ok_or_else(|| {
                IdeError::unavailable(
                    "No Jira site is set: add [jira] base_url to .openidea/workflow.toml or set a token in Settings › Version Control › Jira",
                )
            })?
        }
    };
    let pats = host.jira_pats.clone();
    Ok((JiraClient::new(site, ide_jira::Auth::new(Arc::new(move |key| pats.get(key)))), found))
}

/// The existing ticket `key` names.
pub async fn find_ticket(host: &Host, root: &Path, key: &str) -> IdeResult<Ticket> {
    let (client, _) = jira(host, root).await?;
    let issue = ide_jira::api::issue(&client, key.trim(), &CancellationToken::new()).await?;
    Ok(Ticket { key: issue.key, title: issue.summary, kind: issue.issue_type, url: Some(issue.url) })
}

/// The one key a lookup asks Jira about: of the workflow's project, when it names one.
pub fn ticket_key(keys: &[String], project: Option<&str>) -> Result<String, String> {
    let ours =
        |key: &&String| project.is_none_or(|p| key.split_once('-').is_some_and(|(q, _)| q.eq_ignore_ascii_case(p)));
    match keys.iter().filter(ours).collect::<Vec<_>>().as_slice() {
        [key] => Ok((*key).clone()),
        [] => Err(match project {
            Some(p) => format!("It names no {p} ticket."),
            None => "It names no ticket.".into(),
        }),
        several => {
            let names: Vec<&str> = several.iter().map(|k| k.as_str()).collect();
            Err(format!("It names {}.", names.join(" and ")))
        }
    }
}

/// How a lookup of `key` ended: one Jira doesn't have the Lead looks for, one it couldn't be asked
/// about is looked up again later.
pub fn ticket_outcome(key: &str, found: IdeResult<Ticket>) -> EffectOutcome {
    match found {
        Ok(ticket) => EffectOutcome::TicketFound { ticket },
        Err(e) if e.kind == ErrorKind::NotFound => {
            EffectOutcome::NoTicket { reason: format!("Jira has no ticket {key}."), unreachable: false }
        }
        Err(e) => EffectOutcome::NoTicket { reason: e.message, unreachable: true },
    }
}

/// Looks up the ticket a task names, to link it without asking.
pub async fn look_up_ticket(host: &Host, root: &Path, keys: &[String]) -> IdeResult<EffectOutcome> {
    let found = {
        let root = root.to_path_buf();
        super::blocking(move || Ok(workflow(&root))).await?
    };
    let project = found.and_then(|w| w.jira).map(|j| j.project).filter(|p| !p.trim().is_empty());
    let key = match ticket_key(keys, project.as_deref()) {
        Ok(key) => key,
        Err(reason) => return Ok(EffectOutcome::NoTicket { reason, unreachable: false }),
    };
    Ok(ticket_outcome(&key, find_ticket(host, root, &key).await))
}

/// Moves the ticket to the workflow's status for `step` (`review`, `merged`). What did not work
/// comes back as a sentence for the task's conversation; nothing is moved without a status set.
pub async fn move_ticket(host: &Host, root: &Path, record: &TaskRecord, step: &str) -> Option<String> {
    let key = record.ticket.as_ref()?.key.clone();
    let (client, found) = match jira(host, root).await {
        Ok(found) => found,
        Err(e) => return Some(format!("{key} was not moved in Jira: {}", e.message)),
    };
    let target = found.and_then(|w| w.jira).and_then(|j| j.transitions.get(step).cloned())?;
    match ide_jira::api::transition(&client, &key, &target, &CancellationToken::new()).await {
        Ok(_) => None,
        Err(e) => Some(format!("{key} was not moved to {target} in Jira: {}", e.message)),
    }
}

/// The ticket of the task `part` is a part of, when `step` of this part is one of the whole: `start`
/// when none has begun yet, `merged` when it is the last one.
fn whole_to_move(state: &State, part: u32, step: &str) -> Option<String> {
    let task = state.tasks.get(&part)?;
    let whole = state.tasks.get(&task.card.part_of?).filter(|t| !t.is_aside())?;
    let mut others =
        whole.parts.iter().filter(|id| **id != part).filter_map(|id| state.tasks.get(id)).filter(|t| !t.is_aside());
    let begun = |t: &TaskRecord| t.workspace_ms.is_some() || t.workspace.path.is_some();
    let now = match step {
        "start" => !begun(task) && !others.any(begun),
        "merged" => others.all(|t| t.card.state == TaskState::Done),
        _ => false,
    };
    now.then(|| ticket_of(whole).or_else(|| whole.card.ticket.clone())).flatten()
}

/// Moves the ticket of the task that `part` is a part of: to the workflow's `start` before the first
/// part begins, to `merged` when the last one landed. Nothing for a task that is no part. What did not
/// work comes back as [`move_ticket`] has it.
pub async fn move_whole(host: &Host, root: &Path, factory: &Factory, part: u32, step: &str) -> Option<String> {
    let key = {
        let step = step.to_owned();
        factory.read(move |s| whole_to_move(s, part, &step)).await.ok()??
    };
    let (client, found) = match jira(host, root).await {
        Ok(found) => found,
        Err(e) => return Some(format!("{key} was not moved in Jira: {}", e.message)),
    };
    move_on(&client, found.as_ref(), factory, &key, step).await
}

/// Moves ticket `key` forward to the status of `step`, and shows it on the board. One that somebody
/// has moved as far or further stays where it is.
async fn move_on(
    client: &JiraClient,
    workflow: Option<&Workflow>,
    factory: &Factory,
    key: &str,
    step: &str,
) -> Option<String> {
    let target = workflow?.jira.as_ref()?.transitions.get(step)?;
    let cancel = CancellationToken::new();
    let done = async {
        let from = ide_jira::api::issue(client, key, &cancel).await?.status;
        let category = from.as_ref().and_then(|s| s.category.as_deref());
        if category == Some("done") || (step == "start" && category.is_some_and(|c| c != "new")) {
            return Ok(());
        }
        let outcome = ide_jira::api::transition(client, key, target, &cancel).await?;
        if !outcome.moved {
            return Ok(());
        }
        let shown = mirror::moved_ticket(key, &outcome, workflow);
        let seen = SeenMove {
            key: key.to_owned(),
            from: from.map(|s| s.name),
            to: outcome.status,
            by: TicketMover::Lead,
            who: None,
            at_ms: super::now_ms(),
        };
        let recorded = factory.record(move |c| {
            // Whose move it was comes first: the second one takes in where the ticket is.
            moves_seen(c, &[seen])?;
            moved(c, &shown)
        });
        if let Err(e) = recorded.await {
            tracing::info!("factory: showing where {key} was moved to: {}", e.message);
        }
        Ok(())
    };
    let done: IdeResult<()> = done.await;
    done.err().map(|e| format!("{key} was not moved to {target} in Jira: {}", e.message))
}

#[cfg(all(test, debug_assertions))]
pub(super) mod stand_in;

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    /// A repository beside home, on `develop`, with its folder at `root`.
    pub fn payments(root: Option<&str>) -> ide_factory::RepositoryRecord {
        ide_factory::RepositoryRecord {
            id: "payments".into(),
            name: "payments".into(),
            remote: Some("https://dev.azure.com/acme/shop/_git/payments".into()),
            root: root.map(|root| ide_core::IpcPath(root.into())),
            cloned: false,
            work: ide_factory::RepositoryWork::Works,
            terms: ide_factory::Terms {
                branch: "develop".into(),
                landing: LandingMode::PullRequest { target: Some("develop".into()) },
                commit: ide_factory::CommitRules::default(),
                build: None,
                tests: None,
                builders: 1,
                testers: 1,
            },
            reviewers: vec![],
            tried: vec![],
            trouble: None,
            added_ms: 0.0,
            approved_ms: Some(0.0),
            revision: 1,
        }
    }

    /// An open pull request of a task in `repository`.
    pub fn opened(id: u32, repository: Option<&str>) -> PullRequest {
        let pr: AdoPrSummary = serde_json::from_value(serde_json::json!({
            "id": id, "title": "x", "author": { "id": "a", "displayName": "A", "uniqueName": "" },
            "sourceBranch": "fix/CRT-719-x", "targetBranch": "main", "status": "active", "isDraft": false,
            "mergeStatus": null, "createdAt": "", "closedAt": null, "reviewers": [], "labels": [], "webUrl": "u"
        }))
        .unwrap();
        PullRequest { repository: repository.map(str::to_owned), ..pull_request(&pr, "A", "c1", 0.0) }
    }

    /// A clone of a bare `origin`, with one commit on `main`.
    struct Clone {
        _dir: tempfile::TempDir,
        root: PathBuf,
        origin: PathBuf,
    }

    fn clone() -> Clone {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let (origin, root) = (base.join("origin.git"), base.join("orders"));
        git::text(&base, &["init", "-q", "--bare", "-b", "main", origin.to_str().unwrap()]).unwrap();
        git::text(&base, &["clone", "-q", origin.to_str().unwrap(), root.to_str().unwrap()]).unwrap();
        let c = Clone { _dir: dir, root, origin };
        c.git(&["config", "user.email", "a@example.com"]);
        c.git(&["config", "user.name", "A"]);
        c.git(&["checkout", "-q", "-b", "main"]);
        std::fs::write(c.root.join("a.txt"), "one\n").unwrap();
        git::commit_all(&c.root, "first").unwrap();
        c.git(&["push", "-q", "origin", "main"]);
        c
    }

    impl Clone {
        fn git(&self, args: &[&str]) -> String {
            git::text(&self.root, args).unwrap()
        }
    }

    fn ticket() -> Ticket {
        Ticket {
            key: "CRT-719".into(),
            title: "Store the delivery round table".into(),
            kind: Some("Bug".into()),
            url: None,
        }
    }

    #[test]
    fn a_ticket_names_the_branch_and_folder_by_the_workflow() {
        let c = clone();
        assert_eq!(
            names(&c.root, &ticket()).unwrap(),
            ("fix/CRT-719-store-delivery-round-table".into(), "CRT-719".into())
        );
        std::fs::create_dir_all(c.root.join(".openidea")).unwrap();
        std::fs::write(
            c.root.join(".openidea/workflow.toml"),
            "version = 1\n[worktree]\nbranch = \"{key}/{slug}\"\npath = \"../w/{key}-{type}\"\n",
        )
        .unwrap();
        assert_eq!(
            names(&c.root, &ticket()).unwrap(),
            ("CRT-719/store-delivery-round-table".into(), "CRT-719-fix".into())
        );
    }

    #[test]
    fn work_starts_from_the_remote_base_and_is_pushed_at_its_candidate() {
        let c = clone();
        // The local branch is behind: a task must not count the remote's newer work as its own.
        let first = c.git(&["rev-parse", "HEAD"]).trim().to_owned();
        std::fs::write(c.root.join("b.txt"), "two\n").unwrap();
        git::commit_all(&c.root, "second").unwrap();
        c.git(&["push", "-q", "origin", "main"]);
        c.git(&["reset", "-q", "--hard", &first]);
        assert_eq!(base_ref(&c.root, false, "main", true), "refs/heads/main");
        assert_eq!(base_ref(&c.root, true, "main", true), "origin/main");

        c.git(&["checkout", "-q", "-b", "fix/CRT-719-x", "origin/main"]);
        std::fs::write(c.root.join("a.txt"), "fixed\n").unwrap();
        git::commit_all(&c.root, "Fix it").unwrap();
        let candidate = c.git(&["rev-parse", "HEAD"]).trim().to_owned();
        std::fs::write(c.root.join("a.txt"), "later\n").unwrap();
        git::commit_all(&c.root, "Not handed over yet").unwrap();

        push(&c.root, "origin", "fix/CRT-719-x", &candidate, &CancellationToken::new()).unwrap();
        let remote = git::text(&c.origin, &["rev-parse", "refs/heads/fix/CRT-719-x"]).unwrap();
        assert_eq!(remote.trim(), candidate, "only the candidate is pushed");
        // A push that may have happened already is the same push again.
        push(&c.root, "origin", "fix/CRT-719-x", &candidate, &CancellationToken::new()).unwrap();

        let diff = describe(&c.root, "origin/main", &candidate).unwrap();
        assert!(diff.contains("a.txt") && diff.contains("+fixed") && !diff.contains("b.txt"), "{diff}");
    }

    #[test]
    fn a_repository_without_origin_is_worked_with_its_one_azure_devops_remote() {
        let c = clone();
        assert_eq!(remote(&c.root), "origin");
        c.git(&["remote", "rename", "origin", "azure"]);
        c.git(&["remote", "set-url", "azure", "https://dev.azure.com/acme/shop/_git/payments"]);
        c.git(&["remote", "add", "a-mirror", "https://git.example.com/shop/payments.git"]);
        assert_eq!(remote(&c.root), "azure");
        // Two of them: nothing says which, so it is the first, as Git lists them.
        c.git(&["remote", "add", "backup", "https://dev.azure.com/acme/shop/_git/payments-backup"]);
        assert_eq!(remote(&c.root), "a-mirror");
        // `origin` is what the person calls it, wherever it leads.
        c.git(&["remote", "add", "origin", c.origin.to_str().unwrap()]);
        assert_eq!(remote(&c.root), "origin");
        for name in ["origin", "azure", "backup", "a-mirror"] {
            c.git(&["remote", "remove", name]);
        }
        assert_eq!(remote(&c.root), "origin", "without any a push says itself what is missing");
    }

    #[test]
    fn work_goes_to_a_remote_of_another_name_and_starts_from_it() {
        let c = clone();
        c.git(&["remote", "rename", "origin", "azure"]);
        c.git(&["push", "-q", "azure", "main:develop"]);
        assert_eq!(base_ref(&c.root, true, "main", true), "azure/main");
        let there = |tag: &str| Places {
            root: c.root.clone(),
            data: c.root.join("data"),
            worktrees: c.root.with_extension("worktrees"),
            tag: tag.into(),
        };
        // Beside home the terms name the branch.
        assert_eq!(base_in(&there("orders-"), true, "develop", true), "azure/develop");
        assert_eq!(base_in(&there("orders-"), true, "gone", true), "refs/heads/gone");
        assert_eq!(base_in(&there(""), true, "develop", true), "azure/main", "home goes by its workflow");

        c.git(&["checkout", "-q", "-b", "fix/CRT-719-x"]);
        std::fs::write(c.root.join("a.txt"), "fixed\n").unwrap();
        git::commit_all(&c.root, "Fix it").unwrap();
        let commit = c.git(&["rev-parse", "HEAD"]).trim().to_owned();
        push(&c.root, "azure", "fix/CRT-719-x", &commit, &CancellationToken::new()).unwrap();
        let arrived = git::text(&c.origin, &["rev-parse", "refs/heads/fix/CRT-719-x"]).unwrap();
        assert_eq!(arrived.trim(), commit);
        c.git(&["push", "-q", "azure", "fix/CRT-719-x:develop"]);
        assert_eq!(merged_commit(&c.root, "azure", "develop", None).unwrap(), commit);
    }

    #[test]
    fn a_repository_lands_by_its_own_terms_and_is_never_taken_for_home() {
        let mut state = State::new("p", "Orders", "web");
        state.delegation.landing = LandingMode::Merge;
        state.repositories.push(payments(None));
        assert!(!by_pull_request(&state, None) && !by_pull_request(&state, Some("home")));
        assert!(by_pull_request(&state, Some("payments")));
        let home = Path::new("/work/orders");
        assert_eq!(root_of(&state, home, None).unwrap(), home);
        for id in ["payments", "notify"] {
            assert_eq!(root_of(&state, home, Some(id)).unwrap_err().kind, ErrorKind::Unavailable, "{id}");
        }
    }

    #[test]
    fn a_page_names_the_repository_of_its_pull_request() {
        let of = |page: &str| repository_of(page).map(|r| r.repo);
        assert_eq!(of("https://dev.azure.com/acme/shop/_git/payments/pullrequest/12").as_deref(), Some("payments"));
        assert_eq!(of("https://github.com/acme/payments/pull/12"), None);
        let at = |repo: &str| AdoRepoRef { org: "acme".into(), project: "shop".into(), repo: repo.into() };
        assert!(is_same(&at("payments"), &at("Payments")) && !is_same(&at("payments"), &at("orders")));
    }

    #[test]
    fn a_secret_never_gets_into_the_question_about_the_pull_request() {
        let c = clone();
        let value = format!("ghp_{}", "4Kd9Xz2Lq7Rm5Tn8Vb3W");
        let shown = |filler: usize| {
            std::fs::write(c.root.join("a.txt"), format!("{}\nclone with {value}\n", "a ".repeat(filler))).unwrap();
            git::commit_all(&c.root, "Read the menu").unwrap();
            let raw = git::text(&c.root, &["diff", "--no-ext-diff", "-M", "origin/main", "HEAD"]).unwrap();
            (raw.find(&value).unwrap(), describe(&c.root, "origin/main", "HEAD").unwrap())
        };
        let (at, diff) = shown(1);
        assert!(!diff.contains(&value) && diff.contains("+clone with ghp_••••"), "{diff}");
        // The text is cut in the middle of the value.
        let (at, diff) = shown(1 + (MAX_DIFF - at - 10) / 2);
        assert!((MAX_DIFF - value.len()..MAX_DIFF).contains(&at), "{at}");
        assert!(!diff.contains(&value[..8]) && diff.contains("The rest is in"));
    }

    #[test]
    fn the_merge_is_read_from_the_remote_and_the_branch_goes() {
        let c = clone();
        c.git(&["checkout", "-q", "-b", "fix/CRT-719-x"]);
        std::fs::write(c.root.join("a.txt"), "fixed\n").unwrap();
        git::commit_all(&c.root, "Fix it").unwrap();
        c.git(&["push", "-q", "origin", "fix/CRT-719-x:main"]);
        let merged = c.git(&["rev-parse", "HEAD"]).trim().to_owned();
        assert_eq!(
            merged_commit(&c.root, "origin", "main", Some("0000000000000000000000000000000000000000")).unwrap(),
            merged
        );
        assert_eq!(merged_commit(&c.root, "origin", "main", Some(&merged)).unwrap(), merged);

        // Checked out, it stays.
        forget_branch(&c.root, "fix/CRT-719-x", &merged).unwrap();
        assert!(git::commit_of(&c.root, "refs/heads/fix/CRT-719-x").unwrap().is_some());
        c.git(&["checkout", "-q", "main"]);
        // Somebody committed to it after it was looked at.
        let earlier = c.git(&["rev-parse", "fix/CRT-719-x^"]).trim().to_owned();
        assert!(forget_branch(&c.root, "fix/CRT-719-x", &earlier).is_err());
        assert_eq!(git::commit_of(&c.root, "refs/heads/fix/CRT-719-x").unwrap().as_ref(), Some(&merged));
        forget_branch(&c.root, "fix/CRT-719-x", &merged).unwrap();
        assert!(git::commit_of(&c.root, "refs/heads/fix/CRT-719-x").unwrap().is_none());
        forget_branch(&c.root, "fix/CRT-719-x", &merged).unwrap();
    }

    #[test]
    fn checks_are_said_in_a_few_words() {
        use ide_azure_devops::{AdoPolicyCheck, AdoPrChecks};
        let policy = |name: &str, state, blocking| AdoPolicyCheck {
            id: name.into(),
            name: name.into(),
            kind: "Build".into(),
            state,
            blocking,
            expired: false,
            build_id: None,
            approvals: None,
            completed_at: None,
        };
        let checks = |policies| AdoPrChecks { policies, statuses: vec![] };
        assert_eq!(checks_line(&checks(vec![])), None);
        assert_eq!(
            checks_line(&checks(vec![policy("Build", AdoCheckState::Running, true)])).as_deref(),
            Some("Build running")
        );
        assert_eq!(
            checks_line(&checks(vec![
                policy("Build", AdoCheckState::Running, true),
                policy("Lint", AdoCheckState::Failed, true),
                policy("Optional", AdoCheckState::Failed, false),
            ]))
            .as_deref(),
            Some("Lint failed")
        );
        assert_eq!(
            checks_line(&checks(vec![policy("Build", AdoCheckState::Succeeded, true)])).as_deref(),
            Some("checks passed")
        );
    }

    #[test]
    fn a_build_has_a_state_and_a_page() {
        let policy = |kind: &str, state, build_id| AdoPolicyCheck {
            id: kind.into(),
            name: kind.into(),
            kind: kind.into(),
            state,
            blocking: true,
            expired: false,
            build_id,
            approvals: None,
            completed_at: None,
        };
        let at = "https://dev.azure.com/example/Orders%20App/_git/orders/pullrequest/8768";
        assert_eq!(build_of(&[], at), (None, None));
        assert_eq!(build_of(&[policy("Comment requirements", AdoCheckState::Failed, None)], at), (None, None));
        let builds =
            [policy("Build", AdoCheckState::Succeeded, Some(1)), policy("Build", AdoCheckState::Failed, Some(2))];
        let page = "https://dev.azure.com/example/Orders%20App/_build/results?buildId=2";
        assert_eq!(build_of(&builds, at), (Some(BuildState::Failed), Some(page.into())));
        let queued = [policy("Build", AdoCheckState::Pending, None)];
        assert_eq!(build_of(&queued, at), (Some(BuildState::Running), None));
    }

    #[test]
    fn the_ticket_of_the_whole_moves_with_its_first_and_its_last_part() {
        let mut state = State::new("p", "Orders", "web");
        let mut add = |id: u32, f: &dyn Fn(&mut TaskRecord)| {
            let mut task = TaskRecord::new(id, "Points per guest", 0.0);
            f(&mut task);
            state.tasks.insert(id, task);
        };
        add(57, &|t| {
            t.parts = vec![61, 62];
            t.ticket = Some(Ticket { key: "CRT-820".into(), ..ticket() });
        });
        add(61, &|t| t.card.part_of = Some(57));
        add(62, &|t| t.card.part_of = Some(57));
        add(47, &|t| t.ticket = Some(ticket()));
        let whole = Some("CRT-820".to_owned());
        assert_eq!(whole_to_move(&state, 61, "start"), whole);
        assert_eq!(whole_to_move(&state, 61, "review"), None);
        assert_eq!(whole_to_move(&state, 61, "merged"), None, "the other one is not done");
        assert_eq!(whole_to_move(&state, 47, "start"), None, "it is no part");

        state.tasks.get_mut(&61).unwrap().workspace_ms = Some(1.0);
        assert_eq!(whole_to_move(&state, 61, "start"), None);
        assert_eq!(whole_to_move(&state, 62, "start"), None, "one has begun");
        state.tasks.get_mut(&61).unwrap().card.state = TaskState::Done;
        assert_eq!(whole_to_move(&state, 62, "merged"), whole);
    }

    #[test]
    fn a_lookup_asks_jira_about_the_one_key_of_the_project() {
        let keys = |k: &[&str]| k.iter().map(|k| (*k).to_owned()).collect::<Vec<_>>();
        assert_eq!(ticket_key(&keys(&["CRT-692"]), Some("CRT")), Ok("CRT-692".into()));
        assert_eq!(ticket_key(&keys(&["OPS-1", "CRT-692"]), Some("crt")), Ok("CRT-692".into()));
        assert_eq!(ticket_key(&keys(&["OPS-1"]), Some("CRT")), Err("It names no CRT ticket.".into()));
        assert_eq!(ticket_key(&keys(&["CRT-1", "CRT-2"]), Some("CRT")), Err("It names CRT-1 and CRT-2.".into()));
        assert_eq!(ticket_key(&keys(&["OPS-1"]), None), Ok("OPS-1".into()));
    }

    #[test]
    fn a_ticket_jira_lacks_is_reported_and_one_it_could_not_be_asked_about_is_looked_up_again() {
        assert_eq!(ticket_outcome("CRT-692", Ok(ticket())), EffectOutcome::TicketFound { ticket: ticket() });
        let missing = IdeError::new(ErrorKind::NotFound, "Issue Does Not Exist");
        assert_eq!(
            ticket_outcome("CRT-9", Err(missing)),
            EffectOutcome::NoTicket { reason: "Jira has no ticket CRT-9.".into(), unreachable: false }
        );
        let signed_out = IdeError::new(ErrorKind::PermissionDenied, "Jira asked to sign in.");
        assert_eq!(
            ticket_outcome("CRT-9", Err(signed_out)),
            EffectOutcome::NoTicket { reason: "Jira asked to sign in.".into(), unreachable: true }
        );
    }
}
