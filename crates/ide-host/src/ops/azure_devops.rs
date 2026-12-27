//! Azure DevOps pull requests (`ide-azure-devops`, through the REST API) for the project of
//! the window, and the pipeline runs and approvals of an organization's project.
//!
//! Runs on the project host, so a remote window uses the remote host's `az` sign-in and
//! saved PATs.

use super::{Channel, blocking};
use crate::Host;
use crate::Project;
use ide_azure_devops::{
    AdoApproval, AdoAuthStatus, AdoAvailability, AdoClient, AdoComment, AdoIdentity, AdoIteration, AdoNewPr,
    AdoNewThread, AdoPrChange, AdoPrChecks, AdoPrDetails, AdoPrQuery, AdoPrSummary, AdoRemote, AdoRepoRef, AdoRun,
    AdoThread, AdoThreadStatus, AdoTimelineRecord, AdoWorkItem, Auth, api, auth, git, parse_remote, pipelines,
};
use ide_command::command;
use ide_core::{CancellationToken, IdeError, IdeResult, RequestId};
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The project repository `repo` names, else the project's primary repository.
fn root(host: &Host, window: &str, repo: Option<PathBuf>) -> IdeResult<PathBuf> {
    let project = host.project(window)?;
    if !project.git_enabled() {
        return Err(IdeError::unavailable("Git integration is disabled in Settings › Version Control › Git"));
    }
    match repo {
        Some(at) => project.with_repo_at(Some(&at), |r| Ok(r.root().to_path_buf())),
        None => Ok(project.repos().primary().map_or_else(|| project.root.clone(), |r| r.root().to_path_buf())),
    }
}

/// The Azure DevOps remotes of every repository of the project; `origin` first in each.
fn remotes(project: &Project) -> Vec<AdoRemote> {
    if !project.git_enabled() {
        return Vec::new();
    }
    let mut out = Vec::new();
    for repo in project.known_repos().all() {
        let mut found: Vec<AdoRemote> = repo
            .remotes()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|r| {
                let parsed = parse_remote(r.resolved_url.as_deref().unwrap_or(&r.url))?;
                Some(AdoRemote { root: repo.root().display().to_string(), remote: r.name, url: r.url, repo: parsed })
            })
            .collect();
        found.sort_by_key(|r| r.remote != "origin");
        out.extend(found);
    }
    out
}

/// The Azure DevOps repository of the project repository at `repo` (the primary one when `None`).
async fn repo_ref(host: &Host, window: &str, repo: Option<PathBuf>) -> IdeResult<Option<AdoRepoRef>> {
    let root = root(host, window, repo)?.display().to_string();
    let project = host.project(window)?;
    let all = blocking(move || Ok(remotes(&project))).await?;
    Ok(all.into_iter().find(|r| r.root == root).map(|r| r.repo))
}

fn auth(host: &Host) -> Auth {
    let pats = host.ado_pats.clone();
    Auth::new(Arc::new(move |org| pats.get(org)))
}

/// The Azure DevOps remotes of the project's repositories; local only, no network.
#[command(trust = trusted)]
pub async fn ado_detect(host: &Host, window: &str) -> IdeResult<Vec<AdoRemote>> {
    let project = host.project(window)?;
    blocking(move || Ok(remotes(&project))).await
}

/// Connects to the Azure DevOps repository of `repo`: the signed-in user and the repository.
#[command(trust = trusted)]
pub async fn ado_connect(host: &Host, window: &str, repo: Option<PathBuf>) -> IdeResult<AdoAvailability> {
    let Some(repo) = repo_ref(host, window, repo).await? else { return Ok(AdoAvailability::NoRemote) };
    let client = AdoClient::new(repo.org.clone(), auth(host));
    api::availability(&client, &repo, &CancellationToken::new()).await
}

/// One page of the repository's pull requests.
#[command(trust = trusted)]
pub async fn ado_pr_list(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    request: RequestId,
    query: AdoPrQuery,
) -> IdeResult<Vec<AdoPrSummary>> {
    let repo = repo_ref(host, window, repo)
        .await?
        .ok_or_else(|| IdeError::unavailable("The repository has no Azure DevOps remote"))?;
    let client = AdoClient::new(repo.org.clone(), auth(host));
    let cancel = host.begin_request(request);
    let result = api::pr_list(&client, &repo, &query, &cancel).await;
    host.end_request(request);
    result
}

/// The Azure DevOps repository of `repo` and a client for its organization; fails when it has no
/// Azure DevOps remote.
async fn client(host: &Host, window: &str, repo: Option<PathBuf>) -> IdeResult<(AdoClient, AdoRepoRef)> {
    let r = repo_ref(host, window, repo)
        .await?
        .ok_or_else(|| IdeError::unavailable("The repository has no Azure DevOps remote"))?;
    Ok((AdoClient::new(r.org.clone(), auth(host)), r))
}

/// Emits `VcsChanged` after operations that move HEAD or refs (checkout, push).
fn vcs_changed(host: &Host, window: &str, root: &Path) {
    if let Ok(p) = host.project(window) {
        p.sink.emit(ide_core::IdeEvent::VcsChanged { root: ide_core::IpcPath(root.to_path_buf()) });
    }
}

/// The git remote of the project repository `root` that points at Azure DevOps (`origin` first).
async fn ado_remote_name(host: &Host, window: &str, root: &Path) -> IdeResult<String> {
    let project = host.project(window)?;
    let root = root.display().to_string();
    let all = blocking(move || Ok(remotes(&project))).await?;
    all.into_iter()
        .find(|r| r.root == root)
        .map(|r| r.remote)
        .ok_or_else(|| IdeError::unavailable("The repository has no Azure DevOps remote"))
}

#[command(trust = trusted)]
pub async fn ado_pr_get(host: &Host, window: &str, repo: Option<PathBuf>, id: u32) -> IdeResult<AdoPrDetails> {
    let (client, r) = client(host, window, repo).await?;
    api::pr_get(&client, &r, id, &CancellationToken::new()).await
}

/// The pull request of `branch` (the repository's current branch when `None`); `None` when it has none.
#[command(trust = trusted)]
pub async fn ado_pr_for_branch(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    branch: Option<String>,
) -> IdeResult<Option<AdoPrSummary>> {
    let branch = match branch.filter(|b| !b.trim().is_empty()) {
        Some(b) => b,
        None => {
            let dir = root(host, window, repo.clone())?;
            match blocking(move || git::current_branch(&dir)).await {
                Ok(b) => b,
                Err(_) => return Ok(None),
            }
        }
    };
    let (client, r) = client(host, window, repo).await?;
    api::pr_for_branch(&client, &r, &branch, &CancellationToken::new()).await
}

/// Branch policies and statuses of the pull request.
#[command(trust = trusted)]
pub async fn ado_pr_checks(host: &Host, window: &str, repo: Option<PathBuf>, id: u32) -> IdeResult<AdoPrChecks> {
    let (client, r) = client(host, window, repo).await?;
    api::pr_checks(&client, &r, id, &CancellationToken::new()).await
}

/// The pull request's threads as of `iteration` (the latest when `None`).
#[command(trust = trusted)]
pub async fn ado_pr_threads(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    id: u32,
    iteration: Option<u32>,
) -> IdeResult<Vec<AdoThread>> {
    let (client, r) = client(host, window, repo).await?;
    api::pr_threads(&client, &r, id, iteration, &CancellationToken::new()).await
}

#[command(trust = trusted)]
pub async fn ado_pr_iterations(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    id: u32,
) -> IdeResult<Vec<AdoIteration>> {
    let (client, r) = client(host, window, repo).await?;
    api::pr_iterations(&client, &r, id, &CancellationToken::new()).await
}

/// The files the pull request changes up to `iteration` (the latest when `None`).
#[command(trust = trusted)]
pub async fn ado_pr_changes(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    id: u32,
    iteration: Option<u32>,
) -> IdeResult<Vec<AdoPrChange>> {
    let (client, r) = client(host, window, repo).await?;
    api::pr_changes(&client, &r, id, iteration, &CancellationToken::new()).await
}

/// The work items linked to the pull request.
#[command(trust = trusted)]
pub async fn ado_pr_work_items(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    id: u32,
) -> IdeResult<Vec<AdoWorkItem>> {
    let (client, r) = client(host, window, repo).await?;
    api::pr_work_items(&client, &r, id, &CancellationToken::new()).await
}

/// Commits a pull request's source branch was fetched for, so a missing commit is fetched once.
static FETCHED: parking_lot::Mutex<Vec<(PathBuf, String)>> = parking_lot::Mutex::new(Vec::new());

/// The text of `path` (relative to the repository root) at `commit` of pull request `id`, without
/// checking it out: from the local repository, else after fetching the pull request's source
/// branch into its remote-tracking branch, else from Azure DevOps. `None` when the file doesn't
/// exist at that commit.
pub(crate) async fn pr_file_text(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    id: u32,
    path: &str,
    commit: &str,
) -> IdeResult<Option<String>> {
    let rel = path.trim_start_matches('/');
    if rel.is_empty() || rel.split('/').any(|s| s == "..") {
        return Err(IdeError::invalid("not a repository path"));
    }
    if commit.len() < 7 || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(IdeError::invalid("not a commit id"));
    }
    let dir = root(host, window, repo.clone())?;
    let abs = dir.join(rel);
    let (d, c) = (dir.clone(), commit.to_owned());
    let have = blocking(move || Ok(git::has_commit(&d, &c))).await.unwrap_or(false);
    if have && let Some(text) = local_text(host, window, &abs, commit).await {
        return Ok(text);
    }
    let key = (dir.clone(), commit.to_owned());
    let tried = FETCHED.lock().contains(&key);
    if !have && !tried {
        FETCHED.lock().push(key);
        let (client, r) = client(host, window, repo.clone()).await?;
        let pr = api::pr_get(&client, &r, id, &CancellationToken::new()).await?;
        let remote = ado_remote_name(host, window, &dir).await?;
        let git_exe = host.project(window)?.git_executable();
        let (d, branch, c) = (dir.clone(), pr.pr.source_branch, commit.to_owned());
        let fetched = blocking(move || {
            ide_vcs::with_git_executable(git_exe.as_deref(), || {
                git::fetch_branch(&d, &remote, &branch, &CancellationToken::new())?;
                Ok(git::has_commit(&d, &c))
            })
        })
        .await
        .unwrap_or(false);
        if fetched && let Some(text) = local_text(host, window, &abs, commit).await {
            return Ok(text);
        }
    }
    let (client, r) = client(host, window, repo).await?;
    api::file_at(&client, &r, rel, commit, &CancellationToken::new()).await
}

/// The text of `abs` at `commit` from the local repository: `Some(None)` when the file is absent
/// there, `None` when the commit can't be read.
async fn local_text(host: &Host, window: &str, abs: &Path, commit: &str) -> Option<Option<String>> {
    match crate::ops::vcs::commands::revision_text(host, window, abs, commit, None).await {
        Ok(found) => Some(found.map(|(text, _, _)| text)),
        Err(_) => None,
    }
}

/// [`pr_file_text`] as a command: a pull request's file at one of its commits.
#[command(trust = trusted)]
pub async fn ado_pr_file(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    id: u32,
    path: String,
    commit: String,
) -> IdeResult<Option<String>> {
    pr_file_text(host, window, repo, id, &path, &commit).await
}

/// A pull request's file at one of its commits as a read-only document:
/// `ado-pr:<hex of {"repo", "pr", "commit", "path"}>/<file name>`.
pub(crate) async fn pr_virtual_document(
    host: &Host,
    window: &str,
    uri: &str,
) -> IdeResult<ide_lsp::types::VirtualDocument> {
    #[derive(serde::Deserialize)]
    struct Target {
        repo: PathBuf,
        pr: u32,
        commit: String,
        path: String,
    }
    let invalid = || IdeError::invalid("invalid pull request file URI");
    let encoded = uri.strip_prefix("ado-pr:").and_then(|s| s.split('/').next()).ok_or_else(invalid)?;
    if encoded.len() > 32768 || encoded.len() % 2 != 0 || !encoded.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(invalid());
    }
    let bytes = (0..encoded.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&encoded[i..i + 2], 16).map_err(|_| invalid()))
        .collect::<IdeResult<Vec<_>>>()?;
    let t: Target = serde_json::from_slice(&bytes).map_err(|e| IdeError::invalid(e.to_string()))?;
    let text = pr_file_text(host, window, Some(t.repo.clone()), t.pr, &t.path, &t.commit)
        .await?
        .ok_or_else(|| IdeError::not_found("The file is not in the pull request at this commit"))?;
    let name = Path::new(&t.path).file_name().unwrap_or_default().to_string_lossy().into_owned();
    let short = &t.commit[..t.commit.len().min(8)];
    Ok(ide_lsp::types::VirtualDocument {
        uri: uri.into(),
        language_id: host.languages.detect(Path::new(&t.path), text.lines().next()),
        text,
        title: format!("{name} @ PR {}", t.pr),
        description: Some(format!("PR {} · {short} · {}", t.pr, t.path)),
        decompiled: false,
        encoding: "utf-8".into(),
        has_bom: false,
        can_reload_encoding: false,
    })
}

/// A client of `org` with the host's credentials, for a project of it.
pub(crate) fn org_client(host: &Host, org: &str, project: &str) -> IdeResult<AdoClient> {
    if org.trim().is_empty() || project.trim().is_empty() {
        return Err(IdeError::invalid("Name the Azure DevOps organization and project"));
    }
    Ok(AdoClient::new(org.trim(), auth(host)))
}

/// The newest pipeline runs of `project`, the latest queued first; only those of `branch` and of
/// pipeline `definition` when given.
#[command(trust = trusted)]
pub async fn ado_runs(
    host: &Host,
    org: String,
    project: String,
    top: u32,
    branch: Option<String>,
    definition: Option<u32>,
) -> IdeResult<Vec<AdoRun>> {
    let client = org_client(host, &org, &project)?;
    pipelines::runs(&client, project.trim(), top, branch.as_deref(), definition, &CancellationToken::new()).await
}

/// The stages, jobs, tasks and checkpoints of a run.
#[command(trust = trusted)]
pub async fn ado_run_timeline(
    host: &Host,
    org: String,
    project: String,
    run_id: u32,
) -> IdeResult<Vec<AdoTimelineRecord>> {
    let client = org_client(host, &org, &project)?;
    pipelines::timeline(&client, project.trim(), run_id, &CancellationToken::new()).await
}

/// The last 20,000 lines of one log of a run.
#[command(trust = trusted)]
pub async fn ado_run_log(
    host: &Host,
    org: String,
    project: String,
    run_id: u32,
    log_id: u32,
) -> IdeResult<Vec<String>> {
    let client = org_client(host, &org, &project)?;
    pipelines::run_log(&client, project.trim(), run_id, log_id, &CancellationToken::new()).await
}

/// The approvals in `project` that wait for somebody, with the stage each holds.
#[command(trust = trusted)]
pub async fn ado_approvals(host: &Host, org: String, project: String) -> IdeResult<Vec<AdoApproval>> {
    let client = org_client(host, &org, &project)?;
    pipelines::approvals(&client, project.trim(), &CancellationToken::new()).await
}

// Writes: the UI calls these only from a button the user pressed. They are not agent tools.

#[command(trust = trusted)]
pub async fn ado_thread_reply(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    id: u32,
    thread: u32,
    content: String,
) -> IdeResult<AdoComment> {
    let (client, r) = client(host, window, repo).await?;
    api::thread_reply(&client, &r, id, thread, &content, &CancellationToken::new()).await
}

#[command(trust = trusted)]
pub async fn ado_thread_set_status(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    id: u32,
    thread: u32,
    status: AdoThreadStatus,
) -> IdeResult<AdoThread> {
    let (client, r) = client(host, window, repo).await?;
    api::thread_set_status(&client, &r, id, thread, status, &CancellationToken::new()).await
}

#[command(trust = trusted)]
pub async fn ado_thread_create(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    id: u32,
    thread: AdoNewThread,
) -> IdeResult<AdoThread> {
    let (client, r) = client(host, window, repo).await?;
    api::thread_create(&client, &r, id, &thread, &CancellationToken::new()).await
}

/// Votes on the pull request as the signed-in user: 10, 5, 0, -5 or -10.
#[command(trust = trusted)]
pub async fn ado_pr_vote(host: &Host, window: &str, repo: Option<PathBuf>, id: u32, vote: i8) -> IdeResult<()> {
    let (client, r) = client(host, window, repo).await?;
    api::pr_vote(&client, &r, id, vote, &CancellationToken::new()).await
}

/// Creates a pull request (pushing the current branch first when asked).
#[command(trust = trusted)]
pub async fn ado_pr_create(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    request: RequestId,
    pr: AdoNewPr,
    on_output: Channel<String>,
) -> IdeResult<AdoPrSummary> {
    let dir = root(host, window, repo.clone())?;
    host.check_start(window, crate::places::Start::at(&dir)).await?;
    let git_exe = host.project(window)?.git_executable();
    let (client, r) = client(host, window, repo).await?;
    let cancel = host.begin_request(request);
    let result = async {
        let source = if pr.source_branch.trim().is_empty() {
            let d = dir.clone();
            blocking(move || git::current_branch(&d)).await?
        } else {
            pr.source_branch.trim().to_owned()
        };
        if pr.push {
            let (d, c, out) = (dir.clone(), cancel.clone(), on_output.clone());
            blocking(move || {
                ide_vcs::with_git_executable(git_exe.as_deref(), || {
                    git::push_current(&d, &c, &|line| {
                        let _ = out.send(line);
                    })
                })
            })
            .await?;
            vcs_changed(host, window, &dir);
        }
        let _ = on_output.send(format!("Creating the pull request from {source}…"));
        api::pr_create(&client, &r, &source, &pr.target_branch, &pr.title, &pr.description, pr.is_draft, &cancel).await
    }
    .await;
    host.end_request(request);
    result
}

/// Fetches the pull request's source branch and switches to it.
#[command(trust = trusted)]
pub async fn ado_pr_checkout(
    host: &Host,
    window: &str,
    repo: Option<PathBuf>,
    request: RequestId,
    id: u32,
    on_output: Channel<String>,
) -> IdeResult<()> {
    let dir = root(host, window, repo.clone())?;
    host.check_start(window, crate::places::Start::at(&dir)).await?;
    let git_exe = host.project(window)?.git_executable();
    let remote = ado_remote_name(host, window, &dir).await?;
    let (client, r) = client(host, window, repo).await?;
    let cancel = host.begin_request(request);
    let result = async {
        let pr = api::pr_get(&client, &r, id, &cancel).await?;
        let branch = pr.pr.source_branch;
        let (d, c) = (dir.clone(), cancel.clone());
        blocking(move || {
            ide_vcs::with_git_executable(git_exe.as_deref(), || {
                git::checkout_branch(&d, &remote, &branch, &c, &|line| {
                    let _ = on_output.send(line);
                })
            })
        })
        .await
    }
    .await;
    host.end_request(request);
    vcs_changed(host, window, &dir);
    result
}

/// Which credentials `org` has: `AZURE_DEVOPS_EXT_PAT`, the `az devops login` PAT, a saved PAT,
/// an `az` sign-in.
#[command(trust = outside_restricted)]
pub async fn ado_auth_status(host: &Host, org: String) -> IdeResult<AdoAuthStatus> {
    let az = auth::az_status(&CancellationToken::new()).await;
    let a = auth(host);
    let pat_saved = a.saved_pat(&org).await.is_some();
    let cli_pat = a.cli_pat(&org).await.is_some();
    Ok(AdoAuthStatus { az, cli_pat, pat_saved, env_pat: auth::env_pat().is_some() })
}

/// Checks `pat` against `org` (who it signs in as) and saves it in the OS credential store.
#[command(trust = outside_restricted)]
pub async fn ado_set_pat(host: &Host, org: String, pat: String) -> IdeResult<AdoIdentity> {
    let pat = pat.trim().to_owned();
    if org.trim().is_empty() || pat.is_empty() {
        return Err(IdeError::invalid("Enter the organization and a personal access token"));
    }
    let client = AdoClient::new(org.trim(), Auth::only_pat(pat.clone()));
    let (me, _) = api::current_user(&client, &CancellationToken::new()).await?;
    let pats = host.ado_pats.clone();
    let key = auth::pat_key(&org);
    blocking(move || pats.set(&key, &pat)).await?;
    Ok(me)
}

#[command(trust = outside_restricted)]
pub async fn ado_clear_pat(host: &Host, org: String) -> IdeResult<()> {
    let pats = host.ado_pats.clone();
    let key = auth::pat_key(&org);
    blocking(move || {
        pats.delete(&key);
        Ok(())
    })
    .await
}

ide_command::domain!(
    azure_devops:
    ado_approvals,
    ado_auth_status,
    ado_clear_pat,
    ado_connect,
    ado_detect,
    ado_pr_changes,
    ado_pr_checkout,
    ado_pr_checks,
    ado_pr_create,
    ado_pr_file,
    ado_pr_for_branch,
    ado_pr_get,
    ado_pr_iterations,
    ado_pr_list,
    ado_pr_threads,
    ado_pr_vote,
    ado_pr_work_items,
    ado_run_log,
    ado_run_timeline,
    ado_runs,
    ado_set_pat,
    ado_thread_create,
    ado_thread_reply,
    ado_thread_set_status,
);

#[cfg(test)]
mod tests {
    use crate::catalogue::TrustClass;
    use crate::rpc::Dispatcher;

    #[test]
    fn registers_azure_devops_commands_on_the_remote_rpc_dispatcher() {
        let dispatcher = Dispatcher::standard();
        for name in [
            "ado_connect",
            "ado_detect",
            "ado_pr_list",
            "ado_pr_get",
            "ado_pr_for_branch",
            "ado_pr_checks",
            "ado_pr_threads",
            "ado_pr_iterations",
            "ado_pr_changes",
            "ado_pr_work_items",
            "ado_pr_file",
            "ado_thread_reply",
            "ado_thread_set_status",
            "ado_thread_create",
            "ado_pr_vote",
            "ado_pr_create",
            "ado_pr_checkout",
            "ado_runs",
            "ado_run_timeline",
            "ado_run_log",
            "ado_approvals",
        ] {
            assert_eq!(dispatcher.trust(name), Some(TrustClass::Trusted), "{name}");
        }
        for name in ["ado_auth_status", "ado_clear_pat", "ado_set_pat"] {
            assert_eq!(dispatcher.trust(name), Some(TrustClass::OutsideRestricted), "{name}");
        }
    }
}
