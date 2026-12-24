//! The factory's record in memory. The store persists it item by item; the other modules are
//! functions over it.

use crate::model::*;
use ide_core::IpcPath;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// Who asks. The host derives it from the connection: the window and the command line are the
/// person, a board tool call is the member whose session made it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "who", rename_all = "camelCase")]
pub enum Actor {
    Person,
    Member {
        name: String,
        role: Role,
    },
    /// The factory itself: scheduler, landing, cleaning.
    Host,
}

/// Work the host has to do because of a change. Stored with the change and kept until its
/// outcome is recorded; after a restart the open ones are looked up before they are repeated.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Effect {
    pub id: String,
    pub kind: EffectKind,
    pub task: Option<u32>,
    pub at_ms: f64,
    pub attempts: u32,
    /// Set when it was handed to the host and has not come back.
    pub started_ms: Option<f64>,
    /// An earlier hand-out was cut off (a crash, a failure): look up whether it happened before
    /// doing it again.
    #[serde(default)]
    pub interrupted: bool,
    /// Not before this time, after a failure.
    #[serde(default)]
    pub due_ms: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum EffectKind {
    /// Start `member` on its task: worktree, session, first message.
    StartWork {
        member: String,
    },
    /// Wake a member with the messages that address it (delivery ids).
    Wake {
        member: String,
        deliveries: Vec<String>,
    },
    /// End the running turn of a member that doesn't answer; what it does next is another effect.
    EndTurn {
        member: String,
    },
    /// The person stops the turn that reads `deliveries`, or takes them out of what waits for one.
    /// With `whole` any turn that is not on something newer of theirs ends: it said nothing for too long.
    StopTurn {
        member: String,
        deliveries: Vec<String>,
        whole: bool,
    },
    /// Take a member off: stop its session, end its access, keep its worktree.
    Release {
        member: String,
    },
    PauseAll,
    ResumeAll,
    /// The person has the running product: the member's turn ends, its session and task stay.
    HoldMember {
        member: String,
    },
    /// It goes on from the step it was held at.
    FreeMember {
        member: String,
    },
    /// Merge the proven candidate into a staging copy, run its checks and the suite, then move
    /// the branch forward.
    Integrate {
        candidate: String,
    },
    RestoreVersion {
        version: u32,
    },
    /// The diff of a candidate, for the question whether to open its pull request.
    DescribePullRequest {
        candidate: String,
    },
    /// Push the task's branch at the candidate, open its pull request and move its ticket on.
    OpenPullRequest {
        candidate: String,
    },
    /// Push a later candidate to the open pull request.
    PushUpdate {
        candidate: String,
    },
    /// Look up in Jira the ticket a task names, to link it without asking.
    FindTicket {
        keys: Vec<String>,
    },
    /// Read somebody else's pull request and check it out beside the project; then the Reviewer
    /// reads it when `ask`.
    PrepareReview {
        ask: bool,
    },
    /// Post the kept comments and the vote on that pull request.
    SendReview,
    /// Remove the checkout of a review that is over.
    DropReview,
    RecreateWorkspace,
    /// A copy of a version the person can start, for the question whether the goal is met.
    PrepareTry {
        version: u32,
    },
    CleanUp {
        task: Option<u32>,
        /// Also the person's old saved uncommitted files ([`FactoryAction::CleanUp`]).
        #[serde(default)]
        old_saved: bool,
    },
    /// Carry out what the person decided about the task's commits ([`SheetMove::id`]).
    Recommit {
        move_id: String,
    },
    /// Tell the person something waits, wherever they are.
    Notify {
        title: String,
        text: String,
        decision: Option<String>,
        /// An open window says it by itself, as it does every decision.
        #[serde(default)]
        in_window: bool,
    },
    RefreshSources,
    ResolveSkills,
}

/// How an effect ended.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum EffectOutcome {
    Done,
    Started {
        member: String,
        session: String,
        worktree: Option<IpcPath>,
        branch: Option<String>,
    },
    Integrated {
        landing: Landing,
    },
    /// The merged result failed: back to the Builder.
    Rejected {
        reason: String,
        proof: Vec<Proof>,
        /// It could not be joined with what landed meanwhile: nobody's work failed.
        #[serde(default)]
        conflict: bool,
        /// The files both changed.
        #[serde(default)]
        files: Vec<String>,
    },
    Restored {
        commit: String,
    },
    Described {
        diff: String,
    },
    /// `note`: what did not work besides, such as moving the ticket.
    PullRequestOpened {
        pull_request: PullRequest,
        note: Option<String>,
    },
    Pushed {
        commit: String,
    },
    TicketFound {
        ticket: Ticket,
    },
    /// `unreachable`: Jira could not be asked, so it is looked up again later.
    NoTicket {
        reason: String,
        unreachable: bool,
    },
    Workspace {
        workspace: Workspace,
    },
    ReviewPrepared {
        reading: Box<PullRequestReading>,
        checkout: ReviewCheckout,
    },
    ReviewSent {
        reading: Box<PullRequestReading>,
    },
    Prepared {
        folder: IpcPath,
    },
    Cleaned {
        receipt: CleanupReceipt,
    },
    /// Tried and failed; repeated up to three times, then held.
    Failed {
        reason: String,
    },
    /// It may or may not have happened outside: the task goes to the person.
    Unclear {
        reason: String,
    },
}

/// What the host read of a task's pull request.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewUpdate {
    pub state: PullRequestState,
    pub approvals: u32,
    pub rejections: u32,
    pub checks: Option<String>,
    /// Threads that are not resolved.
    pub threads: u32,
    /// Every active comment thread, oldest first.
    pub comments: Vec<ReviewComment>,
    /// The commit the target branch has the work in, once merged.
    pub merge_commit: Option<String>,
    /// What did not work besides, such as moving the ticket.
    #[serde(default)]
    pub note: Option<String>,
    /// The commit of the task that can't be merged into the target as it is.
    #[serde(default)]
    pub conflict: Option<String>,
    /// How many people have to approve; `None` when that is not known.
    #[serde(default)]
    pub required: Option<u32>,
    /// The build the merge waits for, and its page.
    #[serde(default)]
    pub build: Option<BuildState>,
    #[serde(default)]
    pub build_url: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewComment {
    pub thread: u32,
    pub author: String,
    pub text: String,
    /// `src/a.ts:12`.
    pub place: Option<String>,
}

/// What the host read of somebody else's pull request.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestReading {
    pub url: String,
    pub title: String,
    pub author: String,
    pub description: String,
    pub source: String,
    pub target: String,
    pub commit: Option<String>,
    pub state: PullRequestState,
    /// `None` when it was not looked for: what is known stays.
    pub ticket: Option<Ticket>,
    pub ticket_status: Option<String>,
    pub reviewers: Vec<PullRequestReviewer>,
    pub approvals_needed: u32,
    pub build: Option<MergeCheck>,
    pub work_item: Option<MergeCheck>,
    pub threads: Vec<PullRequestThread>,
}

/// That pull request on this computer: its files, and how large the change is.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewCheckout {
    pub workspace: Workspace,
    /// The commit the change is measured from.
    pub base: Option<String>,
    pub files: u32,
    pub added: u32,
    pub removed: u32,
}

/// One task with everything only the factory keeps about it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskRecord {
    pub card: TaskCard,
    pub goal: String,
    pub includes: Vec<String>,
    pub excludes: Vec<String>,
    pub person_judges: Vec<String>,
    pub may_touch: Vec<String>,
    pub must_not_touch: Vec<String>,
    pub checks: Vec<TaskCheck>,
    pub checks_locked: bool,
    pub candidates: Vec<Candidate>,
    pub rounds: Vec<Round>,
    pub links: Vec<TaskLink>,
    pub workspace: Workspace,
    pub landing: Option<Landing>,
    #[serde(default)]
    pub ticket: Option<Ticket>,
    /// The last lookup of the ticket it names that did not link one.
    #[serde(default)]
    pub ticket_lookup: Option<TicketLookup>,
    /// Why it goes out without a ticket, when the Lead found none.
    #[serde(default)]
    pub no_ticket: Option<String>,
    /// Its ticket as it was last read, to tell what changed there since.
    #[serde(default)]
    pub ticket_read: Option<TicketRead>,
    /// Review threads of its pull request that were passed on already.
    #[serde(default)]
    pub seen_threads: Vec<u32>,
    /// Comments from Jira, its pull request and the team's Reviewer ([`crate::engine::comments`]).
    #[serde(default)]
    pub comments: Vec<TaskComment>,
    #[serde(default)]
    pub moves: Vec<TaskMove>,
    pub cleanup: Option<CleanupReceipt>,
    pub created_ms: f64,
    pub started_ms: Option<f64>,
    pub done_ms: Option<f64>,
    /// Failed attempts at the same problem in a row; two bring in the Lead.
    pub attempts: u32,
    /// Restarts in a row that did not get going again; three hold the task.
    pub failed_restarts: u32,
    /// The member who holds the write lease, and until when.
    pub lease: Option<Lease>,
    /// The last saved step, for resuming: what it was and whether it had ended.
    pub step: Option<Step>,
    /// The last steps of the present holder, the running one included, oldest first.
    #[serde(default)]
    pub steps: Vec<TaskStep>,
    pub spent_usd: Option<f64>,
    /// Its result is an answer, not a change: nothing is merged.
    #[serde(default)]
    pub finds: bool,
    /// The answer of the last candidate, in full.
    #[serde(default)]
    pub findings: Option<String>,
    /// The factory's own look at the whole product before the goal is closed ([`crate::engine::goal`]).
    #[serde(default)]
    pub trial: bool,
    /// The Git tree of each candidate, by letter: the same tree keeps its proof.
    #[serde(default)]
    pub trees: BTreeMap<String, String>,
    /// The newest candidate changes something a user of the product can see.
    #[serde(default)]
    pub visible: bool,
    /// What the person is told once it has landed, in the Lead's voice.
    #[serde(default)]
    pub news: Option<String>,
    /// Checks whose failure is the test's and not the product's, by their ids.
    #[serde(default)]
    pub only_test_wrong: BTreeSet<String>,
    /// The person tried the finished product with it, so what only they can judge is answered.
    #[serde(default)]
    pub judged: bool,
    /// What keeps it from being merged, until it is handed over again.
    #[serde(default)]
    pub conflict: Option<MergeConflict>,
    /// Since when its holder has given no sign of life, once its time ran out.
    #[serde(default)]
    pub silent_ms: Option<f64>,
    /// What its members' sessions used ([`crate::usage`]).
    #[serde(default)]
    pub uses: Vec<SessionUse>,
    #[serde(default)]
    pub machine: Option<TaskMachine>,
    /// MCP servers its agents work without.
    #[serde(default)]
    pub servers_off: BTreeSet<String>,
    /// The person's review of somebody else's pull request, in place of work for the team.
    #[serde(default)]
    pub review: Option<PullRequestReview>,
    /// Where it was when the person said it is done ([`TaskCard::closed`]).
    #[serde(default)]
    pub closed_from: Option<ClosedFrom>,
    /// The pull request from outside the factory whose merge is dealt with. It closes the task once:
    /// who opens it again wants more.
    #[serde(default)]
    pub merged_seen: Option<String>,
    /// What held it when it was set aside. It is held by that again when it is taken back.
    #[serde(default)]
    pub held: Option<TaskHold>,
    /// The Lead's words for it ([`crate::engine::overview`]).
    #[serde(default)]
    pub overview: Option<KeptOverview>,
    /// What the Committer made of the last hand-over ([`crate::engine::commits`]).
    #[serde(default)]
    pub sheet: Option<CommitSheet>,
    /// What the person decided about it, until it can't be taken back any more, oldest first.
    #[serde(default)]
    pub moves_wanted: Vec<SheetMove>,
    /// Finds the person said are no secrets ([`SecretFound::print`]).
    #[serde(default)]
    pub not_secret: BTreeSet<String>,
    /// What the person decided about a file, by its path: it holds for later hand-overs too.
    #[serde(default)]
    pub sheet_decided: BTreeMap<String, LeftDecision>,
    /// When its workspace was made first.
    #[serde(default)]
    pub workspace_ms: Option<f64>,
    /// Where its ticket was moved in Jira, oldest first.
    #[serde(default)]
    pub ticket_moves: Vec<TicketMove>,
    /// The commit its branch begins at, when it goes on from work of the person.
    #[serde(default)]
    pub start_commit: Option<String>,
    /// The patch it begins with, a file in the factory's data folder: what another task left out.
    #[serde(default)]
    pub left_patch: Option<String>,
}

/// What the Lead wrote about where a task stands.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptOverview {
    pub lines: Vec<OverviewLine>,
    /// The first words anybody wrote, and those before the present ones.
    pub first: Option<Vec<OverviewLine>>,
    pub before: Option<Vec<OverviewLine>>,
    pub tone: Option<OverviewTone>,
    /// What the task looked like then. The words fit for as long as it still does.
    pub stand: String,
    pub at_ms: f64,
    /// The person's messages about it.
    pub asked: Vec<String>,
}

/// One decision of the person about a file of the sheet.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetMove {
    pub id: String,
    pub path: String,
    pub decision: LeftDecision,
    pub at_ms: f64,
    /// The sheet it is taken back to.
    pub before: Option<CommitSheet>,
}

/// What opening a task again puts back.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClosedFrom {
    pub state: TaskState,
    pub hold: Option<TaskHold>,
    pub since_ms: f64,
    pub people: Vec<String>,
    pub line: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TicketRead {
    pub key: String,
    pub title: String,
    pub status: String,
    pub updated: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TicketLookup {
    pub keys: Vec<String>,
    pub at_ms: f64,
    pub reason: String,
    pub unreachable: bool,
    /// When the Lead was asked to find it.
    #[serde(default)]
    pub asked_ms: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lease {
    pub member: String,
    /// Grows with every new holder; a report from an older one is refused.
    pub generation: u32,
    pub until_ms: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub number: u32,
    pub total: Option<u32>,
    pub text: String,
    pub started_ms: f64,
    pub ended_ms: Option<f64>,
}

/// The project's record.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub project_id: String,
    pub title: String,
    /// [`FactoryKind::id`].
    pub kind: String,
    /// Grows with every change.
    pub revision: u32,
    pub external: ExternalMode,
    pub paused: bool,
    pub paused_reason: Option<String>,
    /// Index into the kind's stages.
    pub stage: u32,
    pub next_task: u32,
    pub plan: Plan,
    pub delegation: Delegation,
    pub team: Vec<RoleSetup>,
    pub limits: Limits,
    pub tasks: BTreeMap<u32, TaskRecord>,
    pub members: Vec<Member>,
    pub messages: Vec<Message>,
    pub decisions: Vec<Decision>,
    pub grants: Vec<Grant>,
    pub changes: Vec<LeadChange>,
    pub versions: Vec<Version>,
    pub edits: Vec<ManualEdit>,
    pub sources: Vec<Source>,
    pub skills: Vec<Skill>,
    pub design: DesignBook,
    pub retros: Vec<Retro>,
    pub usage: Usage,
    /// What spending, reservations and undoable settings are counted from ([`crate::limits`]).
    #[serde(default)]
    pub ledger: crate::limits::Ledger,
    /// The engine's own notes: undo steps, lease generations, wake-ups ([`crate::engine`]).
    #[serde(default)]
    pub book: crate::engine::Book,
    pub resumed: Option<ResumeReport>,
    /// The person last looked.
    pub seen_ms: f64,
    pub alive_ms: f64,
    /// When the factory was started; `None` in a record that is older than this field.
    #[serde(default)]
    pub started_ms: Option<f64>,
    /// The first thing that left the project, in words. The start can't be undone after it.
    #[serde(default)]
    pub outward: Option<String>,
}

impl State {
    /// An empty record: no plan, no team, nothing decided.
    pub fn new(project_id: &str, title: &str, kind: &str) -> Self {
        let meter = Meter { used: 0.0, reserved: 0.0, peak: 0.0, limit: None, enforced: true, estimate: false };
        Self {
            project_id: project_id.into(),
            title: title.into(),
            kind: kind.into(),
            revision: 0,
            external: ExternalMode::None,
            paused: false,
            paused_reason: None,
            stage: 0,
            next_task: 1,
            plan: Plan {
                revision: 0,
                outcome: String::new(),
                summary: String::new(),
                first_working: String::new(),
                riskiest: String::new(),
                in_scope: Vec::new(),
                later: Vec::new(),
                out_of_scope: Vec::new(),
                text: String::new(),
                changes: Vec::new(),
                approved_ms: None,
                met: None,
                defects: Vec::new(),
            },
            delegation: Delegation {
                goal: String::new(),
                may_change: Vec::new(),
                by_request: Vec::new(),
                protected: Vec::new(),
                always_ask: Vec::new(),
                auto_land: true,
                branch: "main".into(),
                lead_may_add_tasks: true,
                lead_may_add_specialists: true,
                landing: LandingMode::Merge,
                commit: CommitRules::default(),
                own_files: OwnFiles::default(),
            },
            team: Vec::new(),
            limits: Limits {
                spend_usd: None,
                cpu_cores: None,
                memory_gb: None,
                disk_gb: None,
                builders: 1,
                testers: 1,
                review_ms: None,
            },
            tasks: BTreeMap::new(),
            members: Vec::new(),
            messages: Vec::new(),
            decisions: Vec::new(),
            grants: Vec::new(),
            changes: Vec::new(),
            versions: Vec::new(),
            edits: Vec::new(),
            sources: Vec::new(),
            skills: Vec::new(),
            design: DesignBook {
                revision: 0,
                entries: Vec::new(),
                pages: Vec::new(),
                frames: Vec::new(),
                comments: Vec::new(),
                present: Vec::new(),
                history: Vec::new(),
                saved_ms: None,
            },
            retros: Vec::new(),
            usage: Usage {
                spend_usd: meter.clone(),
                cpu_cores: meter.clone(),
                memory_gb: meter.clone(),
                disk_gb: meter,
                record: Vec::new(),
                by_task: Vec::new(),
                days: Vec::new(),
                suggestion: None,
                queue: Vec::new(),
                parts: Vec::new(),
                plans: Vec::new(),
                read_ms: None,
            },
            ledger: Default::default(),
            book: crate::engine::Book { team_edition: crate::setup::TEAM_EDITION, ..Default::default() },
            resumed: None,
            seen_ms: 0.0,
            alive_ms: 0.0,
            started_ms: None,
            outward: None,
        }
    }

    pub fn member(&self, name: &str) -> Option<&Member> {
        self.members.iter().find(|m| m.name == name)
    }

    pub fn member_mut(&mut self, name: &str) -> Option<&mut Member> {
        self.members.iter_mut().find(|m| m.name == name)
    }

    pub fn message(&self, id: &str) -> Option<&Message> {
        self.messages.iter().find(|m| m.id == id)
    }

    pub fn message_mut(&mut self, id: &str) -> Option<&mut Message> {
        self.messages.iter_mut().find(|m| m.id == id)
    }

    /// How a member is called in a sentence ("Builder 1").
    pub fn label(&self, name: &str) -> String {
        self.member(name).map_or_else(|| name.to_owned(), |m| m.label.clone())
    }

    /// The number the next landing gets: after every version and every number already claimed.
    pub fn next_version(&self) -> u32 {
        let recorded = self.versions.iter().map(|v| v.number);
        recorded.chain(self.book.claimed.keys().copied()).max().unwrap_or(0) + 1
    }

    /// Decisions that wait for the person.
    pub fn waiting(&self) -> impl Iterator<Item = &Decision> {
        self.decisions.iter().filter(|d| d.state == DecisionState::Waiting)
    }
}

impl TaskRecord {
    /// A planned task with nothing but its title.
    pub fn new(id: u32, title: &str, now_ms: f64) -> Self {
        Self {
            card: TaskCard {
                id,
                title: title.into(),
                line: String::new(),
                state: TaskState::Planned,
                size: TaskSize::Medium,
                priority: TaskPriority::Normal,
                order: id,
                next: false,
                people: Vec::new(),
                checks_total: 0,
                checks_passed: 0,
                checks_failed: 0,
                candidate: None,
                returns: 0,
                since_ms: now_ms,
                cost_usd: None,
                version: None,
                hold: None,
                after: Vec::new(),
                model: None,
                fresh: false,
                external: None,
                revision: 1,
                ticket: None,
                pull_request: None,
                mirror: None,
                update: None,
                waits_in: None,
                review: None,
                closed: None,
                own: None,
            },
            goal: String::new(),
            includes: Vec::new(),
            excludes: Vec::new(),
            person_judges: Vec::new(),
            may_touch: Vec::new(),
            must_not_touch: Vec::new(),
            checks: Vec::new(),
            checks_locked: false,
            candidates: Vec::new(),
            rounds: Vec::new(),
            links: Vec::new(),
            workspace: Workspace { state: WorkspaceState::None, path: None, branch: None, note: None, running: None },
            landing: None,
            ticket: None,
            ticket_lookup: None,
            no_ticket: None,
            ticket_read: None,
            seen_threads: Vec::new(),
            comments: Vec::new(),
            moves: vec![TaskMove { state: TaskState::Planned, at_ms: now_ms }],
            cleanup: None,
            created_ms: now_ms,
            started_ms: None,
            done_ms: None,
            attempts: 0,
            failed_restarts: 0,
            lease: None,
            step: None,
            steps: Vec::new(),
            spent_usd: None,
            finds: false,
            findings: None,
            trial: false,
            trees: BTreeMap::new(),
            visible: false,
            news: None,
            only_test_wrong: BTreeSet::new(),
            judged: false,
            conflict: None,
            silent_ms: None,
            uses: Vec::new(),
            machine: None,
            servers_off: BTreeSet::new(),
            review: None,
            closed_from: None,
            merged_seen: None,
            held: None,
            overview: None,
            sheet: None,
            moves_wanted: Vec::new(),
            not_secret: BTreeSet::new(),
            sheet_decided: BTreeMap::new(),
            workspace_ms: None,
            ticket_moves: Vec::new(),
            start_commit: None,
            left_patch: None,
        }
    }

    /// The newest candidate.
    pub fn candidate(&self) -> Option<&Candidate> {
        self.candidates.last()
    }

    pub fn holder(&self) -> Option<&str> {
        self.lease.as_ref().map(|l| l.member.as_str())
    }

    /// A card outside the team's flow, which nobody on the team takes: a Jira ticket the board only
    /// shows, other work of the person's own, or their review of somebody else's pull request.
    pub fn is_mirror(&self) -> bool {
        self.card.mirror.is_some() || self.card.own.is_some() || self.is_review()
    }

    pub fn is_review(&self) -> bool {
        self.review.is_some()
    }

    /// Done on the person's word, or merged outside the factory. Nothing recorded proves it, so it counts
    /// in no number of proven work.
    pub fn is_closed_on_word(&self) -> bool {
        self.card.closed.is_some()
    }

    /// The pull request that was merged outside the factory and closed it.
    pub fn merged_outside(&self) -> Option<&str> {
        self.card.closed.as_ref()?.merged.as_deref()
    }

    /// When the work on it was over, proven or not.
    pub fn ended_ms(&self) -> Option<f64> {
        self.done_ms.or_else(|| self.card.closed.as_ref().map(|c| c.at_ms))
    }

    /// Set aside: off the board until it is taken back.
    pub fn is_aside(&self) -> bool {
        self.card.hold.as_ref().is_some_and(|h| h.reason == HoldReason::SetAside)
    }
}
