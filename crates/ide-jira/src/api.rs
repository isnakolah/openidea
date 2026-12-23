//! One async function per Jira endpoint the IDE uses. `transition`, `update_fields`,
//! `add_comment` and `watch` write:
//! callers run them only from a user's click. `transition` also runs on the user's own order to the
//! factory's Lead.

use crate::client::JiraClient;
use crate::dossier::{self, JiraComment, JiraDossier};
use crate::model::{
    JiraFieldsUpdate, JiraIssue, JiraIssueSummary, JiraSearchResult, JiraTransition, JiraTransitionOutcome, JiraUser,
    transitions,
};
use crate::remote::normalize_issue_key;
use ide_core::{CancellationToken, IdeError, IdeResult};
use reqwest::Method;
use serde_json::{Value, json};
use std::time::{SystemTime, UNIX_EPOCH};

/// The most issues one search asks for.
pub const MAX_RESULTS: u32 = 100;

const SEARCH_FIELDS: &str = "summary,status,issuetype,priority,assignee,updated";
/// The comments of an issue come with their whole text, so only who shows them asks for them.
const COMMENTED_FIELDS: &str = "summary,status,issuetype,priority,assignee,updated,comment";

/// The signed-in user (`/myself`).
pub async fn myself(client: &JiraClient, cancel: &CancellationToken) -> IdeResult<JiraUser> {
    let v: Value = client.get(&["myself"], &[], cancel).await?;
    Ok(JiraUser {
        name: v.get("name").and_then(Value::as_str).map(str::to_owned),
        display_name: v
            .get("displayName")
            .or_else(|| v.get("name"))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        email: v.get("emailAddress").and_then(Value::as_str).map(str::to_owned),
    })
}

/// One issue with its description converted, its criteria and questions, and its transitions.
pub async fn issue(client: &JiraClient, key: &str, cancel: &CancellationToken) -> IdeResult<JiraIssue> {
    let key = normalize_issue_key(key)?;
    let v: Value =
        client.get(&["issue", &key], &[("expand", "renderedFields,names,transitions".to_owned())], cancel).await?;
    JiraIssue::from_json(client.site(), &v)
}

/// The issue's latest events (status, assignee, fix version, sprint, description and criteria
/// edits, comments), newest first. Read-only.
pub async fn activity(
    client: &JiraClient,
    key: &str,
    limit: usize,
    cancel: &CancellationToken,
) -> IdeResult<Vec<crate::activity::JiraActivity>> {
    let key = normalize_issue_key(key)?;
    let query = [("expand", "changelog".to_owned()), ("fields", "comment".to_owned())];
    let v: Value = client.get(&["issue", &key], &query, cancel).await?;
    Ok(crate::activity::activity_from_json(client.site(), &key, &v, limit))
}

/// One page of the issues `jql` finds.
pub async fn search(
    client: &JiraClient,
    jql: &str,
    start_at: u32,
    max_results: u32,
    cancel: &CancellationToken,
) -> IdeResult<JiraSearchResult> {
    page(client, jql, start_at, max_results, SEARCH_FIELDS, cancel).await
}

async fn page(
    client: &JiraClient,
    jql: &str,
    start_at: u32,
    max_results: u32,
    fields: &str,
    cancel: &CancellationToken,
) -> IdeResult<JiraSearchResult> {
    let jql = jql.trim();
    if jql.is_empty() {
        return Err(IdeError::invalid("Enter a JQL query"));
    }
    let query = [
        ("jql", jql.to_owned()),
        ("startAt", start_at.to_string()),
        ("maxResults", max_results.clamp(1, MAX_RESULTS).to_string()),
        ("fields", fields.to_owned()),
    ];
    let v: Value = client.get(&["search"], &query, cancel).await?;
    Ok(JiraSearchResult::from_json(client.site(), &v))
}

/// Every issue `jql` finds, page after page, up to `limit`.
pub async fn search_all(
    client: &JiraClient,
    jql: &str,
    limit: u32,
    cancel: &CancellationToken,
) -> IdeResult<Vec<JiraIssueSummary>> {
    pages(client, jql, limit, SEARCH_FIELDS, cancel).await
}

/// [`search_all`] with how many comments each issue has, and its newest.
pub async fn search_commented(
    client: &JiraClient,
    jql: &str,
    limit: u32,
    cancel: &CancellationToken,
) -> IdeResult<Vec<JiraIssueSummary>> {
    pages(client, jql, limit, COMMENTED_FIELDS, cancel).await
}

async fn pages(
    client: &JiraClient,
    jql: &str,
    limit: u32,
    fields: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<JiraIssueSummary>> {
    let mut out = Vec::new();
    loop {
        let start = u32::try_from(out.len()).unwrap_or(u32::MAX);
        let found = page(client, jql, start, MAX_RESULTS.min(limit - start), fields, cancel).await?;
        let last = found.issues.is_empty();
        out.extend(found.issues);
        if last || out.len() as u32 >= found.total.min(limit) {
            return Ok(out);
        }
    }
}

/// The whole conversation of an issue, oldest first.
pub async fn comments(client: &JiraClient, key: &str, cancel: &CancellationToken) -> IdeResult<Vec<JiraComment>> {
    let key = normalize_issue_key(key)?;
    let mut out = Vec::new();
    loop {
        let query = [("startAt", out.len().to_string()), ("maxResults", "100".to_owned())];
        let v: Value = client.get(&["issue", &key, "comment"], &query, cancel).await?;
        let page = dossier::comments_from_json(client.site(), &key, &v);
        let total = v.get("total").and_then(Value::as_u64).unwrap_or(0) as usize;
        let last = page.is_empty();
        out.extend(page);
        if last || out.len() >= total {
            return Ok(out);
        }
    }
}

/// An issue with its conversation, links, sub-tasks, attachments and web pages.
pub async fn dossier(client: &JiraClient, key: &str, cancel: &CancellationToken) -> IdeResult<JiraDossier> {
    let key = normalize_issue_key(key)?;
    let v: Value =
        client.get(&["issue", &key], &[("expand", "renderedFields,names,transitions".to_owned())], cancel).await?;
    let issue = JiraIssue::from_json(client.site(), &v)?;
    let links = dossier::links_from_json(client.site(), &v);
    let attachments = dossier::attachments_from_json(&v);
    let comments = comments(client, &key, cancel).await?;
    // Pages are an extra; a site that refuses them still shows the rest.
    let web_links = match client.get::<Value>(&["issue", &key, "remotelink"], &[], cancel).await {
        Ok(v) => dossier::web_links_from_json(&v),
        Err(_) => Vec::new(),
    };
    let me = myself(client, cancel).await.ok().and_then(|u| u.name);
    let read_ms = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    Ok(JiraDossier { issue, comments, links, web_links, attachments, me, read_ms, offline: None })
}

/// Adds the signed-in user to the issue's watchers, or takes them off. Writes to Jira: only from a
/// user's click.
pub async fn watch(client: &JiraClient, key: &str, watch: bool, cancel: &CancellationToken) -> IdeResult<()> {
    let key = normalize_issue_key(key)?;
    let me = myself(client, cancel).await?.name.ok_or_else(|| IdeError::invalid("Jira did not say who you are"))?;
    let watchers = ["issue", key.as_str(), "watchers"];
    if watch {
        client.write(Method::POST, &watchers, &json!(me), cancel).await
    } else {
        client.delete(&watchers, &[("username", me)], cancel).await
    }
}

/// Adds a comment in Jira wiki markup. Writes to Jira: only from a user's click.
pub async fn add_comment(client: &JiraClient, key: &str, wiki: &str, cancel: &CancellationToken) -> IdeResult<()> {
    let key = normalize_issue_key(key)?;
    if wiki.trim().is_empty() {
        return Err(IdeError::invalid("Write the comment first"));
    }
    client.write(Method::POST, &["issue", &key, "comment"], &json!({ "body": wiki }), cancel).await
}

/// The moves the issue's workflow allows from its current status.
pub async fn issue_transitions(
    client: &JiraClient,
    key: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<JiraTransition>> {
    let key = normalize_issue_key(key)?;
    let v: Value = client.get(&["issue", &key, "transitions"], &[], cancel).await?;
    Ok(transitions(&v))
}

/// The transition `target` names: its id, its name, or the status it leads to.
pub fn pick_transition<'a>(list: &'a [JiraTransition], target: &str) -> Option<&'a JiraTransition> {
    let target = target.trim();
    list.iter()
        .find(|t| t.id == target)
        .or_else(|| list.iter().find(|t| t.to.as_ref().is_some_and(|s| s.name.eq_ignore_ascii_case(target))))
        .or_else(|| list.iter().find(|t| t.name.eq_ignore_ascii_case(target)))
}

/// The name of the issue's status now.
pub async fn status(client: &JiraClient, key: &str, cancel: &CancellationToken) -> IdeResult<String> {
    let key = normalize_issue_key(key)?;
    let current: Value = client.get(&["issue", &key], &[("fields", "status".to_owned())], cancel).await?;
    Ok(current.pointer("/fields/status/name").and_then(Value::as_str).unwrap_or_default().to_owned())
}

/// Moves the issue to `target` (a transition id or name, or a status name). Does nothing when it
/// is in that status already. Writes to Jira: only from a user's click or their own order.
pub async fn transition(
    client: &JiraClient,
    key: &str,
    target: &str,
    cancel: &CancellationToken,
) -> IdeResult<JiraTransitionOutcome> {
    let key = normalize_issue_key(key)?;
    let status = status(client, &key, cancel).await?;
    if status.eq_ignore_ascii_case(target.trim()) {
        return Ok(JiraTransitionOutcome { moved: false, status, transition: None });
    }
    let list = issue_transitions(client, &key, cancel).await?;
    let Some(chosen) = pick_transition(&list, target).cloned() else {
        let names: Vec<&str> = list.iter().map(|t| t.name.as_str()).collect();
        return Err(IdeError::invalid(format!(
            "{key} can't move from {status} to {}; its workflow allows {}",
            target.trim(),
            if names.is_empty() { "no moves".to_owned() } else { names.join(", ") }
        )));
    };
    client
        .write(Method::POST, &["issue", &key, "transitions"], &json!({ "transition": { "id": chosen.id } }), cancel)
        .await?;
    let status = chosen.to.as_ref().map_or_else(|| chosen.name.clone(), |s| s.name.clone());
    Ok(JiraTransitionOutcome { moved: true, status, transition: Some(chosen) })
}

/// The `fields` body of an edit; `None` when nothing would change.
pub fn fields_body(update: &JiraFieldsUpdate) -> IdeResult<Option<Value>> {
    let mut fields = serde_json::Map::new();
    if let Some(summary) = &update.summary {
        let summary = summary.trim();
        if summary.is_empty() {
            return Err(IdeError::invalid("The summary can't be empty"));
        }
        fields.insert("summary".into(), json!(summary));
    }
    if let Some(description) = &update.description {
        fields.insert("description".into(), json!(description));
    }
    if let Some(labels) = &update.labels {
        if labels.iter().any(|l| l.trim().is_empty() || l.contains(char::is_whitespace)) {
            return Err(IdeError::invalid("A label is one word"));
        }
        fields.insert("labels".into(), json!(labels));
    }
    Ok((!fields.is_empty()).then(|| json!({ "fields": fields })))
}

/// Changes the issue's summary, description (wiki markup) or labels. Writes to Jira: only from a
/// user's click.
pub async fn update_fields(
    client: &JiraClient,
    key: &str,
    update: &JiraFieldsUpdate,
    cancel: &CancellationToken,
) -> IdeResult<()> {
    let key = normalize_issue_key(key)?;
    let Some(body) = fields_body(update)? else { return Ok(()) };
    client.write(Method::PUT, &["issue", &key], &body, cancel).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::JiraStatus;

    fn t(id: &str, name: &str, to: &str) -> JiraTransition {
        JiraTransition { id: id.into(), name: name.into(), to: Some(JiraStatus { name: to.into(), category: None }) }
    }

    #[test]
    fn picks_a_transition_by_id_status_or_name() {
        let list =
            [t("61", "ToDo", "ToDo"), t("151", "Review -> Testing", "Testing"), t("161", "In Progress", "In Progress")];
        assert_eq!(pick_transition(&list, "161").map(|t| t.id.as_str()), Some("161"));
        assert_eq!(pick_transition(&list, "in progress").map(|t| t.id.as_str()), Some("161"));
        assert_eq!(pick_transition(&list, "Testing").map(|t| t.id.as_str()), Some("151"));
        assert_eq!(pick_transition(&list, "Review -> Testing").map(|t| t.id.as_str()), Some("151"));
        assert!(pick_transition(&list, "Done").is_none());
    }

    #[test]
    fn builds_the_fields_of_an_edit() {
        assert_eq!(fields_body(&JiraFieldsUpdate::default()).unwrap(), None);
        let body = fields_body(&JiraFieldsUpdate {
            summary: Some(" New ".into()),
            description: Some("h2. Hi".into()),
            labels: Some(vec!["a".into()]),
        })
        .unwrap()
        .unwrap();
        assert_eq!(body, json!({ "fields": { "summary": "New", "description": "h2. Hi", "labels": ["a"] } }));
        assert!(fields_body(&JiraFieldsUpdate { summary: Some(" ".into()), ..Default::default() }).is_err());
        assert!(
            fields_body(&JiraFieldsUpdate { labels: Some(vec!["two words".into()]), ..Default::default() }).is_err()
        );
    }
}
