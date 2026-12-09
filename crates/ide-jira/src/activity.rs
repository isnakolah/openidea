//! What happened to an issue lately, for the ticket tab's "Latest": status moves, assignee,
//! fix version and sprint changes, description and acceptance criteria edits, and new comments,
//! read from the issue's changelog and comments (`expand=changelog`). Read-only.

use crate::remote::JiraSite;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;

/// The most events [`activity_from_json`] keeps when asked for more.
pub const MAX_ACTIVITY: usize = 20;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum JiraActivityKind {
    Status,
    Assignee,
    FixVersion,
    Sprint,
    Description,
    Criteria,
    Comment,
}

/// One event of an issue's history.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraActivity {
    pub kind: JiraActivityKind,
    /// Who did it (display name).
    pub author: Option<String>,
    /// When, as Jira wrote it (ISO 8601).
    pub at: String,
    /// The value before (a status, an assignee…), when the event has one.
    pub from: Option<String>,
    /// The value after, when the event has one.
    pub to: Option<String>,
    /// A comment's first line.
    pub text: Option<String>,
    /// The event on Jira: the comment, else the issue's history tab.
    pub url: String,
}

fn str_at<'a>(v: &'a Value, pointer: &str) -> Option<&'a str> {
    v.pointer(pointer).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

fn kind_of(field: &str) -> Option<JiraActivityKind> {
    match field.to_ascii_lowercase().as_str() {
        "status" => Some(JiraActivityKind::Status),
        "assignee" => Some(JiraActivityKind::Assignee),
        "fix version" | "fixversion" | "fixversions" => Some(JiraActivityKind::FixVersion),
        "sprint" => Some(JiraActivityKind::Sprint),
        "description" => Some(JiraActivityKind::Description),
        "acceptance criteria" => Some(JiraActivityKind::Criteria),
        _ => None,
    }
}

/// A comment's first non-empty line, without wiki markup's bold marks and leading list marks, at most 120 characters.
fn first_line(body: &str) -> Option<String> {
    let line = body.lines().map(str::trim).find(|l| !l.is_empty())?;
    let line = line.trim_start_matches(['#', '-', '>', ' ']).replace('*', "");
    let line = line.trim();
    let mut out: String = line.chars().take(120).collect();
    if line.chars().count() > 120 {
        out.push('…');
    }
    (!out.is_empty()).then_some(out)
}

/// The events of an issue read with `expand=changelog` and its `comment` field, newest first,
/// at most `limit` of them.
pub fn activity_from_json(site: &JiraSite, key: &str, v: &Value, limit: usize) -> Vec<JiraActivity> {
    let browse = site.browse_url(key);
    let history_url = format!("{browse}?page=com.atlassian.jira.plugin.system.issuetabpanels:changehistory-tabpanel");
    let mut out = Vec::new();
    let histories = v.pointer("/changelog/histories").and_then(Value::as_array).into_iter().flatten();
    for h in histories {
        let author = str_at(h, "/author/displayName").or_else(|| str_at(h, "/author/name")).map(str::to_owned);
        let Some(at) = str_at(h, "/created") else { continue };
        let items = h.get("items").and_then(Value::as_array).into_iter().flatten();
        for item in items {
            let Some(kind) = item.get("field").and_then(Value::as_str).and_then(kind_of) else { continue };
            // Long text fields only say that they changed.
            let text_field = matches!(kind, JiraActivityKind::Description | JiraActivityKind::Criteria);
            out.push(JiraActivity {
                kind,
                author: author.clone(),
                at: at.to_owned(),
                from: (!text_field).then(|| str_at(item, "/fromString").map(str::to_owned)).flatten(),
                to: (!text_field).then(|| str_at(item, "/toString").map(str::to_owned)).flatten(),
                text: None,
                url: history_url.clone(),
            });
        }
    }
    let comments = v.pointer("/fields/comment/comments").and_then(Value::as_array).into_iter().flatten();
    for c in comments {
        let Some(at) = str_at(c, "/created") else { continue };
        let id = c.get("id").and_then(|i| i.as_str().map(str::to_owned).or_else(|| i.as_u64().map(|n| n.to_string())));
        let url = match id {
            Some(id) => format!(
                "{browse}?focusedCommentId={id}&page=com.atlassian.jira.plugin.system.issuetabpanels:comment-tabpanel#comment-{id}"
            ),
            None => browse.clone(),
        };
        out.push(JiraActivity {
            kind: JiraActivityKind::Comment,
            author: str_at(c, "/author/displayName").or_else(|| str_at(c, "/author/name")).map(str::to_owned),
            at: at.to_owned(),
            from: None,
            to: None,
            text: str_at(c, "/body").and_then(first_line),
            url,
        });
    }
    // ISO 8601 with the same offset sorts as text; Jira writes one offset per site.
    out.sort_by(|a, b| b.at.cmp(&a.at));
    out.truncate(limit.clamp(1, MAX_ACTIVITY));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn picks_the_events_worth_showing_newest_first() {
        let site = JiraSite::parse("https://jira.example.org").unwrap();
        let v = json!({
            "changelog": { "histories": [
                { "author": { "displayName": "Daniel" }, "created": "2026-12-07T10:00:00.000+0100", "items": [
                    { "field": "status", "fromString": "In Progress", "toString": "Review" },
                    { "field": "Rank", "fromString": "a", "toString": "b" },
                ]},
                { "author": { "displayName": "Claude" }, "created": "2026-12-06T09:00:00.000+0100", "items": [
                    { "field": "description", "fromString": "long", "toString": "longer" },
                    { "field": "Acceptance Criteria", "fromString": "x", "toString": "y" },
                ]},
                { "author": { "name": "tim" }, "created": "2026-12-05T09:00:00.000+0100", "items": [
                    { "field": "Fix Version", "fromString": null, "toString": "v0.3.0" },
                ]},
            ]},
            "fields": { "comment": { "comments": [
                { "id": "1001", "author": { "displayName": "Tim" }, "created": "2026-12-08T08:00:00.000+0100",
                  "body": "\n*Approved* with suggestions.\nMore." },
            ]}},
        });
        let events = activity_from_json(&site, "CRT-719", &v, 5);
        let kinds: Vec<_> = events.iter().map(|e| e.kind).collect();
        assert_eq!(
            kinds,
            [
                JiraActivityKind::Comment,
                JiraActivityKind::Status,
                JiraActivityKind::Description,
                JiraActivityKind::Criteria,
                JiraActivityKind::FixVersion,
            ]
        );
        assert_eq!(events[0].text.as_deref(), Some("Approved with suggestions."));
        assert!(events[0].url.ends_with("#comment-1001"));
        assert_eq!((events[1].from.as_deref(), events[1].to.as_deref()), (Some("In Progress"), Some("Review")));
        assert_eq!(events[2].to, None, "a text field only says it changed");
        assert_eq!(events[4].author.as_deref(), Some("tim"));
        assert_eq!(activity_from_json(&site, "CRT-719", &v, 2).len(), 2);
        assert!(activity_from_json(&site, "CRT-719", &json!({}), 5).is_empty());
    }
}
