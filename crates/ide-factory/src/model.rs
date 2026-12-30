//! What the factory's clients see: the window, the command line and the agents' board tools all
//! read these types and change the factory through one [`FactoryRequest`].
//!
//! Nothing here knows what kind of software is built: a [`FactoryKind`] supplies the words, the
//! place where the result runs and how a check is proven.
//!
//! Times are milliseconds since the epoch. An unknown cost or size is `None`, never zero.

use crate::brief::{Brief, BriefChange, BriefEvidence, BriefState, LandingWay, NewBrief};
use crate::network::{ConnectionAnswer, Keep, NetworkNow, Owner};
use ide_core::IpcPath;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeMap;

/// How the screens see a time, a size or an amount. They are never NaN, so unlike an `f64` by
/// default they are not `number | null` there.
pub(crate) type Num = u32;

macro_rules! ipc {
    ($(#[$m:meta])* enum $name:ident { $($body:tt)* }) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, Type)]
        $(#[$m])*
        #[serde(rename_all = "camelCase")]
        pub enum $name { $($body)* }
    };
    ($(#[$m:meta])* struct $name:ident { $($(#[$f:meta])* $field:ident: $ty:ty),* $(,)? }) => {
        #[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
        $(#[$m])*
        #[serde(rename_all = "camelCase")]
        pub struct $name { $($(#[$f])* pub $field: $ty),* }
    };
}
pub(crate) use ipc;

/// The name a repository has in this factory: letters, digits and `-`, given once and never changed.
pub type RepositoryId = String;
/// Home in types that name every repository. In the older ones home is `None`.
pub const HOME: &str = "home";

// ---------------------------------------------------------------------------------------------
// The board

ipc! {
    /// The board's columns, in order. `Review`: its pull request waits to be merged.
    enum TaskState { Planned, Building, Testing, Review, NeedsYou, Done }
}
ipc! { enum TaskSize { Small, Medium, Large } }
ipc! { enum TaskPriority { Low, Normal, High } }
ipc! {
    /// Why a card does not move.
    enum HoldReason { Dependency, Capacity, Memory, Disk, Spend, Decision, Blocked, SetAside, Paused, MissingRunner, FailedRestarts,
        /// The team may not work in its repository yet, or nobody said which one it belongs in.
        Repository }
}
ipc! {
    /// The Committer sorts what a hand-over changed and writes the commits. It never holds a task.
    enum Role { Lead, Builder, Committer, Tester, Designer, Architect, Reviewer, Specialist }
}
ipc! {
    /// Which steps the work on a task takes. Building it, the whole suite and landing are always among them.
    #[derive(Copy, Eq)]
    struct WorkSteps {
        /// The Lead writes what must be true before anybody builds.
        checks: bool,
        /// A Committer sorts the change into commits.
        commits: bool,
        /// A Tester tries it in another copy.
        test: bool,
    }
}
impl WorkSteps {
    /// A quick task: one Builder, and the person looks at the result.
    pub const QUICK: Self = Self { checks: false, commits: false, test: false };

    pub fn is_quick(self) -> bool {
        self == Self::QUICK
    }

    /// A Tester goes through the checks, so there have to be some.
    pub fn sound(self) -> bool {
        self.checks || !self.test
    }
}
impl Default for WorkSteps {
    fn default() -> Self {
        Self { checks: true, commits: true, test: true }
    }
}
ipc! { enum TaskWay { Quick, WithChecks } }
ipc! {
    /// What the card of a quick task shows.
    struct QuickCard {
        /// Fresh input and output of all its sessions. An estimate while a turn runs.
        #[specta(type = Num)]
        tokens: f64,
        /// Where the Builder stops and the person is asked.
        #[specta(type = Num)]
        cap: f64,
        /// How long its Builder worked on it, over all its rounds, until the card came to its present
        /// state. While it is being built, the time since then comes on top.
        #[serde(default)]
        #[specta(type = Num)]
        worked_ms: f64,
        /// While it is being kept.
        suite: Option<SuiteProgress>,
    }
}
ipc! {
    #[derive(Copy, Default, Eq)]
    struct SuiteProgress { done: u32, total: Option<u32> }
}
ipc! {
    /// Where a build or a test failed.
    #[derive(Default)]
    struct Fault {
        /// In the task's folder.
        file: Option<String>,
        /// 0-based.
        line: Option<u32>,
        /// What is wrong, one sentence.
        text: Option<String>,
        /// The line itself.
        code: Option<String>,
    }
}
ipc! { enum CheckState { NotRun, Running, Passed, Failed, NoRunner } }

ipc! {
    /// One line of a task's agreement with its last result. Locked when the plan is approved.
    struct TaskCheck {
        id: String,
        text: String,
        state: CheckState,
        /// What the run found, or why it did not run.
        note: Option<String>,
        /// What should have happened instead, when it failed.
        expected: Option<String>,
        /// The candidate the state is about; a newer candidate makes it stale.
        candidate: Option<String>,
        proof: Vec<Proof>,
        /// Came from a comment ("Add as criterion").
        from_comment: bool,
        /// The committed test that proves it: a file of the project, with a name in it when there are several.
        #[serde(default)]
        test: Option<String>,
        /// Why no test in the project can prove it.
        #[serde(default)]
        untested: Option<String>,
        /// Where its failure comes from, when the Tester said so.
        #[serde(default)]
        cause: Option<FailureCause>,
        /// Who reported the state, and when.
        #[serde(default)]
        by: Option<String>,
        #[serde(default)]
        #[specta(type = Option<Num>)]
        at_ms: Option<f64>,
    }
}
ipc! { enum ProofKind { Recording, Screenshot, Measurement, Log, Diff, Request, Transcript, File } }
ipc! {
    /// Evidence the host recorded, kept by content digest.
    struct Proof {
        digest: String,
        kind: ProofKind,
        title: String,
        detail: Option<String>,
        /// Milliseconds into a recording where it matters.
        #[specta(type = Option<Num>)]
        moment_ms: Option<f64>,
        #[specta(type = Num)]
        bytes: f64,
        /// False when the recorded file is no longer on this host.
        available: bool,
    }
}

ipc! {
    /// A card as the board draws it.
    struct TaskCard {
        id: u32,
        title: String,
        /// The line under the title: what is happening or what it waits for.
        line: String,
        state: TaskState,
        size: TaskSize,
        priority: TaskPriority,
        /// Order inside its column; the Lead sets it for Planned.
        order: u32,
        /// The next eligible card.
        next: bool,
        /// Members at work or, when done, those who did it (their names).
        people: Vec<String>,
        checks_total: u32,
        checks_passed: u32,
        checks_failed: u32,
        /// Letter of the current candidate ("A").
        candidate: Option<String>,
        /// Times it was sent back.
        returns: u32,
        /// When it entered its state.
        #[specta(type = Num)]
        since_ms: f64,
        /// Known only once built and tested.
        #[specta(type = Option<Num>)]
        cost_usd: Option<f64>,
        version: Option<u32>,
        hold: Option<TaskHold>,
        after: Vec<u32>,
        /// Model shown when it differs from the role's usual one.
        model: Option<String>,
        /// Landed since the person last looked.
        fresh: bool,
        /// Where an external board keeps it (Quipu, GitHub…).
        external: Option<ExternalRef>,
        revision: u32,
        /// The Jira ticket it is for, when finished work lands by pull request.
        #[serde(default)]
        ticket: Option<String>,
        #[serde(default)]
        pull_request: Option<PullRequest>,
        /// A Jira ticket shown as Jira has it: the team leaves it until the person hands it over.
        #[serde(default)]
        mirror: Option<Mirror>,
        /// Changed in Jira or on its pull request since the person last opened it.
        #[serde(default)]
        update: Option<CardUpdate>,
        /// Where a card that needs the person stands on the board: as far as its work has come.
        #[serde(default)]
        waits_in: Option<TaskState>,
        /// Somebody else's pull request the person was asked to review.
        #[serde(default)]
        review: Option<ReviewCard>,
        /// Done because the person said so, or merged by somebody else. Its checks stand as they are:
        /// nothing proves it.
        #[serde(default)]
        closed: Option<ClosedOnWord>,
        /// The person's own work that is not a Jira ticket: the team leaves it until they hand it over.
        #[serde(default)]
        own: Option<OwnWork>,
        /// The repository it is for; `None` is home.
        #[serde(default)]
        repository: Option<RepositoryId>,
        /// Where its brief stands; taken from [`TaskDetail::brief`] whenever the card is shown.
        #[serde(default)]
        brief: Option<BriefState>,
        /// The task it is a part of, in one repository.
        #[serde(default)]
        part_of: Option<u32>,
        /// It is worked on in its parts and not by itself.
        #[serde(default)]
        parts: Option<Parts>,
        /// Also of a tracker's ticket. Worked out whenever the card is shown, like `designs`.
        #[serde(default)]
        kind: Option<TaskKind>,
        /// The designs it builds; of a story with sub-tasks those of all of them.
        #[serde(default)]
        designs: Option<CardDesigns>,
        /// A quick task: one Builder, no checks, and the person looks before it lands.
        #[serde(default)]
        quick: Option<QuickCard>,
        /// The branch it began on and lands on, when its repository is home and the factory works from another
        /// one by now.
        #[serde(default)]
        from_branch: Option<String>,
        /// It starts over from the branch the factory works from now, as soon as no turn runs in it, unless
        /// there is work of its own in it by then.
        #[serde(default)]
        starts_over: bool,
    }
}
ipc! { enum TaskKind { Story } }
ipc! {
    struct CardDesigns {
        /// Look as drawn.
        built: u32,
        total: u32,
        /// Title of the one that is being built.
        now: Option<String>,
    }
}
ipc! {
    /// How far the parts of a task are. One that was set aside does not count.
    struct Parts { total: u32, done: u32, building: u32 }
}
ipc! {
    /// What a task left behind in the repository it was moved from. Kept until the new work landed.
    struct Left {
        /// `home` for home.
        repository: RepositoryId,
        /// The folder; `None` when it had none any more.
        workspace: Option<IpcPath>,
        branch: Option<String>,
        files: u32,
        added: u32,
        removed: u32,
        /// The commit the work began at.
        base: Option<String>,
    }
}
ipc! { enum OwnWorkKind { Branch, Conversation, PullRequest } }
ipc! {
    /// Work of the person that was there before the factory: a branch, a conversation or a pull request.
    struct OwnWork {
        kind: OwnWorkKind,
        /// The branch, the conversation's title or the pull request's.
        label: String,
        branch: Option<String>,
        /// The newest commit, where the team would go on from.
        commit: Option<String>,
        /// Commits the project's branch does not have.
        commits: u32,
        /// Files that are in no commit.
        uncommitted: u32,
        #[specta(type = Option<Num>)]
        last_ms: Option<f64>,
        /// The conversation, and the agent it was held with.
        session: Option<String>,
        agent: Option<String>,
        pull_request: Option<u32>,
        url: Option<String>,
        /// Comments that wait for an answer.
        threads: u32,
        /// Who opened the pull request, when it is somebody else's.
        author: Option<String>,
        asks_review: bool,
    }
}
ipc! {
    struct ClosedOnWord {
        #[specta(type = Num)]
        at_ms: f64,
        /// What they wrote, when the Lead closed it for them.
        asked: Option<AskedFor>,
        /// The Lead's record of it ([`LeadChange::id`]), whose Undo opens the task again.
        change: Option<String>,
        /// Nobody said so: this pull request of it was merged outside the factory.
        #[serde(default)]
        merged: Option<String>,
    }
}
ipc! {
    /// The person's message something was done on, and its words.
    struct AskedFor { message: String, words: String }
}
ipc! { enum CardUpdateKind { Comment, Edited, Moved, Merged } }
ipc! {
    /// The newest change outside that the person has not seen.
    struct CardUpdate {
        /// `Jira` or `Azure DevOps`.
        source: String,
        kind: CardUpdateKind,
        /// Who did it, where the source says so.
        who: Option<String>,
        /// "Moved from ToDo to Testing", or the first line of a comment.
        text: String,
        #[specta(type = Num)]
        at_ms: f64,
    }
}
ipc! {
    /// Why a ticket is on the board: it is the person's, or they follow it (watch, reported it).
    enum MirrorKind { Assigned, Following }
}
ipc! {
    /// A Jira ticket on the board, read again every few minutes.
    struct Mirror {
        kind: MirrorKind,
        /// `ORD-719`.
        key: String,
        /// The status in Jira's own word.
        status: String,
        /// `new`, `indeterminate` or `done`.
        category: Option<String>,
        issue_type: Option<String>,
        assignee: Option<String>,
        /// When Jira last changed it (ISO 8601).
        updated: Option<String>,
        /// The pull requests whose branch or title names the ticket, newest first.
        pull_requests: Vec<MirrorPullRequest>,
        /// How many comments it has in Jira; `None` until they were read.
        #[serde(default)]
        comments: Option<u32>,
        /// Not in the person's search any more.
        #[serde(default)]
        gone: bool,
        /// The key of the ticket it is a sub-task of.
        #[serde(default)]
        parent: Option<String>,
    }
}
ipc! {
    struct MirrorPullRequest {
        id: u32,
        title: String,
        url: String,
        /// `active`, `completed` or `abandoned`.
        status: String,
        draft: bool,
        source: String,
        target: String,
        approvals: u32,
    }
}
ipc! {
    /// What the Lead wrote down about a Jira ticket for the person. None of it is in Jira.
    struct TicketNotes {
        key: String,
        /// A comment for the person to change and post.
        draft: Option<TicketDraft>,
        /// The person asked for a draft that is not there yet.
        #[specta(type = Option<Num>)]
        drafting_ms: Option<f64>,
        touches: Option<TicketTouches>,
        /// The person asked where the ticket is in the code and does not know yet.
        #[specta(type = Option<Num>)]
        looking_ms: Option<f64>,
        /// The work on it that was found outside the team, linked by itself: conversations first, then
        /// branches, commits and pull requests, each the newest first.
        #[serde(default)]
        work: Vec<TicketWork>,
    }
}
ipc! { enum TicketWorkKind { Conversation, Branch, Commits, PullRequest } }
ipc! {
    /// A conversation is at work, waits for an answer or rests; a pull request is one of the others.
    enum TicketWorkState { Working, Waiting, Resting, Open, Draft, Merged, Abandoned }
}
ipc! {
    /// Work on a Jira ticket that nobody on the team did.
    struct TicketWork {
        kind: TicketWorkKind,
        id: String,
        /// What opens it: the conversation's id, the branch, the newest commit, the number of the pull request.
        target: String,
        /// The conversation's or the pull request's title, the branch, the newest commit's subject.
        title: String,
        /// The agent of a conversation; the author of a pull request or of the newest commit.
        who: Option<String>,
        /// The agent's id, for its icon.
        provider: Option<String>,
        /// A conversation held in another app: it is imported before it opens.
        outside: bool,
        branch: Option<String>,
        /// The folder of its worktree.
        worktree: Option<String>,
        url: Option<String>,
        state: Option<TicketWorkState>,
        /// How many commits.
        count: u32,
        /// When it was last worked on.
        #[specta(type = Num)]
        at_ms: f64,
        /// Why it belongs to the ticket: "its branch names it".
        why: String,
        /// The change on the record that linked it, whose Undo takes it off the ticket.
        change: Option<String>,
        /// The person took it off the ticket. Clients never see such work.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[specta(skip)]
        dropped_ms: Option<f64>,
        /// Commits up to here were taken off the ticket and don't count again.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[specta(skip)]
        since_ms: Option<f64>,
        /// The repository it was done in; `None` is home.
        #[serde(default)]
        repository: Option<RepositoryId>,
    }
}
ipc! { struct TicketDraft { text: String, #[specta(type = Num)] at_ms: f64 } }
ipc! {
    /// Where a ticket is in the code, as the Lead found it.
    struct TicketTouches {
        endpoints: Vec<TouchedEndpoint>,
        /// Paths from the project's root.
        files: Vec<String>,
        #[specta(type = Num)]
        at_ms: f64,
    }
}
ipc! {
    struct TouchedEndpoint {
        method: String,
        path: String,
        /// How many API flows call it; `None` when nobody looked.
        #[serde(default)]
        flows: Option<u32>,
    }
}
ipc! { enum TicketAsk { Draft, Touches } }
ipc! { struct TaskHold { reason: HoldReason, text: String, #[specta(type = Num)] since_ms: f64 } }
ipc! {
    struct ExternalRef {
        provider: String,
        /// `#1044`, `PROJ-12`.
        label: String,
        url: Option<String>,
        /// The state in the provider's own word.
        state: Option<String>,
        /// Set when the provider has not confirmed something the board would otherwise claim.
        pending: Option<String>,
    }
}

ipc! {
    /// The existing ticket a task is for ([`LandingMode::PullRequest`]).
    struct Ticket {
        /// `ORD-719`.
        key: String,
        title: String,
        /// The issue type, which names the branch (`fix/…`, `feature/…`).
        kind: Option<String>,
        url: Option<String>,
    }
}
ipc! { enum PullRequestState { Open, Merged, Abandoned } }
ipc! {
    /// The pull request a task's work waits in.
    struct PullRequest {
        /// `azureDevOps`.
        provider: String,
        id: u32,
        url: Option<String>,
        title: String,
        source: String,
        target: String,
        state: PullRequestState,
        approvals: u32,
        rejections: u32,
        /// Builds and policies in a few words: "build running".
        checks: Option<String>,
        /// Comment threads that are not resolved.
        threads: u32,
        /// The candidate whose commit was pushed last, and the commit.
        candidate: String,
        pushed: String,
        merge_commit: Option<String>,
        #[specta(type = Num)]
        opened_ms: f64,
        #[specta(type = Option<Num>)]
        checked_ms: Option<f64>,
        /// Approvals the target branch asks for; `None` when it is not known.
        #[serde(default)]
        required: Option<u32>,
        #[serde(default)]
        build: Option<BuildState>,
        #[serde(default)]
        build_url: Option<String>,
        /// The repository it is in; `None` is home. Numbers are only unique in one.
        #[serde(default)]
        repository: Option<RepositoryId>,
    }
}
ipc! { enum BuildState { Running, Passed, Failed } }

// ---------------------------------------------------------------------------------------------
// Reviewing somebody else's pull request ([`crate::engine::reviewing`])

ipc! {
    /// Where the person's review of a pull request is. Nothing is on the pull request before `Sending`.
    enum ReviewStage { Reading, Drafted, Sending, Sent }
}
ipc! { enum ReviewTag { MustFix, Suggestion, Question } }
ipc! { enum ReviewVote { Approve, ApproveWithSuggestions, WaitForAuthor, Reject } }
ipc! {
    /// A review as its card on the board shows it.
    struct ReviewCard {
        pull_request: u32,
        author: String,
        url: String,
        stage: ReviewStage,
        /// Comments that are written and not on the pull request.
        drafted: u32,
        /// Those of them that are sent next.
        kept: u32,
        sent: u32,
        /// The person's threads that are not resolved, and those of them somebody answered last.
        open: u32,
        replied: u32,
        /// The vote that was cast.
        vote: Option<ReviewVote>,
        state: PullRequestState,
    }
}
ipc! {
    /// A comment for the pull request: a draft until it is sent.
    struct ReviewFinding {
        id: String,
        /// Relative to the repository; `None` for the pull request as a whole.
        path: Option<String>,
        /// 0-based, in the new version of the file.
        line: Option<u32>,
        text: String,
        tag: ReviewTag,
        /// Why it matters: for the person, never posted.
        why: Option<String>,
        /// It goes along when the review is sent.
        keep: bool,
        /// The person wrote it.
        own: bool,
        /// The person changed the words of the Reviewer.
        edited: bool,
        /// Its thread on the pull request, once it is there.
        thread: Option<u32>,
    }
}
ipc! {
    struct NewFinding {
        path: Option<String>,
        /// 0-based.
        line: Option<u32>,
        text: String,
        tag: ReviewTag,
        #[serde(default)]
        why: Option<String>,
    }
}
ipc! {
    /// What the person changes of a comment before it is sent; `None` leaves it.
    struct FindingChange {
        keep: Option<bool>,
        text: Option<String>,
        tag: Option<ReviewTag>,
    }
}
ipc! {
    struct PullRequestReviewer {
        name: String,
        /// The person themself.
        me: bool,
        required: bool,
        vote: Option<ReviewVote>,
    }
}
ipc! { enum MergeCheckState { Passed, Running, Failed } }
ipc! {
    /// One thing that has to hold before the merge: a build by its name, a ticket by its key.
    struct MergeCheck {
        name: String,
        state: MergeCheckState,
        /// When a build ended.
        #[specta(type = Option<Num>)]
        at_ms: Option<f64>,
    }
}
ipc! {
    /// A thread of comments on the pull request, as the service has it.
    struct PullRequestThread {
        id: u32,
        state: TaskThreadStatus,
        path: Option<String>,
        /// 0-based.
        line: Option<u32>,
        url: String,
        /// Oldest first, never empty.
        comments: Vec<PullRequestComment>,
    }
}
ipc! {
    struct PullRequestComment {
        id: u32,
        author: String,
        /// The person wrote it.
        me: bool,
        text: String,
        #[specta(type = Option<Num>)]
        at_ms: Option<f64>,
    }
}
ipc! {
    /// The person's review of somebody else's pull request.
    struct PullRequestReview {
        /// `azureDevOps`.
        provider: String,
        id: u32,
        url: String,
        title: String,
        author: String,
        description: String,
        source: String,
        target: String,
        /// The newest commit that was read, and the one the change is measured from.
        commit: Option<String>,
        base: Option<String>,
        state: PullRequestState,
        stage: ReviewStage,
        ticket: Option<Ticket>,
        /// The ticket's status in Jira's own word.
        ticket_status: Option<String>,
        files: u32,
        added: u32,
        removed: u32,
        findings: Vec<ReviewFinding>,
        /// The vote that goes along when it is sent.
        vote: ReviewVote,
        #[specta(type = Option<Num>)]
        sent_ms: Option<f64>,
        sent_vote: Option<ReviewVote>,
        reviewers: Vec<PullRequestReviewer>,
        /// Approvals the merge needs; 0 when none are asked for.
        approvals_needed: u32,
        build: Option<MergeCheck>,
        work_item: Option<MergeCheck>,
        threads: Vec<PullRequestThread>,
        /// Why it could not be read or sent.
        problem: Option<String>,
    }
}

ipc! {
    struct ColumnState {
        state: TaskState,
        /// The approved number of cards at once; `None` where there is none.
        limit: Option<u32>,
        /// Why no new card starts here.
        held: Option<String>,
    }
}

ipc! {
    /// How the board is doing, in one line.
    struct Flow {
        /// `flowing`, `held`, `paused`, `idle` or `overnight`.
        state: FlowState,
        done_today: u32,
        sent_back: u32,
        /// Median time from Building to Done; `None` with too few cards.
        #[specta(type = Option<Num>)]
        typical_ms: Option<f64>,
        stuck: Vec<u32>,
    }
}
ipc! { enum FlowState { Flowing, Held, Paused, Idle } }

// ---------------------------------------------------------------------------------------------
// The team

ipc! { enum MemberState { Idle, Working, Waiting, Paused, Gone, NotAnswering } }
ipc! {
    struct Member {
        /// `Lead`, `Builder-1`: what a mention names.
        name: String,
        /// "Builder 1".
        label: String,
        /// "B1".
        short: String,
        role: Role,
        state: MemberState,
        /// The model that runs now.
        model: Option<String>,
        effort: Option<String>,
        /// The role's usual model, when it differs.
        usual_model: Option<String>,
        /// Why it runs on this model.
        model_reason: Option<String>,
        /// The task it works on.
        task: Option<u32>,
        /// What it does right now, in a few words.
        activity: Option<String>,
        #[specta(type = Option<Num>)]
        since_ms: Option<f64>,
        /// The agent session behind it (`AgentTask::id`).
        session: Option<String>,
        worktree: Option<IpcPath>,
        branch: Option<String>,
        /// Requests waiting for it.
        queued: u32,
        responsibility: String,
        tools: Vec<String>,
        /// Added by the Lead: can be undone.
        added_by_lead: bool,
        replaced_by: Option<String>,
        /// The repository of the task it works on; `None` is home.
        #[serde(default)]
        repository: Option<RepositoryId>,
    }
}

// ---------------------------------------------------------------------------------------------
// The task's conversation

ipc! {
    /// The delivery of a request to one person.
    enum DeliveryState { Queued, PickedUp, Answered, Blocked, PassedOn, ForInformation, NotDelivered }
}
ipc! {
    struct Delivery {
        id: String,
        /// The mention as written (`Tester`, `Builder-1`).
        to: String,
        /// Who took it.
        member: Option<String>,
        state: DeliveryState,
        #[specta(type = Num)]
        at_ms: f64,
        /// Why: what a busy worker finishes, why it is blocked, who has it now.
        reason: Option<String>,
        /// The message that answers it.
        answer: Option<String>,
        attempts: u32,
    }
}
ipc! {
    /// What a message in the task conversation is.
    enum MessageKind { Text, Handoff, Result, Grant, Decision, Change, Round, Landed, ManualEdit, Notice, Question,
        /// The Lead tells the person something, in plain words.
        Told }
}
ipc! {
    struct Message {
        id: String,
        /// `None` for the project's talk with the Lead.
        task: Option<u32>,
        kind: MessageKind,
        /// A member's name, `You` or `Factory`.
        author: String,
        text: String,
        #[specta(type = Num)]
        at_ms: f64,
        #[specta(type = Option<Num>)]
        edited_ms: Option<f64>,
        /// Earlier wordings, oldest first.
        earlier: Vec<String>,
        reply_to: Option<String>,
        round: Option<u32>,
        candidate: Option<String>,
        deliveries: Vec<Delivery>,
        proof: Vec<Proof>,
        /// The access request, decision or recorded choice the message carries.
        grant: Option<String>,
        decision: Option<String>,
        change: Option<String>,
        /// Tasks it is about, besides its own.
        links: Vec<u32>,
        pin: Option<Pin>,
        /// The turn of the author's session that produced it: "worked 14 min, ran 6 checks".
        trail: Option<Trail>,
        /// What the person had in front of them when they wrote to the Lead.
        #[serde(default)]
        about: Option<TalkAbout>,
        /// Where the Lead passed on what the person wrote here.
        #[serde(default)]
        passed: Vec<PassedOn>,
        /// The person's message this one passes on to a team.
        #[serde(default)]
        through: Option<PassedFrom>,
        /// The design its author drew, offered or compared in the turn this message closed.
        #[serde(default)]
        design: Option<MessageDesign>,
    }
}
ipc! {
    /// Where a design stands in the book. It is shown as it is now, and may be gone.
    struct MessageDesign {
        /// `page/frame/state`
        spot: String,
        shelf: DesignShelf,
    }
}
ipc! {
    /// What was on the person's screen when they wrote to the Lead.
    struct TalkAbout {
        /// "#52 Refuse orders after closing", "ORD-733", "OrderService.cs, in worktree ORD-733".
        label: String,
        task: Option<u32>,
        ticket: Option<String>,
        /// A file, relative to its worktree.
        file: Option<String>,
        quote: Option<TalkQuote>,
        /// The part of the page it is about.
        #[serde(default)]
        place: Option<TalkPlace>,
        /// The id of the comment, message, history row, suggestion, rule or proposal it is about.
        #[serde(default)]
        of: Option<String>,
    }
}
ipc! { enum TalkPlace { Health, Overview, Comment, History } }
ipc! {
    /// What the person asks the Lead about: a comment, a finding, lines of a file.
    struct TalkQuote { label: String, text: String, task: Option<u32> }
}
ipc! { struct PassedOn { task: u32, to: Role, message: String } }
ipc! {
    struct PassedFrom {
        message: String,
        /// The task the person was at when they wrote it.
        task: Option<u32>,
    }
}
ipc! { struct Trail { session: String, summary: String, #[specta(type = Option<Num>)] duration_ms: Option<f64> } }
ipc! {
    /// A comment's place on the running result.
    struct Pin {
        /// Where it runs: a page address, a scene.
        surface: String,
        /// 0–1 of the picture.
        #[specta(type = Num)]
        x: f64,
        #[specta(type = Num)]
        y: f64,
        /// What is under it, in words.
        target: Option<String>,
        version: Option<u32>,
        #[specta(type = Option<Num>)]
        moment_ms: Option<f64>,
        /// The still it was placed on.
        still: Option<String>,
        /// `open`, `answered` or `resolved`.
        state: PinState,
    }
}
ipc! { enum PinState { Open, Answered, Resolved } }

ipc! {
    struct Candidate {
        /// "A", "B"…
        letter: String,
        round: u32,
        commit: String,
        /// The commit its changes are measured from.
        base: String,
        branch: String,
        by: String,
        #[specta(type = Num)]
        at_ms: f64,
        files: u32,
        added: u32,
        removed: u32,
        /// `testing`, `returned`, `passed`, `integrated`, `replaced`.
        state: CandidateState,
        note: Option<String>,
    }
}
ipc! { enum CandidateState { Testing, Returned, Passed, Integrated, Replaced } }

ipc! {
    struct Round {
        number: u32,
        #[specta(type = Num)]
        asked_ms: f64,
        /// When the result could be used.
        #[specta(type = Option<Num>)]
        ready_ms: Option<f64>,
        /// What was asked: the first request or the comments.
        asked: Vec<String>,
        changed: Vec<ChangeLine>,
        rechecked: Vec<String>,
        #[specta(type = Option<Num>)]
        cost_usd: Option<f64>,
        /// Handled as a small change: only the checks it can affect were run again.
        quick: bool,
    }
}
ipc! { struct ChangeLine { what: String, before: Option<String>, after: Option<String> } }

ipc! { enum LinkKind { Parent, Child, DependsOn, Blocks, Related, Duplicate, DiscoveredDuring, RegressionOf, PlannedIn } }
ipc! {
    struct TaskLink {
        id: String,
        kind: LinkKind,
        task: Option<u32>,
        title: String,
        /// The message it came from.
        message: Option<String>,
        by: String,
        #[specta(type = Num)]
        at_ms: f64,
        note: Option<String>,
        /// Undone: kept for the record.
        removed: bool,
    }
}

ipc! { struct TaskMove { state: TaskState, #[specta(type = Num)] at_ms: f64 } }
ipc! {
    /// Where a comment about a task was written.
    enum TaskCommentSource { Jira, PullRequest, TeamReview }
}
ipc! {
    /// The status of a pull request thread, and of a note the team's Reviewer left on a line.
    enum TaskThreadStatus { Active, Pending, Resolved, WontFix, Closed }
}
ipc! {
    /// What a comment is to the person now. `Earlier`: older than the task, so nobody has to
    /// answer it. `ReplyWaits`: a draft under it is not posted yet.
    enum TaskCommentState { New, WaitsForYou, AtWork, Answered, Earlier, Posted, RepliedToYou, ReplyWaits, Done, Closed }
}
ipc! {
    struct TaskCommentReply {
        id: String,
        /// "You", a member's name, or somebody outside the team.
        author: String,
        /// Set when a member of the team wrote it.
        role: Option<Role>,
        #[specta(type = Option<Num>)]
        at_ms: Option<f64>,
        text: String,
        /// The person wrote it there, so they can change and delete it.
        own: bool,
    }
}
ipc! {
    /// What the team found when it read the person's words before they are posted.
    struct TaskDraftCheck { by: String, fine: bool, note: String }
}
ipc! {
    /// Words that go to Jira or the pull request only when the person posts them.
    struct TaskCommentDraft {
        id: String,
        /// "You", or the member who drafted it.
        by: String,
        role: Option<Role>,
        text: String,
        #[specta(type = Num)]
        at_ms: f64,
        /// The message that asks the team to check it.
        request: Option<String>,
        checked: Option<TaskDraftCheck>,
        /// It is on its way since then.
        #[specta(type = Option<Num>)]
        posting_ms: Option<f64>,
        /// Why it could not be posted. The words stay.
        failed: Option<String>,
    }
}
ipc! {
    /// One comment about a task, wherever it was written: in Jira, on its pull request, or on a
    /// line by the team's Reviewer.
    struct TaskComment {
        id: String,
        source: TaskCommentSource,
        /// "You", a member's name, or somebody outside the team.
        author: String,
        role: Option<Role>,
        #[specta(type = Option<Num>)]
        at_ms: Option<f64>,
        /// Markdown. Empty for a comment of the person's that is only a draft yet.
        text: String,
        /// The comment in Jira or Azure DevOps.
        url: Option<String>,
        /// The file it is about, relative to the repository.
        path: Option<String>,
        /// 0-based.
        line: Option<u32>,
        /// A note of the team's Reviewer: whether the task waits for it.
        blocking: Option<bool>,
        thread: Option<TaskThreadStatus>,
        replies: Vec<TaskCommentReply>,
        /// The person wrote it there, so they can change and delete it.
        own: bool,
        liked: bool,
        /// It mentions the person.
        names_you: bool,
        state: TaskCommentState,
        /// When the person gave it to the team, and what they said with it.
        #[specta(type = Option<Num>)]
        sent_ms: Option<f64>,
        note: Option<String>,
        /// What the team does about it, in its own words.
        doing: Option<String>,
        /// The team says that what it asks is done.
        done: bool,
        /// The question to the person it led to.
        decision: Option<String>,
        /// Messages to the team about it. They show here, not in the conversation.
        requests: Vec<String>,
        draft: Option<TaskCommentDraft>,
        /// The team's draft while words of the person's are posted at once in its place. Clients
        /// don't show it.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[specta(skip)]
        kept: Option<TaskCommentDraft>,
    }
}
ipc! {
    /// What could not be read when a task's comments were read again.
    struct TaskCommentsRead { jira: Option<String>, pull_request: Option<String> }
}
ipc! {
    /// Everything the opened task shows.
    struct TaskDetail {
        card: TaskCard,
        goal: String,
        includes: Vec<String>,
        excludes: Vec<String>,
        /// What only the person can judge.
        person_judges: Vec<String>,
        may_touch: Vec<String>,
        must_not_touch: Vec<String>,
        checks: Vec<TaskCheck>,
        checks_locked: bool,
        people: Vec<Member>,
        messages: Vec<Message>,
        candidates: Vec<Candidate>,
        rounds: Vec<Round>,
        links: Vec<TaskLink>,
        grants: Vec<Grant>,
        decisions: Vec<Decision>,
        changes: Vec<LeadChange>,
        workspace: Workspace,
        /// What the person changed by hand for it.
        edits: Vec<ManualEdit>,
        landing: Option<Landing>,
        cleanup: Option<CleanupReceipt>,
        /// The full ticket; the card names only its key.
        ticket: Option<Ticket>,
        /// The proven checks of the integrated result.
        #[specta(type = Option<Num>)]
        time_ms: Option<f64>,
        /// What a task that changes nothing found out.
        #[serde(default)]
        findings: Option<String>,
        /// It can't be merged by itself.
        #[serde(default)]
        conflict: Option<MergeConflict>,
        /// Whoever has it does not answer.
        #[serde(default)]
        silence: Option<Silence>,
        /// The API flows that prove its checks.
        #[serde(default)]
        flows: Vec<TaskFlow>,
        /// What the work on it used; `None` before anything of it was recorded.
        #[serde(default)]
        usage: Option<TaskUse>,
        /// The person's review of somebody else's pull request; such a card is no work of the team.
        #[serde(default)]
        review: Option<PullRequestReview>,
        /// The last steps of whoever has it, or had it last, oldest first.
        #[serde(default)]
        steps: Vec<TaskStep>,
        /// What people and the team's Reviewer wrote about it, oldest first.
        #[serde(default)]
        comments: Vec<TaskComment>,
        /// The states it came through, oldest first; empty for a task older than this record.
        #[serde(default)]
        moves: Vec<TaskMove>,
        /// What it is for and where it stands, in words. `None` when nobody wrote it, or when it no
        /// longer fits.
        #[serde(default)]
        overview: Option<TaskOverview>,
        /// What the Committer made of the last hand-over.
        #[serde(default)]
        sheet: Option<CommitSheet>,
        /// Where its ticket was moved in Jira, oldest first.
        #[serde(default)]
        ticket_moves: Vec<TicketMove>,
        /// When its workspace was made.
        #[serde(default)]
        #[specta(type = Option<Num>)]
        workspace_ms: Option<f64>,
        /// Which repositories it needs, and why.
        #[serde(default)]
        brief: Option<Brief>,
        /// The tasks it was divided into, in the order they land.
        #[serde(default)]
        parts: Vec<u32>,
        /// What it left behind where it was moved from, oldest first.
        #[serde(default)]
        left: Vec<Left>,
        /// Of a story, and of each of its sub-tasks.
        #[serde(default)]
        story: Option<TaskStory>,
    }
}
ipc! {
    /// The approved designs a task builds.
    struct TaskStory {
        /// As it was when it was approved; `None` for "Other".
        feature: Option<StoryFeature>,
        approved_by: String,
        #[specta(type = Num)]
        approved_at_ms: f64,
        /// Of a sub-task only its own.
        designs: Vec<StoryDesign>,
    }
}
ipc! { struct StoryFeature { id: String, title: String } }
ipc! {
    struct StoryDesign {
        page: String,
        /// As it was when it was approved.
        title: String,
        /// Screens to build.
        screens: u32,
        /// The task that builds it: the story or a sub-task.
        task: u32,
        /// [`TaskCheck::id`] of its acceptance line in that task.
        check: Option<String>,
        /// Where that line stands.
        state: CheckState,
        /// `page/frame/state` to show; `None` when it has left Coming Next.
        picture: Option<String>,
        differences: u32,
    }
}
ipc! { enum TicketMover { You, Lead, Outside } }
ipc! {
    struct TicketMove {
        /// The status in Jira's own word; `None` when it was not known.
        from: Option<String>,
        to: String,
        by: TicketMover,
        /// Who it was, for a move outside.
        who: Option<String>,
        #[specta(type = Num)]
        at_ms: f64,
    }
}
ipc! {
    /// The sign before a line of an overview. `You`: it waits for the person. `Waits`: for something else.
    enum OverviewMark { None, Passed, Failed, You, Waits }
}
ipc! { enum OverviewTone { Shorter, Plainer, Detailed } }
ipc! { struct OverviewLine { mark: OverviewMark, text: String } }
ipc! {
    struct TaskOverview {
        lines: Vec<OverviewLine>,
        /// How the person asked for it to read.
        tone: Option<OverviewTone>,
        /// These are not the Lead's first words any more.
        reworded: bool,
        #[specta(type = Num)]
        at_ms: f64,
        /// The person's messages about it, which are in the task's conversation.
        asked: Vec<String>,
        /// One of them is not answered yet.
        pending: bool,
        can_undo: bool,
    }
}

// The Committer: what a hand-over changed, sorted into commits and what was left out
ipc! {
    /// `Asks`: a file waits for the person and stays out meanwhile. `HeldBack`: nothing goes on
    /// before they answer.
    enum CommitState { Sorting, Ready, Asks, HeldBack }
}
ipc! { enum CommitFileState { Added, Modified, Deleted, Renamed } }
ipc! {
    /// Why a file is in no commit. `Made`: the team made it while it worked. `Yours`: the person
    /// changed it by hand. `EitherWay`: it may belong to the task or not.
    enum LeftReason { Made, Generated, NotPartOfTask, Yours, Secret, EitherWay, TooLarge, OnlySpaces }
}
ipc! { enum LeftDecision { Included, LeftOut, Discarded, Moved } }
ipc! { enum SecretKind { FileName, PrivateKey, Token, Password, LooksRandom } }
ipc! {
    /// A secret in a file. The value itself is kept nowhere.
    struct SecretFound {
        /// 0-based.
        line: u32,
        /// At most its first four characters, then dots.
        masked: String,
        kind: SecretKind,
        /// The digest of the value, by which "Not a Secret" knows it again.
        print: String,
    }
}
ipc! {
    struct SheetFile {
        /// From the top of the repository.
        path: String,
        /// Its earlier name, when it was renamed.
        from: Option<String>,
        state: CommitFileState,
        added: u32,
        removed: u32,
    }
}
ipc! {
    struct LeftFile {
        file: SheetFile,
        reason: LeftReason,
        /// The reason in one short sentence.
        why: String,
        /// Whose change it is, where that is known.
        by: Option<String>,
        secrets: Vec<SecretFound>,
        /// What the person decided about it; `None` while they have not.
        decision: Option<LeftDecision>,
        can_discard: bool,
        /// The task it became.
        moved_to: Option<u32>,
    }
}
ipc! {
    struct SheetCommit {
        commit: String,
        subject: String,
        body: Option<String>,
        files: Vec<SheetFile>,
        pushed: bool,
    }
}
ipc! {
    struct CommitSheet {
        state: CommitState,
        /// The candidate it belongs to.
        candidate: Option<String>,
        commits: Vec<SheetCommit>,
        left: Vec<LeftFile>,
        /// Files that are not sorted yet.
        sorting: Vec<SheetFile>,
        /// Paths the Committer adds now.
        adding: Vec<String>,
        /// The open question that belongs to it ([`Decision::id`]).
        decision: Option<String>,
        note: Option<String>,
        /// The last move that can be taken back.
        undo: Option<String>,
        /// Pushed: its commits stay as they are.
        pushed: bool,
        #[specta(type = Num)]
        at_ms: f64,
    }
}
ipc! {
    /// One commit for each concern, or one for each hand-over.
    #[derive(Default)]
    enum CommitGroup { #[default] Concern, HandOver }
}
ipc! {
    /// `History`: as the last commits of the project are written.
    #[derive(Default)]
    enum CommitMessageStyle { #[default] History, Conventional, SubjectAndReason }
}
ipc! {
    #[derive(Default)]
    enum CommitLastLine { #[default] Nothing, SignedOff, CoAuthored }
}
ipc! {
    /// What the Committer keeps to.
    struct CommitRules {
        /// Patterns that are never in a commit.
        never: Vec<String>,
        larger_than_kb: u32,
        group: CommitGroup,
        message: CommitMessageStyle,
        last_line: CommitLastLine,
    }
}
impl Default for CommitRules {
    fn default() -> Self {
        Self {
            never: [".openidea/**", ".env*", "*.pem", "*.key", "test-results/**", "tmp/**"].map(String::from).to_vec(),
            larger_than_kb: 1024,
            group: CommitGroup::default(),
            message: CommitMessageStyle::default(),
            last_line: CommitLastLine::default(),
        }
    }
}
ipc! {
    /// Where the factory's own files are. A record that does not say it had them in the history; a
    /// new setup keeps them out.
    #[derive(Default)]
    enum OwnFiles { #[default] InHistory, KeptOut }
}
ipc! { struct PlannedCommit { id: String, subject: String, body: Option<String>, files: Vec<SheetFile> } }
ipc! {
    /// Why nobody sorted the person's own changes, so that they are one commit.
    enum CommitFallback { NotInstalled, NotSignedIn, NoAnswer }
}
ipc! {
    /// How the person's own changes would be committed.
    struct OwnCommitPlan {
        id: String,
        branch: String,
        /// The commit it was made on; on any other one it is refused.
        head: String,
        commits: Vec<PlannedCommit>,
        left: Vec<LeftFile>,
        note: Option<String>,
        #[serde(default)]
        fallback: Option<CommitFallback>,
        /// Set by the person for every commit, like the two below: `Name <mail>`. Else the configured user.
        #[serde(default)]
        author: Option<String>,
        /// A date as Git reads it, with its time zone.
        #[serde(default)]
        author_date: Option<String>,
        /// Only `false` leaves out the hooks that can refuse a commit.
        #[serde(default)]
        run_hooks: Option<bool>,
    }
}
ipc! { struct OwnCommitDone { branch: String, commits: Vec<String>, note: Option<String> } }
ipc! {
    /// One thing a member did for a task, and what the host recorded meanwhile.
    struct TaskStep {
        text: String,
        #[specta(type = Num)]
        started_ms: f64,
        #[specta(type = Option<Num>)]
        ended_ms: Option<f64>,
        /// How the recorded runs in it ended; absent while there are none.
        passed: Option<bool>,
        proof: Vec<Proof>,
    }
}
ipc! {
    /// An API flow of the project that proves checks of a task.
    struct TaskFlow {
        /// From the project's folder.
        file: String,
        /// Where it can be opened: in the task's workspace, else in the project.
        path: Option<IpcPath>,
        title: String,
        /// The checks it proves.
        checks: Vec<String>,
        /// As they ended on the current candidate; not run when nobody ran it on that.
        steps: Vec<TaskFlowStep>,
        run: Option<TaskFlowRun>,
    }
}
ipc! {
    struct TaskFlowStep {
        /// 0-based place among the requests of the file.
        request: u32,
        /// 0-based line of the request line.
        line: u32,
        title: String,
        method: String,
        /// As written, variables not substituted.
        url: String,
        state: CheckState,
        status: Option<u16>,
        #[specta(type = Option<Num>)]
        ms: Option<f64>,
    }
}
ipc! {
    /// The last recorded run of a flow.
    struct TaskFlowRun {
        /// The proof that holds all of it.
        digest: String,
        candidate: String,
        by: String,
        #[specta(type = Num)]
        at_ms: f64,
        env: Option<String>,
        passed: bool,
        #[specta(type = Num)]
        total_ms: f64,
        /// Of an earlier candidate: it says nothing about the current one.
        stale: bool,
        /// Where the debugger stops to see what went wrong.
        stop: Option<FlowStop>,
    }
}
ipc! {
    struct FlowStop {
        /// From the project's folder.
        path: String,
        /// 0-based.
        line: u32,
    }
}
ipc! {
    /// What landed meanwhile changed the same lines as the task.
    struct MergeConflict {
        /// The branch both have to be brought together with.
        branch: String,
        /// Empty when only the pull request says that it conflicts.
        files: Vec<String>,
        #[specta(type = Num)]
        at_ms: f64,
        /// The lines both changed.
        #[serde(default)]
        proof: Option<Proof>,
        /// The person was asked, or took it over; else the Builder brings them together.
        #[serde(default)]
        with_person: bool,
    }
}
ipc! {
    struct Silence {
        member: String,
        #[specta(type = Num)]
        since_ms: f64,
        /// Times it was started again since.
        restarts: u32,
    }
}
ipc! { enum WorkspaceState { None, Ready, Reclaimed, Unavailable } }
ipc! {
    #[serde(rename = "TaskWorkspace")]
    struct Workspace {
        state: WorkspaceState,
        path: Option<IpcPath>,
        branch: Option<String>,
        /// What a recreated workspace lacks, or why it can't be opened.
        note: Option<String>,
        /// Address or scene where the result runs.
        running: Option<String>,
        /// The branch that is checked out there, when it is not `branch`. Nothing is committed until the
        /// person has said which one is right.
        #[serde(default)]
        on: Option<String>,
    }
}
ipc! {
    struct Landing {
        version: u32,
        commit: String,
        branch: String,
        #[specta(type = Num)]
        at_ms: f64,
        candidate: String,
        /// The checks run again on the integrated result.
        rechecked: u32,
        suite_passed: Option<u32>,
        suite_total: Option<u32>,
        recovery_kept: bool,
        /// Commands that failed first and passed when they ran again on the same result.
        #[serde(default)]
        unsteady: Vec<String>,
        /// Checks that could not be run on the integrated result, and count for nothing.
        #[serde(default)]
        unchecked: Vec<Unchecked>,
        /// A build ran on the merged result and passed.
        #[serde(default)]
        built: bool,
    }
}
ipc! {
    struct Unchecked {
        /// The test, and what it checks.
        what: String,
        why: String,
    }
}

// ---------------------------------------------------------------------------------------------
// Access, decisions, the Lead's record

ipc! { enum GrantState { Waiting, Active, Used, Ended, Denied, Revoked, Escalated } }
ipc! {
    struct Grant {
        id: String,
        task: u32,
        by: String,
        /// "Edit", "Read", "Run", "Start a runner".
        action: String,
        target: String,
        why: String,
        /// "until handoff", "for this attempt".
        until: String,
        state: GrantState,
        #[specta(type = Num)]
        asked_ms: f64,
        #[specta(type = Option<Num>)]
        answered_ms: Option<f64>,
        #[specta(type = Option<Num>)]
        ended_ms: Option<f64>,
        answered_by: Option<String>,
        /// What the Lead changed or the safer route after a refusal.
        note: Option<String>,
        /// "1 file, +16 −4".
        used: Option<String>,
        revision: u32,
    }
}

ipc! { enum DecisionKind { Result, Protected, Limit, Plan, Choice, Publish, Stuck, Ticket, PullRequest,
/// Whether the team may work in a repository, asked once for each.
FirstWork,
/// Which repositories a ticket needs: its brief waits for the person.
Brief,
/// The work turned out to belong in another repository.
WrongRepository } }
ipc! { enum DecisionState { Waiting, Answered, Withdrawn } }
ipc! {
    struct DecisionOption {
        id: String,
        label: String,
        detail: Option<String>,
        recommended: bool,
    }
}
ipc! {
    /// A question only the person can settle. At three waiting ones nothing new starts;
    /// a brief does not count, it holds up its own ticket only.
    struct Decision {
        id: String,
        kind: DecisionKind,
        task: Option<u32>,
        question: String,
        recommendation: Option<String>,
        why: Option<String>,
        /// What changes and what it costs.
        impact: Vec<String>,
        options: Vec<DecisionOption>,
        proof: Vec<Proof>,
        /// A proposed change that is not applied, as a unified diff.
        diff: Option<String>,
        /// Tasks that wait for the answer.
        blocks: Vec<u32>,
        by: String,
        #[specta(type = Num)]
        asked_ms: f64,
        state: DecisionState,
        answer: Option<String>,
        #[specta(type = Option<Num>)]
        answered_ms: Option<f64>,
        /// An answer to an older revision is refused.
        revision: u32,
        /// The repository it is about; `None` is home.
        #[serde(default)]
        repository: Option<RepositoryId>,
        /// Where the build or the suite of a quick task failed.
        #[serde(default)]
        fault: Option<Fault>,
    }
}

ipc! {
    /// Something the Lead decided inside its delegation: a record with an Undo, never a question.
    struct LeadChange {
        id: String,
        task: Option<u32>,
        what: String,
        why: String,
        /// What would have sent it to the person.
        would_ask: Option<String>,
        /// The value before and after, for a change of the plan, the team or a limit.
        before: Option<String>,
        after: Option<String>,
        #[specta(type = Num)]
        at_ms: f64,
        undoable: bool,
        undone: bool,
        /// The person asked for exactly this: it was their decision, not the Lead's.
        #[serde(default)]
        asked: Option<AskedFor>,
        /// It moved this ticket in Jira.
        #[serde(default)]
        ticket: Option<TicketStep>,
    }
}
ipc! { struct TicketStep { key: String, from: String, to: String } }

ipc! {
    /// The Lead's rolling update, built from the record.
    struct Briefing {
        #[specta(type = Num)]
        at_ms: f64,
        #[specta(type = Num)]
        since_ms: f64,
        now: Vec<BriefLine>,
        since: Vec<BriefLine>,
        next: Vec<BriefLine>,
        watch: Vec<BriefLine>,
        needs_you: Vec<BriefLine>,
    }
}
ipc! { struct BriefLine { text: String, task: Option<u32>, message: Option<String>, #[specta(type = Option<Num>)] at_ms: Option<f64> } }
ipc! {
    /// What happened while the person was away.
    struct Recap {
        #[specta(type = Num)]
        from_ms: f64,
        #[specta(type = Num)]
        to_ms: f64,
        done: Vec<u32>,
        sent_back: Vec<u32>,
        #[specta(type = Option<Num>)]
        spent_usd: Option<f64>,
        #[specta(type = Num)]
        freed_bytes: f64,
        events: Vec<BriefLine>,
    }
}

ipc! {
    /// From when a standup tells: the last workday (Friday on a Monday), today, Monday, or two weeks ago.
    #[derive(Default)]
    enum StandupRange { #[default] LastWorkday, Today, Monday, TwoWeeks }
}
ipc! { enum StandupSectionId { Done, Moving, Held, Next } }
ipc! {
    /// Where a task of the standup is.
    enum StandupPlace {
        Released,
        /// Its result is an answer, not a change.
        Answered,
        Finished,
        Review,
        /// Its pull request goes round again.
        ChangesAsked,
        Testing,
        Building,
        /// It waits for the person.
        Question,
        SentBack,
        Stopped,
        NoBuilder,
        /// It comes after other tasks.
        After,
        /// Held for a reason its detail gives.
        Waits,
        Ready,
        Planned,
    }
}
ipc! { struct StandupPerson { name: String, label: String, role: Role } }
ipc! {
    /// Something to ask a person outside the team.
    struct StandupQuestion { who: String, text: String }
}
ipc! { struct StandupDiff { files: u32, added: u32, removed: u32 } }
ipc! {
    /// One task of the standup: what the record holds, with the Lead's sentences where they still fit.
    struct StandupItem {
        task: u32,
        /// Its column on the board; one that waits for the person is in the column it goes on from.
        state: TaskState,
        /// `ORD-719`.
        ticket: Option<String>,
        ticket_url: Option<String>,
        /// What it does for a user, in one sentence; the task's title without the Lead's.
        title: String,
        /// What happened, and why it is where it is.
        detail: Option<String>,
        place: StandupPlace,
        #[specta(type = Num)]
        place_ms: f64,
        version: Option<u32>,
        /// Times it was sent back.
        returns: u32,
        after: Vec<u32>,
        checks_total: u32,
        checks_passed: u32,
        checks_failed: u32,
        /// The API flows that prove it, when nothing else does and all of them pass.
        #[serde(default)]
        flows: u32,
        pull_request: Option<PullRequest>,
        diff: Option<StandupDiff>,
        /// The folder of its workspace.
        worktree: Option<String>,
        people: Vec<StandupPerson>,
        /// The question that waits for the person.
        decision: Option<String>,
        ask: Option<StandupQuestion>,
    }
}
ipc! {
    struct StandupSection {
        id: StandupSectionId,
        /// All of them; `items` may list only the first.
        total: u32,
        items: Vec<StandupItem>,
    }
}
ipc! {
    /// What the Lead answered to a question about the standup.
    struct StandupNote {
        id: String,
        task: Option<u32>,
        section: Option<StandupSectionId>,
        question: String,
        text: String,
        by: String,
        #[specta(type = Num)]
        at_ms: f64,
    }
}
ipc! {
    /// A question the Lead has not answered yet.
    struct StandupPending {
        message: String,
        task: Option<u32>,
        section: Option<StandupSectionId>,
        question: String,
        #[specta(type = Num)]
        at_ms: f64,
        /// Why there will be no answer.
        blocked: Option<String>,
    }
}
ipc! {
    /// How the person wants every standup to read.
    #[derive(Default)]
    struct StandupForm {
        /// Sections without the detail.
        short: Vec<StandupSectionId>,
        /// Sections that name who worked on each task.
        people: Vec<StandupSectionId>,
        /// What they asked for in words.
        wishes: Vec<String>,
    }
}
ipc! {
    struct Standup {
        /// `2026-12-22`.
        day: String,
        /// False for an earlier day, kept as it last was.
        today: bool,
        range: StandupRange,
        #[specta(type = Num)]
        since_ms: f64,
        #[specta(type = Num)]
        at_ms: f64,
        summary: String,
        /// When the Lead wrote the sentences in it; `None` when all of them come from the record.
        #[specta(type = Option<Num>)]
        written_ms: Option<f64>,
        /// Something moved since then.
        outdated: bool,
        /// The Lead was asked to write it and has not yet.
        writing: bool,
        sections: Vec<StandupSection>,
        notes: Vec<StandupNote>,
        pending: Vec<StandupPending>,
        form: StandupForm,
        /// Earlier days that are kept, newest first.
        days: Vec<String>,
    }
}

// ---------------------------------------------------------------------------------------------
// Limits

ipc! {
    struct Limits {
        #[specta(type = Option<Num>)]
        spend_usd: Option<f64>,
        cpu_cores: Option<u32>,
        #[specta(type = Option<Num>)]
        memory_gb: Option<f64>,
        #[specta(type = Option<Num>)]
        disk_gb: Option<f64>,
        builders: u32,
        testers: u32,
        /// Work stops here until the person renews it.
        #[specta(type = Option<Num>)]
        review_ms: Option<f64>,
        /// Tokens of a quick task: there its Builder stops and the person is asked.
        #[serde(default = "quick_tokens")]
        #[specta(type = Num)]
        quick_tokens: f64,
    }
}

pub(crate) fn quick_tokens() -> f64 {
    150_000.0
}

ipc! {
    struct Meter {
        #[specta(type = Num)]
        used: f64,
        /// In use plus what running work may still need; never below `used`.
        #[specta(type = Num)]
        reserved: f64,
        #[specta(type = Num)]
        peak: f64,
        #[specta(type = Option<Num>)]
        limit: Option<f64>,
        /// At the limit new starts wait in line. What runs is never stopped, so use can go past it.
        enforced: bool,
        /// The number is an estimate or "at least".
        estimate: bool,
    }
}
ipc! {
    struct Usage {
        spend_usd: Meter,
        cpu_cores: Meter,
        memory_gb: Meter,
        disk_gb: Meter,
        /// What was reclaimed and what waits, newest first.
        record: Vec<UsageRecord>,
        by_task: Vec<TaskCost>,
        days: Vec<UsageDay>,
        suggestion: Option<String>,
        /// What waits for room, first in line first.
        #[serde(default)]
        queue: Vec<WaitingStart>,
        /// Who uses the processor, the memory and the disk: the IDE, then every worktree.
        #[serde(default)]
        parts: Vec<UsagePart>,
        /// What the agents' accounts said about their plan.
        #[serde(default)]
        plans: Vec<PlanWindow>,
        /// When the processor and the memory were looked at.
        #[serde(default)]
        #[specta(type = Option<Num>)]
        read_ms: Option<f64>,
    }
}
ipc! {
    /// What the factory starts. `Task`: a planned task that a limit holds.
    enum StartKind { Task, Session, Check, Build, Server, Landing }
}
ipc! {
    /// What is known about why a start waits.
    #[derive(Default)]
    enum WaitingStartState {
        /// A limit, or a decision about one, holds it.
        #[default]
        Held,
        /// What is in use is being measured; no limit holds it yet.
        Looking,
        /// What is in use could not be measured, so a limit can't be kept.
        Unmeasured,
    }
}
ipc! {
    /// A start that waits in line until the limits have room for it.
    struct WaitingStart {
        kind: StartKind,
        task: Option<u32>,
        member: Option<String>,
        /// The command, where it is one.
        what: Option<String>,
        reason: HoldReason,
        text: String,
        #[specta(type = Num)]
        since_ms: f64,
        /// Names it for "Start Now".
        #[serde(default)]
        id: Option<String>,
        /// The person started it.
        #[serde(default)]
        yours: bool,
        /// The run configuration.
        #[serde(default)]
        config: Option<String>,
        /// Where it starts: the project's name, or the task as `#52`.
        #[serde(default)]
        place: Option<String>,
        /// Tells what `text` says in words.
        #[serde(default)]
        state: WaitingStartState,
    }
}
ipc! { enum UsagePlace { Ide, Main, Worktree } }
ipc! {
    /// What the IDE or one checkout of the project uses.
    struct UsagePart {
        place: UsagePlace,
        /// The folder's name.
        name: String,
        task: Option<u32>,
        /// Who works there.
        member: Option<String>,
        role: Option<Role>,
        #[specta(type = Num)]
        cpu_cores: f64,
        #[specta(type = Num)]
        memory_gb: f64,
        /// Unknown until its folder was measured.
        #[specta(type = Option<Num>)]
        disk_gb: Option<f64>,
        /// The share of `cpu_cores` and `memory_gb` the agents themselves take, with the helpers they
        /// started; the rest is the project's.
        #[serde(default)]
        #[specta(type = Option<Num>)]
        agents_cpu: Option<f64>,
        #[serde(default)]
        #[specta(type = Option<Num>)]
        agents_memory_gb: Option<f64>,
    }
}
ipc! {
    /// How much of a subscription's window is used, as the agent reported it.
    struct PlanWindow {
        provider: String,
        /// `five_hour`, `seven_day`…
        window: String,
        #[specta(type = Num)]
        used_percent: f64,
        #[specta(type = Option<Num>)]
        resets_ms: Option<f64>,
    }
}
ipc! { enum UsageKind { Wait, Cleanup, LimitReached, LimitChanged, Peak, Start } }
ipc! { struct UsageRecord { #[specta(type = Num)] at_ms: f64, kind: UsageKind, text: String, task: Option<u32>, #[specta(type = Option<Num>)] bytes: Option<f64> } }
ipc! { struct TaskCost { task: u32, title: String, #[specta(type = Option<Num>)] usd: Option<f64>, estimate: bool, done: bool } }
ipc! { struct UsageDay { day: String, #[specta(type = Num)] usd: f64, #[specta(type = Num)] peak_cpu: f64, #[specta(type = Num)] peak_memory_gb: f64, #[specta(type = Num)] peak_disk_gb: f64 } }
ipc! {
    struct CleanupReceipt {
        #[specta(type = Num)]
        at_ms: f64,
        #[specta(type = Num)]
        freed_bytes: f64,
        reclaimed: Vec<CleanupLine>,
        kept: Vec<CleanupLine>,
        left_alone: Vec<CleanupLine>,
        /// In a preview: what the choice to remove old saved files would free; `None` when there are none.
        #[serde(default)]
        #[specta(type = Option<Num>)]
        old_saved_bytes: Option<f64>,
    }
}
ipc! { struct CleanupLine { what: String, why: String, #[specta(type = Option<Num>)] bytes: Option<f64> } }

// What one task used ([`crate::usage`])
ipc! {
    /// `fresh`: read or written for the first time, so not from the cache.
    struct TokenUse { fresh: u32, cached: u32, output: u32 }
}
ipc! {
    /// The calls of one tool in one turn. `tokens` is estimated from what they returned.
    struct ToolUse {
        name: String,
        /// The MCP server it belongs to; `None` for the agent's own tools.
        server: Option<String>,
        calls: u32,
        failed: u32,
        #[specta(type = Num)]
        ms: f64,
        tokens: u32,
    }
}
ipc! {
    struct CallUse {
        name: String,
        server: Option<String>,
        #[specta(type = Num)]
        at_ms: f64,
        #[specta(type = Num)]
        ms: f64,
        /// The part of `ms` it waited for a permission.
        #[specta(type = Num)]
        wait_ms: f64,
        failed: bool,
    }
}
ipc! {
    struct TurnUse {
        number: u32,
        #[specta(type = Num)]
        started_ms: f64,
        /// `None` while it runs.
        #[specta(type = Option<Num>)]
        ended_ms: Option<f64>,
        /// Where the task was then.
        state: TaskState,
        /// The task had been sent back before.
        again: bool,
        /// `None` while it runs, and when the agent doesn't report them.
        tokens: Option<TokenUse>,
        /// `None` when no cost was reported for it.
        #[specta(type = Option<Num>)]
        cost_usd: Option<f64>,
        #[specta(type = Num)]
        model_ms: f64,
        #[specta(type = Num)]
        tool_ms: f64,
        #[specta(type = Num)]
        wait_ms: f64,
        tools: Vec<ToolUse>,
        /// The calls one by one, for the trace.
        calls: Vec<CallUse>,
        /// Calls that are only in `tools` now, to keep the record small.
        left_out: u32,
    }
}
ipc! { enum ContextPart { System, Servers, Memory, Conversation } }
ipc! { struct ContextShare { part: ContextPart, tokens: u32 } }
ipc! {
    /// What is in the context window of a session.
    struct ContextUse {
        used: u32,
        size: u32,
        /// Empty when the agent doesn't say what fills it.
        parts: Vec<ContextShare>,
        /// The conversation is shortened at this many tokens.
        compact_at: Option<u32>,
    }
}
ipc! { enum LoadedKind { Server, Skill, Memory, Plugin } }
ipc! {
    /// Something a session started with. `tokens` is what it adds to every turn, estimated.
    struct LoadedUse {
        kind: LoadedKind,
        name: String,
        used: bool,
        tokens: u32,
        /// The IDE's own server: it carries the board's tools and stays on.
        builtin: bool,
    }
}
ipc! {
    /// One session of a member on the task.
    struct SessionUse {
        session: String,
        member: String,
        role: Role,
        provider: String,
        model: Option<String>,
        turns: Vec<TurnUse>,
        context: Option<ContextUse>,
        loaded: Vec<LoadedUse>,
    }
}
ipc! {
    /// What the processes and the worktree of the task take on this computer, now and at most.
    struct TaskMachine {
        #[specta(type = Num)]
        cores: f64,
        #[specta(type = Num)]
        cores_peak: f64,
        #[specta(type = Num)]
        memory_gb: f64,
        #[specta(type = Num)]
        memory_peak_gb: f64,
        #[specta(type = Num)]
        disk_gb: f64,
        #[specta(type = Num)]
        disk_peak_gb: f64,
    }
}
ipc! {
    struct TaskUse {
        sessions: Vec<SessionUse>,
        machine: Option<TaskMachine>,
        /// MCP servers its agents work without, by name.
        servers_off: Vec<String>,
        #[specta(type = Option<Num>)]
        started_ms: Option<f64>,
        #[specta(type = Option<Num>)]
        done_ms: Option<f64>,
        #[specta(type = Option<Num>)]
        cost_usd: Option<f64>,
        /// Some of the work reported no cost.
        at_least: bool,
    }
}

// ---------------------------------------------------------------------------------------------
// Project, host and policy

ipc! { enum HostKind { ThisComputer, Server } }
ipc! {
    /// What a machine has; a limit above it would hold nothing. `None`: it could not be read.
    struct HostSize {
        cores: Option<u32>,
        #[specta(type = Option<Num>)]
        memory_gb: Option<f64>,
        /// The whole disk the project is on.
        #[specta(type = Option<Num>)]
        disk_gb: Option<f64>,
    }
}
ipc! {
    struct FactoryHost {
        kind: HostKind,
        /// `atlas`, or this computer's name.
        name: String,
        connected: bool,
        /// When this client's copy was read.
        #[specta(type = Num)]
        as_of_ms: f64,
        /// The system itself caps what runs, so nothing goes past a limit. Everywhere else a limit
        /// only holds new starts.
        enforces_limits: bool,
        note: Option<String>,
        /// Why members are not held in a sandbox here; `None` when they are.
        #[serde(default)]
        uncontained: Option<String>,
        /// `None` for a machine that nothing asked yet.
        #[serde(default)]
        machine: Option<HostSize>,
    }
}
ipc! {
    /// What the owner hands to the Lead.
    struct Delegation {
        goal: String,
        may_change: Vec<String>,
        by_request: Vec<String>,
        protected: Vec<String>,
        /// Actions that always come to the person.
        always_ask: Vec<String>,
        /// Finished work lands by itself after a Tester passes it.
        auto_land: bool,
        /// The branch versions land on.
        branch: String,
        lead_may_add_tasks: bool,
        lead_may_add_specialists: bool,
        #[serde(default)]
        landing: LandingMode,
        #[serde(default)]
        commit: CommitRules,
        #[serde(default)]
        own_files: OwnFiles,
        /// Where the files about the repositories are ([`crate::network::files`]). Out of the history
        /// until the person chooses otherwise.
        #[serde(default = "kept_out")]
        knowledge_files: OwnFiles,
        /// The steps of a new task. One that was made keeps its own.
        #[serde(default)]
        steps: WorkSteps,
    }
}

pub(crate) fn kept_out() -> OwnFiles {
    OwnFiles::KeptOut
}

/// What decided a factory's kind.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum KindFrom {
    /// It was read from this file, relative to the project.
    File { path: String },
    /// The person chose it.
    Person,
}

/// How finished work lands.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum LandingMode {
    /// The factory merges it into [`Delegation::branch`] here.
    #[default]
    Merge,
    /// Each task is for an existing ticket, which the Lead finds. Its branch is pushed and a pull request opened once
    /// the person agrees; it lands when the pull request is merged. `target`: the repository's
    /// default branch when `None`.
    PullRequest { target: Option<String> },
}
ipc! {
    struct RoleSetup {
        role: Role,
        count: u32,
        provider: String,
        model: Option<String>,
        effort: Option<String>,
        /// Used when the first one is unavailable, in order.
        fallback: Vec<String>,
        /// "Always on", "When there is work", "When asked".
        when: String,
        responsibility: String,
        tools: Vec<String>,
    }
}
ipc! {
    /// A role whose model this account is not allowed to use, as a start of it has shown.
    struct ModelTrouble {
        role: Role,
        /// As the team names it.
        model: String,
        /// What the role works on meanwhile; `None` when it has no other model, and it waits for one.
        instead: Option<String>,
        #[specta(type = Num)]
        since_ms: f64,
    }
}
ipc! {
    /// `Family`: the newest of the same family there is. `Fallback`: the role's own next model.
    enum ModelPickReason { Family, Fallback, Newest }
}
ipc! {
    /// A role of a new team that got another model because the account does not have the usual one.
    struct ModelPick { role: Role, wanted: String, model: String, why: ModelPickReason }
}
ipc! { enum StageState { Done, Now, Later } }
ipc! { struct Stage { id: String, title: String, state: StageState } }

ipc! {
    /// What a kind of software supplies. The factory itself knows nothing else about it.
    struct FactoryKind {
        /// `web`, `game`, `service`…
        id: String,
        title: String,
        /// The editor tab where the result runs (`browser`, `game`, `http`).
        surface: String,
        /// That tab's name.
        surface_title: String,
        /// "In the app", "In the game".
        product_word: String,
        /// "Tester", "Playtester".
        tester_word: String,
        stages: Vec<String>,
        /// How a check is proven: `visit`, `play`, `flow`, `tests`.
        prover: String,
        /// Whether a comment can be pinned on the running result.
        pins: bool,
        /// The runners the proof needs.
        runners: Vec<String>,
    }
}

ipc! {
    struct Version {
        /// One count for the whole factory, whichever repository it landed in.
        number: u32,
        task: Option<u32>,
        title: String,
        commit: String,
        #[specta(type = Num)]
        at_ms: f64,
        /// The newest of its repository.
        current: bool,
        /// A copy that runs without a rebuild is kept.
        playable: bool,
        /// Set when it restored an earlier one.
        restores: Option<u32>,
        /// Later versions that build on it.
        needed_by: Vec<u32>,
        /// The repository it landed in; `None` is home.
        #[serde(default)]
        repository: Option<RepositoryId>,
    }
}

// ---------------------------------------------------------------------------------------------
// Repositories ([`crate::repositories`])

ipc! {
    /// How far the team may work in a repository. `Asked`: the person has the question. `Preparing`:
    /// they agreed, and its folder is made ready.
    enum RepositoryWork { ReadOnly, Asked, Preparing, Works, Stopped }
}
ipc! {
    /// How the team works in one repository.
    struct Terms {
        /// The branch work starts from and lands on.
        branch: String,
        landing: LandingMode,
        commit: CommitRules,
        /// `None` for home, whose commands are in `factory.toml`.
        build: Option<String>,
        tests: Option<String>,
        /// At most this many at once here, within the limits of the machine.
        builders: u32,
        testers: u32,
    }
}
ipc! {
    /// A repository beside home, as the record keeps it.
    struct RepositoryRecord {
        id: RepositoryId,
        /// As the Git host writes it.
        name: String,
        /// Without a user name or a token.
        remote: Option<String>,
        /// The main checkout work is done from; `None` until there is one.
        root: Option<IpcPath>,
        /// The factory cloned it. The person's own folder is never removed or moved to another branch.
        cloned: bool,
        work: RepositoryWork,
        terms: Terms,
        /// Who reviews its pull requests, as the Git host asks.
        reviewers: Vec<String>,
        tried: Vec<TriedCommand>,
        /// Why it can't be prepared or read now.
        trouble: Option<String>,
        #[specta(type = Num)]
        added_ms: f64,
        #[specta(type = Option<Num>)]
        approved_ms: Option<f64>,
        revision: u32,
    }
}
/// Whether finished work can land in a repository, as the newest look found it.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum RepositoryLanding {
    /// Nobody has looked yet.
    #[default]
    Unknown,
    /// Only for home: the factory merges it here.
    Merge,
    /// `provider` as in [`PullRequest::provider`].
    PullRequest { provider: String },
    /// It can only be read.
    Nowhere { why: String },
}
/// What the host does now to make a repository ready.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum PrepareStep {
    Cloning,
    Fetching,
    /// The command as it is in the terms.
    Trying {
        command: String,
    },
}
ipc! {
    /// A repository as the window shows it.
    struct RepositorySummary {
        /// [`HOME`] for home.
        id: RepositoryId,
        name: String,
        home: bool,
        /// `Works` for home.
        work: RepositoryWork,
        /// This and `worktrees` are filled in by the host.
        root: Option<IpcPath>,
        worktrees: Option<IpcPath>,
        terms: Terms,
        reviewers: Vec<String>,
        remote: Option<String>,
        web_url: Option<String>,
        /// Whether finished work can land there.
        landing: RepositoryLanding,
        /// While it is being prepared, once the host has begun.
        step: Option<PrepareStep>,
        tried: Vec<TriedCommand>,
        trouble: Option<String>,
        /// At work here now.
        builders_now: u32,
        testers_now: u32,
        /// The factory cloned it; else it is the person's folder.
        cloned: bool,
        revision: u32,
    }
}
ipc! {
    /// Who is at work on this machine: in this factory, and in the others that are open.
    #[derive(Default)]
    struct MachinePlaces { builders: u32, testers: u32, builders_elsewhere: u32, testers_elsewhere: u32 }
}

ipc! {
    /// New terms for one repository; `revision` is the one that was read.
    struct TermsChange { repository: RepositoryId, terms: Terms, revision: u32 }
}
/// Where a repository is that the person adds.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum RepositorySource {
    /// A folder on the computer the factory runs on.
    Folder {
        path: IpcPath,
    },
    Address {
        url: String,
    },
}

ipc! { enum ExternalMode { None, Inspect } }

ipc! {
    /// The whole factory as the window shows it; read again after `IdeEvent::FactoryChanged`.
    struct FactorySnapshot {
        project_id: String,
        title: String,
        revision: u32,
        kind: FactoryKind,
        /// What decided the kind; `None` where nothing says it.
        #[serde(default)]
        kind_from: Option<KindFrom>,
        /// Play tests of unfinished work that a kind without play tests would have proven anew.
        #[serde(default)]
        open_play_tests: u32,
        host: FactoryHost,
        /// Another tool (Quipu) stays in charge: the board only reads.
        external: ExternalMode,
        paused: bool,
        paused_reason: Option<String>,
        stages: Vec<Stage>,
        flow: Flow,
        columns: Vec<ColumnState>,
        cards: Vec<TaskCard>,
        set_aside: Vec<TaskCard>,
        members: Vec<Member>,
        decisions: Vec<Decision>,
        briefing: Briefing,
        /// Updates before the current one, newest first.
        earlier_briefings: Vec<Briefing>,
        /// Set on the first look after a longer time away.
        recap: Option<Recap>,
        delegation: Delegation,
        team: Vec<RoleSetup>,
        limits: Limits,
        usage: Usage,
        versions: Vec<Version>,
        plan: Plan,
        /// Set after a restart until the person dismisses it.
        resumed: Option<ResumeReport>,
        /// The talk with the Lead and what it told about tasks, newest last.
        lead_talk: Vec<Message>,
        sources: Vec<Source>,
        grants: Vec<Grant>,
        /// Hand edits that belong to no task yet.
        unassigned: Vec<ManualEdit>,
        /// What the team remembers, newest first.
        #[serde(default)]
        lessons: Vec<Lesson>,
        /// Set when the project's Jira tickets stand on the board.
        #[serde(default)]
        outside: Option<OutsideReading>,
        /// What the Lead wrote down about Jira tickets.
        #[serde(default)]
        tickets: Vec<TicketNotes>,
        /// Suggestions and proposed rules that wait in Health.
        #[serde(default)]
        health_waiting: u32,
        /// Designs with options that wait for the person.
        #[serde(default)]
        designs_waiting: u32,
        #[serde(default)]
        rules_in_effect: u32,
        /// When the factory was started; `None` for one that is older than this record.
        #[serde(default)]
        #[specta(type = Option<Num>)]
        started_ms: Option<f64>,
        /// Nothing is finished and nothing left the project yet.
        #[serde(default)]
        start_can_be_undone: bool,
        /// Roles whose model the account does not allow, in the team's order.
        #[serde(default)]
        model_trouble: Vec<ModelTrouble>,
        /// Home first. Empty while home is the only one.
        #[serde(default)]
        repositories: Vec<RepositorySummary>,
        #[serde(default)]
        machine: MachinePlaces,
        #[serde(default)]
        network: NetworkNow,
    }
}
ipc! {
    /// The host's regular look at Jira and the pull requests. It is not part of the record.
    struct OutsideReading {
        reading: bool,
        /// When it last worked; `None` before the first time.
        #[specta(type = Option<Num>)]
        last_ms: Option<f64>,
        /// Why the last look did not work.
        problem: Option<String>,
    }
}
ipc! {
    struct Plan {
        /// Grows with every edit; an edit of an older one is refused.
        revision: u32,
        outcome: String,
        summary: String,
        first_working: String,
        riskiest: String,
        in_scope: Vec<String>,
        later: Vec<String>,
        out_of_scope: Vec<String>,
        /// `plan.md` as approved.
        text: String,
        changes: Vec<LeadChange>,
        #[specta(type = Option<Num>)]
        approved_ms: Option<f64>,
        /// Everything in scope is delivered, as the record shows. An edit of the plan opens it again.
        #[serde(default)]
        met: Option<GoalMet>,
        /// What somebody using the product would run into, oldest first.
        #[serde(default)]
        defects: Vec<GoalDefect>,
    }
}
ipc! { enum DefectState { Open, Fixed, Waived } }
ipc! {
    /// Something a person using the product would notice. One against a line of the goal keeps the
    /// goal open until it is fixed or the person lets it be.
    struct GoalDefect {
        id: String,
        /// The line of the goal it breaks; `None` for an extra, which never holds anything up.
        line: Option<String>,
        what: String,
        expected: Option<String>,
        /// The task it was found in.
        task: Option<u32>,
        by: String,
        #[specta(type = Num)]
        at_ms: f64,
        state: DefectState,
        /// The task that repairs it.
        fix: Option<u32>,
        /// Why the person let it be.
        note: Option<String>,
    }
}
ipc! {
    /// One line of the plan's scope and the finished tasks that deliver it.
    struct GoalItem { text: String, tasks: Vec<u32>, note: Option<String> }
}
ipc! {
    struct GoalMet {
        #[specta(type = Num)]
        at_ms: f64,
        by: String,
        note: String,
        /// The version that was tried as a whole.
        version: Option<u32>,
        items: Vec<GoalItem>,
    }
}
ipc! {
    /// What the team learned from work that came back, told to whoever does similar work.
    struct Lesson {
        id: String,
        text: String,
        why: String,
        /// Where it applies; everywhere when empty.
        paths: Vec<String>,
        /// The task it comes from.
        task: Option<u32>,
        /// Who wrote it: a member, or `Factory` when it was drawn from the record.
        by: String,
        #[specta(type = Num)]
        at_ms: f64,
        /// Tasks whose Builder was told.
        given: Vec<u32>,
        /// Those of them that came back all the same.
        came_back: Vec<u32>,
        /// Not told any more: it did not help, or somebody took it back.
        retired: bool,
    }
}
ipc! {
    struct ManualEdit {
        id: String,
        files: Vec<String>,
        added: u32,
        removed: u32,
        #[specta(type = Num)]
        at_ms: f64,
        worktree: IpcPath,
        /// The task it was filed under; `None` while it is a draft.
        task: Option<u32>,
        suggestion: Option<u32>,
    }
}

ipc! { struct ResumeLine { task: u32, title: String, member: String, saved: String, cut_off: String, resumed_at: String } }
ipc! {
    struct ResumeReport {
        #[specta(type = Num)]
        down_ms: f64,
        #[specta(type = Num)]
        up_ms: f64,
        reason: String,
        tasks: Vec<ResumeLine>,
        kept: Vec<String>,
        redone: Vec<String>,
        held: Vec<u32>,
    }
}

// ---------------------------------------------------------------------------------------------
// Setup: a new project and an existing one

ipc! { enum SourceState { Waiting, Reading, Done, Skipped, NotSignedIn, Failed } }
ipc! {
    /// Something the factory reads and never writes: commits, sessions, GitHub, Jira…
    struct Source {
        id: String,
        title: String,
        detail: String,
        state: SourceState,
        read: u32,
        total: Option<u32>,
        #[specta(type = Option<Num>)]
        last_ms: Option<f64>,
        /// What changed there since, and what the Lead did about it.
        changes: Vec<BriefLine>,
    }
}
ipc! { enum FoundState { ToDo, Started, Delivered, Verified } }
ipc! { enum CorrectionKind { Merge, Split, Who, Attach, Drop } }
ipc! {
    /// A card worked out from the project's history.
    struct FoundTask {
        id: String,
        title: String,
        size: TaskSize,
        priority: TaskPriority,
        state: FoundState,
        /// Where it came from, in words.
        origin: String,
        who: String,
        sources: Vec<ExternalRef>,
        commits: Vec<String>,
        checks: Vec<String>,
        /// The history is incomplete.
        partial: bool,
        accepted: bool,
        /// Whose it is after the start.
        #[serde(default)]
        whose: FoundWhose,
        #[serde(default = "planned")]
        column: TaskState,
        /// Why the Lead would start with it, or leaves it, in one sentence.
        #[serde(default)]
        reason: Option<String>,
        /// Its place in the Lead's plan.
        #[serde(default)]
        order: Option<u32>,
        /// What the person did for it so far.
        #[serde(default)]
        work: Option<OwnWork>,
        /// Its ticket.
        #[serde(default)]
        key: Option<String>,
        /// The ticket's status in the tracker's own word.
        #[serde(default)]
        status: Option<String>,
        #[serde(default)]
        assignee: Option<String>,
        /// Checks the Lead drafted.
        #[serde(default)]
        drafted: Vec<String>,
        /// Where it came from, one by one.
        #[serde(default)]
        evidence: Vec<FoundEvidence>,
        /// The number its card gets at the start.
        #[serde(default)]
        number: Option<u32>,
    }
}
fn planned() -> TaskState {
    TaskState::Planned
}
ipc! {
    #[derive(Default)]
    enum FoundWhose { Team, #[default] You, Other }
}
ipc! { enum EvidenceKind { Ticket, Branch, Commit, PullRequest, Conversation, Document, File, Comment } }
ipc! {
    struct FoundEvidence {
        id: String,
        kind: EvidenceKind,
        text: String,
        /// "6 commits", "same files".
        meta: Option<String>,
        url: Option<String>,
    }
}
ipc! { enum TryState { NotTried, Trying, Passed, Failed, CanNotRun } }
ipc! { struct FailingTest { name: String, why: Option<String> } }
ipc! {
    struct MissingTool {
        /// ".NET 9".
        name: String,
        /// What the command said.
        said: String,
        /// The command that installs it.
        install: Option<String>,
    }
}
ipc! {
    /// The project's build or test command, and how it went in a copy of the project.
    struct TriedCommand {
        command: Option<String>,
        /// Where it was found.
        from: Option<String>,
        state: TryState,
        #[specta(type = Option<Num>)]
        ms: Option<f64>,
        passed: Option<u32>,
        total: Option<u32>,
        failing: Vec<FailingTest>,
        missing: Option<MissingTool>,
        note: Option<String>,
    }
}
ipc! {
    /// A file the team keeps to: instructions, a list of plans, a skill.
    struct FollowedFile {
        path: String,
        lines: Option<u32>,
        /// Open points in it.
        items: Option<u32>,
        skill: bool,
    }
}
ipc! {
    /// A folder with work that is not committed.
    struct LeftFolder {
        path: String,
        uncommitted: u32,
        /// The project's own folder.
        here: bool,
    }
}
ipc! {
    struct TicketCounts {
        tracker: String,
        mine: u32,
        others: u32,
        pull_requests: u32,
        read: u32,
        total: Option<u32>,
    }
}
ipc! { enum GitState { Ready, NoRepository, NoCommit } }
ipc! {
    /// What was found out about the project itself.
    struct SetupFacts {
        build: TriedCommand,
        tests: TriedCommand,
        /// Run configurations.
        runs: Vec<String>,
        follows: Vec<FollowedFile>,
        tickets: Vec<TicketCounts>,
        left: Vec<LeftFolder>,
        old_branches: u32,
        git: GitState,
        commits_read: u32,
        /// Where the factory's branch was chosen from; `None` until the branches are read.
        #[serde(default)]
        branch: Option<SetupBranch>,
    }
}
ipc! {
    /// The branches the factory may work from; the chosen one is [`Delegation::branch`].
    struct SetupBranch {
        /// The main one.
        main: String,
        /// The one the person works on.
        here: String,
        /// Commits it has that the chosen one has not, or the main one when it is the chosen one;
        /// 0 also while that is not counted.
        ahead: u32,
    }
}
ipc! {
    /// A line of the talk with the Lead before the start.
    struct SetupLine {
        id: String,
        who: String,
        text: String,
        #[specta(type = Num)]
        at_ms: f64,
        /// Answers to choose from.
        options: Vec<String>,
        /// The [`SetupQuestion`] it asks.
        question: Option<String>,
        answered: bool,
        /// Its answer is being written.
        pending: bool,
    }
}
ipc! {
    /// A quick look at a project before anything is read.
    struct SetupLook {
        stacks: Vec<String>,
        /// Branches with commits the project's branch does not have.
        branches: u32,
        trackers: Vec<String>,
        trackers_signed_in: bool,
        agent: Option<String>,
        agent_installed: bool,
        /// The command that installs it.
        agent_install: Option<String>,
        git: GitState,
        first_commit_files: u32,
        /// What a first commit would leave out.
        left_out: Vec<String>,
        /// The machine the project is on, when it is not this one.
        host: Option<String>,
        can_open_pull_requests: bool,
    }
}
ipc! {
    struct FirstCommitFile {
        path: String,
        folder: bool,
        wanted: bool,
        /// Why it is not.
        why: Option<String>,
    }
}
ipc! { enum StartUndoKind { Folder, Copies, Messages, Record } }
ipc! { struct StartUndoLine { kind: StartUndoKind, text: String, meta: Option<String> } }
ipc! {
    /// What Undo the Start would remove and leave.
    struct StartUndo {
        possible: bool,
        why_not: Option<String>,
        removes: Vec<StartUndoLine>,
        stays: Vec<StartUndoLine>,
        /// Files the person changed, which stay.
        kept_files: Vec<String>,
    }
}
ipc! {
    struct Correction {
        id: String,
        kind: CorrectionKind,
        /// Found tasks it is about.
        tasks: Vec<String>,
        question: String,
        evidence: Vec<String>,
        /// An answer is needed before activation.
        required: bool,
        /// `true` applied, `false` kept as it is, `None` open.
        answer: Option<bool>,
        /// The person can't tell: the Lead finds out after the start.
        unsure: bool,
    }
}
ipc! { struct SetupQuestion { id: String, question: String, options: Vec<String>, answer: u32, note: Option<String> } }
ipc! { struct SetupFile { path: String, text: String, exists: bool } }
ipc! {
    /// The one review before a factory starts. Nothing is written until it is accepted.
    struct Setup {
        id: String,
        /// Changes with every correction; accepting an older one is refused.
        revision: u32,
        /// The new project's sentence; `None` for an existing project.
        idea: Option<String>,
        reading: bool,
        sources: Vec<Source>,
        found: Vec<FoundTask>,
        corrections: Vec<Correction>,
        questions: Vec<SetupQuestion>,
        kind: FactoryKind,
        #[serde(default)]
        kind_from: Option<KindFrom>,
        host: FactoryHost,
        plan: Plan,
        delegation: Delegation,
        team: Vec<RoleSetup>,
        limits: Limits,
        files: Vec<SetupFile>,
        skills: Vec<Skill>,
        /// Worktrees with uncommitted work, which the factory leaves alone.
        untouched: Vec<CleanupLine>,
        /// Another tool already runs this project.
        external: ExternalMode,
        error: Option<String>,
        #[serde(default)]
        facts: Option<SetupFacts>,
        #[serde(default)]
        talk: Vec<SetupLine>,
        /// The person stopped the reading.
        #[serde(default)]
        stopped: bool,
        /// Set once the factory was started from it: from then on it is only read.
        #[serde(default)]
        #[specta(type = Option<Num>)]
        accepted_ms: Option<f64>,
        /// "Jira tickets, 14 of 31".
        #[serde(default)]
        progress: Option<String>,
        /// 0–1 of the reading.
        #[serde(default)]
        #[specta(type = Option<Num>)]
        share: Option<f64>,
        /// Roles that got another model than usual, as far as the account's models are known.
        #[serde(default)]
        model_picks: Vec<ModelPick>,
        #[serde(default)]
        design: SetupDesign,
    }
}
ipc! {
    /// How the Built side of the design book is filled, and the project's command when it has one.
    #[derive(Default)]
    struct SetupDesign { by: DesignBuiltBy, capture: Option<String> }
}

// ---------------------------------------------------------------------------------------------
// Memory, retrospective, skills

ipc! {
    struct MemoryQuery {
        text: String,
        task: Option<u32>,
        person: Option<String>,
        #[specta(type = Option<Num>)]
        since_ms: Option<f64>,
        #[specta(type = Option<Num>)]
        until_ms: Option<f64>,
        version: Option<u32>,
    }
}
ipc! { enum MemoryKind { Message, Transcript, Diff, Run, Version, Decision, Design } }
ipc! {
    struct MemoryHit {
        id: String,
        kind: MemoryKind,
        /// The text around the match.
        text: String,
        who: Option<String>,
        task: Option<u32>,
        task_title: Option<String>,
        #[specta(type = Num)]
        at_ms: f64,
        message: Option<String>,
        /// Part of this history is missing.
        partial: bool,
        /// Why it matched: "In the text", "Changes PayFooter.tsx".
        why: Vec<String>,
    }
}
ipc! { enum RetroSpan { Building, Testing, WaitingForTester, WaitingForYou, BuildingAgain } }
ipc! {
    struct RetroTime {
        what: String,
        #[specta(type = Num)]
        ms: f64,
        /// What `what` says, as a value.
        #[serde(default)]
        span: Option<RetroSpan>,
    }
}
ipc! {
    /// Something that came out after the work was done, and the task that repaired it.
    struct RetroFound { text: String, task: Option<u32>, fixed_by: Option<u32> }
}
ipc! {
    struct RetroModel {
        work: String,
        model: String,
        tasks: Vec<u32>,
        sent_back: u32,
        /// `None` when a part of it was never reported.
        #[specta(type = Option<Num>)]
        cost_usd: Option<f64>,
        #[serde(default)]
        size: Option<TaskSize>,
        /// What was reported, when a part of it was not.
        #[serde(default)]
        #[specta(type = Option<Num>)]
        at_least_usd: Option<f64>,
    }
}
ipc! { struct RetroProposal { id: String, title: String, why: String, from: Vec<u32>, approved: Option<bool>, effect: Option<String> } }
ipc! {
    struct Retro {
        id: String,
        title: String,
        #[specta(type = Num)]
        from_ms: f64,
        #[specta(type = Num)]
        to_ms: f64,
        asked_by: String,
        done: u32,
        time: Vec<RetroTime>,
        returns: Vec<BriefLine>,
        found_late: Vec<BriefLine>,
        models: Vec<RetroModel>,
        proposals: Vec<RetroProposal>,
        earlier: Vec<RetroProposal>,
        costs: Vec<TaskCost>,
        limits_hit: Vec<BriefLine>,
        access: Vec<BriefLine>,
        #[serde(default)]
        late: Vec<RetroFound>,
        /// How many tasks it looked at.
        #[serde(default)]
        looked_at: Option<u32>,
    }
}
ipc! {
    /// Which one setting a suggestion changes.
    enum HealthFixKind { Check, Rule, Member, Access, Skill, Ignore }
}
ipc! {
    /// `Refuse`: not again for a month. `PutOff`: again in a week, or when it is brought back.
    enum SuggestionAnswer { Accept, Refuse, PutOff, BringBack }
}
ipc! {
    /// One line of what the record says. `ms`: how long, where the lines are compared.
    struct HealthEvidence {
        text: String,
        task: Option<u32>,
        #[specta(type = Num)]
        at_ms: f64,
        failed: bool,
        #[specta(type = Option<Num>)]
        ms: Option<f64>,
    }
}
/// What a suggestion is about, in values: the window says it in the language of the person. Texts
/// in it are as the record has them.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum HealthAbout {
    /// `check` failed in one task after another; `said`: how it was put at most length. `known`:
    /// they had the check already, and it is said before the work begins instead.
    SameFailure {
        check: String,
        said: String,
        paths: Vec<String>,
        known: bool,
    },
    /// `skill`: all of them worked with it and none of the `passed` that passed at once.
    SentBack {
        skill: Option<String>,
        passed: u32,
    },
    /// How often an agent fell silent and got stuck. `last`: the task to read how it went on,
    /// where they mostly got stuck.
    Stopped {
        silent: u32,
        stuck: u32,
        last: Option<u32>,
    },
    /// Work waits for one of the `count` of `role`: on `days` days `most` tasks at once.
    Waiting {
        role: Role,
        count: u32,
        days: u32,
        most: u32,
    },
    /// The person always allows it.
    Asked {
        role: Role,
        action: String,
        target: String,
    },
    /// It is always declined.
    Refused {
        action: String,
        target: String,
    },
    Tool {
        what: String,
    },
    /// The Committer left files like this out `times` times.
    LeftOut {
        pattern: String,
        times: u32,
    },
}
ipc! {
    /// Something that keeps happening, and the one change that could end it.
    struct HealthSuggestion {
        id: String,
        about: HealthAbout,
        fix: HealthFixKind,
        /// How often it happened, the first time at `since_ms`.
        times: u32,
        #[specta(type = Num)]
        since_ms: f64,
        /// How long it took on average, where it is about waiting.
        #[specta(type = Option<Num>)]
        average_ms: Option<f64>,
        tasks: Vec<u32>,
        evidence: Vec<HealthEvidence>,
        /// What the evidence is a part of: tasks, or requests and how many of them were allowed.
        counted: HealthMeasure,
        /// What agents are told after a yes, word for word, where that is the change.
        told: Option<String>,
        /// When the person put it off.
        #[specta(type = Option<Num>)]
        put_off_ms: Option<f64>,
    }
}
ipc! {
    /// `hits` of `of`; with `ms` it is an average over `of`.
    struct HealthMeasure {
        hits: u32,
        of: u32,
        #[specta(type = Option<Num>)]
        ms: Option<f64>,
    }
}
ipc! {
    /// How something in effect is taken back: as a recorded change, a proposal or a lesson.
    enum HealthSource { Change, Proposal, Lesson }
}
ipc! {
    /// What was agreed because of the record, with what it changed.
    struct HealthRule {
        /// The id of the change, the proposal or the lesson.
        id: String,
        source: HealthSource,
        /// The suggestion it comes from; what somebody wrote down has only its `title`.
        about: Option<HealthAbout>,
        title: String,
        by: String,
        #[specta(type = Num)]
        at_ms: f64,
        tasks: Vec<u32>,
        before: HealthMeasure,
        since: HealthMeasure,
        /// At most 60 characters; `None` for a rule of an earlier version.
        #[serde(default)]
        name: Option<String>,
        /// `None` counts as [`RuleGroup::Work`].
        #[serde(default)]
        group: Option<RuleGroup>,
        /// Exactly what agents read.
        #[serde(default)]
        text: Option<String>,
        #[serde(default)]
        suggested_by: Option<String>,
        /// Tasks that began since it has these words.
        #[serde(default)]
        ran_under: Option<u32>,
        #[serde(default)]
        #[specta(type = Option<Num>)]
        reworded_ms: Option<f64>,
        /// Earlier wordings, the newest last.
        #[serde(default)]
        earlier: Vec<RuleWording>,
    }
}
ipc! {
    /// What a rule is about: the work, how the team reports, or what it may do by itself.
    enum RuleGroup { Work, Report, Hands }
}
ipc! { struct RuleWording { text: String, #[specta(type = Num)] at_ms: f64, by: String } }
ipc! { enum RuleProposalKind { NewRule, NewWording } }
ipc! {
    /// A rule the Lead wrote down from what the person said. It holds once they accept it.
    struct RuleProposal {
        id: String,
        kind: RuleProposalKind,
        /// The rule that gets new words ([`HealthRule::id`]).
        rule: Option<String>,
        name: String,
        group: RuleGroup,
        text: String,
        /// The words the rule has now.
        before: Option<String>,
        /// The person's message it comes from, and its words.
        message: Option<String>,
        said: Option<String>,
        #[specta(type = Num)]
        at_ms: f64,
    }
}
ipc! {
    /// `Learned`: what repaired work that came back is told to whoever starts the next.
    enum HealthRepairKind { Silent, Crashed, Environment, NotStarted, NotMerged, Recreated, Learned }
}
ipc! {
    /// What the factory put right without asking.
    struct HealthRepair {
        id: String,
        kind: HealthRepairKind,
        /// Whose work it was, when it was always the same role.
        role: Option<Role>,
        /// When it happened, oldest first.
        #[specta(type = Vec<Num>)]
        at_ms: Vec<f64>,
        tasks: Vec<u32>,
        /// The step, what the tool said or the place, as the record has it.
        detail: String,
        lesson: Option<HealthLesson>,
    }
}
ipc! {
    /// A lesson the factory drew by itself: it can be forgotten.
    struct HealthLesson {
        id: String,
        text: String,
        /// Tasks that were told, and those of them that came back all the same.
        given: u32,
        came_back: u32,
    }
}
ipc! {
    /// What a stretch of time looked like.
    struct HealthNumbers {
        done: u32,
        /// Of those, never sent back.
        first_time: u32,
        /// Tasks a candidate of which was judged.
        judged: u32,
        /// Of those, sent back.
        sent_back: u32,
        /// The most of them that came back for one and the same reason.
        same_reason: u32,
        restarts: u32,
        /// Tasks that had one.
        restarted: u32,
        /// Requests that waited for a Tester; the times are zero without one.
        waits: u32,
        #[specta(type = Num)]
        wait_ms: f64,
        #[specta(type = Num)]
        longest_wait_ms: f64,
        asked: u32,
        /// The most of them that were for the same permission.
        same_access: u32,
    }
}
ipc! {
    /// What the sessions of one role cost on one model in a stretch of time.
    struct RoleSpend {
        /// `None` for a member nobody knows any more.
        role: Option<Role>,
        model: Option<String>,
        /// `None` when none of them reported a cost.
        #[specta(type = Option<Num>)]
        usd: Option<f64>,
        /// Sessions that worked without reporting one: `usd` is at least this much then.
        unpriced: u32,
    }
}
ipc! {
    struct Health {
        total: HealthNumbers,
        /// The same for each part of the time that was asked for, oldest first.
        parts: Vec<HealthNumbers>,
        suggestions: Vec<HealthSuggestion>,
        repairs: Vec<HealthRepair>,
        rules: Vec<HealthRule>,
        put_off: Vec<HealthSuggestion>,
        /// Where what was agreed is written, relative to the project.
        kept_in: String,
        /// Whether that file has anything to say yet.
        kept: bool,
        /// Rules and wordings of the Lead that wait for the person.
        #[serde(default)]
        proposals: Vec<RuleProposal>,
        /// The spend of the time that was asked for, by whole days, the dearest first.
        #[serde(default)]
        spent: Vec<RoleSpend>,
    }
}
ipc! { enum SkillSource { Personal, Project } }
ipc! {
    struct SkillVersion { digest: String, #[specta(type = Num)] at_ms: f64, note: String, active: bool }
}
ipc! {
    /// A session that worked with a skill, and the version it had.
    struct SkillUse { task: u32, member: String, digest: String, #[specta(type = Num)] at_ms: f64 }
}
ipc! {
    /// A skill resolved once for the whole project, whatever branch a worktree is on.
    struct Skill {
        id: String,
        name: String,
        description: String,
        source: SkillSource,
        /// Where it was found.
        folder: String,
        roles: Vec<Role>,
        digest: String,
        enabled: bool,
        /// Only when named in a message, never on its own.
        by_name_only: bool,
        /// Other skills of the same name; the person picks one.
        collides_with: Vec<String>,
        /// A newer copy waits for review, as a unified diff.
        update: Option<String>,
        versions: Vec<SkillVersion>,
        unsupported: Vec<String>,
        used_by: Vec<u32>,
        /// The latest sessions, oldest first.
        uses: Vec<SkillUse>,
    }
}

// ---------------------------------------------------------------------------------------------
// The design book. Its types are the book's own: it can be read without a factory.

pub use ide_design::model::*;

// ---------------------------------------------------------------------------------------------
// Changing the factory

/// Everything a client may ask. The host derives who asks from the connection, never from the
/// request, and refuses what that person may not do.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum FactoryAction {
    // The person
    Pause {
        reason: Option<String>,
    },
    Resume,
    /// Answers a waiting decision; `revision` is the one that was read.
    Decide {
        decision: String,
        revision: u32,
        option: String,
        note: Option<String>,
    },
    UndoChange {
        change: String,
    },
    SetLimits {
        limits: Limits,
    },
    SetDelegation {
        delegation: Delegation,
    },
    SetTeam {
        team: Vec<RoleSetup>,
    },
    /// Corrects what kind of software the project is ([`FactoryKind::id`]). Refused with
    /// [`ide_core::error::ErrorData::KindRefused`] while a task is merged or a check runs.
    SetKind {
        kind: String,
    },
    /// Changes the branch the factory's own repository is worked on from ([`Delegation::branch`]). Refused for a
    /// branch that is not there, and with [`ide_core::error::ErrorData::KindRefused`] while a task is merged or
    /// a check runs. What has work of its own stays on the branch it began on.
    SetBranch {
        branch: String,
    },
    /// `revision` is the plan's own ([`Plan::revision`]).
    SetPlan {
        revision: u32,
        change: PlanChange,
    },
    RestoreVersion {
        version: u32,
    },
    AnswerProposal {
        proposal: String,
        approve: bool,
    },
    /// Answers a suggestion of Health ([`HealthSuggestion::id`]).
    AnswerSuggestion {
        suggestion: String,
        answer: SuggestionAnswer,
    },
    /// Puts back what was removed in Health ([`HealthRule::id`]).
    PutBack {
        rule: String,
    },
    /// Answers a proposed rule ([`RuleProposal::id`]).
    AnswerRule {
        proposal: String,
        accept: bool,
    },
    /// Takes the answer back: the rule and the proposal are as they were.
    ReopenRule {
        proposal: String,
    },
    /// Takes the answer to a proposal of a look back away: it waits again ([`RetroProposal::id`]).
    ReopenProposal {
        proposal: String,
    },
    /// New words of the person for a rule in effect ([`HealthRule::id`]). They hold at once.
    RewordRule {
        rule: String,
        text: String,
    },
    /// The words a rule had before.
    UndoWording {
        rule: String,
    },
    DismissRecap,
    DismissResumed,
    /// A question about the standup or a wish how it should read, for the Lead. `task` or `section`
    /// is what it is about; the whole standup without either.
    StandupAsk {
        range: StandupRange,
        task: Option<u32>,
        section: Option<StandupSectionId>,
        text: String,
    },
    /// The Lead writes the standup again.
    StandupRefresh {
        range: StandupRange,
    },
    /// Remembered for the next standups; every section without `section`.
    StandupForm {
        section: Option<StandupSectionId>,
        short: Option<bool>,
        people: Option<bool>,
    },
    StandupForget {
        wish: String,
    },
    StandupRemoveNote {
        note: String,
    },
    CleanUp {
        /// Also the person's saved uncommitted files older than 30 days. Only the person may ask.
        #[serde(default)]
        old_saved: bool,
    },
    // The conversation: `task` is `None` for the talk with the Lead
    Post {
        task: Option<u32>,
        text: String,
        reply_to: Option<String>,
        proof: Vec<Proof>,
        pin: Option<Pin>,
    },
    /// The person writes to the Lead, from wherever they are. It stays in the one conversation
    /// with the Lead, whichever task it is about.
    AskLead {
        text: String,
        about: Option<TalkAbout>,
        proof: Vec<Proof>,
    },
    /// The person asks in the conversation of a task: the Lead, unless the text names a member.
    AskInTask {
        task: u32,
        text: String,
        about: Option<TalkAbout>,
        proof: Vec<Proof>,
    },
    /// The person asks the Lead `message` once more: it could not answer, or said nothing for a while.
    AskAgain {
        message: String,
    },
    /// The person ends the Lead's turn on `message`, or takes it back while it waits.
    StopAnswer {
        message: String,
    },
    /// The person wants the overview of a task in other words: `text`, `tone` or both.
    OverviewAsk {
        task: u32,
        text: String,
        tone: Option<OverviewTone>,
    },
    /// The Lead's words for it.
    OverviewWrite {
        task: u32,
        lines: Vec<OverviewLine>,
    },
    /// The words before the last ones.
    OverviewUndo {
        task: u32,
    },
    /// The Lead's first words.
    OverviewFirst {
        task: u32,
    },
    /// The Lead passes on what the person wrote in `message` to the team of `task`.
    PassToTeam {
        task: u32,
        text: String,
        message: String,
    },
    EditMessage {
        message: String,
        text: String,
    },
    /// Sends the drafted pins of a task as one request: the next round.
    SendPins {
        task: u32,
        pins: Vec<PinDraft>,
    },
    ResolvePin {
        message: String,
    },
    /// The person lets a defect be: it no longer keeps the goal open.
    WaiveDefect {
        defect: String,
        note: Option<String>,
    },
    AddCriterion {
        task: u32,
        text: String,
        message: Option<String>,
    },
    PickUp {
        delivery: String,
    },
    PassOn {
        delivery: String,
        to: String,
        reason: String,
    },
    BlockDelivery {
        delivery: String,
        reason: String,
    },
    /// News for the person, said by the Lead whoever wrote it: they hear one voice.
    Tell {
        task: Option<u32>,
        text: String,
        proof: Vec<Proof>,
    },
    // Comments of a task: `comment` is a [`TaskComment::id`]
    /// The person's words under a comment. In Jira and on a pull request they wait as a draft.
    CommentReply {
        task: u32,
        comment: String,
        text: String,
    },
    /// A new comment of the person's in Jira or on the pull request, which waits as a draft.
    CommentWrite {
        task: u32,
        source: TaskCommentSource,
        text: String,
    },
    /// The team does what the comment asks and drafts the reply.
    CommentSend {
        task: u32,
        comment: String,
        note: Option<String>,
    },
    /// Posts the draft that waits, as the person.
    CommentPost {
        task: u32,
        comment: String,
        resolve: bool,
    },
    /// Posts new words of the person in Jira or on the pull request at once; the Lead is not asked.
    CommentPostNow {
        task: u32,
        source: TaskCommentSource,
        text: String,
        reply_to: Option<String>,
    },
    CommentDiscard {
        task: u32,
        comment: String,
    },
    CommentThread {
        task: u32,
        comment: String,
        status: TaskThreadStatus,
    },
    CommentLike {
        task: u32,
        comment: String,
        liked: bool,
    },
    /// Changes a comment of the person's, or their `reply` under one.
    CommentEdit {
        task: u32,
        comment: String,
        reply: Option<String>,
        text: String,
    },
    CommentDelete {
        task: u32,
        comment: String,
        reply: Option<String>,
    },
    /// A member's note on a line of the task's change; `line` is 0-based.
    CommentOnLine {
        task: u32,
        path: String,
        line: u32,
        text: String,
        blocking: bool,
    },
    /// A member answers a note of the team, or drafts the person's reply to a comment outside.
    CommentAnswer {
        task: u32,
        comment: String,
        text: String,
    },
    /// The Lead read the person's draft.
    CommentCheck {
        task: u32,
        comment: String,
        fine: bool,
        note: String,
    },
    /// What the team does about a comment, for the person.
    CommentReport {
        task: u32,
        comment: String,
        doing: String,
        done: bool,
        decision: Option<String>,
    },
    // What the Committer left out or committed. Only the person decides about it.
    CommitInclude {
        task: u32,
        paths: Vec<String>,
    },
    CommitLeaveOut {
        task: u32,
        paths: Vec<String>,
    },
    CommitDiscard {
        task: u32,
        paths: Vec<String>,
    },
    CommitMoveToTask {
        task: u32,
        paths: Vec<String>,
    },
    CommitMessage {
        task: u32,
        commit: String,
        message: String,
    },
    /// What was found in the file is no secret. `prints`: which finds ([`SecretFound::print`]).
    CommitNotSecret {
        task: u32,
        path: String,
        prints: Vec<String>,
    },
    /// Takes back the move [`CommitSheet::undo`] names.
    CommitUndo {
        task: u32,
        undo: String,
    },
    // Repositories beside home
    /// Adds one to read. The team works there only once the person agreed.
    AddRepository {
        source: RepositorySource,
        name: Option<String>,
    },
    /// Which repository a task is for, as long as nobody has begun it; [`HOME`] for home.
    SetTaskRepository {
        task: u32,
        repository: RepositoryId,
    },
    /// Nobody has said which repository the task is for: it waits until somebody does. The way back from
    /// [`FactoryAction::SetTaskRepository`] for a task that was in none.
    UnplaceTask {
        task: u32,
    },
    /// The team may work there, on these terms. `revision`: [`RepositorySummary::revision`].
    ApproveWork {
        repository: RepositoryId,
        terms: Terms,
        revision: u32,
    },
    /// Changes how the team works in one, and with `also` in several at once: all or none.
    EditTerms {
        repository: RepositoryId,
        terms: Terms,
        revision: u32,
        #[serde(default)]
        also: Vec<TermsChange>,
        /// Takes an earlier change back: a count may be again what it was above the machine's number.
        #[serde(default)]
        undo: bool,
    },
    /// The task does not belong there; without `task`, none of those that wait there.
    RefuseWork {
        repository: RepositoryId,
        task: Option<u32>,
    },
    /// What is under way there is finished, and nothing new starts.
    StopWork {
        repository: RepositoryId,
    },
    // What is known about the repositories
    /// Reads them, home with an empty list and every one that is read already. `anew`: also what has
    /// not changed since.
    ReadRepositories {
        ids: Vec<RepositoryId>,
        #[serde(default)]
        anew: bool,
    },
    /// What is read is kept, and nothing more is read.
    StopReading,
    GoOnReading,
    /// The person's word stands above what is read later.
    CorrectRepository {
        repository: RepositoryId,
        what: Option<String>,
        owner: Option<Owner>,
    },
    CorrectConnection {
        connection: String,
        answer: ConnectionAnswer,
    },
    /// It is not read any more and does not come back by itself.
    LeaveOut {
        repository: RepositoryId,
    },
    TakeIn {
        repository: RepositoryId,
    },
    /// Something good to know about a repository.
    AddKnowledge {
        repository: RepositoryId,
        text: String,
    },
    /// `line`: [`GoodToKnow::id`].
    TakeOutKnowledge {
        repository: RepositoryId,
        line: String,
    },
    /// The person has seen a change; without one, all of them.
    KnowledgeSeen {
        change: Option<String>,
    },
    /// `Mine`: as it was before the change, and the person's word from now on. `Code`: what the code says.
    UndoKnowledge {
        change: String,
        keep: Keep,
    },
    /// The person has seen the notice about the repositories ([`NetworkNow::notice`]). It does not come again.
    NoticeAnswered {
        notice: String,
    },
    // Tasks
    AddTask {
        task: NewTask,
    },
    EditTask {
        task: u32,
        revision: u32,
        change: TaskChange,
    },
    OrderPlanned {
        tasks: Vec<u32>,
    },
    SetAside {
        task: u32,
        reason: String,
    },
    TakeBack {
        task: u32,
    },
    /// Closes tasks because the person said they are done. Nothing is merged and no check passes by
    /// it. The Lead names the person's `message` that asks for it; the person needs none.
    MarkDone {
        tasks: Vec<u32>,
        message: Option<String>,
    },
    /// Opens tasks that were closed with [`FactoryAction::MarkDone`] again, where they were.
    Reopen {
        tasks: Vec<u32>,
        message: Option<String>,
    },
    /// Whoever has the task doesn't answer: its turn ends and it starts again from the last saved step.
    Restart {
        task: u32,
    },
    /// The person brings the task together with what landed, in place of the Builder.
    TakeMerge {
        task: u32,
    },
    /// A Tester runs these checks of the newest candidate again; all of them when none is named.
    RunChecks {
        task: u32,
        checks: Vec<String>,
    },
    /// A Jira ticket on the board, or other work of the person, becomes the team's. `repository`: where
    /// it is worked on, [`HOME`] included; without one it stays where its card says.
    HandToTeam {
        task: u32,
        #[serde(default)]
        repository: Option<RepositoryId>,
    },
    /// Takes back what [`FactoryAction::HandToTeam`] gave: the card is the person's again, as it was.
    /// Refused once the team has begun.
    TakeFromTeam {
        task: u32,
    },
    /// Work that was taken off its ticket belongs to it again ([`TicketWork::id`]).
    PutBackWork {
        task: u32,
        work: String,
    },
    /// The person saw what changed outside on these cards; on every card when none is named.
    MarkSeen {
        tasks: Vec<u32>,
    },
    /// The person asks the Lead for a comment to post on a Jira ticket, or where it is in the code.
    AskAboutTicket {
        ticket: String,
        ask: TicketAsk,
        note: String,
    },
    /// The Lead's comment for the person to post.
    DraftComment {
        ticket: String,
        text: String,
    },
    /// The draft was posted, or is not wanted.
    DropDraft {
        ticket: String,
    },
    // The brief
    /// Changes one row, by its [`crate::brief::BriefRow::repository`]; `Add` brings a new one.
    ChangeBrief {
        task: u32,
        repository: RepositoryId,
        change: BriefChange,
        revision: u32,
    },
    /// `answers`: to the brief's questions, by their ids.
    ApproveBrief {
        task: u32,
        landing: LandingWay,
        answers: BTreeMap<String, String>,
        revision: u32,
    },
    /// The Architect writes it again, without `not`. Also the undo of a start by itself.
    PlanAgain {
        task: u32,
        not: Option<RepositoryId>,
    },
    /// The Architect's answer, after the host looked up every line it names.
    WriteBrief {
        task: u32,
        brief: NewBrief,
    },
    /// The Builder found that its task belongs in another repository.
    SayWrongRepository {
        task: u32,
        repository: RepositoryId,
        why: String,
        evidence: Vec<BriefEvidence>,
    },
    MoveTask {
        task: u32,
        repository: RepositoryId,
    },
    /// Both repositories change: its brief asks how.
    NeedsBoth {
        task: u32,
        repository: RepositoryId,
    },
    StayHere {
        task: u32,
    },
    /// The person tries a sub-task again that Jira refused.
    MakeSubTaskAgain {
        task: u32,
    },
    /// The Lead found the ticket a task is for. The host checks that Jira has it.
    LinkTicket {
        task: u32,
        ticket: String,
        why: String,
    },
    /// The Lead found that no ticket is about the task: it goes out without one.
    NoTicket {
        task: u32,
        why: String,
    },
    NoteTouches {
        ticket: String,
        endpoints: Vec<TouchedEndpoint>,
        files: Vec<String>,
    },
    // Reviewing somebody else's pull request. Only the person sends, and only `SendReview` reaches
    // the service. What is written on the pull request afterwards are comments of the card, as on
    // any task (`CommentReply`, `CommentWrite`, `CommentThread`).
    /// Puts a pull request on the board as a review; the Reviewer reads it first.
    StartReview {
        pull_request: u32,
    },
    /// Has the Reviewer read it again. What the person kept, changed or wrote stays.
    ReadReviewAgain {
        task: u32,
    },
    StopReview {
        task: u32,
    },
    /// The Reviewer's drafts, all at once; they take the place of its earlier ones.
    DraftReview {
        task: u32,
        summary: String,
        findings: Vec<NewFinding>,
    },
    EditFinding {
        task: u32,
        finding: String,
        change: FindingChange,
    },
    AddFinding {
        task: u32,
        finding: NewFinding,
    },
    SetReviewVote {
        task: u32,
        vote: ReviewVote,
    },
    /// Posts the kept comments and the vote on the pull request, as the person.
    SendReview {
        task: u32,
    },
    /// The person takes the running product from a member that drives it (`hold`), or hands it back.
    /// The member keeps its task: it stops at its next step and goes on from there.
    HoldMember {
        member: String,
        hold: bool,
    },
    Link {
        task: u32,
        kind: LinkKind,
        to: u32,
        message: Option<String>,
        note: Option<String>,
    },
    Unlink {
        task: u32,
        link: String,
    },
    Assign {
        task: u32,
        member: String,
    },
    Take {
        task: u32,
    },
    Stuck {
        task: u32,
        reason: String,
    },
    /// A Builder hands over its work for testing.
    Handover {
        task: u32,
        note: String,
        /// The committed test of each check.
        #[serde(default)]
        tests: Vec<CheckTest>,
        /// What the person is told once it is part of the product.
        #[serde(default)]
        person: Option<String>,
    },
    /// A Tester reports the checks of one candidate; the host refuses one without recorded proof.
    Report {
        task: u32,
        candidate: String,
        results: Vec<CheckResult>,
        note: String,
        /// What else somebody using the product would run into.
        #[serde(default)]
        defects: Vec<NewDefect>,
    },
    /// A Lead or the scheduler asks the host to integrate a proven candidate.
    Land {
        task: u32,
    },
    AssignEdit {
        edit: String,
        task: Option<u32>,
    },
    RecreateWorkspace {
        task: u32,
    },
    /// The MCP servers the agents of this task work without, from their next turn on.
    SetTaskServers {
        task: u32,
        off: Vec<String>,
    },
    // Access
    AskAccess {
        task: u32,
        action: String,
        target: String,
        why: String,
    },
    AnswerAccess {
        grant: String,
        revision: u32,
        answer: GrantAnswer,
        note: Option<String>,
    },
    RevokeAccess {
        grant: String,
    },
    /// Undoes [`FactoryAction::RevokeAccess`] while the access would still last.
    GiveBackAccess {
        grant: String,
    },
    // The Lead
    AskPerson {
        decision: NewDecision,
    },
    RecordChange {
        task: Option<u32>,
        what: String,
        why: String,
        would_ask: Option<String>,
    },
    AddSpecialist {
        name: String,
        responsibility: String,
        tools: Vec<String>,
    },
    ReplaceMember {
        member: String,
        reason: String,
    },
    SetModel {
        member: String,
        model: String,
        effort: Option<String>,
        reason: String,
    },
    /// Everything the plan puts in scope is delivered: each line with the tasks that prove it.
    FinishGoal {
        items: Vec<GoalItem>,
        note: String,
    },
    /// Keeps something for whoever does similar work.
    Remember {
        text: String,
        why: String,
        paths: Vec<String>,
        task: Option<u32>,
    },
    ForgetLesson {
        lesson: String,
    },
    /// The Lead proposes what the person wants from now on; new words for `rule` when it is set.
    ProposeRule {
        rule: Option<String>,
        name: String,
        group: RuleGroup,
        text: String,
        message: Option<String>,
    },
    /// The Lead's sentences for the standup. A task or place the record does not have is refused.
    StandupWrite {
        text: StandupText,
    },
    // Skills
    SetSkill {
        skill: String,
        enabled: bool,
        by_name_only: bool,
        roles: Vec<Role>,
    },
    UpdateSkill {
        skill: String,
    },
    RollBackSkill {
        skill: String,
        digest: String,
    },
    ChooseSkill {
        name: String,
        skill: String,
    },
    // Design
    /// A new page of Coming Next. Without a group it stands under "Other".
    DesignPageAdd {
        title: String,
        #[serde(default)]
        group: Option<String>,
    },
    DesignPageChange {
        page: String,
        change: DesignPageChange,
    },
    /// Its drawings stay in Git's history, and in this computer's earlier drawings.
    DesignPageRemove {
        page: String,
    },
    /// These pages, in this order, in this group. The others of the group come after them.
    DesignPagesOrder {
        pages: Vec<String>,
        group: Option<String>,
    },
    /// The whole list of groups, in order. One without an id is new. A story or parts that are left out
    /// stay as they are.
    DesignGroups {
        groups: Vec<DesignGroup>,
    },
    DesignFramesMove {
        moves: Vec<DesignMove>,
    },
    DesignFrameChange {
        frame: String,
        change: DesignFrameChange,
    },
    /// Without a state all of the frame. The last state takes the frame with it.
    DesignFrameRemove {
        frame: String,
        #[serde(default)]
        state: Option<String>,
    },
    /// Undoes the removal of a whole frame, as `page/frame`.
    DesignPutBack {
        page: String,
        frame: String,
    },
    /// What the host drew and stored ([`crate::Factory::draw`]). Refused from a client.
    DesignDraw {
        page: Box<DesignPage>,
        frames: Vec<DesignFrame>,
    },
    /// Makes the task that builds a page. `again` when another factory has one for it already.
    DesignMakeTask {
        page: String,
        #[serde(default)]
        size: Option<TaskSize>,
        #[serde(default)]
        again: bool,
    },
    /// Who wants a group's designs and why. Empty takes it away.
    DesignStory {
        group: String,
        story: String,
    },
    /// Makes designs user stories, all of them or none. The stories are known by `id`.
    DesignApprove {
        id: String,
        approve: DesignApprove,
    },
    /// The person: the story leaves the board, while nobody has begun it.
    DesignTakeBack {
        approval: String,
    },
    DesignHold {
        frame: String,
        hold: bool,
    },
    DesignComment {
        page: String,
        frame: Option<String>,
        #[serde(default)]
        frame_state: Option<String>,
        #[specta(type = Num)]
        x: f64,
        #[specta(type = Num)]
        y: f64,
        text: String,
    },
    DesignReply {
        comment: String,
        text: String,
    },
    DesignResolve {
        comment: String,
    },
    DesignChoose {
        page: String,
        option: String,
        /// What to change in it, for the Designer and the task.
        #[serde(default)]
        note: Option<String>,
    },
    DesignMix {
        page: String,
        text: String,
    },
    DesignOffer {
        page: String,
        question: String,
        options: Vec<ChoiceOption>,
    },
    /// What was built, held beside its design.
    DesignCompare {
        page: String,
        picture: Option<String>,
        checked: Option<String>,
        differences: Vec<String>,
        /// Compared by the host ([`crate::Factory::draw`]). What a client sends here is dropped.
        #[serde(default)]
        frames: Vec<DesignBuiltFrame>,
    },
    /// The person: this candidate looks right.
    DesignAccept {
        page: String,
        candidate: String,
    },
    /// The person: how Built is filled. The command is run, so nobody else says it.
    DesignBuiltBySet {
        by: DesignBuiltBy,
        capture: Option<String>,
    },
    /// The person: what the capture left out at this line of this state is made up. The host knows what it
    /// was and shows it to nobody.
    DesignSampleAdd {
        spot: String,
        line: u32,
    },
    DesignEntrySave {
        entry: DesignEntry,
        note: String,
    },
    /// A drawn frame becomes an entry of the book, proposed.
    DesignEntryFrom {
        frame: String,
        name: String,
        kind: DesignKind,
    },
    DesignAdd {
        paths: Vec<String>,
    },
}

ipc! { struct PinDraft { text: String, pin: Pin } }
/// What to change about a page of the design; the rest stays. An empty `group` takes it out of its group.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct DesignPageChange {
    pub title: Option<String>,
    pub group: Option<String>,
    /// The whole list, in order. One without an id is new.
    pub rows: Option<Vec<DesignRow>>,
    /// The person looked at both halves of a conflict and keeps this one as a page of its own.
    pub copy_settled: Option<bool>,
    /// Id of a part of its group. Empty takes it out of its part.
    pub part: Option<String>,
}
/// Which designs are approved, and as how many stories.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct DesignApprove {
    /// Features, by group id.
    pub groups: Vec<String>,
    /// Designs, by page id. Those of a feature named in `groups` narrow it to them.
    pub pages: Vec<String>,
    /// One story for each design.
    pub each: bool,
    /// Unticked: not in this story.
    pub leave_out: Vec<String>,
    /// Else by the number of frames. Not used when there are sub-tasks.
    pub size: Option<TaskSize>,
    /// Also when another copy of the project has a task for it.
    pub again: bool,
}
ipc! {
    struct DesignApproveRequest {
        id: String,
        approve: DesignApprove,
    }
}
ipc! {
    struct DesignApproved {
        /// In list order.
        stories: Vec<DesignApprovedStory>,
        /// Could not be approved, without those that were unticked.
        left_out: Vec<DesignLeftOut>,
        /// There is no factory yet: the stories come when it starts.
        kept: bool,
    }
}
ipc! {
    struct DesignApprovedStory {
        /// Names it when it is taken back.
        approval: String,
        title: String,
        /// `None` while it is kept.
        number: Option<u32>,
        designs: Vec<String>,
    }
}
ipc! { enum DesignLeftOutWhy { Unreadable, Choice, NoDrawing, Approved, Built, Elsewhere } }
ipc! {
    struct DesignLeftOut {
        page: String,
        title: String,
        why: DesignLeftOutWhy,
        /// The task that builds it, or has built it.
        number: Option<u32>,
    }
}
ipc! {
    /// What approves the same designs once more.
    struct DesignTakenBack { again: DesignApprove }
}
/// What to change about a frame; the rest stays. An empty text takes `caption`, `row`, `option` or
/// `becomes` away.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct DesignFrameChange {
    pub title: Option<String>,
    pub caption: Option<String>,
    pub row: Option<String>,
    pub option: Option<String>,
    pub becomes: Option<String>,
    #[specta(type = Option<Num>)]
    pub width: Option<f64>,
    #[specta(type = Option<Num>)]
    pub height: Option<f64>,
    /// All of them, in the wanted order.
    pub states: Option<Vec<DesignStateTitle>>,
}
ipc! { struct DesignStateTitle { id: String, title: String } }
ipc! { struct DesignMove { frame: String, #[specta(type = Num)] x: f64, #[specta(type = Num)] y: f64 } }
ipc! {
    struct StandupLine {
        task: u32,
        /// Where the Lead takes it to be; refused when the record has it elsewhere.
        section: StandupSectionId,
        title: String,
        #[serde(default)]
        text: Option<String>,
        #[serde(default)]
        ask: Option<StandupQuestion>,
    }
}
ipc! {
    struct StandupText {
        summary: Option<String>,
        items: Vec<StandupLine>,
        /// The person's message it carries out.
        reply_to: Option<String>,
        /// A wish to follow from now on.
        remember: Option<String>,
        /// Switches the detail off or on, and who worked on it.
        short: Option<bool>,
        people: Option<bool>,
    }
}
ipc! {
    /// `note` is what happened, `expected` what should have.
    struct CheckResult {
        check: String,
        state: CheckState,
        note: Option<String>,
        expected: Option<String>,
        proof: Vec<Proof>,
        /// Where a failure comes from; the product when nobody says.
        #[serde(default)]
        cause: Option<FailureCause>,
    }
}
ipc! {
    /// What went wrong when a check did not pass: only the product's own fault goes back to a Builder
    /// as failed work.
    enum FailureCause { Product, Proof, Environment }
}
ipc! {
    struct CheckTest {
        check: String,
        test: Option<String>,
        /// Why there is no test for it.
        why: Option<String>,
    }
}
ipc! {
    struct NewDefect {
        /// The line of the goal it breaks.
        line: Option<String>,
        what: String,
        expected: Option<String>,
        /// The task under test causes it, so it goes back with it.
        here: bool,
    }
}
ipc! { enum GrantAnswer { ApproveOnce, ApproveUntilHandoff, ApproveForTask, Narrow, Deny, Escalate } }
ipc! {
    struct NewTask {
        title: String,
        goal: String,
        size: TaskSize,
        priority: TaskPriority,
        checks: Vec<String>,
        includes: Vec<String>,
        excludes: Vec<String>,
        may_touch: Vec<String>,
        after: Vec<u32>,
        parent: Option<u32>,
        from_message: Option<String>,
        /// The result is an answer (research, a plan, trying the whole product), not a change.
        #[serde(default)]
        findings: bool,
        /// What only the person can say about the result, asked before it lands.
        #[serde(default)]
        person_judges: Vec<String>,
        /// Defects ([`GoalDefect::id`]) that are repaired when it is done.
        #[serde(default)]
        fixes: Vec<String>,
        /// Where it is worked on; `None` is home, or the repository of its parent.
        #[serde(default)]
        repository: Option<RepositoryId>,
        /// `None`: as the project's workflow says.
        #[serde(default)]
        way: Option<TaskWay>,
    }
}
/// What to change about the plan; the rest stays. Without `text` the changed parts are written into
/// the text the plan has.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct PlanChange {
    pub outcome: Option<String>,
    pub summary: Option<String>,
    pub first_working: Option<String>,
    pub riskiest: Option<String>,
    pub in_scope: Option<Vec<String>>,
    pub later: Option<Vec<String>>,
    pub out_of_scope: Option<Vec<String>>,
    pub text: Option<String>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct TaskChange {
    pub title: Option<String>,
    pub goal: Option<String>,
    pub line: Option<String>,
    pub size: Option<TaskSize>,
    pub priority: Option<TaskPriority>,
    pub includes: Option<Vec<String>>,
    pub excludes: Option<Vec<String>>,
    pub may_touch: Option<Vec<String>>,
    pub after: Option<Vec<u32>>,
    /// Refused for anyone but the person once the checks are locked.
    pub checks: Option<Vec<String>>,
    pub person_judges: Option<Vec<String>>,
}
ipc! {
    struct NewDecision {
        kind: DecisionKind,
        task: Option<u32>,
        question: String,
        recommendation: Option<String>,
        why: Option<String>,
        impact: Vec<String>,
        options: Vec<DecisionOption>,
        diff: Option<String>,
        blocks: Vec<u32>,
    }
}

ipc! {
    /// One change. A retry with the same `id` returns the first answer and changes nothing.
    struct FactoryRequest {
        id: String,
        action: FactoryAction,
    }
}
ipc! {
    struct FactoryReceipt {
        /// The factory's revision after the change.
        revision: u32,
        task: Option<u32>,
        message: Option<String>,
        /// The id of what was made: a decision, a grant, a frame…
        made: Option<String>,
        /// What the caller can do next, for agents and the command line.
        next: Option<String>,
        /// The request was a repeat of one that already ran.
        repeated: bool,
    }
}

ipc! {
    /// How an existing project or a new idea is set up.
    struct SetupStart {
        idea: Option<String>,
        kind: Option<String>,
        /// Sources to read; all available ones when `None`.
        sources: Option<Vec<String>>,
        /// The machine it lives on; this one when `None`.
        host: Option<String>,
    }
}
/// A correction to the review before it is accepted.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum SetupEdit {
    Correct {
        correction: String,
        apply: Option<bool>,
    },
    Answer {
        question: String,
        option: u32,
    },
    Accept {
        task: String,
        accepted: bool,
    },
    EditTask {
        task: String,
        title: String,
        size: TaskSize,
        priority: TaskPriority,
    },
    SetLimits {
        limits: Limits,
    },
    SetTeam {
        team: Vec<RoleSetup>,
    },
    SetDelegation {
        delegation: Delegation,
    },
    SetPlan {
        plan: Plan,
    },
    SetKind {
        kind: String,
    },
    Skip {
        source: String,
    },
    /// Has a source that was skipped read again.
    BringBack {
        source: String,
    },
    /// Leaves a correction to the Lead.
    Unsure {
        correction: String,
    },
    /// A correction the person makes on their own.
    Propose {
        kind: CorrectionKind,
        tasks: Vec<String>,
        note: String,
    },
    /// A folder or file to read as well.
    AddSource {
        path: String,
    },
    Whose {
        task: String,
        whose: FoundWhose,
    },
    /// The team starts with it.
    First {
        task: String,
    },
    /// The team's cards in this order; those not named come after them as they were. It puts no card
    /// first in the person's name.
    Order {
        tasks: Vec<String>,
        /// The card whose last [`SetupEdit::First`] this takes back.
        #[serde(default)]
        undo_first: Option<String>,
        /// A card that becomes the team's again and takes its place in `tasks`.
        #[serde(default)]
        to_team: Option<String>,
    },
    /// Both cards are the same work.
    Same {
        task: String,
        other: String,
    },
    /// This evidence is about something else ([`FoundEvidence::id`]).
    NotPart {
        task: String,
        evidence: String,
    },
    /// Work in the person's own words.
    Add {
        title: String,
    },
    Command {
        which: SetupCommand,
        line: String,
    },
    Follow {
        path: String,
        on: bool,
    },
    /// Answers a line of the talk ([`SetupLine::id`]).
    AnswerQuestion {
        line: String,
        text: String,
    },
    /// How the Built side of the design book is filled.
    SetDesign {
        by: DesignBuiltBy,
        capture: Option<String>,
    },
    /// The branch the factory works from and finished work goes to.
    SetBranch {
        branch: String,
    },
}
ipc! { enum SetupCommand { Build, Tests } }
