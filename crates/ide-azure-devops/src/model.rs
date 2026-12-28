//! What the commands return (camelCase, `specta::Type`), and the Azure DevOps JSON they are
//! read from (`wire`).

use crate::auth::{AdoAuthSource, AdoAzStatus};
use crate::remote::AdoRepoRef;
use serde::{Deserialize, Serialize};
use specta::Type;

/// A person or group on Azure DevOps.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoIdentity {
    pub id: String,
    pub display_name: String,
    /// The sign-in name (usually an email address); empty when Azure DevOps sends none.
    pub unique_name: String,
}

/// An Azure DevOps remote of a project repository.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoRemote {
    /// Root of the project's git repository the remote belongs to.
    pub root: String,
    /// Git remote name (`origin`).
    pub remote: String,
    pub url: String,
    pub repo: AdoRepoRef,
}

/// The repository pull requests are listed for, and who is signed in.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoConnection {
    pub org: String,
    pub project: String,
    pub project_id: String,
    pub repo: String,
    pub repo_id: String,
    /// The repository's page (`https://dev.azure.com/{org}/{project}/_git/{repo}`).
    pub web_url: String,
    /// `main`, without `refs/heads/`.
    pub default_branch: Option<String>,
    pub me: AdoIdentity,
    pub auth: AdoAuthSource,
}

/// Whether pull requests can be shown for the project, and why not.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AdoAvailability {
    Ready {
        connection: Box<AdoConnection>,
    },
    /// The repository has no Azure DevOps remote.
    NoRemote,
    /// Neither `az` nor a PAT can supply a credential.
    NoAuth {
        message: String,
    },
    /// Azure DevOps rejected the credential.
    Unauthorized {
        message: String,
    },
    Error {
        message: String,
    },
}

/// The credentials available for an organization (Settings › Version Control › Azure DevOps).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoAuthStatus {
    pub az: AdoAzStatus,
    /// `az devops login` stored a PAT for the organization (or a default one).
    pub cli_pat: bool,
    pub pat_saved: bool,
    /// `AZURE_DEVOPS_EXT_PAT` is set.
    pub env_pat: bool,
}

/// Which pull requests a list shows.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoPrScope {
    /// Active, created by the signed-in user.
    Mine,
    /// Active, with the signed-in user as a reviewer.
    ReviewRequested,
    Active,
    Completed,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoPrQuery {
    pub scope: AdoPrScope,
    pub skip: u32,
    pub top: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoPrStatus {
    Active,
    Completed,
    Abandoned,
    NotSet,
}

/// A reviewer and their vote: 10 approved, 5 approved with suggestions, 0 no vote,
/// -5 waiting for the author, -10 rejected.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoReviewer {
    pub identity: AdoIdentity,
    pub vote: i8,
    pub is_required: bool,
    pub has_declined: bool,
    /// A group (a team) rather than a person.
    pub is_container: bool,
}

/// A pull request as lists show it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoPrSummary {
    pub id: u32,
    pub title: String,
    pub author: AdoIdentity,
    /// Without `refs/heads/`.
    pub source_branch: String,
    pub target_branch: String,
    pub status: AdoPrStatus,
    pub is_draft: bool,
    pub merge_status: Option<String>,
    pub created_at: String,
    pub closed_at: Option<String>,
    pub reviewers: Vec<AdoReviewer>,
    pub labels: Vec<String>,
    /// The pull request's page.
    pub web_url: String,
}

/// A pull request with what its views need besides the list's fields.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoPrDetails {
    pub pr: AdoPrSummary,
    pub description: String,
    /// The source branch's commit the pull request was last merged from.
    pub source_commit: Option<String>,
    pub target_commit: Option<String>,
    /// The test merge of source into target.
    pub merge_commit: Option<String>,
}

/// A commit of a pull request, which the server keeps when its branch is gone.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AdoPrCommit {
    pub id: String,
    pub author: String,
    pub email: String,
    pub at: String,
    pub subject: String,
}

impl AdoPrCommit {
    pub fn from_wire(w: wire::PrCommit) -> Self {
        Self {
            id: w.commit_id,
            author: w.author.name,
            email: w.author.email,
            at: w.author.date,
            subject: w.comment.lines().next().unwrap_or_default().trim().to_owned(),
        }
    }
}

/// The state of a policy or a status check, both mapped onto one scale.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoCheckState {
    Pending,
    Running,
    Succeeded,
    Failed,
    NotApplicable,
    Error,
}

/// A branch policy's evaluation for the pull request (reviewers, builds, comment resolution…).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoPolicyCheck {
    pub id: String,
    /// What it is called on the pull request's page: the build's name for a build policy.
    pub name: String,
    /// The policy type, such as `Build` or `Minimum number of reviewers`.
    pub kind: String,
    pub state: AdoCheckState,
    pub blocking: bool,
    /// A build policy whose build ran for an older commit or expired.
    pub expired: bool,
    pub build_id: Option<u64>,
    /// How many people have to approve, for a policy that counts them.
    #[serde(default)]
    pub approvals: Option<u32>,
    /// When it was decided; `None` while it runs.
    #[serde(default)]
    pub completed_at: Option<String>,
}

/// A status another service posted on the pull request (a quality gate, a scan).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoStatusCheck {
    pub id: u32,
    /// `genre/name`, or `name` alone.
    pub name: String,
    pub description: String,
    pub state: AdoCheckState,
    pub target_url: Option<String>,
    pub iteration_id: Option<u32>,
    pub created_at: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoPrChecks {
    pub policies: Vec<AdoPolicyCheck>,
    /// The latest status of each name, newest first.
    pub statuses: Vec<AdoStatusCheck>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoThreadStatus {
    Active,
    Fixed,
    WontFix,
    Closed,
    ByDesign,
    Pending,
    Unknown,
}

/// A range of lines and columns in one side of a file: 0-based lines, UTF-16 columns.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoLineRange {
    pub line: u32,
    pub col: u32,
    pub end_line: u32,
    pub end_col: u32,
}

/// Where a thread is in the pull request's files.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoThreadAnchor {
    /// Relative to the repository root, without a leading `/`.
    pub path: String,
    /// In the new version of the file.
    pub right: Option<AdoLineRange>,
    /// In the old version (a comment on a deleted line).
    pub left: Option<AdoLineRange>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoCommentKind {
    Text,
    System,
    CodeChange,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoComment {
    pub id: u32,
    /// 0 for the thread's first comment.
    pub parent_id: u32,
    pub author: AdoIdentity,
    /// Markdown.
    pub content: String,
    pub kind: AdoCommentKind,
    pub published_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub liked_by: Vec<AdoIdentity>,
}

/// A discussion thread of a pull request: on a file's lines, or on the whole pull request.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoThread {
    pub id: u32,
    pub status: AdoThreadStatus,
    pub anchor: Option<AdoThreadAnchor>,
    /// Without deleted comments.
    pub comments: Vec<AdoComment>,
    /// Made by Azure DevOps (votes, pushes, policy changes), not by a person.
    pub system: bool,
    pub published_at: String,
    pub updated_at: String,
    /// The iterations the thread's lines were compared in (first, second).
    pub iterations: Option<(u32, u32)>,
    /// The thread on the pull request's page.
    pub web_url: String,
}

/// A push to the pull request.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoIteration {
    pub id: u32,
    pub description: String,
    pub author: AdoIdentity,
    pub created_at: String,
    pub source_commit: Option<String>,
    pub target_commit: Option<String>,
    pub common_commit: Option<String>,
    /// `create`, `push`, `rebase`, `retarget`…
    pub reason: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoChangeKind {
    Added,
    Modified,
    Deleted,
    Renamed,
}

/// A file the pull request changes, up to an iteration.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoPrChange {
    /// Relative to the repository root, without a leading `/`.
    pub path: String,
    pub original_path: Option<String>,
    pub kind: AdoChangeKind,
    pub change_tracking_id: u32,
}

/// A work item linked to a pull request.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoWorkItem {
    pub id: u32,
    /// Empty when the item's fields could not be read.
    pub title: String,
    /// `User Story`, `Bug`, `Task`…
    pub kind: String,
    pub state: String,
    /// The item's page.
    pub web_url: String,
    /// `None`: nobody, or the item could not be read.
    pub assigned_to: Option<AdoIdentity>,
    pub created_by: Option<AdoIdentity>,
}

/// A new thread: on lines of a file's new version, or on the whole pull request.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoNewThread {
    pub content: String,
    /// Relative to the repository root.
    pub path: Option<String>,
    /// 0-based first and last line in the new version (`path` only).
    pub line: Option<u32>,
    pub end_line: Option<u32>,
}

/// A new pull request from a branch.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoNewPr {
    /// Without `refs/heads/`; the current branch when empty.
    pub source_branch: String,
    /// Without `refs/heads/`; the repository's default branch when empty.
    pub target_branch: String,
    pub title: String,
    pub description: String,
    pub is_draft: bool,
    /// Push the source branch (setting its upstream) first.
    pub push: bool,
}

/// A vote: 10 approve, 5 approve with suggestions, 0 reset, -5 wait for author, -10 reject.
pub const VOTES: [i8; 5] = [10, 5, 0, -5, -10];

/// The branch name of `refs/heads/{name}`; other refs as they are.
pub fn branch_name(r: &str) -> String {
    r.strip_prefix("refs/heads/").unwrap_or(r).to_owned()
}

/// A repository of a project, as the project's list has it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AdoRepository {
    pub id: String,
    pub name: String,
    pub project: String,
    /// `main`, without `refs/heads/`.
    pub default_branch: Option<String>,
    pub web_url: Option<String>,
    /// Nobody can read it until it is turned on again.
    pub disabled: bool,
}

/// Somebody a branch policy asks for a review of whatever changes on the branch.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AdoRequiredReviewer {
    pub identity: AdoIdentity,
    pub is_group: bool,
}

/// Whom the policies of a branch ask for a review.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct AdoRequiredReviewers {
    pub people: Vec<AdoRequiredReviewer>,
    /// Asked for too, but only their ids are known.
    pub unnamed: u32,
}

/// A file code search found.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AdoCodeHit {
    pub project: String,
    pub repository: String,
    /// Relative to the repository root, without a leading `/`.
    pub path: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoRunStatus {
    NotStarted,
    InProgress,
    Completed,
    Cancelling,
    Postponed,
    None,
}

/// How a run, or a part of it, ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoRunResult {
    Succeeded,
    PartiallySucceeded,
    Failed,
    Canceled,
    None,
}

/// A run of a pipeline (a build).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoRun {
    pub id: u32,
    /// `20261224.3`
    pub number: String,
    pub definition_id: u32,
    pub definition_name: String,
    pub status: AdoRunStatus,
    /// `None` until it ends.
    pub result: Option<AdoRunResult>,
    /// Without `refs/heads/`; other refs (`refs/pull/7/merge`) as they are.
    pub source_branch: String,
    /// The commit it ran on.
    pub source_version: String,
    /// The pull request it validates.
    pub pr_id: Option<u32>,
    /// `manual`, `individualCI`, `pullRequest`, `schedule`…
    pub reason: String,
    pub queued_at: String,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    /// Display name.
    pub requested_for: String,
}

/// What a record of a run's timeline is; every `Checkpoint.*` (an approval, a check) is a checkpoint.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoRecordKind {
    Stage,
    Phase,
    Job,
    Task,
    Checkpoint,
    Other,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AdoRecordState {
    Pending,
    InProgress,
    Completed,
}

/// A stage, job, task or checkpoint of a run.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoTimelineRecord {
    pub id: String,
    pub parent_id: Option<String>,
    pub kind: AdoRecordKind,
    pub name: String,
    /// The stage's or job's name in the YAML (`Build`, `Build.Test`).
    pub identifier: Option<String>,
    pub state: AdoRecordState,
    /// `None` until it ends; `none` when it was skipped.
    pub result: Option<AdoRunResult>,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    /// The log `ado_run_log` reads.
    pub log_id: Option<u32>,
    /// Its place among the records with the same parent.
    pub order: Option<i64>,
    pub error_count: u32,
    pub warning_count: u32,
    /// The messages of its errors and warnings.
    pub issues: Vec<String>,
}

/// An approval a run waits for.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoApproval {
    pub id: String,
    /// `pending`, as Azure DevOps names it.
    pub status: String,
    pub pipeline_name: Option<String>,
    pub run_id: Option<u32>,
    /// The stage that waits, read from the run's timeline.
    pub stage_name: Option<String>,
    pub created_on: String,
    pub instructions: Option<String>,
    pub min_required_approvers: u32,
    /// Display names of the people and groups it asks.
    pub approvers: Vec<String>,
}

/// Azure DevOps' JSON.
pub mod wire {
    use serde::Deserialize;

    #[derive(Deserialize)]
    pub struct List<T> {
        pub value: Vec<T>,
    }

    #[derive(Clone, Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct IdentityRef {
        pub id: String,
        pub display_name: String,
        pub unique_name: String,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct Reviewer {
        pub id: String,
        pub display_name: String,
        pub unique_name: String,
        pub vote: i32,
        pub is_required: bool,
        pub has_declined: bool,
        pub is_container: bool,
    }

    #[derive(Deserialize, Default)]
    #[serde(default)]
    pub struct Label {
        pub name: String,
        pub active: Option<bool>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct PullRequest {
        pub pull_request_id: u32,
        #[serde(default)]
        pub title: String,
        #[serde(default)]
        pub created_by: IdentityRef,
        #[serde(default)]
        pub source_ref_name: String,
        #[serde(default)]
        pub target_ref_name: String,
        #[serde(default)]
        pub status: String,
        #[serde(default)]
        pub is_draft: bool,
        pub merge_status: Option<String>,
        #[serde(default)]
        pub creation_date: String,
        pub closed_date: Option<String>,
        pub closed_by: Option<IdentityRef>,
        #[serde(default)]
        pub reviewers: Vec<Reviewer>,
        #[serde(default)]
        pub labels: Vec<Label>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct ProjectRef {
        pub id: String,
        pub name: String,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct Repository {
        pub id: String,
        pub name: String,
        pub project: ProjectRef,
        pub default_branch: Option<String>,
        pub web_url: Option<String>,
        pub is_disabled: Option<bool>,
    }

    /// What the search service answers. `info_code`: why the results may not be all there are.
    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct CodeResults {
        pub results: Vec<CodeResult>,
        pub info_code: i32,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct CodeResult {
        pub path: String,
        pub project: Named,
        pub repository: Named,
    }

    #[derive(Deserialize, Default)]
    #[serde(default)]
    pub struct Named {
        pub name: String,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct ConnectionData {
        pub authenticated_user: ConnectionUser,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct ConnectionUser {
        pub id: String,
        #[serde(default)]
        pub provider_display_name: String,
        #[serde(default)]
        pub custom_display_name: Option<String>,
        #[serde(default)]
        pub properties: serde_json::Value,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct CommitRef {
        pub commit_id: String,
    }

    /// A commit as `GET pullrequests/{id}/commits` returns it.
    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct PrCommit {
        pub commit_id: String,
        pub author: GitPerson,
        pub comment: String,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct GitPerson {
        pub name: String,
        pub email: String,
        pub date: String,
    }

    /// A pull request as `GET pullrequests/{id}` returns it.
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct PullRequestDetails {
        #[serde(flatten)]
        pub pr: PullRequest,
        #[serde(default)]
        pub description: String,
        pub last_merge_source_commit: Option<CommitRef>,
        pub last_merge_target_commit: Option<CommitRef>,
        pub last_merge_commit: Option<CommitRef>,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct PolicyType {
        pub id: String,
        pub display_name: String,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct PolicyConfiguration {
        pub is_blocking: bool,
        pub is_enabled: Option<bool>,
        #[serde(rename = "type")]
        pub kind: PolicyType,
        pub settings: serde_json::Value,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct PolicyEvaluation {
        pub evaluation_id: String,
        pub status: String,
        pub configuration: PolicyConfiguration,
        pub context: Option<serde_json::Value>,
        pub completed_date: Option<String>,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct StatusContext {
        pub name: String,
        pub genre: Option<String>,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct Status {
        pub id: u32,
        pub state: String,
        pub description: String,
        pub context: StatusContext,
        pub target_url: Option<String>,
        pub iteration_id: Option<u32>,
        pub creation_date: String,
    }

    #[derive(Clone, Copy, Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct FilePosition {
        pub line: u32,
        pub offset: u32,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct ThreadContext {
        pub file_path: String,
        pub right_file_start: Option<FilePosition>,
        pub right_file_end: Option<FilePosition>,
        pub left_file_start: Option<FilePosition>,
        pub left_file_end: Option<FilePosition>,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct IterationContext {
        pub first_comparing_iteration: Option<u32>,
        pub second_comparing_iteration: Option<u32>,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct PrThreadContext {
        pub iteration_context: Option<IterationContext>,
        pub change_tracking_id: Option<u32>,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct Comment {
        pub id: u32,
        pub parent_comment_id: u32,
        pub author: IdentityRef,
        pub content: String,
        pub comment_type: String,
        pub published_date: String,
        pub last_updated_date: String,
        pub is_deleted: bool,
        pub users_liked: Vec<IdentityRef>,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct Thread {
        pub id: u32,
        pub status: Option<String>,
        pub thread_context: Option<ThreadContext>,
        pub pull_request_thread_context: Option<PrThreadContext>,
        pub comments: Vec<Comment>,
        pub published_date: String,
        pub last_updated_date: String,
        pub is_deleted: bool,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct Iteration {
        pub id: u32,
        pub description: String,
        pub author: IdentityRef,
        pub created_date: String,
        pub source_ref_commit: Option<CommitRef>,
        pub target_ref_commit: Option<CommitRef>,
        pub common_ref_commit: Option<CommitRef>,
        pub reason: String,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct ChangeItem {
        pub path: String,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct ChangeEntry {
        pub change_tracking_id: u32,
        pub change_type: String,
        pub item: ChangeItem,
        pub original_path: Option<String>,
        pub source_server_item: Option<String>,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct ResourceRef {
        pub id: String,
    }

    /// Older servers send a name instead of an identity, which must not cost the whole list.
    fn person<'de, D: serde::Deserializer<'de>>(value: D) -> Result<Option<IdentityRef>, D::Error> {
        Ok(serde_json::from_value(serde_json::Value::deserialize(value)?).ok())
    }

    #[derive(Deserialize, Default)]
    #[serde(default)]
    pub struct WorkItemFields {
        #[serde(rename = "System.Title")]
        pub title: String,
        #[serde(rename = "System.WorkItemType")]
        pub kind: String,
        #[serde(rename = "System.State")]
        pub state: String,
        #[serde(rename = "System.AssignedTo", deserialize_with = "person")]
        pub assigned_to: Option<IdentityRef>,
        #[serde(rename = "System.CreatedBy", deserialize_with = "person")]
        pub created_by: Option<IdentityRef>,
    }

    #[derive(Deserialize, Default)]
    #[serde(default)]
    pub struct WorkItem {
        pub id: u32,
        pub fields: WorkItemFields,
    }

    /// A file at a version (`items?includeContent=true`).
    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct Item {
        pub content: Option<String>,
        pub git_object_type: String,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct IterationChanges {
        pub change_entries: Vec<ChangeEntry>,
        pub next_skip: Option<u32>,
        pub next_top: Option<u32>,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct DefinitionRef {
        pub id: u32,
        pub name: String,
    }

    /// A build as `_apis/build/builds` lists it.
    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct Build {
        pub id: u32,
        pub build_number: String,
        pub definition: Option<DefinitionRef>,
        pub status: String,
        pub result: Option<String>,
        pub source_branch: String,
        pub source_version: String,
        pub reason: String,
        pub queue_time: Option<String>,
        pub start_time: Option<String>,
        pub finish_time: Option<String>,
        pub requested_for: Option<IdentityRef>,
        /// `pr.number` and the like, as text.
        pub trigger_info: serde_json::Value,
    }

    /// `builds/{id}/timeline`.
    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct Timeline {
        pub records: Option<Vec<TimelineRecord>>,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct LogRef {
        pub id: u32,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct Issue {
        pub message: Option<String>,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct TimelineRecord {
        pub id: String,
        pub parent_id: Option<String>,
        #[serde(rename = "type")]
        pub kind: String,
        pub name: Option<String>,
        pub identifier: Option<String>,
        pub state: Option<String>,
        pub result: Option<String>,
        pub start_time: Option<String>,
        pub finish_time: Option<String>,
        pub log: Option<LogRef>,
        pub order: Option<i64>,
        pub error_count: Option<u32>,
        pub warning_count: Option<u32>,
        pub issues: Option<Vec<Issue>>,
    }

    /// The run an approval holds: `owner.id` is the build's id.
    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct ApprovalPipeline {
        pub name: Option<String>,
        pub owner: Option<ApprovalOwner>,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct ApprovalOwner {
        pub id: serde_json::Value,
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct ApprovalStep {
        pub assigned_approver: Option<IdentityRef>,
    }

    /// `_apis/pipelines/approvals?$expand=steps`.
    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    pub struct Approval {
        pub id: String,
        pub status: Option<String>,
        pub created_on: Option<String>,
        pub instructions: Option<String>,
        pub min_required_approvers: Option<u32>,
        pub pipeline: Option<ApprovalPipeline>,
        pub steps: Option<Vec<ApprovalStep>>,
    }
}

impl From<wire::IdentityRef> for AdoIdentity {
    fn from(w: wire::IdentityRef) -> Self {
        Self { id: w.id, display_name: w.display_name, unique_name: w.unique_name }
    }
}

impl From<wire::ConnectionUser> for AdoIdentity {
    fn from(w: wire::ConnectionUser) -> Self {
        // `properties.Account.$value` is the sign-in name.
        let unique_name =
            w.properties.pointer("/Account/$value").and_then(|v| v.as_str()).unwrap_or_default().to_owned();
        let display_name = w.custom_display_name.filter(|n| !n.is_empty()).unwrap_or(w.provider_display_name);
        Self { id: w.id, display_name, unique_name }
    }
}

impl From<wire::Repository> for AdoRepository {
    fn from(w: wire::Repository) -> Self {
        Self {
            id: w.id,
            name: w.name,
            project: w.project.name,
            default_branch: w.default_branch.as_deref().map(branch_name),
            web_url: w.web_url,
            disabled: w.is_disabled == Some(true),
        }
    }
}

impl AdoPrStatus {
    fn parse(s: &str) -> Self {
        match s {
            "active" => Self::Active,
            "completed" => Self::Completed,
            "abandoned" => Self::Abandoned,
            _ => Self::NotSet,
        }
    }
}

impl AdoPrSummary {
    /// `repo_web_url`: the repository's page, which pull request pages hang off.
    pub fn from_wire(w: wire::PullRequest, repo_web_url: &str) -> Self {
        Self {
            id: w.pull_request_id,
            web_url: format!("{}/pullrequest/{}", repo_web_url.trim_end_matches('/'), w.pull_request_id),
            title: w.title,
            author: w.created_by.into(),
            source_branch: branch_name(&w.source_ref_name),
            target_branch: branch_name(&w.target_ref_name),
            status: AdoPrStatus::parse(&w.status),
            is_draft: w.is_draft,
            merge_status: w.merge_status,
            created_at: w.creation_date,
            closed_at: w.closed_date,
            reviewers: w
                .reviewers
                .into_iter()
                .map(|r| AdoReviewer {
                    identity: AdoIdentity { id: r.id, display_name: r.display_name, unique_name: r.unique_name },
                    vote: r.vote.clamp(-10, 10) as i8,
                    is_required: r.is_required,
                    has_declined: r.has_declined,
                    is_container: r.is_container,
                })
                .collect(),
            labels: w.labels.into_iter().filter(|l| l.active != Some(false)).map(|l| l.name).collect(),
        }
    }
}

/// A repository path as Azure DevOps writes it (`/src/a.cs`), relative to the root.
pub fn repo_path(p: &str) -> String {
    p.trim_start_matches('/').to_owned()
}

impl AdoPrDetails {
    pub fn from_wire(w: wire::PullRequestDetails, repo_web_url: &str) -> Self {
        let commit = |c: Option<wire::CommitRef>| c.map(|c| c.commit_id).filter(|c| !c.is_empty());
        Self {
            description: w.description,
            source_commit: commit(w.last_merge_source_commit),
            target_commit: commit(w.last_merge_target_commit),
            merge_commit: commit(w.last_merge_commit),
            pr: AdoPrSummary::from_wire(w.pr, repo_web_url),
        }
    }
}

impl AdoCheckState {
    /// A policy evaluation's `status`.
    pub fn of_policy(s: &str) -> Self {
        match s {
            "queued" => Self::Pending,
            "running" => Self::Running,
            "approved" => Self::Succeeded,
            "rejected" => Self::Failed,
            "notApplicable" => Self::NotApplicable,
            _ => Self::Error,
        }
    }

    /// A status's `state`.
    pub fn of_status(s: &str) -> Self {
        match s {
            "succeeded" => Self::Succeeded,
            "failed" => Self::Failed,
            "error" => Self::Error,
            "notApplicable" => Self::NotApplicable,
            _ => Self::Pending,
        }
    }
}

impl AdoPolicyCheck {
    pub fn from_wire(w: wire::PolicyEvaluation) -> Self {
        let context = w.context.unwrap_or_default();
        let settings = &w.configuration.settings;
        let kind = w.configuration.kind.display_name;
        let name = [settings.get("displayName"), context.get("buildDefinitionName")]
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str())
            .map(str::trim)
            .find(|n| !n.is_empty())
            .map_or_else(|| kind.clone(), str::to_owned);
        let flag = |k: &str| context.get(k).and_then(|v| v.as_bool()).unwrap_or(false);
        Self {
            id: w.evaluation_id,
            name,
            state: AdoCheckState::of_policy(&w.status),
            blocking: w.configuration.is_blocking,
            expired: flag("isExpired") || flag("buildIsNotCurrent"),
            build_id: context.get("buildId").and_then(|v| v.as_u64()),
            approvals: settings.get("minimumApproverCount").and_then(|v| v.as_u64()).and_then(|n| n.try_into().ok()),
            completed_at: w.completed_date,
            kind,
        }
    }
}

/// The latest status of each name, newest first.
pub fn latest_statuses(list: Vec<wire::Status>) -> Vec<AdoStatusCheck> {
    let mut out: Vec<AdoStatusCheck> = Vec::new();
    let mut sorted = list;
    sorted.sort_by_key(|s| std::cmp::Reverse(s.id));
    for w in sorted {
        let name = match w.context.genre.as_deref().filter(|g| !g.is_empty()) {
            Some(g) => format!("{g}/{}", w.context.name),
            None => w.context.name.clone(),
        };
        if out.iter().any(|s| s.name == name) {
            continue;
        }
        out.push(AdoStatusCheck {
            id: w.id,
            name,
            description: w.description,
            state: AdoCheckState::of_status(&w.state),
            target_url: w.target_url.filter(|u| !u.is_empty()),
            iteration_id: w.iteration_id,
            created_at: w.creation_date,
        });
    }
    out
}

impl AdoThreadStatus {
    pub fn parse(s: Option<&str>) -> Self {
        match s.unwrap_or_default() {
            "active" => Self::Active,
            "fixed" => Self::Fixed,
            "wontFix" => Self::WontFix,
            "closed" => Self::Closed,
            "byDesign" => Self::ByDesign,
            "pending" => Self::Pending,
            _ => Self::Unknown,
        }
    }

    /// The name Azure DevOps' API takes.
    pub fn wire_name(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Fixed => "fixed",
            Self::WontFix => "wontFix",
            Self::Closed => "closed",
            Self::ByDesign => "byDesign",
            Self::Pending => "pending",
            Self::Unknown => "unknown",
        }
    }
}

/// Azure DevOps' 1-based line and character positions as a 0-based range; `None` without a start.
fn line_range(start: Option<wire::FilePosition>, end: Option<wire::FilePosition>) -> Option<AdoLineRange> {
    let start = start.filter(|p| p.line > 0)?;
    let end = end.filter(|p| p.line >= start.line).unwrap_or(start);
    Some(AdoLineRange {
        line: start.line - 1,
        col: start.offset.saturating_sub(1),
        end_line: end.line - 1,
        end_col: end.offset.saturating_sub(1),
    })
}

fn comment_kind(s: &str) -> AdoCommentKind {
    match s {
        "system" => AdoCommentKind::System,
        "codeChange" => AdoCommentKind::CodeChange,
        _ => AdoCommentKind::Text,
    }
}

impl AdoComment {
    pub fn from_wire(w: wire::Comment) -> Self {
        Self {
            id: w.id,
            parent_id: w.parent_comment_id,
            author: w.author.into(),
            content: w.content,
            kind: comment_kind(&w.comment_type),
            published_at: w.published_date,
            updated_at: w.last_updated_date,
            liked_by: w.users_liked.into_iter().map(Into::into).collect(),
        }
    }
}

impl AdoThread {
    /// `pr_web_url`: the pull request's page; `None` for a deleted thread.
    pub fn from_wire(w: wire::Thread, pr_web_url: &str) -> Option<Self> {
        if w.is_deleted {
            return None;
        }
        let comments: Vec<AdoComment> =
            w.comments.into_iter().filter(|c| !c.is_deleted).map(AdoComment::from_wire).collect();
        let system = !comments.is_empty() && comments.iter().all(|c| c.kind == AdoCommentKind::System);
        let anchor = w.thread_context.filter(|c| !c.file_path.is_empty()).map(|c| AdoThreadAnchor {
            path: repo_path(&c.file_path),
            right: line_range(c.right_file_start, c.right_file_end),
            left: line_range(c.left_file_start, c.left_file_end),
        });
        let iterations = w
            .pull_request_thread_context
            .and_then(|c| c.iteration_context)
            .and_then(|i| Some((i.first_comparing_iteration?, i.second_comparing_iteration?)));
        Some(Self {
            id: w.id,
            status: AdoThreadStatus::parse(w.status.as_deref()),
            anchor,
            comments,
            system,
            published_at: w.published_date,
            updated_at: w.last_updated_date,
            iterations,
            web_url: format!("{}?discussionId={}", pr_web_url.trim_end_matches('/'), w.id),
        })
    }
}

impl AdoIteration {
    pub fn from_wire(w: wire::Iteration) -> Self {
        let commit = |c: Option<wire::CommitRef>| c.map(|c| c.commit_id).filter(|c| !c.is_empty());
        Self {
            id: w.id,
            description: w.description,
            author: w.author.into(),
            created_at: w.created_date,
            source_commit: commit(w.source_ref_commit),
            target_commit: commit(w.target_ref_commit),
            common_commit: commit(w.common_ref_commit),
            reason: w.reason,
        }
    }
}

impl AdoPrChange {
    /// `None` for folders and entries without a path.
    pub fn from_wire(w: wire::ChangeEntry) -> Option<Self> {
        let path = repo_path(&w.item.path);
        if path.is_empty() {
            return None;
        }
        // `changeType` is a list of flags: "edit", "add", "delete", "rename", "edit, rename"…
        let flags: Vec<&str> = w.change_type.split(',').map(str::trim).collect();
        let kind = if flags.contains(&"delete") {
            AdoChangeKind::Deleted
        } else if flags.contains(&"add") {
            AdoChangeKind::Added
        } else if flags.contains(&"rename") {
            AdoChangeKind::Renamed
        } else {
            AdoChangeKind::Modified
        };
        let original_path = w.original_path.or(w.source_server_item).map(|p| repo_path(&p)).filter(|p| *p != path);
        Some(Self { path, original_path, kind, change_tracking_id: w.change_tracking_id })
    }
}
