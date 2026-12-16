//! A session's place in a project's ticket-to-PR workflow (`.openidea/workflow.toml`): the
//! ticket it works on, its tag and stage, and the cards the agent posts into its conversation.
//! The agent posts and updates cards through the IDE's `workflow_card` tool; it never writes to
//! the issue tracker or the code host itself, a card's buttons do, when the user clicks them.

use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;

/// What moving a session into a ticket's worktree did ([`crate::AgentManager::move_to_ticket_worktree`]).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TicketWorktreeMove {
    /// The worktree's folder.
    pub path: String,
    /// Where the session works now (the project's folder inside the worktree).
    pub cwd: String,
    pub branch: String,
    pub base: String,
    /// The branch the main checkout is on, which the move left alone.
    pub main_branch: Option<String>,
    /// The folder held a worktree already, which the session now uses.
    pub reused: bool,
}

/// What moving a session back to the main checkout did ([`crate::AgentManager::leave_worktree`]).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeLeave {
    /// The worktree was removed: nothing had changed in it.
    pub removed: bool,
    /// The worktree's folder.
    pub path: String,
    /// Where the session works now.
    pub cwd: String,
}

/// What kind of work a session is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SessionTag {
    Task,
    Review,
    Research,
}

/// A pull request a session works on.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PrRef {
    /// The code host: `azureDevOps`, `github`.
    pub provider: String,
    pub id: String,
    pub url: String,
}

/// [`crate::AgentTask::workflow`]: the session's ticket, tag, stage and pull request.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TaskWorkflow {
    /// The issue key, such as `CRT-123`.
    #[serde(default)]
    pub ticket_key: Option<String>,
    #[serde(default)]
    pub tag: Option<SessionTag>,
    /// A stage id of the project's `workflow.toml`.
    #[serde(default)]
    pub stage: Option<String>,
    /// 1, and one more each time review sends the work back to build.
    #[serde(default = "first_round")]
    pub round: u32,
    #[serde(default)]
    pub pr: Option<PrRef>,
    /// "Move to a worktree?" was asked once already.
    #[serde(default)]
    pub worktree_suggested: bool,
}

fn first_round() -> u32 {
    1
}

impl Default for TaskWorkflow {
    fn default() -> Self {
        Self { ticket_key: None, tag: None, stage: None, round: 1, pr: None, worktree_suggested: false }
    }
}

/// A field of [`TaskWorkflow`] that a patch can clear.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum TaskWorkflowField {
    TicketKey,
    Tag,
    Stage,
    Pr,
}

/// A change to a session's [`TaskWorkflow`]: `clear` first, then every field that is set.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct TaskWorkflowPatch {
    #[specta(optional)]
    pub ticket_key: Option<String>,
    #[specta(optional)]
    pub tag: Option<SessionTag>,
    #[specta(optional)]
    pub stage: Option<String>,
    #[specta(optional)]
    pub round: Option<u32>,
    #[specta(optional)]
    pub pr: Option<PrRef>,
    #[specta(optional)]
    pub worktree_suggested: Option<bool>,
    #[specta(optional)]
    pub clear: Vec<TaskWorkflowField>,
}

const MAX_KEY: usize = 64;
const MAX_ID: usize = 128;
const MAX_TITLE: usize = 200;
const MAX_LABEL: usize = 80;
const MAX_ACTIONS: usize = 8;
const MAX_DATA_BYTES: usize = 64 * 1024;

fn short(what: &str, value: &str, max: usize) -> IdeResult<String> {
    let value = value.trim();
    if value.is_empty() {
        return Err(IdeError::invalid(format!("`{what}` is empty")));
    }
    if value.chars().count() > max {
        return Err(IdeError::invalid(format!("`{what}` is longer than {max} characters")));
    }
    Ok(value.to_owned())
}

fn token(what: &str, value: &str, max: usize) -> IdeResult<String> {
    let value = short(what, value, max)?;
    if value.chars().any(char::is_whitespace) {
        return Err(IdeError::invalid(format!("`{what}` has spaces in it")));
    }
    Ok(value)
}

fn web_url(value: &str) -> IdeResult<String> {
    let value = token("pr.url", value, 2048)?;
    if !(value.starts_with("https://") || value.starts_with("http://")) {
        return Err(IdeError::invalid("`pr.url` is not an http(s) link"));
    }
    Ok(value)
}

impl TaskWorkflowPatch {
    /// `current` with the patch applied; `None` when nothing is left to keep.
    pub fn apply(&self, current: Option<&TaskWorkflow>) -> IdeResult<Option<TaskWorkflow>> {
        let mut w = current.cloned().unwrap_or_default();
        for field in &self.clear {
            match field {
                TaskWorkflowField::TicketKey => w.ticket_key = None,
                TaskWorkflowField::Tag => w.tag = None,
                TaskWorkflowField::Stage => w.stage = None,
                TaskWorkflowField::Pr => w.pr = None,
            }
        }
        if let Some(key) = &self.ticket_key {
            w.ticket_key = Some(token("ticketKey", key, MAX_KEY)?);
        }
        if let Some(tag) = self.tag {
            w.tag = Some(tag);
        }
        if let Some(stage) = &self.stage {
            w.stage = Some(token("stage", stage, MAX_KEY)?);
        }
        if let Some(round) = self.round {
            if round == 0 {
                return Err(IdeError::invalid("`round` starts at 1"));
            }
            w.round = round;
        }
        if let Some(pr) = &self.pr {
            w.pr = Some(PrRef {
                provider: token("pr.provider", &pr.provider, MAX_KEY)?,
                id: token("pr.id", &pr.id, MAX_KEY)?,
                url: web_url(&pr.url)?,
            });
        }
        if let Some(asked) = self.worktree_suggested {
            w.worktree_suggested = asked;
        }
        Ok((w != TaskWorkflow::default()).then_some(w))
    }
}

/// What a card shows; each kind has its own `data` ([`WorkflowCardData`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum WorkflowCardKind {
    Ticket,
    Worktree,
    Plan,
    Decision,
    Checks,
    Findings,
    Commits,
    PrDraft,
    PrStatus,
    ReviewThread,
    Completed,
    BackToBuild,
    ReviewSend,
    Suggestion,
    TicketEdit,
    Commands,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum WorkflowCardState {
    Active,
    Done,
    Dismissed,
}

/// A button on a card. A click runs the IDE action `workflow.card.<kind>.<id>` when a feature
/// registered one, then tells the agent which button the user chose.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowCardAction {
    pub id: String,
    pub label: String,
    #[serde(default)]
    #[specta(optional)]
    pub primary: bool,
}

/// A card the agent posted into the conversation ([`crate::AgentEntry::Card`]). Posting a card
/// with the id of one already there replaces it where it is.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowCard {
    /// The agent's own id, the same across updates.
    pub id: String,
    pub kind: WorkflowCardKind,
    #[serde(default)]
    #[specta(optional)]
    pub stage: Option<String>,
    #[serde(default)]
    #[specta(optional)]
    pub title: Option<String>,
    pub state: WorkflowCardState,
    /// Shaped by `kind`: one variant of [`WorkflowCardData`], without its `kind`.
    #[specta(type = specta_typescript::Unknown)]
    pub data: Value,
    #[serde(default)]
    #[specta(optional)]
    pub actions: Vec<WorkflowCardAction>,
    /// When the IDE last stored it (ms since the epoch).
    #[serde(default)]
    #[specta(optional)]
    pub updated_ms: f64,
}

/// A file and, optionally, a 1-based line a card links to.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardFileRef {
    pub path: String,
    #[serde(default)]
    pub line: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardChecklistItem {
    pub text: String,
    #[serde(default)]
    pub done: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardPlanStep {
    pub text: String,
    #[serde(default)]
    pub files: Vec<CardFileRef>,
    #[serde(default)]
    pub done: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardOption {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub recommended: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum CardCheckStatus {
    Pending,
    Running,
    Passed,
    Failed,
    Skipped,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardCheck {
    pub id: String,
    pub label: String,
    pub status: CardCheckStatus,
    #[serde(default)]
    pub detail: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum CardSeverity {
    // The pre-review's own words are taken too; the card shows High, Medium, Low and Note.
    #[serde(alias = "high", alias = "critical")]
    Blocker,
    #[serde(alias = "medium")]
    Major,
    #[serde(alias = "low")]
    Minor,
    #[serde(alias = "note")]
    Info,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardFinding {
    pub id: String,
    pub severity: CardSeverity,
    pub text: String,
    #[serde(default)]
    pub file: Option<CardFileRef>,
    #[serde(default)]
    pub fixed: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardCommit {
    #[serde(default)]
    pub sha: Option<String>,
    pub subject: String,
    #[serde(default)]
    pub body: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardSection {
    pub heading: String,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardNamedStatus {
    pub name: String,
    pub status: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardLineComment {
    pub id: String,
    pub file: CardFileRef,
    pub text: String,
    /// How much the comment matters to the review (Blocker, Major…), as the card labels it.
    #[serde(default)]
    pub severity: Option<CardSeverity>,
}

/// The `data` of each card kind, tagged with the card's `kind`. Every list may be left out.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum WorkflowCardData {
    Ticket {
        key: String,
        summary: String,
        #[serde(default, rename = "type")]
        issue_type: Option<String>,
        #[serde(default)]
        status: Option<String>,
        #[serde(default)]
        priority: Option<String>,
        #[serde(default)]
        components: Vec<String>,
        #[serde(default)]
        labels: Vec<String>,
        #[serde(default)]
        assignee: Option<String>,
        /// The parent or epic key.
        #[serde(default)]
        parent: Option<String>,
        #[serde(default)]
        url: Option<String>,
        /// What and why, as Markdown.
        #[serde(default)]
        description: Option<String>,
        #[serde(default)]
        acceptance: Vec<String>,
        #[serde(default)]
        questions: Vec<String>,
    },
    Worktree {
        path: String,
        branch: String,
        #[serde(default)]
        base: Option<String>,
        #[serde(default)]
        ticket_key: Option<String>,
        /// The branch the main checkout stays on.
        #[serde(default)]
        main_branch: Option<String>,
        /// The user chose Undo: the session went back to the main checkout.
        #[serde(default)]
        undone: bool,
        /// Undo removed the worktree (nothing had changed in it).
        #[serde(default)]
        removed: bool,
    },
    Plan {
        steps: Vec<CardPlanStep>,
    },
    Decision {
        question: String,
        options: Vec<CardOption>,
        #[serde(default)]
        chosen: Option<String>,
    },
    Checks {
        checks: Vec<CardCheck>,
    },
    Findings {
        findings: Vec<CardFinding>,
    },
    Commits {
        commits: Vec<CardCommit>,
    },
    PrDraft {
        title: String,
        #[serde(default)]
        sections: Vec<CardSection>,
        #[serde(default)]
        target: Option<String>,
    },
    PrStatus {
        pr: PrRef,
        #[serde(default)]
        status: Option<String>,
        #[serde(default)]
        votes: Vec<CardNamedStatus>,
        #[serde(default)]
        policies: Vec<CardNamedStatus>,
        #[serde(default)]
        latest_push: Option<String>,
    },
    /// One pull request thread: the IDE shows it with its live comments when it can read the
    /// pull request, else what the agent wrote.
    ReviewThread {
        /// The thread's id (a number, written as a number or a string).
        #[serde(deserialize_with = "string_or_number")]
        #[specta(type = String)]
        thread_id: String,
        /// The pull request: a number, or `{provider, id, url}` like `prStatus`'s.
        #[serde(default)]
        #[specta(type = Option<specta_typescript::Unknown>)]
        pr: Option<Value>,
        /// The file and 1-based line the thread is on.
        #[serde(default)]
        file: Option<CardFileRef>,
        #[serde(default)]
        author: Option<String>,
        /// When the thread was opened (ISO 8601).
        #[serde(default)]
        date: Option<String>,
        /// The first comment, as Markdown.
        #[serde(default)]
        text: Option<String>,
        /// `active`, `pending`, `fixed`, `wontFix`, `closed`, `byDesign`.
        #[serde(default)]
        status: Option<String>,
        /// A reply the agent drafted; only the user posts it.
        #[serde(default)]
        suggested_reply: Option<String>,
        #[serde(default)]
        url: Option<String>,
    },
    Completed {
        #[serde(default)]
        pr: Option<PrRef>,
        #[serde(default)]
        checklist: Vec<CardChecklistItem>,
    },
    BackToBuild {
        round: u32,
        #[serde(default)]
        checklist: Vec<CardChecklistItem>,
    },
    ReviewSend {
        #[serde(default)]
        overall: Option<String>,
        #[serde(default)]
        comments: Vec<CardLineComment>,
        #[serde(default)]
        vote: Option<String>,
    },
    Suggestion {
        text: String,
        #[serde(default)]
        ticket_key: Option<String>,
        #[serde(default)]
        tag: Option<SessionTag>,
    },
    /// The agent edited the ticket tab's local copy of a ticket: what it changed, with the tab's
    /// Show diff and Undo. Nothing reaches Jira until the user clicks Update in Jira in the tab.
    TicketEdit {
        ticket_key: String,
        /// What changed, in a sentence.
        #[serde(default)]
        summary: Option<String>,
        /// The parts it edited (`Acceptance criteria`, `Summary`…).
        #[serde(default)]
        fields: Vec<String>,
    },
    /// Commands the user has to run themselves, in order. The IDE runs them on the user's click.
    Commands {
        #[serde(default)]
        commands: Vec<CardCommand>,
        /// Why the user runs them, in a sentence.
        #[serde(default)]
        text: Option<String>,
    },
}

/// A shell command of a `commands` card, run in the session's folder.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardCommand {
    pub command: String,
    /// What it does, when the command doesn't say.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// It asks questions or stays running, so it needs a terminal.
    #[serde(default)]
    pub interactive: bool,
}

/// A string, or a number written as one (a thread id).
fn string_or_number<'de, D: serde::Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    match Value::deserialize(d)? {
        Value::String(s) => Ok(s),
        Value::Number(n) => Ok(n.to_string()),
        _ => Err(serde::de::Error::custom("expected a string or a number")),
    }
}

impl WorkflowCard {
    /// Reads a card the agent sent, checking its `data` against its kind; stamps `updated_ms`.
    pub fn from_agent(value: Value, now_ms: f64) -> IdeResult<Self> {
        let mut card: Self =
            serde_json::from_value(value).map_err(|e| IdeError::invalid(format!("the card is not valid: {e}")))?;
        card.validate()?;
        card.updated_ms = now_ms;
        Ok(card)
    }

    /// Checks the card's fields and its `data` against its kind; trims what it keeps.
    pub fn validate(&mut self) -> IdeResult<()> {
        self.id = token("id", &self.id, MAX_ID)?;
        if let Some(stage) = &self.stage {
            self.stage = Some(token("stage", stage, MAX_KEY)?);
        }
        if let Some(title) = &self.title {
            self.title = Some(short("title", title, MAX_TITLE)?);
        }
        if self.actions.len() > MAX_ACTIONS {
            return Err(IdeError::invalid(format!("a card has at most {MAX_ACTIONS} actions")));
        }
        for action in &mut self.actions {
            action.id = token("actions[].id", &action.id, MAX_KEY)?;
            action.label = short("actions[].label", &action.label, MAX_LABEL)?;
        }
        let size = serde_json::to_vec(&self.data).map_or(usize::MAX, |b| b.len());
        if size > MAX_DATA_BYTES {
            return Err(IdeError::invalid(format!("the card's `data` is larger than {} KB", MAX_DATA_BYTES / 1024)));
        }
        let mut tagged = match &self.data {
            Value::Object(map) => map.clone(),
            Value::Null => serde_json::Map::new(),
            _ => return Err(IdeError::invalid("the card's `data` is not an object")),
        };
        tagged.insert("kind".into(), serde_json::to_value(self.kind).unwrap_or(Value::Null));
        serde_json::from_value::<WorkflowCardData>(Value::Object(tagged)).map_err(|e| {
            let kind = serde_json::to_value(self.kind).ok().and_then(|v| v.as_str().map(str::to_owned));
            IdeError::invalid(format!("the `data` of a {} card is not valid: {e}", kind.unwrap_or_default()))
        })?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_patch_sets_and_clears_fields() {
        let set = TaskWorkflowPatch {
            ticket_key: Some(" CRT-12 ".into()),
            tag: Some(SessionTag::Task),
            stage: Some("build".into()),
            round: Some(2),
            ..Default::default()
        };
        let w = set.apply(None).unwrap().unwrap();
        assert_eq!(w.ticket_key.as_deref(), Some("CRT-12"));
        assert_eq!((w.tag, w.stage.as_deref(), w.round), (Some(SessionTag::Task), Some("build"), 2));
        let cleared = TaskWorkflowPatch {
            clear: vec![TaskWorkflowField::Tag, TaskWorkflowField::Stage],
            round: Some(1),
            ..Default::default()
        };
        let w = cleared.apply(Some(&w)).unwrap().unwrap();
        assert_eq!((w.ticket_key.as_deref(), w.tag, w.stage.as_deref()), (Some("CRT-12"), None, None));
        let all = TaskWorkflowPatch { clear: vec![TaskWorkflowField::TicketKey], ..Default::default() };
        assert_eq!(all.apply(Some(&w)).unwrap(), None, "nothing left to keep");
    }

    #[test]
    fn a_patch_rejects_bad_values() {
        let bad = |p: TaskWorkflowPatch| p.apply(None).is_err();
        assert!(bad(TaskWorkflowPatch { round: Some(0), ..Default::default() }));
        assert!(bad(TaskWorkflowPatch { ticket_key: Some("CRT 1".into()), ..Default::default() }));
        assert!(bad(TaskWorkflowPatch {
            pr: Some(PrRef { provider: "azureDevOps".into(), id: "1".into(), url: "javascript:alert(1)".into() }),
            ..Default::default()
        }));
    }

    #[test]
    fn a_review_thread_takes_its_id_as_a_number_or_a_string() {
        let card = |data: Value| {
            WorkflowCard::from_agent(json!({ "id": "t", "kind": "reviewThread", "state": "active", "data": data }), 0.0)
        };
        assert!(card(json!({ "threadId": "66944", "file": { "path": "a.cs", "line": 492 } })).is_ok());
        assert!(
            card(json!({ "threadId": 66944, "pr": 8768, "status": "active", "suggestedReply": "Yes.", "date": "x" }))
                .is_ok()
        );
        assert!(card(json!({ "threadId": true })).is_err());
        assert!(card(json!({})).is_err(), "a thread needs its id");
    }

    #[test]
    fn a_finding_takes_the_pre_review_severity_words() {
        let card = |severity: &str| {
            WorkflowCard::from_agent(
                json!({ "id": "f", "kind": "findings", "state": "active",
                        "data": { "findings": [{ "id": "1", "severity": severity, "text": "x" }] } }),
                0.0,
            )
        };
        for word in ["high", "medium", "low", "note", "blocker", "major", "minor", "info", "critical"] {
            assert!(card(word).is_ok(), "{word}");
        }
        assert!(card("urgent").is_err());
    }

    #[test]
    fn a_ticket_edit_names_its_ticket() {
        let card = |data: Value| {
            WorkflowCard::from_agent(json!({ "id": "e", "kind": "ticketEdit", "state": "active", "data": data }), 0.0)
        };
        assert!(card(json!({ "ticketKey": "CRT-719", "summary": "9 and 10 differ", "fields": ["Criteria"] })).is_ok());
        assert!(card(json!({ "summary": "no ticket" })).is_err());
    }

    #[test]
    fn a_review_line_comment_may_say_how_much_it_matters() {
        let card = |comment: Value| {
            WorkflowCard::from_agent(
                json!({ "id": "r", "kind": "reviewSend", "state": "active", "data": { "comments": [comment] } }),
                0.0,
            )
        };
        let file = json!({ "path": "pipelines/build.yml", "line": 12 });
        assert!(card(json!({ "id": "c1", "file": file, "text": "Pin the image.", "severity": "blocker" })).is_ok());
        assert!(card(json!({ "id": "c2", "file": file, "text": "Nit." })).is_ok(), "the severity may be left out");
        assert!(card(json!({ "id": "c3", "file": file, "text": "?", "severity": "urgent" })).is_err());
    }

    #[test]
    fn a_card_is_checked_against_its_kind() {
        let card = WorkflowCard::from_agent(
            json!({
                "id": "checks-1", "kind": "checks", "state": "active", "stage": "build",
                "data": { "checks": [{ "id": "build", "label": "Build", "status": "passed" }] },
                "actions": [{ "id": "rerun", "label": "Run again", "primary": true }],
            }),
            5.0,
        )
        .unwrap();
        assert_eq!((card.kind, card.updated_ms), (WorkflowCardKind::Checks, 5.0));
        let wrong = json!({
            "id": "checks-1", "kind": "checks", "state": "active",
            "data": { "checks": [{ "id": "build", "label": "Build", "status": "green" }] },
        });
        let e = WorkflowCard::from_agent(wrong, 0.0).unwrap_err();
        assert!(e.message.contains("checks card"), "{}", e.message);
        let missing = json!({ "id": "t", "kind": "ticket", "state": "active", "data": { "key": "CRT-1" } });
        assert!(WorkflowCard::from_agent(missing, 0.0).is_err(), "a ticket needs its summary");
        let unknown = json!({ "id": "t", "kind": "chart", "state": "active", "data": {} });
        assert!(WorkflowCard::from_agent(unknown, 0.0).is_err());
        let spaced = json!({ "id": "a b", "kind": "plan", "state": "done", "data": { "steps": [] } });
        assert!(WorkflowCard::from_agent(spaced, 0.0).is_err());
    }
}
