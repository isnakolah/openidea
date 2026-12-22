//! Comments the signed-in user writes on an issue: post, change, delete. All of them write to
//! Jira: callers run them only from a user's click.

use crate::client::JiraClient;
use crate::dossier::{self, JiraComment};
use crate::remote::normalize_issue_key;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use reqwest::Method;
use serde_json::{Value, json};

fn written(wiki: &str) -> IdeResult<Value> {
    if wiki.trim().is_empty() {
        return Err(IdeError::invalid("Write the comment first"));
    }
    Ok(json!({ "body": wiki }))
}

/// Posts a comment in Jira wiki markup and returns it as Jira keeps it.
pub async fn post(client: &JiraClient, key: &str, wiki: &str, cancel: &CancellationToken) -> IdeResult<JiraComment> {
    let key = normalize_issue_key(key)?;
    let made: Value = client.create(&["issue", &key, "comment"], &written(wiki)?, cancel).await?;
    let made = json!({ "comments": [made] });
    dossier::comments_from_json(client.site(), &key, &made)
        .pop()
        .ok_or_else(|| IdeError::new(ErrorKind::Protocol, "unexpected response from Jira: the comment has no id"))
}

/// Changes the text of comment `id`, in Jira wiki markup.
pub async fn edit(client: &JiraClient, key: &str, id: &str, wiki: &str, cancel: &CancellationToken) -> IdeResult<()> {
    let key = normalize_issue_key(key)?;
    client.write(Method::PUT, &["issue", &key, "comment", id], &written(wiki)?, cancel).await
}

pub async fn delete(client: &JiraClient, key: &str, id: &str, cancel: &CancellationToken) -> IdeResult<()> {
    let key = normalize_issue_key(key)?;
    client.delete(&["issue", &key, "comment", id], &[], cancel).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_comment_is_not_sent() {
        assert!(written(" \n").is_err());
        assert_eq!(written("h2. Hi").unwrap(), json!({ "body": "h2. Hi" }));
    }
}
