//! One async function per Azure DevOps endpoint the IDE uses.

use crate::auth::AdoAuthSource;
use crate::client::AdoClient;
use crate::model::{
    AdoAvailability, AdoConnection, AdoIdentity, AdoPrQuery, AdoPrScope, AdoPrSummary, branch_name, wire,
};
use crate::remote::AdoRepoRef;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeResult};
use parking_lot::Mutex;
use std::collections::HashMap;

/// The most pull requests one request asks for.
pub const MAX_TOP: u32 = 100;

/// The signed-in user (`_apis/connectionData`; the profile and identity services are not used).
pub async fn current_user(client: &AdoClient, cancel: &CancellationToken) -> IdeResult<(AdoIdentity, AdoAuthSource)> {
    let (data, source): (wire::ConnectionData, _) = client.get(&["_apis", "connectionData"], &[], cancel).await?;
    Ok((data.authenticated_user.into(), source))
}

pub async fn repository(
    client: &AdoClient,
    repo: &AdoRepoRef,
    cancel: &CancellationToken,
) -> IdeResult<wire::Repository> {
    let (r, _) = client.get(&[&repo.project, "_apis", "git", "repositories", &repo.repo], &[], cancel).await?;
    Ok(r)
}

/// Connections by repository, so listing does not ask who is signed in every time.
static CONNECTIONS: Mutex<Option<HashMap<AdoRepoRef, AdoConnection>>> = Mutex::new(None);

/// Looks up the repository and the signed-in user, and remembers them for [`pr_list`].
pub async fn connect(client: &AdoClient, repo: &AdoRepoRef, cancel: &CancellationToken) -> IdeResult<AdoConnection> {
    let (me, auth) = current_user(client, cancel).await?;
    let r = repository(client, repo, cancel).await?;
    let web_url = r.web_url.unwrap_or_else(|| format!("{}/{}/_git/{}", repo.org_url(), r.project.name, r.name));
    let connection = AdoConnection {
        org: repo.org.clone(),
        project: r.project.name,
        project_id: r.project.id,
        repo: r.name,
        repo_id: r.id,
        web_url,
        default_branch: r.default_branch.as_deref().map(branch_name),
        me,
        auth,
    };
    CONNECTIONS.lock().get_or_insert_default().insert(repo.clone(), connection.clone());
    Ok(connection)
}

/// [`connect`]'s result as an availability: credential and permission problems are states the
/// UI explains, not errors.
pub async fn availability(
    client: &AdoClient,
    repo: &AdoRepoRef,
    cancel: &CancellationToken,
) -> IdeResult<AdoAvailability> {
    match connect(client, repo, cancel).await {
        Ok(connection) => Ok(AdoAvailability::Ready { connection: Box::new(connection) }),
        Err(e) => match e.kind {
            ErrorKind::Cancelled => Err(e),
            ErrorKind::Unavailable => Ok(AdoAvailability::NoAuth { message: e.message }),
            ErrorKind::PermissionDenied => Ok(AdoAvailability::Unauthorized { message: e.message }),
            _ => Ok(AdoAvailability::Error { message: e.message }),
        },
    }
}

/// The remembered connection of `repo`, else a new one.
async fn connection(client: &AdoClient, repo: &AdoRepoRef, cancel: &CancellationToken) -> IdeResult<AdoConnection> {
    let cached = CONNECTIONS.lock().as_ref().and_then(|m| m.get(repo).cloned());
    match cached {
        Some(c) => Ok(c),
        None => connect(client, repo, cancel).await,
    }
}

/// `searchCriteria` for a scope.
pub fn search_criteria(scope: AdoPrScope, me: &str) -> Vec<(&'static str, String)> {
    match scope {
        AdoPrScope::Mine => vec![("searchCriteria.status", "active".into()), ("searchCriteria.creatorId", me.into())],
        AdoPrScope::ReviewRequested => {
            vec![("searchCriteria.status", "active".into()), ("searchCriteria.reviewerId", me.into())]
        }
        AdoPrScope::Active => vec![("searchCriteria.status", "active".into())],
        AdoPrScope::Completed => vec![("searchCriteria.status", "completed".into())],
    }
}

/// One page of the repository's pull requests in `query.scope`, newest first.
pub async fn pr_list(
    client: &AdoClient,
    repo: &AdoRepoRef,
    query: &AdoPrQuery,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AdoPrSummary>> {
    let c = connection(client, repo, cancel).await?;
    let mut params = search_criteria(query.scope, &c.me.id);
    params.push(("$top", query.top.clamp(1, MAX_TOP).to_string()));
    params.push(("$skip", query.skip.to_string()));
    let (list, _): (wire::List<wire::PullRequest>, _) = client
        .get(&[&c.project_id, "_apis", "git", "repositories", &c.repo_id, "pullrequests"], &params, cancel)
        .await?;
    Ok(parse_pr_list(list, &c.web_url))
}

pub fn parse_pr_list(list: wire::List<wire::PullRequest>, repo_web_url: &str) -> Vec<AdoPrSummary> {
    list.value.into_iter().map(|w| AdoPrSummary::from_wire(w, repo_web_url)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_scopes_to_search_criteria() {
        let mine = search_criteria(AdoPrScope::Mine, "me");
        assert!(mine.contains(&("searchCriteria.creatorId", "me".into())));
        assert!(mine.contains(&("searchCriteria.status", "active".into())));
        let review = search_criteria(AdoPrScope::ReviewRequested, "me");
        assert!(review.contains(&("searchCriteria.reviewerId", "me".into())));
        assert_eq!(search_criteria(AdoPrScope::Active, "me"), vec![("searchCriteria.status", "active".into())]);
        assert_eq!(search_criteria(AdoPrScope::Completed, "me"), vec![("searchCriteria.status", "completed".into())]);
    }
}
