//! Everything about one issue that its page shows besides the issue itself: the whole
//! conversation, the issues it is linked to, its sub-tasks, its attachments and the pages it
//! points at (Confluence and other web links).

use crate::model::{JiraIssue, JiraStatus, JiraUser};
use crate::remote::JiraSite;
use crate::wiki;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;

/// One comment, its text as Markdown.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraComment {
    pub id: String,
    pub author: Option<JiraUser>,
    pub created: Option<String>,
    pub updated: Option<String>,
    pub markdown: String,
    /// The user names it mentions (`[~name]`).
    pub mentions: Vec<String>,
    /// The comment on the issue's page.
    pub url: String,
}

/// Another issue this one is linked to, or one of its sub-tasks.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraIssueLink {
    /// How this issue relates to it, in Jira's words: "blocks", "is cloned by", "sub-task".
    pub relation: String,
    pub key: String,
    pub summary: Option<String>,
    pub status: Option<JiraStatus>,
    pub url: String,
}

/// A page the issue points at: a Confluence page or any other web link.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraWebLink {
    pub title: String,
    pub url: String,
    /// `confluence` for a Confluence page, else `web`.
    pub kind: String,
    /// What it is to the issue: "Wiki Page", "mentioned in".
    pub relation: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraAttachment {
    pub id: String,
    pub filename: String,
    pub mime_type: Option<String>,
    pub size: u64,
    /// Opens with the person's own sign-in in the browser.
    pub url: String,
    pub created: Option<String>,
    pub author: Option<String>,
}

/// An issue with all it holds, as its page in the factory shows it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraDossier {
    pub issue: JiraIssue,
    pub comments: Vec<JiraComment>,
    pub links: Vec<JiraIssueLink>,
    pub web_links: Vec<JiraWebLink>,
    pub attachments: Vec<JiraAttachment>,
    /// The signed-in user's name, to tell which comments mention them.
    pub me: Option<String>,
    /// When Jira was read (Unix time in milliseconds).
    pub read_ms: u64,
    /// Why Jira could not be read just now; everything else is what was read last.
    pub offline: Option<String>,
}

fn text(v: &Value, path: &str) -> Option<String> {
    v.pointer(path).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned)
}

fn user(v: Option<&Value>) -> Option<JiraUser> {
    let v = v?;
    let display_name = text(v, "/displayName").or_else(|| text(v, "/name"))?;
    Some(JiraUser { name: text(v, "/name"), display_name, email: text(v, "/emailAddress") })
}

fn status(v: &Value) -> Option<JiraStatus> {
    Some(JiraStatus { name: text(v, "/fields/status/name")?, category: text(v, "/fields/status/statusCategory/key") })
}

/// The user names `[~name]` mentions in wiki markup.
pub fn mentions(wiki_text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for part in wiki_text.split("[~").skip(1) {
        if let Some(name) = part.split(']').next().map(str::trim).filter(|n| !n.is_empty() && !n.contains('['))
            && !out.iter().any(|o| o == name)
        {
            out.push(name.to_owned());
        }
    }
    out
}

/// `GET /issue/{key}/comment`.
pub fn comments_from_json(site: &JiraSite, key: &str, v: &Value) -> Vec<JiraComment> {
    let issue_url = site.browse_url(key);
    v.get("comments")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|c| {
            let id = text(c, "/id")?;
            let body = c.get("body").and_then(Value::as_str).unwrap_or_default();
            Some(JiraComment {
                url: format!(
                    "{issue_url}?focusedCommentId={id}&page=com.atlassian.jira.plugin.system.issuetabpanels:comment-tabpanel#comment-{id}"
                ),
                author: user(c.get("author")),
                created: text(c, "/created"),
                updated: text(c, "/updated"),
                markdown: wiki::wiki_to_markdown(body).text,
                mentions: mentions(body),
                id,
            })
        })
        .collect()
}

/// The issue links and sub-tasks of `GET /issue/{key}`.
pub fn links_from_json(site: &JiraSite, issue: &Value) -> Vec<JiraIssueLink> {
    let f = issue.get("fields").cloned().unwrap_or(Value::Null);
    let mut out = Vec::new();
    for l in f.get("issuelinks").and_then(Value::as_array).into_iter().flatten() {
        let (other, relation) = match (l.get("outwardIssue"), l.get("inwardIssue")) {
            (Some(o), _) => (o, text(l, "/type/outward")),
            (None, Some(i)) => (i, text(l, "/type/inward")),
            _ => continue,
        };
        let Some(key) = text(other, "/key") else { continue };
        out.push(JiraIssueLink {
            relation: relation.or_else(|| text(l, "/type/name")).unwrap_or_else(|| "relates to".into()),
            url: site.browse_url(&key),
            summary: text(other, "/fields/summary"),
            status: status(other),
            key,
        });
    }
    for s in f.get("subtasks").and_then(Value::as_array).into_iter().flatten() {
        let Some(key) = text(s, "/key") else { continue };
        out.push(JiraIssueLink {
            relation: "sub-task".into(),
            url: site.browse_url(&key),
            summary: text(s, "/fields/summary"),
            status: status(s),
            key,
        });
    }
    out
}

pub fn attachments_from_json(issue: &Value) -> Vec<JiraAttachment> {
    issue
        .pointer("/fields/attachment")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|a| {
            Some(JiraAttachment {
                id: text(a, "/id")?,
                filename: text(a, "/filename")?,
                mime_type: text(a, "/mimeType"),
                size: a.get("size").and_then(Value::as_u64).unwrap_or(0),
                url: text(a, "/content")?,
                created: text(a, "/created"),
                author: text(a, "/author/displayName"),
            })
        })
        .collect()
}

/// `GET /issue/{key}/remotelink`.
pub fn web_links_from_json(v: &Value) -> Vec<JiraWebLink> {
    v.as_array()
        .into_iter()
        .flatten()
        .filter_map(|l| {
            let url = text(l, "/object/url")?;
            let application = text(l, "/application/type").unwrap_or_default().to_lowercase();
            let confluence = application.contains("confluence") || url.to_lowercase().contains("confluence");
            Some(JiraWebLink {
                title: text(l, "/object/title").unwrap_or_else(|| url.clone()),
                kind: if confluence { "confluence" } else { "web" }.into(),
                relation: text(l, "/relationship"),
                url,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn site() -> JiraSite {
        JiraSite::parse("https://jira.example.org").unwrap()
    }

    #[test]
    fn reads_the_conversation_with_its_mentions() {
        let v = json!({ "comments": [
            { "id": "10", "author": { "name": "ann", "displayName": "Ann" }, "created": "2026-12-01T10:00:00.000+0000",
              "body": "[~dan] can you look? *now*" },
            { "id": "11", "body": "" },
        ]});
        let comments = comments_from_json(&site(), "CRT-1", &v);
        assert_eq!(comments.len(), 2);
        assert_eq!(comments[0].mentions, ["dan"]);
        assert_eq!(comments[0].author.as_ref().unwrap().display_name, "Ann");
        assert!(comments[0].markdown.contains("**now**"), "{}", comments[0].markdown);
        assert!(comments[0].url.starts_with("https://jira.example.org/browse/CRT-1?focusedCommentId=10"));
    }

    #[test]
    fn reads_links_sub_tasks_attachments_and_pages() {
        let issue = json!({ "fields": {
            "issuelinks": [
                { "type": { "name": "Blocks", "inward": "is blocked by", "outward": "blocks" },
                  "outwardIssue": { "key": "CRT-2", "fields": { "summary": "Two", "status": { "name": "Done", "statusCategory": { "key": "done" } } } } },
                { "type": { "name": "Blocks", "inward": "is blocked by", "outward": "blocks" },
                  "inwardIssue": { "key": "CRT-3", "fields": { "summary": "Three" } } },
            ],
            "subtasks": [ { "key": "CRT-4", "fields": { "summary": "Four" } } ],
            "attachment": [ { "id": "7", "filename": "plan.pdf", "size": 12, "content": "https://jira.example.org/secure/attachment/7/plan.pdf" } ],
        }});
        let links = links_from_json(&site(), &issue);
        let relations: Vec<(&str, &str)> = links.iter().map(|l| (l.relation.as_str(), l.key.as_str())).collect();
        assert_eq!(relations, [("blocks", "CRT-2"), ("is blocked by", "CRT-3"), ("sub-task", "CRT-4")]);
        assert_eq!(links[0].status.as_ref().unwrap().category.as_deref(), Some("done"));
        assert_eq!(attachments_from_json(&issue)[0].filename, "plan.pdf");
        let pages = web_links_from_json(&json!([
            { "relationship": "Wiki Page", "application": { "type": "com.atlassian.confluence" },
              "object": { "url": "https://confluence.example.org/pages/viewpage.action?pageId=1", "title": "Design" } },
            { "object": { "url": "https://example.org/x" } },
        ]));
        assert_eq!((pages[0].kind.as_str(), pages[0].title.as_str()), ("confluence", "Design"));
        assert_eq!((pages[1].kind.as_str(), pages[1].title.as_str()), ("web", "https://example.org/x"));
    }

    #[test]
    fn names_each_mention_once() {
        assert_eq!(mentions("[~a] and [~b] and [~a] but not [x]"), ["a", "b"]);
    }
}
