//! Azure DevOps pull requests (`ide-azure-devops`, through the REST API) for the project of
//! the window.
//!
//! Runs on the project host, so a remote window uses the remote host's `az` sign-in and
//! saved PATs.

use super::blocking;
use crate::Host;
use crate::Project;
use ide_azure_devops::{
    AdoAuthStatus, AdoAvailability, AdoClient, AdoIdentity, AdoPrQuery, AdoPrSummary, AdoRemote, AdoRepoRef, Auth, api,
    auth, parse_remote,
};
use ide_command::command;
use ide_core::{CancellationToken, IdeError, IdeResult, RequestId};
use std::path::PathBuf;
use std::sync::Arc;

/// The project repository `repo` names, else the project's primary repository.
fn root(host: &Host, window: &str, repo: Option<PathBuf>) -> IdeResult<PathBuf> {
    let project = host.project(window)?;
    if !project.git_enabled() {
        return Err(IdeError::unavailable("Git integration is disabled in Settings › Version Control › Git"));
    }
    let repos = project.repos();
    match repo {
        Some(at) => match repos.at_root(&at) {
            Some(r) => Ok(r.root().to_path_buf()),
            None => Err(IdeError::unavailable(format!("{} is not a git repository of the project", at.display()))),
        },
        None => Ok(repos.primary().map_or_else(|| project.root.clone(), |r| r.root().to_path_buf())),
    }
}

/// The Azure DevOps remotes of every repository of the project; `origin` first in each.
fn remotes(project: &Project) -> Vec<AdoRemote> {
    if !project.git_enabled() {
        return Vec::new();
    }
    let mut out = Vec::new();
    for repo in project.repos().all() {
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

/// Which credentials `org` has: an `az` sign-in, a saved PAT, `AZURE_DEVOPS_EXT_PAT`.
#[command(trust = outside_restricted)]
pub async fn ado_auth_status(host: &Host, org: String) -> IdeResult<AdoAuthStatus> {
    let az = auth::az_status(&CancellationToken::new()).await;
    let pat_saved = auth(host).saved_pat(&org).await.is_some();
    Ok(AdoAuthStatus { az, pat_saved, env_pat: auth::env_pat().is_some() })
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
    ado_auth_status,
    ado_clear_pat,
    ado_connect,
    ado_detect,
    ado_pr_list,
    ado_set_pat,
);

#[cfg(test)]
mod tests {
    use crate::catalogue::TrustClass;
    use crate::rpc::Dispatcher;

    #[test]
    fn registers_azure_devops_commands_on_the_remote_rpc_dispatcher() {
        let dispatcher = Dispatcher::standard();
        for name in ["ado_connect", "ado_detect", "ado_pr_list"] {
            assert_eq!(dispatcher.trust(name), Some(TrustClass::Trusted), "{name}");
        }
        for name in ["ado_auth_status", "ado_clear_pat", "ado_set_pat"] {
            assert_eq!(dispatcher.trust(name), Some(TrustClass::OutsideRestricted), "{name}");
        }
    }
}
