//! What happened to an issue, for the ticket tab's "Latest" and a task's history: when it was
//! created, status moves, priority, assignee, fix version and sprint changes, description and
//! acceptance criteria edits, attachments, links and comments, read from the issue's changelog and
//! comments (`expand=changelog`). Read-only.

use crate::remote::JiraSite;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;

/// The most events [`activity_from_json`] keeps when asked for more: the newest.
pub const MAX_ACTIVITY: usize = 200;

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
    Priority,
    Created,
    /// `to` is the file that was added, `from` the one that was removed.
    Attachment,
    /// `to` is the ticket that was linked, `from` the one that no longer is; `text` says how.
    Link,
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
    /// A comment's first line; what a link says in Jira's words.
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
        "priority" => Some(JiraActivityKind::Priority),
        "attachment" => Some(JiraActivityKind::Attachment),
        "link" => Some(JiraActivityKind::Link),
        _ => None,
    }
}

fn name_at(v: &Value, person: &str) -> Option<String> {
    let of = |field: &str| str_at(v, &format!("{person}/{field}"));
    of("displayName").or_else(|| of("name")).map(str::to_owned)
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

/// The events of an issue read with `expand=changelog` and its `comment`, `created`, `creator` and
/// `reporter` fields, newest first, at most `limit` of them.
pub fn activity_from_json(site: &JiraSite, key: &str, v: &Value, limit: usize) -> Vec<JiraActivity> {
    let browse = site.browse_url(key);
    let history_url = format!("{browse}?page=com.atlassian.jira.plugin.system.issuetabpanels:changehistory-tabpanel");
    let mut out = Vec::new();
    let histories = v.pointer("/changelog/histories").and_then(Value::as_array).into_iter().flatten();
    for h in histories {
        let author = name_at(h, "/author");
        let Some(at) = str_at(h, "/created") else { continue };
        let items = h.get("items").and_then(Value::as_array).into_iter().flatten();
        for item in items {
            let Some(kind) = item.get("field").and_then(Value::as_str).and_then(kind_of) else { continue };
            // Long text fields only say that they changed.
            let text_field = matches!(kind, JiraActivityKind::Description | JiraActivityKind::Criteria);
            let value = |at: &str| str_at(item, at).filter(|_| !text_field).map(str::to_owned);
            // A link's words are a sentence, and its value is the other ticket.
            let (from, to, text) = match kind {
                JiraActivityKind::Link => {
                    (value("/from"), value("/to"), value("/toString").or_else(|| value("/fromString")))
                }
                _ => (value("/fromString"), value("/toString"), None),
            };
            out.push(JiraActivity {
                kind,
                author: author.clone(),
                at: at.to_owned(),
                from,
                to,
                text,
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
            author: name_at(c, "/author"),
            at: at.to_owned(),
            from: None,
            to: None,
            text: str_at(c, "/body").and_then(first_line),
            url,
        });
    }
    if let Some(at) = str_at(v, "/fields/created") {
        out.push(JiraActivity {
            kind: JiraActivityKind::Created,
            author: name_at(v, "/fields/creator").or_else(|| name_at(v, "/fields/reporter")),
            at: at.to_owned(),
            from: None,
            to: None,
            text: None,
            url: browse,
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

    #[test]
    fn a_tickets_whole_history_is_read_and_what_is_unknown_is_left_out() {
        let site = JiraSite::parse("https://jira.example.org").unwrap();
        let v = json!({
            "changelog": { "histories": [{
                "author": { "displayName": "Noor Bakr" }, "created": "2026-12-12T11:42:00.000+0100", "items": [
                    { "field": "priority", "fromString": "Medium", "toString": "High" },
                    { "field": "assignee", "fromString": null, "toString": "Sam Okoro" },
                    { "field": "Sprint", "fromString": "", "toString": "Sprint 31" },
                    { "field": "description", "fromString": "a", "toString": "b" },
                    { "field": "Attachment", "from": null, "fromString": null, "to": "501", "toString": "late-order.png" },
                    { "field": "Attachment", "from": "500", "fromString": "old.png", "to": null, "toString": null },
                    { "field": "Link", "from": null, "fromString": null, "to": "CRT-741",
                      "toString": "This issue relates to CRT-741" },
                    { "field": "Story Points", "fromString": "1", "toString": "2" },
                ],
            }]},
            "fields": {
                "created": "2026-12-11T09:00:00.000+0100",
                "creator": { "displayName": "Ida Holm" },
                "reporter": { "displayName": "Sam Okoro" },
            },
        });
        let events = activity_from_json(&site, "CRT-733", &v, MAX_ACTIVITY);
        let shown: Vec<_> = events.iter().map(|e| (e.kind, e.from.as_deref(), e.to.as_deref())).collect();
        use JiraActivityKind as K;
        assert_eq!(
            shown,
            [
                (K::Priority, Some("Medium"), Some("High")),
                (K::Assignee, None, Some("Sam Okoro")),
                (K::Sprint, None, Some("Sprint 31")),
                (K::Description, None, None),
                (K::Attachment, None, Some("late-order.png")),
                (K::Attachment, Some("old.png"), None),
                (K::Link, None, Some("CRT-741")),
                (K::Created, None, None),
            ]
        );
        assert_eq!(events[6].text.as_deref(), Some("This issue relates to CRT-741"));
        assert_eq!(events[7].author.as_deref(), Some("Ida Holm"));
        assert_eq!(serde_json::to_value(K::Created).unwrap(), json!("created"));
    }

    #[test]
    fn of_a_long_history_the_newest_are_kept() {
        let site = JiraSite::parse("https://jira.example.org").unwrap();
        let histories: Vec<Value> = (0..MAX_ACTIVITY + 10)
            .map(|n| {
                json!({ "created": format!("2026-12-01T{:02}:{:02}:00.000+0100", n / 60, n % 60),
                        "items": [{ "field": "priority", "fromString": "Low", "toString": n.to_string() }] })
            })
            .collect();
        let v =
            json!({ "changelog": { "histories": histories }, "fields": { "created": "2026-11-01T09:00:00.000+0100" } });
        let events = activity_from_json(&site, "CRT-733", &v, 1000);
        assert_eq!(events.len(), MAX_ACTIVITY);
        assert_eq!(events[0].to.as_deref(), Some("209"));
        assert_eq!(events[MAX_ACTIVITY - 1].to.as_deref(), Some("10"));
    }
}
