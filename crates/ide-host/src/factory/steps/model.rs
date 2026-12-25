//! What a member did, as the window shows it. Every text of an agent, a file or a command is a
//! [`MaskedText`]: there is no way to put another one in here.

use ide_core::IpcPath;
use ide_factory::secrets::{self, Hidden};
use ide_factory::{LeftReason, RepositoryId, Role};
use serde::{Deserialize, Deserializer, Serialize};
use specta::Type;

/// How the window sees a time: never NaN, so a `number` and not `number | null`.
type Num = u32;

/// Text that went through the masker. There is no other way to make one.
/// Reading it back masks it again, so what is sent is masked by the rules of today.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(transparent)]
pub struct MaskedText(String);

impl MaskedText {
    /// Give it a whole text, never a chunk of one.
    pub fn of(text: &str, hidden: &Hidden) -> Self {
        Self(secrets::mask_output(text, hidden).text)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// What the masker made of a text.
    pub(super) fn made(masked: secrets::Masked) -> Self {
        Self(masked.text)
    }

    /// Another one of a part of this text.
    pub(super) fn part(&self, of: impl FnOnce(&str) -> String) -> Self {
        Self(of(&self.0))
    }

    /// One line of at most `most` characters.
    pub(super) fn short(&self, most: usize) -> Self {
        let line = self.0.split_whitespace().collect::<Vec<_>>().join(" ");
        if line.chars().count() <= most {
            return Self(line);
        }
        let start: String = line.chars().take(most.saturating_sub(1)).collect();
        Self(format!("{}…", start.trim_end()))
    }
}

impl<'de> Deserialize<'de> for MaskedText {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        String::deserialize(from).map(|text| Self(secrets::mask(&text)))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum WorkStepKind {
    Read,
    Edit,
    Run,
    Tests,
    Criteria,
    Build,
    Page,
    Commits,
    Review,
    Plan,
    Talk,
    Other,
}

/// What was done, for the sentence the window makes of it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum StepVerb {
    Read,
    Edit,
    Write,
    Delete,
    Run,
    Test,
    Check,
    Build,
    Open,
    Look,
    Sort,
    Commit,
    Review,
    Note,
    Plan,
    Assign,
    Ask,
    Answer,
    HandOver,
    Search,
    Think,
    Use,
    Repository,
    Brief,
}

/// `Stopped`: held, paused, or the host ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum StepEnd {
    Done,
    Failed,
    Stopped,
}

/// `Dropped`: there was one, and it made room for others.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum StepBodyState {
    None,
    Kept,
    Dropped,
}

/// 0-based first and last line.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StepLines {
    pub from: u32,
    pub to: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StepTests {
    pub passed: u32,
    pub failed: u32,
    pub total: Option<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StepOf {
    pub done: u32,
    pub all: u32,
}

/// One thing a member did. The light part: at most 2 KB as JSON.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkStep {
    /// Its number in the list of its task, from 1. Never reused.
    pub id: u32,
    /// `None` in the Lead's own list.
    pub task: Option<u32>,
    /// The repository it works in; `None` is home.
    pub repository: Option<RepositoryId>,
    /// The folder it worked in: a Tester's is its copy of the candidate.
    pub place: Option<IpcPath>,
    /// `Builder-1`.
    pub member: String,
    pub role: Role,
    pub kind: WorkStepKind,
    pub verb: StepVerb,
    /// File name, command, address, ticket key.
    #[specta(type = Option<String>)]
    pub object: Option<MaskedText>,
    /// "Read 4 files", "Made 2 commits".
    pub count: Option<u32>,
    /// The member's own words before it.
    #[specta(type = Option<String>)]
    pub say: Option<MaskedText>,
    /// The next point of its plan.
    #[specta(type = Option<String>)]
    pub next: Option<MaskedText>,
    /// Relative to the project's folder in `place`, with `/`.
    pub path: Option<String>,
    pub lines: Option<StepLines>,
    pub added: Option<u32>,
    pub removed: Option<u32>,
    pub exit: Option<i32>,
    pub tests: Option<StepTests>,
    /// Files of the change the Reviewer has read, criteria the Tester has checked, files that went
    /// into the Committer's commits.
    pub of: Option<StepOf>,
    /// How many calls were joined into it; 1 when it stands alone.
    pub joined: u32,
    #[specta(type = Num)]
    pub started_ms: f64,
    #[specta(type = Option<Num>)]
    pub ended_ms: Option<f64>,
    pub end: Option<StepEnd>,
    pub body: StepBodyState,
    pub picture: bool,
    /// Something in it was hidden.
    pub hidden: bool,
    pub texts: StepTexts,
}

impl WorkStep {
    /// A step that nobody has done yet.
    pub(super) fn new(kind: WorkStepKind, verb: StepVerb) -> Self {
        Self {
            id: 0,
            task: None,
            repository: None,
            place: None,
            member: String::new(),
            role: Role::Lead,
            kind,
            verb,
            object: None,
            count: None,
            say: None,
            next: None,
            path: None,
            lines: None,
            added: None,
            removed: None,
            exit: None,
            tests: None,
            of: None,
            joined: 1,
            started_ms: 0.0,
            ended_ms: None,
            end: None,
            body: StepBodyState::None,
            picture: false,
            hidden: false,
            texts: StepTexts::Shown,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StepFile {
    pub path: String,
    pub lines: Option<StepLines>,
    pub added: Option<u32>,
    pub removed: Option<u32>,
}

/// Whether the texts of a step are there: its object, its body and the member's words.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum StepTexts {
    Shown,
    /// The secret files of the member's folder are still being read. The step comes again with them.
    Waiting,
    /// They could not be read in time, so the texts were let go. Nothing brings them back.
    NotKept,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum StepRowState {
    Passed,
    Failed,
    Running,
    Waiting,
}

/// A test, a criterion or a point of a plan.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StepRow {
    pub state: StepRowState,
    #[specta(type = String)]
    pub name: MaskedText,
    #[specta(type = Option<String>)]
    pub message: Option<MaskedText>,
    #[specta(type = Option<Num>)]
    pub ms: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StepNote {
    /// Empty for a note on the change as a whole.
    #[specta(type = String)]
    pub path: MaskedText,
    /// 0-based.
    pub line: Option<u32>,
    #[specta(type = String)]
    pub text: MaskedText,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StepCommit {
    #[specta(type = String)]
    pub subject: MaskedText,
    pub files: Vec<StepFile>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StepLeft {
    pub path: String,
    pub reason: LeftReason,
    #[specta(type = String)]
    pub why: MaskedText,
}

/// What the stage shows. Loaded for the step in view only.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StepBody {
    /// Of the edit, or of the file a Reviewer reads.
    #[specta(type = Option<String>)]
    pub diff: Option<MaskedText>,
    pub files: Vec<StepFile>,
    /// The end of it, without colour codes.
    #[specta(type = Option<String>)]
    pub output: Option<MaskedText>,
    /// Lines of the output before the kept end.
    pub earlier_lines: u32,
    pub rows: Vec<StepRow>,
    pub notes: Vec<StepNote>,
    pub commits: Vec<StepCommit>,
    pub left: Vec<StepLeft>,
    /// Indexes of `output`'s lines in which something was hidden.
    pub hidden_lines: Vec<u32>,
}

/// Some steps of one list, oldest first.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StepPage {
    pub steps: Vec<WorkStep>,
    pub total: u32,
    /// There is a step before the first.
    pub more: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StepPicture {
    pub mime: String,
    pub base64: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum FollowTarget {
    Everyone,
    Lead,
    Task { task: u32 },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
#[allow(clippy::large_enum_variant)]
pub enum FollowEvent {
    /// The last steps and the body of the newest. Sent again after a gap.
    Steps { page: StepPage, body: Option<StepBody> },
    /// Added, or replaced by its id.
    Step { step: WorkStep },
    /// The whole body of a running step again, never a piece of it.
    Body { task: Option<u32>, step: u32, body: StepBody },
    /// For `Everyone`: the newest step of each member with work.
    Now { steps: Vec<WorkStep> },
}
