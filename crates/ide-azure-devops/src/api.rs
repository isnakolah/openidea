//! One async function per Azure DevOps endpoint the IDE uses.

use crate::auth::AdoAuthSource;
use crate::client::AdoClient;
use crate::model::{
    AdoAvailability, AdoComment, AdoConnection, AdoIdentity, AdoIteration, AdoNewThread, AdoPolicyCheck, AdoPrChange,
    AdoPrChecks, AdoPrCommit, AdoPrDetails, AdoPrQuery, AdoPrScope, AdoPrSummary, AdoThread, AdoThreadStatus,
    AdoWorkItem, VOTES, branch_name, latest_statuses, wire,
};
use crate::remote::AdoRepoRef;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use parking_lot::Mutex;
use reqwest::Method;
use serde_json::json;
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
pub async fn connection(client: &AdoClient, repo: &AdoRepoRef, cancel: &CancellationToken) -> IdeResult<AdoConnection> {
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

/// The api-version of policy evaluations, still a preview resource.
const POLICY_API_VERSION: &str = "7.1-preview.1";

/// The pages of most changes or threads read for one pull request.
const MAX_PAGES: usize = 20;

fn pr_url(c: &AdoConnection, id: u32) -> String {
    format!("{}/pullrequest/{id}", c.web_url.trim_end_matches('/'))
}

/// `{project}/_apis/git/repositories/{repo}/pullrequests/{id}/{rest…}` of the connection.
fn pr_segments<'a>(c: &'a AdoConnection, id: &'a str, rest: &[&'a str]) -> Vec<&'a str> {
    let mut v = vec![c.project_id.as_str(), "_apis", "git", "repositories", c.repo_id.as_str(), "pullrequests", id];
    v.extend_from_slice(rest);
    v
}

pub async fn pr_get(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    cancel: &CancellationToken,
) -> IdeResult<AdoPrDetails> {
    let c = connection(client, repo, cancel).await?;
    let n = id.to_string();
    let (w, _): (wire::PullRequestDetails, _) = client.get(&pr_segments(&c, &n, &[]), &[], cancel).await?;
    Ok(AdoPrDetails::from_wire(w, &c.web_url))
}

/// The pull request of `branch` (without `refs/heads/`): the newest active one, else the newest
/// of any status; `None` when the branch has none.
pub async fn pr_for_branch(
    client: &AdoClient,
    repo: &AdoRepoRef,
    branch: &str,
    cancel: &CancellationToken,
) -> IdeResult<Option<AdoPrSummary>> {
    let c = connection(client, repo, cancel).await?;
    let params = vec![
        ("searchCriteria.sourceRefName", format!("refs/heads/{}", branch_name(branch))),
        ("searchCriteria.status", "all".to_owned()),
        ("$top", "20".to_owned()),
    ];
    let (list, _): (wire::List<wire::PullRequest>, _) = client
        .get(&[&c.project_id, "_apis", "git", "repositories", &c.repo_id, "pullrequests"], &params, cancel)
        .await?;
    Ok(pick_branch_pr(parse_pr_list(list, &c.web_url)))
}

/// The newest active pull request, else the newest one.
pub fn pick_branch_pr(mut prs: Vec<AdoPrSummary>) -> Option<AdoPrSummary> {
    prs.sort_by_key(|p| std::cmp::Reverse(p.id));
    let active = prs.iter().position(|p| p.status == crate::model::AdoPrStatus::Active);
    match active {
        Some(i) => Some(prs.swap_remove(i)),
        None => prs.into_iter().next(),
    }
}

/// Branch policies (reviewers, builds, comment resolution) and the statuses services posted.
pub async fn pr_checks(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    cancel: &CancellationToken,
) -> IdeResult<AdoPrChecks> {
    let c = connection(client, repo, cancel).await?;
    let artifact = format!("vstfs:///CodeReview/CodeReviewId/{}/{id}", c.project_id);
    let policies: wire::List<wire::PolicyEvaluation> = client
        .get_version(
            &[&c.project_id, "_apis", "policy", "evaluations"],
            &[("artifactId", artifact)],
            POLICY_API_VERSION,
            cancel,
        )
        .await?;
    let n = id.to_string();
    let (statuses, _): (wire::List<wire::Status>, _) =
        client.get(&pr_segments(&c, &n, &["statuses"]), &[], cancel).await?;
    Ok(parse_checks(policies, statuses))
}

pub fn parse_checks(policies: wire::List<wire::PolicyEvaluation>, statuses: wire::List<wire::Status>) -> AdoPrChecks {
    AdoPrChecks {
        policies: policies
            .value
            .into_iter()
            .filter(|p| p.configuration.is_enabled != Some(false))
            .map(AdoPolicyCheck::from_wire)
            .collect(),
        statuses: latest_statuses(statuses.value),
    }
}

/// The pull request's threads as of `iteration` (the latest when `None`), deleted ones left out.
pub async fn pr_threads(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    iteration: Option<u32>,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AdoThread>> {
    let c = connection(client, repo, cancel).await?;
    let n = id.to_string();
    let mut query = Vec::new();
    if let Some(i) = iteration {
        query.push(("$iteration", i.to_string()));
        query.push(("$baseIteration", "0".to_owned()));
    }
    let (list, _): (wire::List<wire::Thread>, _) =
        client.get(&pr_segments(&c, &n, &["threads"]), &query, cancel).await?;
    Ok(parse_threads(list, &pr_url(&c, id)))
}

pub fn parse_threads(list: wire::List<wire::Thread>, pr_web_url: &str) -> Vec<AdoThread> {
    list.value.into_iter().filter_map(|t| AdoThread::from_wire(t, pr_web_url)).collect()
}

/// The pushes to the pull request, oldest first.
pub async fn pr_iterations(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AdoIteration>> {
    let c = connection(client, repo, cancel).await?;
    let n = id.to_string();
    let (list, _): (wire::List<wire::Iteration>, _) =
        client.get(&pr_segments(&c, &n, &["iterations"]), &[], cancel).await?;
    Ok(list.value.into_iter().map(AdoIteration::from_wire).collect())
}

/// The commits of the pull request, newest first.
pub async fn pr_commits(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AdoPrCommit>> {
    let c = connection(client, repo, cancel).await?;
    let n = id.to_string();
    let (list, _): (wire::List<wire::PrCommit>, _) =
        client.get(&pr_segments(&c, &n, &["commits"]), &[("$top", "200".to_owned())], cancel).await?;
    Ok(list.value.into_iter().map(AdoPrCommit::from_wire).collect())
}

/// The files the pull request changes up to `iteration` (the latest when `None`), against its base.
pub async fn pr_changes(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    iteration: Option<u32>,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AdoPrChange>> {
    let iteration = match iteration {
        Some(i) => i,
        None => pr_iterations(client, repo, id, cancel)
            .await?
            .last()
            .map(|i| i.id)
            .ok_or_else(|| IdeError::not_found("The pull request has no pushes yet"))?,
    };
    let c = connection(client, repo, cancel).await?;
    let n = id.to_string();
    let it = iteration.to_string();
    let mut out = Vec::new();
    let mut skip = 0u32;
    for _ in 0..MAX_PAGES {
        let query = vec![("$compareTo", "0".to_owned()), ("$top", "2000".to_owned()), ("$skip", skip.to_string())];
        let (page, _): (wire::IterationChanges, _) =
            client.get(&pr_segments(&c, &n, &["iterations", &it, "changes"]), &query, cancel).await?;
        let next = page.next_skip.filter(|s| *s > skip);
        out.extend(page.change_entries.into_iter().filter_map(AdoPrChange::from_wire));
        match next {
            Some(s) => skip = s,
            None => break,
        }
    }
    Ok(out)
}

/// The work items linked to the pull request, with their title, type and state.
pub async fn pr_work_items(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AdoWorkItem>> {
    let c = connection(client, repo, cancel).await?;
    let n = id.to_string();
    let (refs, _): (wire::List<wire::ResourceRef>, _) =
        client.get(&pr_segments(&c, &n, &["workitems"]), &[], cancel).await?;
    let ids: Vec<u32> = refs.value.iter().filter_map(|r| r.id.parse().ok()).take(200).collect();
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let query = vec![
        ("ids", ids.iter().map(u32::to_string).collect::<Vec<_>>().join(",")),
        ("fields", "System.Title,System.WorkItemType,System.State".to_owned()),
        ("errorPolicy", "omit".to_owned()),
    ];
    let items =
        match client.get::<wire::List<Option<wire::WorkItem>>>(&["_apis", "wit", "workitems"], &query, cancel).await {
            Ok((list, _)) => list.value.into_iter().flatten().collect(),
            Err(e) if e.kind == ErrorKind::Cancelled => return Err(e),
            // No access to work items: the ids alone still link to them.
            Err(_) => Vec::new(),
        };
    Ok(work_items(&c, &ids, items))
}

/// The linked ids, in order, with what was read of each.
pub fn work_items(c: &AdoConnection, ids: &[u32], items: Vec<wire::WorkItem>) -> Vec<AdoWorkItem> {
    let mut by_id: HashMap<u32, wire::WorkItem> = items.into_iter().map(|w| (w.id, w)).collect();
    let base = c.web_url.split("/_git/").next().unwrap_or(&c.web_url).trim_end_matches('/').to_owned();
    ids.iter()
        .map(|&id| {
            let f = by_id.remove(&id).map(|w| w.fields).unwrap_or_default();
            AdoWorkItem {
                id,
                title: f.title,
                kind: f.kind,
                state: f.state,
                web_url: format!("{base}/_workitems/edit/{id}"),
            }
        })
        .collect()
}

/// The text of `path` (relative to the repository root) at `commit`; `None` when the file
/// doesn't exist there or isn't a text file.
pub async fn file_at(
    client: &AdoClient,
    repo: &AdoRepoRef,
    path: &str,
    commit: &str,
    cancel: &CancellationToken,
) -> IdeResult<Option<String>> {
    let c = connection(client, repo, cancel).await?;
    let query = vec![
        ("path", format!("/{}", path.trim_start_matches('/'))),
        ("versionDescriptor.version", commit.to_owned()),
        ("versionDescriptor.versionType", "commit".to_owned()),
        ("includeContent", "true".to_owned()),
    ];
    match client
        .get::<wire::Item>(&[&c.project_id, "_apis", "git", "repositories", &c.repo_id, "items"], &query, cancel)
        .await
    {
        Ok((item, _)) if item.git_object_type.is_empty() || item.git_object_type == "blob" => Ok(item.content),
        Ok(_) => Ok(None),
        Err(e) if e.kind == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

// ---------------------------------------------------------------------------
// Writes. Each runs only from a click on an IDE button, never from an agent tool.

/// Replies in thread `thread` (under its first comment).
pub async fn thread_reply(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    thread: u32,
    content: &str,
    cancel: &CancellationToken,
) -> IdeResult<AdoComment> {
    if content.trim().is_empty() {
        return Err(IdeError::invalid("The reply is empty"));
    }
    let c = connection(client, repo, cancel).await?;
    let (n, t) = (id.to_string(), thread.to_string());
    let body = json!({ "content": content, "parentCommentId": 1, "commentType": 1 });
    let w: wire::Comment =
        client.send_json(Method::POST, &pr_segments(&c, &n, &["threads", &t, "comments"]), &[], &body, cancel).await?;
    Ok(AdoComment::from_wire(w))
}

/// Changes the text of the signed-in user's own comment.
pub async fn comment_edit(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    (thread, comment): (u32, u32),
    content: &str,
    cancel: &CancellationToken,
) -> IdeResult<AdoComment> {
    if content.trim().is_empty() {
        return Err(IdeError::invalid("The comment is empty"));
    }
    let c = connection(client, repo, cancel).await?;
    let (n, t, k) = (id.to_string(), thread.to_string(), comment.to_string());
    let segments = pr_segments(&c, &n, &["threads", &t, "comments", &k]);
    let w: wire::Comment =
        client.send_json(Method::PATCH, &segments, &[], &json!({ "content": content }), cancel).await?;
    Ok(AdoComment::from_wire(w))
}

/// Deletes the signed-in user's own comment.
pub async fn comment_delete(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    (thread, comment): (u32, u32),
    cancel: &CancellationToken,
) -> IdeResult<()> {
    let c = connection(client, repo, cancel).await?;
    let (n, t, k) = (id.to_string(), thread.to_string(), comment.to_string());
    client.send_empty(Method::DELETE, &pr_segments(&c, &n, &["threads", &t, "comments", &k]), cancel).await
}

/// Likes a comment as the signed-in user, or takes the like back.
pub async fn comment_like(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    (thread, comment): (u32, u32),
    liked: bool,
    cancel: &CancellationToken,
) -> IdeResult<()> {
    let c = connection(client, repo, cancel).await?;
    let (n, t, k) = (id.to_string(), thread.to_string(), comment.to_string());
    let method = if liked { Method::POST } else { Method::DELETE };
    client.send_empty(method, &pr_segments(&c, &n, &["threads", &t, "comments", &k, "likes"]), cancel).await
}

pub async fn thread_set_status(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    thread: u32,
    status: AdoThreadStatus,
    cancel: &CancellationToken,
) -> IdeResult<AdoThread> {
    if status == AdoThreadStatus::Unknown {
        return Err(IdeError::invalid("Choose a thread status"));
    }
    let c = connection(client, repo, cancel).await?;
    let (n, t) = (id.to_string(), thread.to_string());
    let body = json!({ "status": status.wire_name() });
    let w: wire::Thread =
        client.send_json(Method::PATCH, &pr_segments(&c, &n, &["threads", &t]), &[], &body, cancel).await?;
    AdoThread::from_wire(w, &pr_url(&c, id)).ok_or_else(|| IdeError::not_found("The thread was deleted"))
}

/// The JSON of a new thread.
pub fn new_thread_body(t: &AdoNewThread) -> IdeResult<serde_json::Value> {
    if t.content.trim().is_empty() {
        return Err(IdeError::invalid("The comment is empty"));
    }
    let mut body = json!({
        "comments": [{ "parentCommentId": 0, "content": t.content, "commentType": 1 }],
        "status": "active",
    });
    if let Some(path) = t.path.as_deref().map(str::trim).filter(|p| !p.is_empty()) {
        let line = t.line.ok_or_else(|| IdeError::invalid("A comment on a file needs a line"))?;
        let end = t.end_line.unwrap_or(line).max(line);
        body["threadContext"] = json!({
            "filePath": format!("/{}", path.trim_start_matches('/')),
            "rightFileStart": { "line": line + 1, "offset": 1 },
            "rightFileEnd": { "line": end + 1, "offset": 1 },
        });
    }
    Ok(body)
}

pub async fn thread_create(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    thread: &AdoNewThread,
    cancel: &CancellationToken,
) -> IdeResult<AdoThread> {
    let body = new_thread_body(thread)?;
    let c = connection(client, repo, cancel).await?;
    let n = id.to_string();
    let w: wire::Thread =
        client.send_json(Method::POST, &pr_segments(&c, &n, &["threads"]), &[], &body, cancel).await?;
    AdoThread::from_wire(w, &pr_url(&c, id)).ok_or_else(|| IdeError::not_found("The thread was deleted"))
}

/// Votes as the signed-in user.
pub async fn pr_vote(
    client: &AdoClient,
    repo: &AdoRepoRef,
    id: u32,
    vote: i8,
    cancel: &CancellationToken,
) -> IdeResult<()> {
    if !VOTES.contains(&vote) {
        return Err(IdeError::invalid(format!("{vote} is not a vote")));
    }
    let c = connection(client, repo, cancel).await?;
    let n = id.to_string();
    let body = json!({ "vote": vote });
    let _: serde_json::Value =
        client.send_json(Method::PUT, &pr_segments(&c, &n, &["reviewers", &c.me.id]), &[], &body, cancel).await?;
    Ok(())
}

/// Creates a pull request from `source` into `target` (branch names without `refs/heads/`).
#[allow(clippy::too_many_arguments)]
pub async fn pr_create(
    client: &AdoClient,
    repo: &AdoRepoRef,
    source: &str,
    target: &str,
    title: &str,
    description: &str,
    is_draft: bool,
    cancel: &CancellationToken,
) -> IdeResult<AdoPrSummary> {
    if title.trim().is_empty() {
        return Err(IdeError::invalid("The title must not be empty"));
    }
    let c = connection(client, repo, cancel).await?;
    let target = if target.trim().is_empty() {
        c.default_branch.clone().unwrap_or_else(|| "main".into())
    } else {
        target.trim().to_owned()
    };
    if source.trim().is_empty() || source.trim() == target {
        return Err(IdeError::invalid("Choose a source branch other than the target"));
    }
    let body = json!({
        "sourceRefName": format!("refs/heads/{}", branch_name(source.trim())),
        "targetRefName": format!("refs/heads/{}", branch_name(&target)),
        "title": title.trim(),
        "description": description,
        "isDraft": is_draft,
    });
    let w: wire::PullRequest = client
        .send_json(
            Method::POST,
            &[&c.project_id, "_apis", "git", "repositories", &c.repo_id, "pullrequests"],
            &[],
            &body,
            cancel,
        )
        .await?;
    Ok(AdoPrSummary::from_wire(w, &c.web_url))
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

    #[test]
    fn builds_new_thread_bodies_with_1_based_lines() {
        let file =
            AdoNewThread { content: "Why?".into(), path: Some("src/a.cs".into()), line: Some(9), end_line: Some(11) };
        let body = new_thread_body(&file).unwrap();
        assert_eq!(body["threadContext"]["filePath"], "/src/a.cs");
        assert_eq!(body["threadContext"]["rightFileStart"]["line"], 10);
        assert_eq!(body["threadContext"]["rightFileEnd"]["line"], 12);
        assert_eq!(body["comments"][0]["parentCommentId"], 0);
        let overall = AdoNewThread { content: "Looks good".into(), path: None, line: None, end_line: None };
        assert!(new_thread_body(&overall).unwrap().get("threadContext").is_none());
        let empty = AdoNewThread { content: " ".into(), path: None, line: None, end_line: None };
        assert_eq!(new_thread_body(&empty).unwrap_err().kind, ErrorKind::InvalidInput);
        let no_line = AdoNewThread { content: "x".into(), path: Some("a".into()), line: None, end_line: None };
        assert_eq!(new_thread_body(&no_line).unwrap_err().kind, ErrorKind::InvalidInput);
    }
}
