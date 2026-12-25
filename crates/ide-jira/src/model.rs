//! The types the IDE shows, read from Jira's JSON (REST API v2).

use crate::remote::JiraSite;
use crate::wiki;
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;

/// An issue status and its category (`new`, `indeterminate`, `done`), which picks its colour.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraStatus {
    pub name: String,
    pub category: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraUser {
    /// The user name (Jira Server), such as `jdoe@example.org`.
    pub name: Option<String>,
    pub display_name: String,
    pub email: Option<String>,
}

/// Another issue an issue points at (its parent, its epic).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraIssueRef {
    pub key: String,
    pub summary: Option<String>,
    pub url: String,
}

/// A move the issue's workflow allows from its current status.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraTransition {
    pub id: String,
    pub name: String,
    /// The status the move leads to.
    pub to: Option<JiraStatus>,
}

/// A part of the description under one heading, as Markdown.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraSection {
    pub heading: String,
    pub level: u8,
    pub markdown: String,
}

/// An issue as the IDE shows it (`jira_issue`, the ticket card, the ticket tab).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraIssue {
    pub key: String,
    pub id: String,
    /// The issue's page: `{base}/browse/{key}`.
    pub url: String,
    pub summary: String,
    #[serde(rename = "type")]
    pub issue_type: Option<String>,
    pub status: Option<JiraStatus>,
    pub priority: Option<String>,
    pub components: Vec<String>,
    pub labels: Vec<String>,
    pub assignee: Option<JiraUser>,
    pub reporter: Option<JiraUser>,
    /// The parent of a sub-task.
    pub parent: Option<JiraIssueRef>,
    /// The epic (the "Epic Link" field, or the parent when it is an epic).
    pub epic: Option<JiraIssueRef>,
    /// The whole description as Markdown.
    pub description: Option<String>,
    /// The description as Jira stores it (wiki markup), to send edits back.
    pub description_wiki: Option<String>,
    /// What converting the description to Markdown could not keep (panels, colours…).
    pub description_lossy: Vec<String>,
    /// The "What and why" section (else the text before the first heading), as Markdown.
    pub what_and_why: Option<String>,
    /// One entry per criterion, as Markdown: the "Acceptance criteria" field when the site has
    /// one, else the list under the description's "Acceptance criteria" heading.
    pub acceptance: Vec<String>,
    /// The list under an "Open questions" heading and every "Open question: …" in the text.
    pub questions: Vec<String>,
    /// The description's sections, in order.
    pub sections: Vec<JiraSection>,
    pub transitions: Vec<JiraTransition>,
    /// The sprint it is in: the active one, else the next, else the last it was in.
    #[serde(default)]
    pub sprint: Option<String>,
    pub created: Option<String>,
    pub updated: Option<String>,
}

/// An issue in a search result.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraIssueSummary {
    pub key: String,
    pub url: String,
    pub summary: String,
    #[serde(rename = "type")]
    pub issue_type: Option<String>,
    pub status: Option<JiraStatus>,
    pub priority: Option<String>,
    pub assignee: Option<String>,
    pub updated: Option<String>,
    /// How many comments it has; `None` when the search did not ask for them.
    pub comments: Option<u32>,
    pub last_comment: Option<JiraLastComment>,
    /// The key of the issue it is a sub-task of.
    #[serde(default)]
    pub parent: Option<String>,
}

/// The newest comment of an issue, for a line about it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraLastComment {
    pub author: String,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraSearchResult {
    pub total: u32,
    pub start_at: u32,
    pub issues: Vec<JiraIssueSummary>,
}

/// Which token the site would be read with (Settings › Version Control › Jira).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraAuthStatus {
    /// The site asked about: the one given, the project's workflow's, or the one a token is saved for.
    pub base_url: Option<String>,
    /// Where `base_url` came from: `given`, `workflow` or `saved`.
    pub base_url_source: Option<String>,
    pub pat_saved: bool,
    pub env_pat: bool,
    /// The keychain item "Import from Keychain" reads.
    pub keychain_item: String,
}

/// Fields `jira_update_fields` changes; the ones left out stay as they are.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct JiraFieldsUpdate {
    #[specta(optional)]
    pub summary: Option<String>,
    /// Jira wiki markup (convert Markdown with `jira_convert` first and show the user the result).
    #[specta(optional)]
    pub description: Option<String>,
    #[specta(optional)]
    pub labels: Option<Vec<String>>,
}

/// What `jira_transition` did.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraTransitionOutcome {
    /// False when the issue was in the target status already.
    pub moved: bool,
    /// The issue's status now.
    pub status: String,
    pub transition: Option<JiraTransition>,
}

/// What became of a sub-task since it was made, for the question whether it may be deleted.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct JiraSubTaskUse {
    pub parent: Option<String>,
    /// Nobody began it, wrote on it, logged time, attached or linked anything. What Jira does not
    /// tell counts as used.
    pub untouched: bool,
}

/// Text converted between Jira wiki markup and Markdown, with what the conversion could not keep.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JiraConversion {
    pub text: String,
    pub lossy: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum JiraWikiTarget {
    Markdown,
    Wiki,
}

// ---------------------------------------------------------------------------------------------

fn str_at<'a>(v: &'a Value, path: &str) -> Option<&'a str> {
    v.pointer(path).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

fn owned(v: &Value, path: &str) -> Option<String> {
    str_at(v, path).map(str::to_owned)
}

fn status(v: &Value) -> Option<JiraStatus> {
    Some(JiraStatus { name: owned(v, "/name")?, category: owned(v, "/statusCategory/key") })
}

fn user(v: &Value) -> Option<JiraUser> {
    let display_name = owned(v, "/displayName").or_else(|| owned(v, "/name"))?;
    Some(JiraUser { name: owned(v, "/name"), display_name, email: owned(v, "/emailAddress") })
}

fn names_of(v: &Value, path: &str) -> Vec<String> {
    v.pointer(path)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|c| c.as_str().or_else(|| c.get("name").and_then(Value::as_str)))
        .map(str::to_owned)
        .collect()
}

/// The id of the field the site names `name` (case-insensitive), from `expand=names`.
fn field_named<'a>(issue: &'a Value, name: &str) -> Option<&'a str> {
    issue
        .get("names")?
        .as_object()?
        .iter()
        .find(|(_, n)| n.as_str().is_some_and(|n| n.eq_ignore_ascii_case(name)))
        .map(|(id, _)| id.as_str())
}

/// A sprint's name and state. Jira Server sends each sprint as text,
/// `…Sprint@1f[id=4,state=ACTIVE,name=Sprint 31,startDate=…]`; newer sites send an object.
fn sprint_of(v: &Value) -> Option<(String, String)> {
    let Some(text) = v.as_str() else {
        return Some((owned(v, "/name")?, owned(v, "/state").unwrap_or_default().to_ascii_lowercase()));
    };
    let inner = text.split_once('[')?.1.trim_end_matches(']');
    // A name may hold commas: only `,word=` begins the next field.
    let mut fields: Vec<(&str, String)> = Vec::new();
    for part in inner.split(',') {
        match part.split_once('=').filter(|(k, _)| !k.is_empty() && k.chars().all(|c| c.is_ascii_alphanumeric())) {
            Some((key, value)) => fields.push((key, value.to_owned())),
            None => {
                if let Some((_, value)) = fields.last_mut() {
                    value.push(',');
                    value.push_str(part);
                }
            }
        }
    }
    let field = |name: &str| fields.iter().find(|(k, _)| *k == name).map(|(_, v)| v.trim().to_owned());
    let name = field("name").filter(|n| !n.is_empty())?;
    Some((name, field("state").unwrap_or_default().to_ascii_lowercase()))
}

/// The sprint to show of all the issue was in.
fn sprint(field: &Value) -> Option<String> {
    let mut all: Vec<(String, String)> = match field.as_array() {
        Some(list) => list.iter().filter_map(sprint_of).collect(),
        None => sprint_of(field).into_iter().collect(),
    };
    let at = ["active", "future"].iter().find_map(|state| all.iter().position(|(_, s)| s == state));
    match at {
        Some(i) => Some(all.swap_remove(i).0),
        None => all.pop().map(|(name, _)| name),
    }
}

pub(crate) fn transition(v: &Value) -> Option<JiraTransition> {
    Some(JiraTransition { id: owned(v, "/id")?, name: owned(v, "/name")?, to: v.get("to").and_then(status) })
}

pub(crate) fn transitions(v: &Value) -> Vec<JiraTransition> {
    v.get("transitions").and_then(Value::as_array).into_iter().flatten().filter_map(transition).collect()
}

fn protocol(what: &str) -> IdeError {
    IdeError::new(ErrorKind::Protocol, format!("unexpected response from Jira: {what}"))
}

impl JiraIssue {
    /// Reads `GET /issue/{key}?expand=renderedFields,names,transitions`.
    pub fn from_json(site: &JiraSite, v: &Value) -> IdeResult<Self> {
        let key = owned(v, "/key").ok_or_else(|| protocol("the issue has no key"))?;
        let f = v.get("fields").ok_or_else(|| protocol("the issue has no fields"))?;
        let issue_ref = |r: &Value| {
            let key = owned(r, "/key")?;
            Some(JiraIssueRef { url: site.browse_url(&key), summary: owned(r, "/fields/summary"), key })
        };
        let parent = f.get("parent").and_then(issue_ref);
        let epic_link = field_named(v, "Epic Link").and_then(|id| f.get(id)).and_then(Value::as_str);
        let epic = match epic_link.map(str::trim).filter(|k| !k.is_empty()) {
            Some(k) => Some(JiraIssueRef { key: k.to_owned(), summary: None, url: site.browse_url(k) }),
            None => parent.clone().filter(|_| str_at(f, "/parent/fields/issuetype/name") == Some("Epic")),
        };
        let description_wiki = owned(f, "/description");
        let converted = description_wiki.as_deref().map(wiki::wiki_to_markdown);
        let description = converted.as_ref().map(|c| c.text.clone());
        let parts = description.as_deref().map(Description::parse).unwrap_or_default();
        let field_criteria = field_named(v, "Acceptance Criteria")
            .and_then(|id| f.get(id))
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .map(|wiki_text| {
                let md = wiki::wiki_to_markdown(wiki_text).text;
                let items = list_items(&md);
                if items.is_empty() { paragraphs(&md) } else { items }
            })
            .filter(|items| !items.is_empty());
        Ok(Self {
            url: site.browse_url(&key),
            id: owned(v, "/id").unwrap_or_default(),
            summary: owned(f, "/summary").unwrap_or_default(),
            issue_type: owned(f, "/issuetype/name"),
            status: f.get("status").and_then(status),
            priority: owned(f, "/priority/name"),
            components: names_of(f, "/components"),
            labels: names_of(f, "/labels"),
            assignee: f.get("assignee").and_then(user),
            reporter: f.get("reporter").and_then(user),
            parent,
            epic,
            description,
            description_wiki,
            description_lossy: converted.map(|c| c.lossy).unwrap_or_default(),
            what_and_why: parts.what_and_why,
            acceptance: field_criteria.unwrap_or(parts.acceptance),
            questions: parts.questions,
            sections: parts.sections,
            transitions: transitions(v),
            sprint: field_named(v, "Sprint").and_then(|id| f.get(id)).and_then(sprint),
            created: owned(f, "/created"),
            updated: owned(f, "/updated"),
            key,
        })
    }
}

impl JiraSubTaskUse {
    /// Reads `GET /issue/{key}` with the fields `parent`, `status`, `comment`, `attachment`, `worklog`,
    /// `issuelinks` and `subtasks`.
    pub fn from_json(v: &Value) -> Self {
        let none = |path: &str| v.pointer(path).and_then(Value::as_array).is_some_and(Vec::is_empty);
        // A site without time tracking has no worklog at all.
        let no_time = v.pointer("/fields/worklog").is_none() || none("/fields/worklog/worklogs");
        let is_new = str_at(v, "/fields/status/statusCategory/key") == Some("new");
        let lists = ["/fields/comment/comments", "/fields/attachment", "/fields/issuelinks", "/fields/subtasks"];
        Self { parent: owned(v, "/fields/parent/key"), untouched: is_new && no_time && lists.into_iter().all(none) }
    }
}

impl JiraIssueSummary {
    pub fn from_json(site: &JiraSite, v: &Value) -> Option<Self> {
        let key = owned(v, "/key")?;
        let f = v.get("fields").cloned().unwrap_or(Value::Null);
        let comments = f.get("comment");
        let last = comments
            .and_then(|c| c.get("comments"))
            .and_then(Value::as_array)
            .and_then(|all| all.iter().max_by_key(|c| owned(c, "/created")));
        Some(Self {
            comments: comments.and_then(|c| c.get("total")).and_then(Value::as_u64).and_then(|n| u32::try_from(n).ok()),
            last_comment: last.map(|c| JiraLastComment {
                author: owned(c, "/author/displayName").unwrap_or_default(),
                text: crate::wiki::wiki_to_markdown(&owned(c, "/body").unwrap_or_default()).text,
            }),
            url: site.browse_url(&key),
            summary: owned(&f, "/summary").unwrap_or_default(),
            issue_type: owned(&f, "/issuetype/name"),
            status: f.get("status").and_then(status),
            priority: owned(&f, "/priority/name"),
            assignee: owned(&f, "/assignee/displayName"),
            updated: owned(&f, "/updated"),
            // Newer sites call an epic a parent as well.
            parent: owned(&f, "/parent/key")
                .filter(|_| f.pointer("/issuetype/subtask").and_then(Value::as_bool) != Some(false)),
            key,
        })
    }
}

impl JiraSearchResult {
    pub fn from_json(site: &JiraSite, v: &Value) -> Self {
        let num = |k: &str| v.get(k).and_then(Value::as_u64).map_or(0, |n| u32::try_from(n).unwrap_or(u32::MAX));
        Self {
            total: num("total"),
            start_at: num("startAt"),
            issues: v
                .get("issues")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|i| JiraIssueSummary::from_json(site, i))
                .collect(),
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The description's parts

#[derive(Default)]
struct Description {
    sections: Vec<JiraSection>,
    what_and_why: Option<String>,
    acceptance: Vec<String>,
    questions: Vec<String>,
}

fn heading(line: &str) -> Option<(u8, &str)> {
    let level = line.chars().take_while(|c| *c == '#').count();
    let text = line[level..].strip_prefix(' ')?;
    (1..=6).contains(&level).then(|| (level as u8, text.trim()))
}

fn normalized_heading(h: &str) -> String {
    h.trim().trim_end_matches(':').replace(['*', '_', '`'], "").to_ascii_lowercase()
}

fn is_what_and_why(h: &str) -> bool {
    let h = normalized_heading(h);
    (h.contains("what") && h.contains("why"))
        || ["description", "summary", "context", "background", "why", "user story", "story"].contains(&h.as_str())
}

fn is_acceptance(h: &str) -> bool {
    normalized_heading(h).starts_with("acceptance criteri")
}

fn is_questions(h: &str) -> bool {
    normalized_heading(h).starts_with("open question")
}

impl Description {
    fn parse(md: &str) -> Self {
        let mut sections = Vec::new();
        let mut intro = String::new();
        let mut current: Option<(u8, String, Vec<&str>)> = None;
        let mut fenced = false;
        for line in md.lines() {
            if line.trim_start().starts_with("```") {
                fenced = !fenced;
            }
            match heading(line).filter(|_| !fenced) {
                Some((level, text)) => {
                    if let Some((l, h, body)) = current.take() {
                        sections.push(JiraSection {
                            heading: h,
                            level: l,
                            markdown: body.join("\n").trim().to_owned(),
                        });
                    }
                    current = Some((level, text.to_owned(), Vec::new()));
                }
                None => match current.as_mut() {
                    Some((_, _, body)) => body.push(line),
                    None => {
                        intro.push_str(line);
                        intro.push('\n');
                    }
                },
            }
        }
        if let Some((l, h, body)) = current {
            sections.push(JiraSection { heading: h, level: l, markdown: body.join("\n").trim().to_owned() });
        }
        let intro = intro.trim();
        let what_and_why = sections
            .iter()
            .find(|s| is_what_and_why(&s.heading) && !s.markdown.is_empty())
            .map(|s| s.markdown.clone())
            .or_else(|| (!intro.is_empty()).then(|| intro.to_owned()));
        let acceptance = sections
            .iter()
            .find(|s| is_acceptance(&s.heading))
            .map(|s| {
                let items = list_items(&s.markdown);
                if items.is_empty() { paragraphs(&s.markdown) } else { items }
            })
            .unwrap_or_default();
        let mut questions: Vec<String> = sections
            .iter()
            .filter(|s| is_questions(&s.heading))
            .flat_map(|s| {
                let items = list_items(&s.markdown);
                if items.is_empty() { paragraphs(&s.markdown) } else { items }
            })
            .collect();
        for q in inline_questions(md) {
            if !questions.contains(&q) {
                questions.push(q);
            }
        }
        Self { sections, what_and_why, acceptance, questions }
    }
}

/// The top-level items of the first list in `md`; an item's continuation lines are joined to it.
pub(crate) fn list_items(md: &str) -> Vec<String> {
    let mut items: Vec<String> = Vec::new();
    let mut in_list = false;
    for line in md.lines() {
        let item =
            line.strip_prefix("- ").or_else(|| line.strip_prefix("* ")).or_else(|| line.strip_prefix("+ ")).or_else(
                || {
                    let digits = line.chars().take_while(char::is_ascii_digit).count();
                    (digits > 0)
                        .then(|| &line[digits..])
                        .and_then(|r| r.strip_prefix(". ").or_else(|| r.strip_prefix(") ")))
                },
            );
        match item {
            Some(text) => {
                in_list = true;
                items.push(text.trim().to_owned());
            }
            None if in_list && line.starts_with(' ') && !line.trim().is_empty() => {
                if let Some(last) = items.last_mut() {
                    let t = line.trim();
                    // A nested item stays readable on one line.
                    let t = t.strip_prefix("- ").map_or_else(|| t.to_owned(), |n| format!("· {n}"));
                    last.push(' ');
                    last.push_str(&t);
                }
            }
            None if in_list && line.trim().is_empty() => {}
            None if in_list => break,
            None => {}
        }
    }
    items
}

/// The paragraphs of `md`, each on one line.
fn paragraphs(md: &str) -> Vec<String> {
    md.split("\n\n").map(|p| p.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|p| !p.is_empty()).collect()
}

/// Every "Open question: …" in the text, up to the end of its line.
fn inline_questions(md: &str) -> Vec<String> {
    const MARK: &str = "open question:";
    let mut out = Vec::new();
    for line in md.lines() {
        let lower = line.to_ascii_lowercase();
        let mut from = 0;
        while let Some(at) = lower[from..].find(MARK) {
            let start = from + at + MARK.len();
            let rest = &line[start..];
            let end = rest.to_ascii_lowercase().find(MARK).unwrap_or(rest.len());
            let q = rest[..end].trim();
            if !q.is_empty() {
                out.push(q.to_owned());
            }
            from = start + end;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn site() -> JiraSite {
        JiraSite::parse("https://jira.example.org").unwrap()
    }

    #[test]
    fn reads_an_issue() {
        let v: Value = serde_json::from_str(include_str!("../tests/fixtures/issue.json")).unwrap();
        let issue = JiraIssue::from_json(&site(), &v).unwrap();
        assert_eq!(issue.key, "CRT-719");
        assert_eq!(issue.url, "https://jira.example.org/browse/CRT-719");
        assert_eq!(issue.summary, "Store the delivery round in its own table instead of an order column");
        assert_eq!(issue.issue_type.as_deref(), Some("Story"));
        assert_eq!(issue.status, Some(JiraStatus { name: "To Do".into(), category: Some("new".into()) }));
        assert_eq!(issue.priority.as_deref(), Some("Major"));
        assert_eq!(issue.components, [".NET BE API", "Database"]);
        assert_eq!(issue.labels, ["GoLive"]);
        assert_eq!(issue.assignee.as_ref().map(|u| u.display_name.as_str()), Some("Dana Developer"));
        assert_eq!(issue.epic.as_ref().map(|e| e.key.as_str()), Some("CRT-335"));
        assert_eq!(issue.epic.as_ref().map(|e| e.url.as_str()), Some("https://jira.example.org/browse/CRT-335"));
        assert!(issue.parent.is_none());
        assert!(
            issue.what_and_why.as_deref().unwrap().starts_with("As a developer building menus for orders (CRT-586)")
        );
        assert_eq!(issue.acceptance.len(), 13);
        assert!(issue.acceptance[0].starts_with("Given a shop with orders before the release"));
        assert_eq!(issue.acceptance[12], "Deploy to production under v0.3.0");
        assert_eq!(
            issue.questions,
            [
                "should the `Cycle` field be renamed to `DeliveryRound` in this story?",
                "drop `orders.cycle` in this story, or after one release?",
            ]
        );
        let headings: Vec<&str> = issue.sections.iter().map(|s| s.heading.as_str()).collect();
        assert_eq!(
            headings,
            ["What and why", "Acceptance criteria", "Out of scope", "Dependencies", "Release approach"]
        );
        assert!(issue.description_lossy.is_empty());
        assert!(issue.description_wiki.as_deref().unwrap().starts_with("h2. What and why"));
        let names: Vec<&str> = issue.transitions.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, ["In Progress", "Done"]);
        assert_eq!(issue.transitions[0].to.as_ref().map(|s| s.name.as_str()), Some("In Progress"));
    }

    #[test]
    fn prefers_an_acceptance_criteria_field() {
        let v = json!({
            "key": "ABC-1", "id": "1",
            "names": { "customfield_1": "Acceptance Criteria" },
            "fields": {
                "summary": "S",
                "description": "Intro text.\n\nh2. Acceptance criteria\n# from the description",
                "customfield_1": "* first\n* second",
                "parent": { "key": "ABC-0", "fields": { "summary": "The epic", "issuetype": { "name": "Epic" } } }
            }
        });
        let issue = JiraIssue::from_json(&site(), &v).unwrap();
        assert_eq!(issue.acceptance, ["first", "second"]);
        assert_eq!(issue.what_and_why.as_deref(), Some("Intro text."));
        assert_eq!(issue.parent.as_ref().and_then(|p| p.summary.as_deref()), Some("The epic"));
        assert_eq!(issue.epic.as_ref().map(|e| e.key.as_str()), Some("ABC-0"));
    }

    #[test]
    fn reads_the_sprint_it_is_in() {
        let issue = |sprints: Value| {
            let v = json!({
                "key": "ABC-1", "names": { "customfield_9": "Sprint" }, "fields": { "customfield_9": sprints }
            });
            JiraIssue::from_json(&site(), &v).unwrap().sprint
        };
        let text = |name: &str, state: &str| {
            format!(
                "com.atlassian.greenhopper.service.sprint.Sprint@1f[id=4,rapidViewId=2,state={state},name={name},startDate=2026-12-01,goal=<null>]"
            )
        };
        assert_eq!(
            issue(json!([text("Sprint 30", "CLOSED"), text("Sprint 31", "ACTIVE"), text("Sprint 32", "FUTURE")]))
                .as_deref(),
            Some("Sprint 31")
        );
        assert_eq!(
            issue(json!([text("Sprint 29", "CLOSED"), text("Sprint 30", "CLOSED")])).as_deref(),
            Some("Sprint 30")
        );
        assert_eq!(issue(json!([text("Orders, part 2", "ACTIVE")])).as_deref(), Some("Orders, part 2"));
        assert_eq!(issue(json!([{ "id": 4, "name": "Sprint 31", "state": "active" }])).as_deref(), Some("Sprint 31"));
        assert_eq!(issue(Value::Null), None);
    }

    #[test]
    fn reads_an_issue_kept_before_sprints_were_read() {
        let v = json!({ "key": "ABC-1", "fields": { "summary": "S" } });
        let mut kept = serde_json::to_value(JiraIssue::from_json(&site(), &v).unwrap()).unwrap();
        kept.as_object_mut().unwrap().remove("sprint").unwrap();
        assert_eq!(serde_json::from_value::<JiraIssue>(kept).unwrap().sprint, None);
    }

    #[test]
    fn reads_the_questions_section() {
        let d = Description::parse("## Open questions\n- One?\n- Two?\n\n## Notes\nOpen question: three?");
        assert_eq!(d.questions, ["One?", "Two?", "three?"]);
        assert!(d.acceptance.is_empty() && d.what_and_why.is_none());
        let p = Description::parse("## Acceptance criteria\nIt works.\n\nIt is fast.");
        assert_eq!(p.acceptance, ["It works.", "It is fast."]);
    }

    #[test]
    fn joins_continuation_lines_to_their_item() {
        assert_eq!(list_items("1. one\n   - nested\n2. two\n\nafter"), ["one · nested", "two"]);
    }

    #[test]
    fn reads_a_search_result() {
        let v = json!({ "startAt": 0, "total": 2, "issues": [
            { "key": "ABC-1", "fields": { "summary": "One", "status": { "name": "Done", "statusCategory": { "key": "done" } }, "assignee": { "displayName": "Ann" } } },
            { "key": "ABC-2", "fields": { "summary": "Two" } }
        ]});
        let r = JiraSearchResult::from_json(&site(), &v);
        assert_eq!((r.total, r.start_at, r.issues.len()), (2, 0, 2));
        assert_eq!(r.issues[0].assignee.as_deref(), Some("Ann"));
        assert_eq!(r.issues[0].status.as_ref().and_then(|s| s.category.as_deref()), Some("done"));
        assert_eq!((r.issues[0].comments, &r.issues[0].last_comment), (None, &None));
    }

    #[test]
    fn a_search_that_asks_for_comments_has_their_number_and_the_newest() {
        let said = |name: &str, body: &str, created: &str| json!({ "author": { "displayName": name }, "body": body, "created": created });
        let v = json!({ "issues": [{ "key": "ABC-1", "fields": { "summary": "One", "comment": { "total": 2, "comments": [
            said("Ann", "Second", "2026-12-22T10:00:00.000+0000"),
            said("Bob", "First", "2026-12-21T10:00:00.000+0000"),
        ] } } }] });
        let one = &JiraSearchResult::from_json(&site(), &v).issues[0];
        assert_eq!(one.comments, Some(2));
        assert_eq!(one.last_comment, Some(JiraLastComment { author: "Ann".into(), text: "Second".into() }));
    }

    #[test]
    fn a_sub_task_names_its_parent_and_a_ticket_of_an_epic_does_not() {
        let of = |kind: Value| {
            let v = json!({ "key": "CRT-831", "fields": {
                "summary": "Points per guest", "issuetype": kind, "parent": { "key": "CRT-820" }
            } });
            JiraIssueSummary::from_json(&site(), &v).unwrap().parent
        };
        assert_eq!(of(json!({ "name": "Sub-task", "subtask": true })).as_deref(), Some("CRT-820"));
        assert_eq!(of(json!({ "name": "Sub-task" })).as_deref(), Some("CRT-820"));
        assert_eq!(of(json!({ "name": "Story", "subtask": false })), None);
    }

    #[test]
    fn a_sub_task_is_untouched_only_when_jira_says_so_of_everything() {
        let fresh = json!({ "fields": {
            "parent": { "key": "CRT-820" },
            "status": { "name": "To Do", "statusCategory": { "key": "new" } },
            "comment": { "comments": [] }, "attachment": [], "issuelinks": [], "subtasks": [],
            "worklog": { "worklogs": [] },
        } });
        let used = |path: &str, value: Value| {
            let mut v = fresh.clone();
            *v.pointer_mut(path).unwrap() = value;
            !JiraSubTaskUse::from_json(&v).untouched
        };
        let read = JiraSubTaskUse::from_json(&fresh);
        assert_eq!((read.parent.as_deref(), read.untouched), (Some("CRT-820"), true));
        assert!(used("/fields/status/statusCategory/key", json!("indeterminate")));
        assert!(used("/fields/comment/comments", json!([{ "id": "1" }])));
        assert!(used("/fields/attachment", json!([{ "id": "1" }])));
        assert!(used("/fields/issuelinks", json!([{ "id": "1" }])));
        assert!(used("/fields/worklog/worklogs", json!([{ "id": "1" }])));
        // Not told is not the same as nothing there.
        assert!(used("/fields/comment", Value::Null) && used("/fields/attachment", Value::Null));
        assert!(!JiraSubTaskUse::from_json(&json!({})).untouched);
    }

    #[test]
    fn rejects_an_issue_without_a_key() {
        assert_eq!(JiraIssue::from_json(&site(), &json!({ "fields": {} })).unwrap_err().kind, ErrorKind::Protocol);
    }
}
