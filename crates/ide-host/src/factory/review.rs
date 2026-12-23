//! Landing by pull request on the host: names a task's branch after its ticket, pushes it, opens
//! its pull request in Azure DevOps, moves the ticket in Jira and reads the pull request until it
//! is merged or abandoned. Only the host pushes; the agents still can't.

use super::git;
use crate::Host;
use ide_azure_devops::{
    AdoCheckState, AdoClient, AdoCommentKind, AdoPrStatus, AdoPrSummary, AdoRepoRef, AdoThreadStatus,
};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::state::{EffectOutcome, ReviewComment, ReviewUpdate, TaskRecord};
use ide_factory::{LandingMode, PullRequest, PullRequestState, State, Ticket};
use ide_jira::{JiraClient, JiraSite};
use ide_workspace::workflow::{Workflow, WorkflowWorktree};
use std::path::Path;
use std::sync::Arc;

const REMOTE: &str = "origin";
/// A diff shown with the question is cut here; the whole one is in the candidate's view.
const MAX_DIFF: usize = 200 * 1024;

pub fn by_pull_request(state: &State) -> bool {
    matches!(state.delegation.landing, LandingMode::PullRequest { .. })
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
    let base = workflow(root).map(|w| w.worktree.base).unwrap_or_else(|| WorkflowWorktree::default().base);
    if fetch
        && let Some((remote, name)) = base.split_once('/')
        && let Err(e) = git::text(root, &["fetch", "--quiet", remote, name])
    {
        tracing::info!("factory: fetching {base}: {}", e.message);
    }
    match git::commit_of(root, &base) {
        Ok(Some(_)) => base,
        _ => own,
    }
}

/// The candidate's changes, for the question whether to open its pull request.
pub fn describe(root: &Path, base: &str, commit: &str) -> IdeResult<String> {
    let stat = git::text(root, &["diff", "--stat", base, commit])?;
    let mut diff = git::text(root, &["diff", "--no-ext-diff", "-M", base, commit])?;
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

/// Pushes `commit` as `branch` to `origin`, hooks and all, and makes it the branch's upstream.
/// The factory works only in a trusted project, so its hooks and transports may run.
pub fn push(root: &Path, branch: &str, commit: &str, cancel: &CancellationToken) -> IdeResult<()> {
    let repo = ide_vcs::Repo::discover(root)?
        .ok_or_else(|| IdeError::unavailable("The project is not in a Git repository"))?;
    repo.set_execution_allowed(true);
    let options = ide_vcs::PushBranchOptions {
        revision: Some(commit),
        target: Some(branch),
        remote: Some(REMOTE),
        set_upstream: true,
        ..Default::default()
    };
    repo.push_branch_to(branch, options, cancel, &|line| tracing::debug!("factory: push: {line}")).map(drop)
}

/// The Azure DevOps repository of the project's `origin`, with the host's sign-ins.
pub fn ado(host: &Host, root: &Path) -> IdeResult<(AdoClient, AdoRepoRef)> {
    let repo = ide_vcs::Repo::discover(root)?
        .ok_or_else(|| IdeError::unavailable("The project is not in a Git repository"))?;
    let remotes = repo.remotes()?;
    let origin = remotes.iter().find(|r| r.name == REMOTE).or(remotes.first());
    let found = origin.and_then(|r| ide_azure_devops::parse_remote(r.resolved_url.as_deref().unwrap_or(&r.url)));
    let found = found.ok_or_else(|| {
        IdeError::unavailable("The project's origin is not an Azure DevOps repository: pull requests are opened there")
    })?;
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
    }
}

pub(super) fn state_of(status: AdoPrStatus) -> PullRequestState {
    match status {
        AdoPrStatus::Completed => PullRequestState::Merged,
        AdoPrStatus::Abandoned => PullRequestState::Abandoned,
        AdoPrStatus::Active | AdoPrStatus::NotSet => PullRequestState::Open,
    }
}

/// Opens the pull request of `branch`, unless one is open or merged already.
pub async fn open(
    client: &AdoClient,
    repo: &AdoRepoRef,
    branch: &str,
    target: &str,
    (title, description): (&str, &str),
    cancel: &CancellationToken,
) -> IdeResult<AdoPrSummary> {
    let known = ide_azure_devops::api::pr_for_branch(client, repo, branch, cancel).await?;
    if let Some(pr) = known.filter(|p| matches!(p.status, AdoPrStatus::Active | AdoPrStatus::Completed)) {
        return Ok(pr);
    }
    ide_azure_devops::api::pr_create(client, repo, branch, target, title, description, false, cancel).await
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
    let checks = match api::pr_checks(client, repo, id, cancel).await {
        Ok(found) => checks_line(&found),
        Err(e) => {
            tracing::info!("factory: reading the checks of pull request {id}: {}", e.message);
            None
        }
    };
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
        conflict: details.source_commit.filter(|_| details.pr.merge_status.as_deref() == Some("conflicts")),
    };
    let merged = (state == PullRequestState::Merged).then_some(details.merge_commit).flatten();
    Ok((update, merged))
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
pub fn merged_commit(root: &Path, target: &str, merge: Option<&str>) -> IdeResult<String> {
    git::text(root, &["fetch", "--quiet", REMOTE, target])?;
    if let Some(commit) = merge
        && git::commit_of(root, commit)?.is_some()
    {
        return Ok(commit.to_owned());
    }
    git::commit_of(root, &format!("refs/remotes/{REMOTE}/{target}"))?
        .ok_or_else(|| IdeError::unavailable(format!("{REMOTE}/{target} can't be read after the merge")))
}

/// Deletes the local branch of a merged task once no worktree has it.
pub fn forget_branch(root: &Path, branch: &str) -> IdeResult<()> {
    if git::checkout_of(root, branch)?.is_some() || git::commit_of(root, &git::branch_ref(branch))?.is_none() {
        return Ok(());
    }
    git::text(root, &["branch", "-D", branch]).map(drop)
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

/// How a lookup of `key` ended: a ticket Jira doesn't have is asked for, one it couldn't be asked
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    /// A clone of a bare `origin`, with one commit on `main`.
    struct Clone {
        _dir: tempfile::TempDir,
        root: PathBuf,
        origin: PathBuf,
    }

    fn clone() -> Clone {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let (origin, root) = (base.join("origin.git"), base.join("certmngr"));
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
            title: "Store the certification round table".into(),
            kind: Some("Bug".into()),
            url: None,
        }
    }

    #[test]
    fn a_ticket_names_the_branch_and_folder_by_the_workflow() {
        let c = clone();
        assert_eq!(
            names(&c.root, &ticket()).unwrap(),
            ("fix/CRT-719-store-certification-round-table".into(), "CRT-719".into())
        );
        std::fs::create_dir_all(c.root.join(".openidea")).unwrap();
        std::fs::write(
            c.root.join(".openidea/workflow.toml"),
            "version = 1\n[worktree]\nbranch = \"{key}/{slug}\"\npath = \"../w/{key}-{type}\"\n",
        )
        .unwrap();
        assert_eq!(
            names(&c.root, &ticket()).unwrap(),
            ("CRT-719/store-certification-round-table".into(), "CRT-719-fix".into())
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

        push(&c.root, "fix/CRT-719-x", &candidate, &CancellationToken::new()).unwrap();
        let remote = git::text(&c.origin, &["rev-parse", "refs/heads/fix/CRT-719-x"]).unwrap();
        assert_eq!(remote.trim(), candidate, "only the candidate is pushed");
        // A push that may have happened already is the same push again.
        push(&c.root, "fix/CRT-719-x", &candidate, &CancellationToken::new()).unwrap();

        let diff = describe(&c.root, "origin/main", &candidate).unwrap();
        assert!(diff.contains("a.txt") && diff.contains("+fixed") && !diff.contains("b.txt"), "{diff}");
    }

    #[test]
    fn the_merge_is_read_from_the_remote_and_the_branch_goes() {
        let c = clone();
        c.git(&["checkout", "-q", "-b", "fix/CRT-719-x"]);
        std::fs::write(c.root.join("a.txt"), "fixed\n").unwrap();
        git::commit_all(&c.root, "Fix it").unwrap();
        c.git(&["push", "-q", "origin", "fix/CRT-719-x:main"]);
        let merged = c.git(&["rev-parse", "HEAD"]).trim().to_owned();
        assert_eq!(merged_commit(&c.root, "main", Some("0000000000000000000000000000000000000000")).unwrap(), merged);
        assert_eq!(merged_commit(&c.root, "main", Some(&merged)).unwrap(), merged);

        // Checked out, it stays.
        forget_branch(&c.root, "fix/CRT-719-x").unwrap();
        assert!(git::commit_of(&c.root, "refs/heads/fix/CRT-719-x").unwrap().is_some());
        c.git(&["checkout", "-q", "main"]);
        forget_branch(&c.root, "fix/CRT-719-x").unwrap();
        assert!(git::commit_of(&c.root, "refs/heads/fix/CRT-719-x").unwrap().is_none());
        forget_branch(&c.root, "fix/CRT-719-x").unwrap();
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
    fn a_lookup_asks_jira_about_the_one_key_of_the_project() {
        let keys = |k: &[&str]| k.iter().map(|k| (*k).to_owned()).collect::<Vec<_>>();
        assert_eq!(ticket_key(&keys(&["CRT-692"]), Some("CRT")), Ok("CRT-692".into()));
        assert_eq!(ticket_key(&keys(&["OPS-1", "CRT-692"]), Some("crt")), Ok("CRT-692".into()));
        assert_eq!(ticket_key(&keys(&["OPS-1"]), Some("CRT")), Err("It names no CRT ticket.".into()));
        assert_eq!(ticket_key(&keys(&["CRT-1", "CRT-2"]), Some("CRT")), Err("It names CRT-1 and CRT-2.".into()));
        assert_eq!(ticket_key(&keys(&["OPS-1"]), None), Ok("OPS-1".into()));
    }

    #[test]
    fn a_ticket_jira_lacks_is_asked_for_and_one_it_could_not_be_asked_about_is_looked_up_again() {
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
