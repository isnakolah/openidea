//! Who may do what.
//!
//! Every change passes [`check`] with the actor the host derived from the connection. What
//! depends on the state of one task (who holds it, which candidate) is decided where the action is
//! applied; the rules about paths and access are here too, so that the host's guards and the
//! engine never disagree.

use crate::model::*;
use crate::state::{Actor, State};
use globset::GlobBuilder;
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};

/// At this many waiting decisions ([`holding_starts`]) nothing new starts.
pub const MAX_WAITING: usize = 3;
/// The agreement itself: no candidate may change it and no access to it can be given.
pub const AGREEMENT: &str = ".openidea/factory";

/// Verbs that act outside the project or can't be taken back.
const PROTECTED_VERBS: &[&str] =
    &["publish", "release", "deploy", "sign", "send", "email", "pay", "buy", "purchase", "spend", "subscribe"];
/// Files that hold secrets, by name.
const SECRET_FILES: &[&str] =
    &["**/.env", "**/.env.*", "**/*.pem", "**/*.p12", "**/*.key", "**/id_rsa", "**/id_ed25519"];
/// Folders and files of a home that hold the keys to other places.
const KEYS: &[&str] = &[
    ".ssh",
    ".aws",
    ".azure",
    ".gnupg",
    ".kube",
    ".netrc",
    ".git-credentials",
    ".npmrc",
    ".pypirc",
    "Keychains",
    ".password-store",
    ".docker",
    ".credentials.json",
    "credentials.toml",
];
/// Words of a command that send, publish or sign in, whatever program they belong to.
const LEAVES: &[&str] = &[
    "publish",
    "push",
    "deploy",
    "login",
    "logout",
    "unpublish",
    "yank",
    "notarytool",
    "altool",
    "adduser",
    "send-email",
];
/// Programs that act on other computers, on secrets or on this machine as a whole.
const ACTS_OUTSIDE: &[&str] = &[
    "sudo",
    "doas",
    "su",
    "ssh",
    "scp",
    "sftp",
    "ftp",
    "telnet",
    "mail",
    "mailx",
    "sendmail",
    "osascript",
    "launchctl",
    "systemctl",
    "crontab",
    "security",
    "codesign",
    "productsign",
    "gpg",
    "op",
    "vercel",
    "netlify",
    "fly",
    "flyctl",
    "heroku",
    "aws",
    "gcloud",
    "az",
    "kubectl",
    "helm",
    "terraform",
    "pulumi",
    "stripe",
    "twilio",
    "gh",
    "glab",
];
/// Programs that start the one that is named after them.
const CARRIES: &[&str] =
    &["env", "xargs", "time", "nohup", "nice", "exec", "command", "npx", "bunx", "uvx", "caffeinate", "timeout"];
/// What the agents read before each session: whoever writes there steers them.
const STEERING: &[&str] = &[".claude", ".codex"];

pub(crate) fn denied(message: impl Into<String>) -> IdeError {
    IdeError::new(ErrorKind::PermissionDenied, message)
}

/// The steps of a new task in `repository`. `way`: what was asked for; else as the project's workflow says.
pub fn steps_for(state: &State, repository: Option<&str>, way: Option<TaskWay>) -> IdeResult<WorkSteps> {
    if crate::engine::by_pull_request(state, repository) {
        return match way {
            Some(TaskWay::Quick) => Err(IdeError::invalid(NONE_IS_QUICK)),
            _ => Ok(WorkSteps::default()),
        };
    }
    Ok(match way {
        Some(TaskWay::Quick) => WorkSteps::QUICK,
        Some(TaskWay::WithChecks) => WorkSteps::default(),
        None => state.delegation.steps,
    })
}

/// Whether a workflow can be followed: a Tester needs checks, and a quick task has no pull request.
pub fn workflow_holds(delegation: &Delegation) -> IdeResult<()> {
    if !delegation.steps.sound() {
        return Err(IdeError::invalid("A Tester goes through the checks, so the work needs checks too."));
    }
    if delegation.steps.is_quick() && matches!(delegation.landing, LandingMode::PullRequest { .. }) {
        return Err(IdeError::invalid(NONE_IS_QUICK));
    }
    Ok(())
}

const NONE_IS_QUICK: &str = "Each task needs a ticket here, so none is quick.";

/// A task without checks gets none by the way, and nobody but the factory hands on or lands a quick one.
fn without_checks(state: &State, actor: &Actor, action: &FactoryAction) -> IdeResult<()> {
    use FactoryAction as A;
    let (id, checks) = match action {
        A::EditTask { task, change, .. } if change.checks.as_ref().is_some_and(|k| !k.is_empty()) => (task, true),
        A::AddCriterion { task, .. } => (task, true),
        A::Assign { task, .. } | A::Land { task } => (task, false),
        _ => return Ok(()),
    };
    let Some(task) = state.tasks.get(id) else { return Ok(()) };
    if checks && !task.work_steps.checks {
        return Err(denied(format!("#{id} has no checks. The person looks at it before it lands.")));
    }
    if !checks && task.quick.is_some() && matches!(actor, Actor::Member { .. }) {
        return Err(denied(format!(
            "#{id} is quick: the factory gives it to a Builder, and the person decides about it."
        )));
    }
    Ok(())
}

/// Whether `actor` may ask for `action` at all.
pub fn check(state: &State, actor: &Actor, action: &FactoryAction) -> IdeResult<()> {
    use FactoryAction as A;
    if state.external == ExternalMode::Inspect && !matches!(action, A::DismissRecap | A::DismissResumed) {
        return Err(denied("Another tool runs this project. The board only shows it, so nothing can be changed here."));
    }
    in_its_parts(state, action)?;
    without_checks(state, actor, action)?;
    let role = match actor {
        Actor::Person => return check_person(action),
        Actor::Host => return check_host(action),
        Actor::Member { name, role } => {
            let member = state.member(name).filter(|m| m.state != MemberState::Gone);
            let Some(member) = member else {
                return Err(denied(format!("{name} is no longer on the team, so its result is not taken.")));
            };
            if member.role != *role {
                return Err(denied(format!("{name} is not a {}.", word(*role))));
            }
            *role
        }
    };
    let lead = role == Role::Lead;
    if let Some(task) = team_task(action).and_then(|id| state.tasks.get(&id)).filter(|t| t.is_mirror()) {
        let id = task.card.id;
        return Err(denied(if task.is_review() {
            format!("#{id} is the person's review of somebody else's pull request, not work for the team.")
        } else if task.card.own.is_some() {
            format!("#{id} is work of the person's own. Only they hand it to the team.")
        } else {
            format!("#{id} is a Jira ticket the person keeps. Only they hand it to the team.")
        }));
    }
    if state.paused && lead && waits_for_resume(state, action) {
        return Err(IdeError::unavailable(PAUSED));
    }
    match action {
        // Everyone on the team talks, picks up and reports what blocks them.
        A::Post { .. }
        | A::EditMessage { .. }
        | A::PickUp { .. }
        | A::PassOn { .. }
        | A::BlockDelivery { .. }
        | A::Tell { .. }
        | A::Stuck { .. }
        | A::AskAccess { .. }
        | A::DesignComment { .. }
        | A::DesignReply { .. }
        | A::CommentAnswer { .. }
        | A::CommentReport { .. } => Ok(()),
        A::CommentOnLine { .. } => only(
            matches!(role, Role::Lead | Role::Reviewer | Role::Architect),
            "Reviewers leave notes on lines. Say it in the task's conversation.",
        ),
        A::CommentCheck { .. } => only(lead, "The Lead reads what the person is about to post."),
        A::CommentThread { .. } => {
            only(lead || role == Role::Reviewer, "The Reviewer or the person settles a note on a line.")
        }
        // Links that only describe; what changes the order of work is the Lead's.
        A::Link { kind, .. } => match kind {
            LinkKind::Related | LinkKind::Duplicate | LinkKind::DiscoveredDuring | LinkKind::RegressionOf => Ok(()),
            _ => only(lead, "Only the Lead decides what waits for what."),
        },
        A::Take { .. } => only(
            !matches!(role, Role::Lead | Role::Reviewer | Role::Committer),
            "The Lead and Reviewers don't take tasks. Hand it to someone with a mention.",
        ),
        A::Handover { .. } => only(
            !matches!(role, Role::Lead | Role::Tester | Role::Reviewer | Role::Committer),
            "Only the member who built it hands a task over for testing.",
        ),
        A::Report { .. } => {
            only(role == Role::Tester, "Only a Tester can report checks. Nobody checks their own work.")
        }
        A::DraftReview { .. } => only(role == Role::Reviewer, "Only a Reviewer drafts the comments of a review."),

        A::AddTask { .. } | A::DesignMakeTask { .. } | A::DesignApprove { .. } => only(
            lead && state.delegation.lead_may_add_tasks,
            if lead {
                "The person adds tasks in this project. Describe it and ask them."
            } else {
                "Only the Lead adds tasks. Tell @Lead what you found."
            },
        ),
        A::EditTask { .. }
        | A::SetTaskRepository { .. }
        | A::OrderPlanned { .. }
        | A::SetAside { .. }
        | A::TakeBack { .. }
        // Only on the person's own message, which is looked at where it is carried out.
        | A::MarkDone { .. }
        | A::Reopen { .. }
        | A::Restart { .. }
        | A::Unlink { .. }
        | A::Assign { .. }
        | A::Land { .. }
        | A::AssignEdit { .. }
        | A::RecreateWorkspace { .. }
        | A::AnswerAccess { .. }
        | A::RevokeAccess { .. }
        | A::AskPerson { .. }
        | A::PassToTeam { .. }
        | A::RecordChange { .. }
        | A::ReplaceMember { .. }
        | A::SetModel { .. }
        | A::CleanUp { .. }
        | A::SendPins { .. }
        | A::ResolvePin { .. }
        | A::FinishGoal { .. }
        | A::Remember { .. }
        | A::StandupWrite { .. }
        | A::ReadRepositories { .. }
        | A::OverviewWrite { .. }
        | A::ProposeRule { .. }
        | A::ForgetLesson { .. }
        | A::DraftComment { .. }
        | A::LinkTicket { .. }
        | A::NoTicket { .. }
        | A::NoteTouches { .. } => only(lead, "Only the Lead decides this. Ask with @Lead."),
        A::WriteBrief { .. } => only(role == Role::Architect, "The Architect says which repositories a ticket needs."),
        A::SayWrongRepository { .. } => {
            only(role == Role::Builder, "Whoever builds a task says that it belongs in another repository.")
        }
        A::AddKnowledge { .. } => only(
            matches!(role, Role::Architect | Role::Builder | Role::Reviewer),
            "Whoever works in a repository writes down what is good to know about it. Tell them, or the person.",
        ),
        A::ReopenProposal { .. } => only(false, crate::retro::ONLY_THE_PERSON),
        A::AnswerProposal { .. } => only(false, crate::retro::ONLY_THE_PERSON),
        A::AddSpecialist { tools, .. } => {
            only(lead, "Only the Lead brings in someone new. Ask with @Lead.")?;
            only(
                state.delegation.lead_may_add_specialists,
                "The person decides about new members in this project. Ask with a decision.",
            )?;
            let known: Vec<&String> = state.team.iter().flat_map(|r| &r.tools).collect();
            let new: Vec<&str> =
                tools.iter().filter(|t| !known.is_empty() && !known.contains(t)).map(String::as_str).collect();
            only(
                new.is_empty(),
                &format!("Nobody on the team has these tools yet, so the person decides: {}.", new.join(", ")),
            )
        }
        A::AddCriterion { task, .. } => {
            only(lead, "Only the Lead or the person adds a check. Suggest it to @Lead.")?;
            let done = state.tasks.get(task).is_some_and(|t| t.card.state == TaskState::Done);
            only(!done, "The task is done. Add a task for what it still lacks.")
        }
        A::SetSkill { .. } | A::RollBackSkill { .. } => only(lead, "Only the Lead or the person chooses skills."),

        A::DesignPageAdd { .. }
        | A::DesignPageChange { .. }
        | A::DesignPageRemove { .. }
        | A::DesignPagesOrder { .. }
        | A::DesignGroups { .. }
        | A::DesignStory { .. }
        | A::DesignFramesMove { .. }
        | A::DesignFrameChange { .. }
        | A::DesignFrameRemove { .. }
        | A::DesignPutBack { .. }
        | A::DesignDraw { .. }
        | A::DesignHold { .. }
        | A::DesignOffer { .. }
        | A::DesignEntrySave { .. }
        | A::DesignEntryFrom { .. }
        | A::DesignAdd { .. }
        | A::DesignResolve { .. } => only(
            lead || role == Role::Designer,
            "Only a Designer or the Lead draws. Leave a comment on the design instead.",
        ),
        A::DesignTakeBack { .. } => only(false, "Only the person takes an approval back. Set the task aside instead."),
        A::DesignChoose { .. } | A::DesignMix { .. } => only(lead, "The Lead or the person chooses between designs."),
        A::DesignCompare { .. } => only(
            lead || matches!(role, Role::Tester | Role::Designer),
            "Only a Tester, a Designer or the Lead compares what was built with its design.",
        ),

        A::Pause { .. }
        | A::Resume
        | A::AskLead { .. }
        | A::AskInTask { .. }
        | A::AskAgain { .. }
        | A::StopAnswer { .. }
        | A::OverviewAsk { .. }
        | A::OverviewUndo { .. }
        | A::OverviewFirst { .. }
        | A::Decide { .. }
        | A::UndoChange { .. }
        | A::AnswerSuggestion { .. }
        | A::PutBack { .. }
        | A::AnswerRule { .. }
        | A::ReopenRule { .. }
        | A::RewordRule { .. }
        | A::UndoWording { .. }
        | A::GiveBackAccess { .. }
        | A::SetLimits { .. }
        | A::SetDelegation { .. }
        | A::SetTeam { .. }
        | A::SetKind { .. }
        | A::SetBranch { .. }
        | A::SetPlan { .. }
        | A::WaiveDefect { .. }
        | A::RunChecks { .. }
        | A::SetTaskServers { .. }
        | A::RestoreVersion { .. }
        | A::DismissRecap
        | A::DismissResumed
        | A::MarkSeen { .. }
        | A::StandupAsk { .. }
        | A::StandupRefresh { .. }
        | A::StandupForm { .. }
        | A::StandupForget { .. }
        | A::StandupRemoveNote { .. }
        | A::UpdateSkill { .. }
        | A::ChooseSkill { .. }
        | A::DesignAccept { .. }
        | A::DesignBuiltBySet { .. }
        | A::DesignSampleAdd { .. }
        | A::TakeMerge { .. }
        | A::HandToTeam { .. }
        | A::AddRepository { .. }
        | A::UnplaceTask { .. }
        | A::ApproveWork { .. }
        | A::EditTerms { .. }
        | A::RefuseWork { .. }
        | A::StopWork { .. }
        | A::StopReading
        | A::GoOnReading
        | A::CorrectRepository { .. }
        | A::CorrectConnection { .. }
        | A::LeaveOut { .. }
        | A::TakeIn { .. }
        | A::TakeOutKnowledge { .. }
        | A::KnowledgeSeen { .. }
        | A::UndoKnowledge { .. }
        | A::NoticeAnswered { .. }
        | A::ChangeBrief { .. }
        | A::ApproveBrief { .. }
        | A::PlanAgain { .. }
        | A::MoveTask { .. }
        | A::NeedsBoth { .. }
        | A::StayHere { .. }
        | A::MakeSubTaskAgain { .. }
        | A::TakeFromTeam { .. }
        | A::PutBackWork { .. }
        | A::AskAboutTicket { .. }
        | A::DropDraft { .. }
        | A::HoldMember { .. }
        | A::CommentReply { .. }
        | A::CommentWrite { .. }
        | A::CommentSend { .. }
        | A::CommentPost { .. }
        | A::CommentPostNow { .. }
        | A::CommentDiscard { .. }
        | A::CommentLike { .. }
        | A::CommentEdit { .. }
        | A::CommentDelete { .. } => {
            Err(denied("Only the person decides this. The Lead can ask them with a decision."))
        }
        // What goes into the project's history against the Committer's judgement, a secret above all.
        A::CommitInclude { .. }
        | A::CommitLeaveOut { .. }
        | A::CommitDiscard { .. }
        | A::CommitMoveToTask { .. }
        | A::CommitMessage { .. }
        | A::CommitNotSecret { .. }
        | A::CommitUndo { .. } => {
            Err(denied("Only the person decides what goes into a commit and what stays out. Tell them what it needs."))
        }
        // What stands on somebody else's pull request is the person's own word.
        A::StartReview { .. }
        | A::ReadReviewAgain { .. }
        | A::StopReview { .. }
        | A::EditFinding { .. }
        | A::AddFinding { .. }
        | A::SetReviewVote { .. }
        | A::SendReview { .. } => {
            Err(denied("Only the person writes on somebody else's pull request, and chooses what they send."))
        }
    }
}

/// What the Lead is told when it would change the board or start work during a pause.
pub const PAUSED: &str = "The factory is paused: this happens when you resume.";

/// While paused the Lead reads and answers. Whatever moves work or changes what the team goes by waits.
fn waits_for_resume(state: &State, action: &FactoryAction) -> bool {
    use FactoryAction as A;
    match action {
        // Room is made while a full disk is the reason for the pause.
        A::CleanUp { .. } => !state.book.limit_pause,
        A::Link { kind, .. } => !matches!(
            kind,
            LinkKind::Related | LinkKind::Duplicate | LinkKind::DiscoveredDuring | LinkKind::RegressionOf
        ),
        A::AddTask { .. }
        | A::EditTask { .. }
        | A::SetTaskRepository { .. }
        | A::ReadRepositories { .. }
        | A::OrderPlanned { .. }
        | A::SetAside { .. }
        | A::TakeBack { .. }
        | A::MarkDone { .. }
        | A::Reopen { .. }
        | A::Restart { .. }
        | A::Unlink { .. }
        | A::Assign { .. }
        | A::Land { .. }
        | A::AssignEdit { .. }
        | A::RecreateWorkspace { .. }
        | A::AnswerAccess { .. }
        | A::PassToTeam { .. }
        | A::ReplaceMember { .. }
        | A::SetModel { .. }
        | A::SendPins { .. }
        | A::ResolvePin { .. }
        | A::FinishGoal { .. }
        | A::Remember { .. }
        | A::ForgetLesson { .. }
        | A::LinkTicket { .. }
        | A::NoTicket { .. }
        | A::AddSpecialist { .. }
        | A::AddCriterion { .. }
        | A::SetSkill { .. }
        | A::RollBackSkill { .. }
        | A::DesignPageAdd { .. }
        | A::DesignPageChange { .. }
        | A::DesignPageRemove { .. }
        | A::DesignPagesOrder { .. }
        | A::DesignGroups { .. }
        | A::DesignFramesMove { .. }
        | A::DesignFrameChange { .. }
        | A::DesignFrameRemove { .. }
        | A::DesignPutBack { .. }
        | A::DesignDraw { .. }
        | A::DesignMakeTask { .. }
        | A::DesignStory { .. }
        | A::DesignApprove { .. }
        | A::DesignOffer { .. }
        | A::DesignEntrySave { .. }
        | A::DesignEntryFrom { .. }
        | A::DesignAdd { .. }
        | A::DesignChoose { .. }
        | A::DesignMix { .. } => true,
        _ => false,
    }
}

/// The task a member's action works on, where a Jira ticket the person keeps must be left alone.
fn team_task(action: &FactoryAction) -> Option<u32> {
    use FactoryAction as A;
    match action {
        A::Take { task }
        | A::Assign { task, .. }
        | A::EditTask { task, .. }
        | A::SetTaskRepository { task, .. }
        | A::SetAside { task, .. }
        | A::TakeBack { task }
        | A::Restart { task }
        | A::Land { task }
        | A::AddCriterion { task, .. }
        | A::Handover { task, .. }
        | A::Report { task, .. }
        | A::Stuck { task, .. }
        | A::PassToTeam { task, .. }
        | A::LinkTicket { task, .. }
        | A::NoTicket { task, .. }
        | A::RecreateWorkspace { task }
        | A::CommentOnLine { task, .. }
        | A::CommentAnswer { task, .. }
        | A::CommentReport { task, .. }
        | A::WriteBrief { task, .. }
        | A::SayWrongRepository { task, .. } => Some(*task),
        _ => None,
    }
}

/// A task that was divided is worked on in its parts: nobody takes it, and nothing is built, checked or
/// landed for it.
fn in_its_parts(state: &State, action: &FactoryAction) -> IdeResult<()> {
    use FactoryAction as A;
    let one = |id: &u32| {
        let divided = state.tasks.get(id).filter(|t| !t.parts.is_empty());
        divided.map_or(Ok(()), |t| {
            let key = t.ticket.as_ref().map(|t| &t.key).or(t.card.ticket.as_ref());
            let called = key.cloned().unwrap_or_else(|| format!("#{id}"));
            Err(IdeError::invalid(format!("{called} is worked on in its sub-tasks.")))
        })
    };
    match action {
        A::Take { task }
        | A::Assign { task, .. }
        | A::Restart { task }
        | A::Handover { task, .. }
        | A::Report { task, .. }
        | A::Stuck { task, .. }
        | A::Land { task }
        | A::TakeMerge { task }
        | A::RunChecks { task, .. }
        | A::RecreateWorkspace { task }
        | A::SetTaskRepository { task, .. }
        | A::UnplaceTask { task }
        | A::AddCriterion { task, .. }
        | A::SendPins { task, .. }
        | A::CommitInclude { task, .. }
        | A::CommitLeaveOut { task, .. }
        | A::CommitDiscard { task, .. }
        | A::CommitMoveToTask { task, .. }
        | A::CommitMessage { task, .. }
        | A::CommitNotSecret { task, .. }
        | A::CommitUndo { task, .. }
        | A::SayWrongRepository { task, .. }
        | A::MoveTask { task, .. }
        | A::NeedsBoth { task, .. }
        | A::StayHere { task } => one(task),
        A::MarkDone { tasks, .. } | A::Reopen { tasks, .. } => tasks.iter().try_for_each(one),
        _ => Ok(()),
    }
}

fn check_person(action: &FactoryAction) -> IdeResult<()> {
    use FactoryAction as A;
    match action {
        A::Report { .. } => {
            Err(denied("Only an independent Tester can pass a check, with a recorded run. Ask with @Tester."))
        }
        A::Take { .. } | A::Handover { .. } => {
            Err(denied("Members take and hand over tasks. Assign the task, or say what to change in its conversation."))
        }
        A::DraftReview { .. } => Err(denied("The Reviewer drafts. Add a comment of your own instead.")),
        A::PickUp { .. } | A::BlockDelivery { .. } => Err(denied("Only the member it is addressed to can do that.")),
        A::RecordChange { .. }
        | A::Tell { .. }
        | A::PassToTeam { .. }
        | A::StandupWrite { .. }
        | A::OverviewWrite { .. }
        | A::ProposeRule { .. }
        | A::DraftComment { .. }
        | A::LinkTicket { .. }
        | A::NoTicket { .. }
        | A::NoteTouches { .. } => Err(denied("This record is the Lead's.")),
        A::CommentOnLine { .. } | A::CommentAnswer { .. } | A::CommentCheck { .. } | A::CommentReport { .. } => {
            Err(denied("This is how the team answers. Reply to the comment instead."))
        }
        A::WriteBrief { .. } | A::SayWrongRepository { .. } => {
            Err(denied("This is how the team says it. Change the brief, or choose the repository."))
        }
        A::FinishGoal { .. } => {
            Err(denied("The Lead closes the goal with what proves it. Change the plan if you want something else."))
        }
        _ => Ok(()),
    }
}

fn check_host(action: &FactoryAction) -> IdeResult<()> {
    use FactoryAction as A;
    match action {
        A::Pause { .. }
        | A::Resume
        | A::Land { .. }
        | A::CleanUp { .. }
        | A::AskPerson { .. }
        | A::Post { .. }
        | A::RevokeAccess { .. }
        | A::RecreateWorkspace { .. }
        | A::SetAside { .. }
        // The Architect's brief, once the lines in it are looked up.
        | A::WriteBrief { .. }
        | A::Stuck { .. } => Ok(()),
        _ => Err(denied("The factory does not decide this by itself.")),
    }
}

fn only(allowed: bool, message: &str) -> IdeResult<()> {
    if allowed { Ok(()) } else { Err(denied(message)) }
}

pub(crate) fn word(role: Role) -> &'static str {
    match role {
        Role::Lead => "Lead",
        Role::Builder => "Builder",
        Role::Committer => "Committer",
        Role::Tester => "Tester",
        Role::Designer => "Designer",
        Role::Architect => "Architect",
        Role::Reviewer => "Reviewer",
        Role::Specialist => "Specialist",
    }
}

// ---------------------------------------------------------------------------------------------
// Paths

/// A project path with `/`, or `None` when it leaves the project.
pub fn plain_path(path: &str) -> Option<String> {
    let path = path.trim().replace('\\', "/");
    let path = path.strip_prefix("./").unwrap_or(&path);
    let outside = path.is_empty()
        || path.starts_with('/')
        || path.starts_with('~')
        || path.as_bytes().get(1) == Some(&b':')
        || path.split('/').any(|part| part == "..");
    (!outside).then(|| path.trim_end_matches('/').to_owned())
}

fn is_glob(pattern: &str) -> bool {
    pattern.contains(['*', '?', '[', '{'])
}

fn below(dir: &str, path: &str) -> bool {
    dir.is_empty() || path == dir || path.strip_prefix(dir).is_some_and(|rest| rest.starts_with('/'))
}

/// Whether `pattern` (a file, a folder or a glob) covers the file `path`.
pub fn covers(pattern: &str, path: &str) -> bool {
    let (Some(pattern), Some(path)) = (plain_path(pattern), plain_path(path)) else { return false };
    if !is_glob(&pattern) {
        return below(&pattern, &path);
    }
    GlobBuilder::new(&pattern).literal_separator(true).build().is_ok_and(|g| g.compile_matcher().is_match(&path))
}

/// The folder every match of a glob is in; the path itself when it is no glob.
fn stem(pattern: &str) -> String {
    match pattern.find(['*', '?', '[', '{']) {
        None => pattern.to_owned(),
        Some(at) => pattern[..at].rfind('/').map_or_else(String::new, |slash| pattern[..slash].to_owned()),
    }
}

/// Whether two patterns can name the same file. Errs towards yes.
pub fn overlap(a: &str, b: &str) -> bool {
    let (Some(a), Some(b)) = (plain_path(a), plain_path(b)) else { return false };
    match (is_glob(&a), is_glob(&b)) {
        (false, true) => covers(&b, &a) || below(&a, &stem(&b)) && !stem(&b).is_empty(),
        (true, false) => covers(&a, &b) || below(&b, &stem(&a)) && !stem(&a).is_empty(),
        _ => below(&stem(&a), &stem(&b)) || below(&stem(&b), &stem(&a)),
    }
}

/// Whether everything `inner` names is inside `outer`. Errs towards no.
pub fn within(inner: &str, outer: &str) -> bool {
    let (Some(inner), Some(outer)) = (plain_path(inner), plain_path(outer)) else { return false };
    if inner == outer || outer == "**" || !is_glob(&inner) && covers(&outer, &inner) {
        return true;
    }
    let whole = if is_glob(&outer) { outer.strip_suffix("/**").filter(|o| !is_glob(o)) } else { Some(outer.as_str()) };
    whole.is_some_and(|dir| below(dir, &stem(&inner)))
}

// ---------------------------------------------------------------------------------------------
// Access

/// Whether an action changes files.
pub fn is_edit(action: &str) -> bool {
    let first = first_word(action);
    matches!(first.as_str(), "edit" | "write" | "change" | "create" | "add" | "move" | "rename" | "delete" | "remove")
}

fn first_word(text: &str) -> String {
    text.trim().split(|c: char| !c.is_alphanumeric()).next().unwrap_or_default().to_lowercase()
}

/// Why an access always comes to the person; `None` when the Lead may answer it.
pub fn protected(state: &State, action: &str, target: &str) -> Option<String> {
    let path = plain_path(target);
    if let Some(path) = &path {
        if let Some(rule) = state.delegation.protected.iter().find(|p| overlap(p, path)) {
            return Some(format!("{rule} is protected"));
        }
        if SECRET_FILES.iter().any(|s| covers(s, path)) {
            return Some("it holds secrets".into());
        }
    }
    let verb = first_word(action);
    if PROTECTED_VERBS.contains(&verb.as_str()) {
        return Some(format!("“{}” always goes to the person", action.trim()));
    }
    if let Some(why) = outward(&verb, target) {
        return Some(why);
    }
    if matches!(verb.as_str(), "delete" | "remove") && !in_reach(state, target) {
        return Some("deleting for good always goes to the person".into());
    }
    let asked = format!("{action} {target}").to_lowercase();
    state
        .delegation
        .always_ask
        .iter()
        .map(|rule| rule.trim().to_lowercase())
        .find(|rule| !rule.is_empty() && (asked.contains(rule.as_str()) || asked.contains(rule.trim_end_matches('s'))))
        .map(|rule| format!("“{rule}” always goes to the person"))
}

/// What an access really does, whatever the asker called it: reading keys, or a command that leaves
/// this computer.
fn outward(verb: &str, target: &str) -> Option<String> {
    let keys = |text: &str| {
        let parts: Vec<&str> = text.split(['/', '\\']).collect();
        parts.iter().any(|part| KEYS.contains(part))
            || parts.windows(2).any(|w| w[0] == ".config" && matches!(w[1], "gh" | "gcloud" | "op"))
    };
    if verb == "read" {
        let named = target.trim_start_matches(['/', '~']);
        let secret = SECRET_FILES.iter().any(|s| covers(s, named));
        return (keys(target) || secret).then(|| "it holds secrets".into());
    }
    if verb != "run" {
        return None;
    }
    // What a shell is given in quotes may be a command too.
    for simple in target.split([';', '|', '&', '(', ')', '\'', '"', '`', '\n']) {
        let mut begins = true;
        for word in simple.split(|c: char| c.is_whitespace() || c == '=').filter(|w| !w.is_empty()) {
            let program = word.rsplit('/').next().unwrap_or(word);
            if LEAVES.contains(&word) || (begins && ACTS_OUTSIDE.contains(&program)) {
                return Some(format!("“{word}” acts outside this project"));
            }
            if keys(word) {
                return Some(format!("{word} holds secrets"));
            }
            // `env A=1 ssh …`, `xargs -n 1 ssh …`: the program is still to come.
            begins =
                begins && (CARRIES.contains(&program) || word.starts_with('-') || !word.contains(char::is_lowercase));
        }
    }
    None
}

fn in_reach(state: &State, target: &str) -> bool {
    state.delegation.may_change.iter().chain(&state.delegation.by_request).any(|p| within(target, p))
}

/// Whether the Lead may give this access: inside the delegation and nothing protected.
pub fn lead_may_grant(state: &State, action: &str, target: &str) -> IdeResult<()> {
    if let Some(why) = protected(state, action, target) {
        return Err(denied(format!("Only the person can allow this: {why}. Send it to them.")));
    }
    if is_edit(action) {
        let Some(path) = plain_path(target) else {
            return Err(denied(format!("{target} is outside the project.")));
        };
        if overlap(AGREEMENT, &path) {
            return Err(denied("Nobody edits the factory's own agreement."));
        }
        if !in_reach(state, &path) {
            return Err(denied(format!(
                "{path} is outside what the person handed to the Lead. Decline it, or send it to the person."
            )));
        }
    }
    Ok(())
}

/// What a member may do with one file of a task.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Access {
    /// Part of the task.
    Standing,
    /// Through this grant.
    Grant(String),
    /// Not without asking; why.
    Refused(String),
}

/// Whether `member` may write `path` for `task` now. The host's guards ask this before every
/// write; the engine asks it again for every file of a candidate.
pub fn may_write(state: &State, member: &str, task: u32, path: &str) -> Access {
    let Some(path) = plain_path(path) else { return Access::Refused(format!("{path} is outside the project")) };
    let Some(record) = state.tasks.get(&task) else { return Access::Refused(format!("There is no task #{task}")) };
    if covers(AGREEMENT, &path) {
        return Access::Refused("The factory's agreement is not part of any task".into());
    }
    if let Some(folder) = STEERING.iter().find(|folder| path.split('/').any(|part| part == **folder)) {
        return Access::Refused(format!("{folder} steers the agents themselves and is not part of any task"));
    }
    let person = |g: &Grant| g.answered_by.as_deref() == Some("You");
    let shut = protected(state, "edit", &path);
    let grant = state.grants.iter().find(|g| {
        g.task == task
            && g.state == GrantState::Active
            && is_edit(&g.action)
            && covers(&g.target, &path)
            // A folder may hold what only the person can open.
            && (shut.is_none() || person(g))
            // What the person allowed or was given for the task belongs to it; the rest to one member.
            && (g.by == member || person(g) || g.until == crate::engine::THIS_TASK)
    });
    if let Some(grant) = grant {
        return Access::Grant(grant.id.clone());
    }
    if let Some(why) = shut {
        return Access::Refused(format!("{path}: {why}"));
    }
    if let Some(rule) = record.must_not_touch.iter().find(|p| covers(p, &path)) {
        return Access::Refused(format!("#{task} must not touch {rule}"));
    }
    let own = &record.may_touch;
    let project = &state.delegation.may_change;
    let allowed = if own.is_empty() {
        // Nothing agreed for the task: the delegation decides, and what is given only on request
        // stays closed.
        (project.is_empty() || project.iter().any(|p| covers(p, &path)))
            && !state.delegation.by_request.iter().any(|p| covers(p, &path))
    } else {
        own.iter().any(|p| covers(p, &path))
    };
    if allowed { Access::Standing } else { Access::Refused(format!("{path} is not part of #{task}")) }
}

/// The waiting decisions that count towards [`MAX_WAITING`]. A brief holds up its own ticket only, and what a
/// quick task asks only that one.
pub fn holding_starts(state: &State) -> usize {
    state.waiting().filter(|d| d.kind != DecisionKind::Brief && !crate::engine::quick::asks(state, d)).count()
}

/// Whether the person already has as many decisions as they should.
pub fn starts_wait(state: &State) -> bool {
    holding_starts(state) >= MAX_WAITING
}

/// Why `member` can't check the newest candidate of a task; `None` when it is independent.
pub fn not_independent(state: &State, task: &crate::state::TaskRecord, member: &str) -> Option<String> {
    let label = state.label(member);
    if task.candidates.iter().any(|c| c.by == member) {
        return Some(format!("{label} built it"));
    }
    let edited =
        state.grants.iter().any(|g| g.task == task.card.id && g.by == member && g.used.is_some() && is_edit(&g.action));
    edited.then(|| format!("{label} changed files for it"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::tests::{lead, member, project};
    use crate::network::{ConnectionAnswer, Keep};

    #[test]
    fn a_command_is_judged_by_the_programs_it_starts() {
        for line in [
            "ssh host",
            "/usr/bin/ssh host",
            "npm test && gh pr create",
            "env TOKEN=1 aws s3 ls",
            "xargs -n 1 ssh",
            "sh -c 'sudo rm x'",
            "npm publish",
            "git push origin main",
            "cat ~/.ssh/id_rsa",
            "cat ~/.config/gh/hosts.yml",
        ] {
            assert!(outward("run", line).is_some(), "{line}");
        }
        for line in ["npm test", "cargo test -p mail", "grep -r op src", "cat src/gh/client.ts", "node scripts/fly.js"]
        {
            assert_eq!(outward("run", line), None, "{line}");
        }
        assert!(outward("read", ".env").is_some() && outward("read", "src/gcloud/a.ts").is_none());
    }

    fn state() -> State {
        let mut state = project(2, 2);
        state.delegation.may_change = vec!["src/checkout/**".into(), "tests/**".into()];
        state.delegation.by_request = vec!["src/layout/**".into()];
        state.delegation.protected = vec!["src/payments/rules/**".into()];
        state.delegation.always_ask = vec!["Publishing".into(), "Outside messages".into()];
        state
    }

    #[test]
    fn who_may_do_what() {
        let state = state();
        let tester = member(&state, "Tester-1");
        let builder = member(&state, "Builder-1");
        let lead = lead();
        let report = FactoryAction::Report {
            task: 1,
            candidate: "A".into(),
            results: vec![],
            note: String::new(),
            defects: vec![],
        };
        let handover = FactoryAction::Handover { task: 1, note: String::new(), tests: vec![], person: None };
        let limits = FactoryAction::SetLimits { limits: state.limits.clone() };
        let answer = FactoryAction::AnswerAccess {
            grant: "g".into(),
            revision: 1,
            answer: GrantAnswer::ApproveOnce,
            note: None,
        };
        let undo = FactoryAction::UndoChange { change: "c".into() };
        let kind = FactoryAction::SetKind { kind: "service".into() };
        let branch = FactoryAction::SetBranch { branch: "next".into() };
        let post = FactoryAction::Post { task: None, text: "x".into(), reply_to: None, proof: vec![], pin: None };
        let ask = FactoryAction::AskLead { text: "x".into(), about: None, proof: vec![] };
        let pass = FactoryAction::PassToTeam { task: 1, text: "@Builder x".into(), message: "m".into() };
        let decide = FactoryAction::Decide { decision: "d".into(), revision: 1, option: "keep".into(), note: None };
        let compare = FactoryAction::DesignCompare {
            page: "p".into(),
            picture: None,
            checked: None,
            differences: vec![],
            frames: vec![],
        };
        let accept = FactoryAction::DesignAccept { page: "p".into(), candidate: "A".into() };
        let built_by = FactoryAction::DesignBuiltBySet { by: DesignBuiltBy::Command, capture: Some("make".into()) };
        let sample = FactoryAction::DesignSampleAdd { spot: "orders/list/usual".into(), line: 1 };
        let draw = FactoryAction::DesignDraw { page: Box::default(), frames: vec![] };
        let build = FactoryAction::DesignMakeTask { page: "p".into(), size: None, again: false };
        let read = FactoryAction::ReadRepositories { ids: vec!["payments".into()], anew: false };
        let learned = FactoryAction::AddKnowledge { repository: "home".into(), text: "Amounts are in cents.".into() };
        // action, person, lead, builder, tester, host
        let table = [
            (&report, [false, false, false, true, false]),
            (&handover, [false, false, true, false, false]),
            (&limits, [true, false, false, false, false]),
            (&answer, [true, true, false, false, false]),
            (&undo, [true, false, false, false, false]),
            (&post, [true, true, true, true, true]),
            (&ask, [true, false, false, false, false]),
            (&pass, [false, true, false, false, false]),
            (&decide, [true, false, false, false, false]),
            (&compare, [true, true, false, true, false]),
            (&accept, [true, false, false, false, false]),
            (&built_by, [true, false, false, false, false]),
            (&sample, [true, false, false, false, false]),
            (&draw, [true, true, false, false, false]),
            (&build, [true, true, false, false, false]),
            (&read, [true, true, false, false, false]),
            (&learned, [true, false, true, false, false]),
            (&kind, [true, false, false, false, false]),
            (&branch, [true, false, false, false, false]),
        ];
        for (action, allowed) in table {
            for (actor, allowed) in [&Actor::Person, &lead, &builder, &tester, &Actor::Host].into_iter().zip(allowed) {
                assert_eq!(check(&state, actor, action).is_ok(), allowed, "{actor:?} {action:?}");
            }
        }
    }

    #[test]
    fn what_only_the_person_or_only_the_lead_may_do() {
        let state = state();
        let (lead, builder) = (lead(), member(&state, "Builder-1"));
        let (task, paths) = (1, vec!["appsettings.Development.json".to_owned()]);
        let person = [
            FactoryAction::CommitInclude { task, paths: paths.clone() },
            FactoryAction::CommitLeaveOut { task, paths: paths.clone() },
            FactoryAction::CommitDiscard { task, paths: paths.clone() },
            FactoryAction::CommitMoveToTask { task, paths },
            FactoryAction::CommitMessage { task, commit: "c".into(), message: "Refuse late orders".into() },
            FactoryAction::CommitNotSecret { task, path: ".env.test".into(), prints: vec!["p".into()] },
            FactoryAction::CommitUndo { task, undo: "m".into() },
            FactoryAction::AddRepository {
                source: RepositorySource::Address { url: "https://git.example.com/acme/payments".into() },
                name: None,
            },
            FactoryAction::ApproveWork {
                repository: "payments".into(),
                terms: state.first_terms("develop"),
                revision: 1,
            },
            FactoryAction::EditTerms {
                repository: "payments".into(),
                terms: state.first_terms("develop"),
                revision: 1,
                also: Vec::new(),
                undo: false,
            },
            FactoryAction::UnplaceTask { task },
            FactoryAction::RefuseWork { repository: "payments".into(), task: None },
            FactoryAction::StopWork { repository: "payments".into() },
            FactoryAction::StopReading,
            FactoryAction::GoOnReading,
            FactoryAction::CorrectRepository {
                repository: "payments".into(),
                what: Some("Takes payments".into()),
                owner: None,
            },
            FactoryAction::CorrectConnection {
                connection: "home>payments:endpoint:post-refunds".into(),
                answer: ConnectionAnswer::NotUsed,
            },
            FactoryAction::LeaveOut { repository: "payments".into() },
            FactoryAction::TakeIn { repository: "payments".into() },
            FactoryAction::TakeOutKnowledge { repository: "payments".into(), line: "g3".into() },
            FactoryAction::KnowledgeSeen { change: None },
            FactoryAction::UndoKnowledge { change: "c".into(), keep: Keep::Mine },
            FactoryAction::NoticeAnswered { notice: "repositories".into() },
            FactoryAction::OverviewAsk { task, text: String::new(), tone: Some(OverviewTone::Plainer) },
            FactoryAction::OverviewUndo { task },
            FactoryAction::OverviewFirst { task },
            FactoryAction::AskInTask { task, text: "Why?".into(), about: None, proof: vec![] },
            FactoryAction::CommentPostNow {
                task,
                source: TaskCommentSource::Jira,
                text: "Done".into(),
                reply_to: None,
            },
            FactoryAction::PutBackWork { task, work: "w".into() },
            FactoryAction::AnswerRule { proposal: "r".into(), accept: true },
            FactoryAction::ReopenRule { proposal: "r".into() },
            FactoryAction::AnswerProposal { proposal: "r/testers.2".into(), approve: true },
            FactoryAction::ReopenProposal { proposal: "r/testers.2".into() },
            FactoryAction::RewordRule { rule: "r".into(), text: "Say it in two sentences.".into() },
            FactoryAction::UndoWording { rule: "r".into() },
            FactoryAction::GiveBackAccess { grant: "g".into() },
            FactoryAction::ChangeBrief {
                task,
                repository: "payments".into(),
                change: crate::brief::BriefChange::Without,
                revision: 1,
            },
            FactoryAction::ApproveBrief {
                task,
                landing: crate::brief::LandingWay::InOrder,
                answers: std::collections::BTreeMap::new(),
                revision: 1,
            },
            FactoryAction::PlanAgain { task, not: Some("payments".into()) },
            FactoryAction::MoveTask { task, repository: "payments".into() },
            FactoryAction::NeedsBoth { task, repository: "payments".into() },
            FactoryAction::StayHere { task },
            FactoryAction::MakeSubTaskAgain { task },
        ];
        let line = OverviewLine { mark: OverviewMark::None, text: "Late orders are refused.".into() };
        let leads = [
            FactoryAction::OverviewWrite { task, lines: vec![line] },
            FactoryAction::ProposeRule {
                rule: None,
                name: "Short answers".into(),
                group: RuleGroup::Report,
                text: "Answer in two sentences.".into(),
                message: None,
            },
        ];
        let rows = person.iter().map(|a| (a, [true, false])).chain(leads.iter().map(|a| (a, [false, true])));
        for (action, [by_person, by_lead]) in rows {
            assert_eq!(check(&state, &Actor::Person, action).is_ok(), by_person, "the person: {action:?}");
            assert_eq!(check(&state, &lead, action).is_ok(), by_lead, "the Lead: {action:?}");
            assert!(check(&state, &builder, action).is_err(), "a Builder: {action:?}");
            assert!(check(&state, &Actor::Host, action).is_err(), "the factory: {action:?}");
        }
    }

    #[test]
    fn a_brief_comes_from_the_architect_and_a_wrong_repository_from_who_builds() {
        let mut state = state();
        (state.members[0].role, state.members[0].name) = (Role::Architect, "Architect".into());
        let brief = crate::brief::NewBrief {
            rows: vec![],
            questions: vec![],
            landing: crate::brief::LandingWay::InOrder,
            steps: vec![],
            why: None,
            read: 0,
            took_ms: 0.0,
        };
        let write = FactoryAction::WriteBrief { task: 1, brief };
        let wrong = FactoryAction::SayWrongRepository {
            task: 1,
            repository: "payments".into(),
            why: "The deposit is taken there".into(),
            evidence: vec![],
        };
        let (architect, builder) = (member(&state, "Architect"), member(&state, "Builder-1"));
        for (actor, writes, says) in [
            (&Actor::Person, false, false),
            (&architect, true, false),
            (&builder, false, true),
            (&member(&state, "Tester-1"), false, false),
            (&Actor::Host, true, false),
        ] {
            assert_eq!(check(&state, actor, &write).is_ok(), writes, "{actor:?}");
            assert_eq!(check(&state, actor, &wrong).is_ok(), says, "{actor:?}");
        }
    }

    #[test]
    fn a_task_that_was_divided_is_worked_on_in_its_parts() {
        let mut state = state();
        let mut task = crate::state::TaskRecord::new(1, "Deposits", 0.0);
        task.card.ticket = Some("ORD-820".into());
        task.parts = vec![2, 3];
        state.tasks.insert(1, task);
        for action in [
            FactoryAction::Assign { task: 1, member: "Builder-1".into() },
            FactoryAction::SetTaskRepository { task: 1, repository: "payments".into() },
            FactoryAction::Land { task: 1 },
            FactoryAction::MarkDone { tasks: vec![1], message: None },
        ] {
            let said = check(&state, &Actor::Person, &action).unwrap_err().message;
            assert_eq!(said, "ORD-820 is worked on in its sub-tasks.", "{action:?}");
        }
    }

    #[test]
    fn the_team_leaves_the_persons_own_work_alone() {
        let mut state = state();
        let mut task = crate::state::TaskRecord::new(1, "Card deposits", 0.0);
        task.card.own = Some(OwnWork {
            kind: OwnWorkKind::Branch,
            label: "card-deposits".into(),
            branch: Some("card-deposits".into()),
            commit: Some("c".into()),
            commits: 6,
            uncommitted: 0,
            last_ms: None,
            session: None,
            agent: None,
            pull_request: None,
            url: None,
            threads: 0,
            author: None,
            asks_review: false,
        });
        state.tasks.insert(1, task);
        let assign = FactoryAction::Assign { task: 1, member: "Builder-1".into() };
        assert_eq!(
            check(&state, &lead(), &assign).unwrap_err().message,
            "#1 is work of the person's own. Only they hand it to the team."
        );
        let hand = FactoryAction::HandToTeam { task: 1, repository: None };
        assert!(check(&state, &lead(), &hand).is_err() && check(&state, &Actor::Person, &hand).is_ok());
    }

    #[test]
    fn a_role_comes_from_the_roster_not_from_the_caller() {
        let mut state = state();
        let hat = Actor::Member { name: "Builder-1".into(), role: Role::Tester };
        let report = FactoryAction::Report {
            task: 1,
            candidate: "A".into(),
            results: vec![],
            note: String::new(),
            defects: vec![],
        };
        assert!(check(&state, &hat, &report).is_err());
        let gone = member(&state, "Tester-1");
        state.member_mut("Tester-1").unwrap().state = MemberState::Gone;
        assert!(check(&state, &gone, &report).is_err());
    }

    #[test]
    fn a_board_that_only_shows_another_tool_changes_nothing() {
        let mut state = state();
        state.external = ExternalMode::Inspect;
        assert!(check(&state, &Actor::Person, &FactoryAction::Resume).is_err());
        assert!(check(&state, &Actor::Person, &FactoryAction::DismissRecap).is_ok());
    }

    #[test]
    fn a_specialist_with_new_tools_is_the_persons_decision() {
        let mut state = state();
        state.team[0].tools = vec!["Read".into(), "Browser".into()];
        let add = |tool: &str| FactoryAction::AddSpecialist {
            name: "Accessibility".into(),
            responsibility: "Keyboard use".into(),
            tools: vec![tool.into()],
        };
        assert!(check(&state, &lead(), &add("Browser")).is_ok());
        assert!(check(&state, &lead(), &add("Payments")).is_err());
        assert!(check(&state, &Actor::Person, &add("Payments")).is_ok());
    }

    #[test]
    fn paths() {
        assert!(covers("src/checkout/**", "src/checkout/a/b.ts"));
        assert!(covers("src/checkout", "src/checkout/a.ts"));
        assert!(!covers("src/check", "src/checkout/a.ts"));
        assert!(!covers("src/*.ts", "src/a/b.ts"));
        assert!(!covers("**", "../outside"));
        assert!(!covers("**", "/etc/passwd"));
        assert!(overlap("src/**", "src/checkout/a.ts"));
        assert!(overlap("src/checkout/**", "src"));
        assert!(!overlap("src/checkout/**", "src/layout/**"));
        assert!(within("src/layout/a.ts", "src/layout/**"));
        assert!(within("src/layout/x/**", "src/layout/**"));
        assert!(!within("src/**", "src/layout/**"));
    }

    #[test]
    fn what_the_lead_may_grant() {
        let state = state();
        for (action, target, allowed) in [
            ("Edit", "src/layout/inset.ts", true),
            ("Edit", "src/checkout/a.ts", true),
            ("Edit", "src/payments/charge.ts", false),
            ("Edit", "src/payments/rules/hold.ts", false),
            ("Edit", "src/**", false),
            ("Edit", "../other/a.ts", false),
            ("Edit", ".openidea/factory/checks.lock", false),
            ("Read", "src/payments/charge.ts", true),
            ("Read", "config/.env", false),
            ("Start a browser", "slow-connection runs", true),
            ("Publish", "the site", false),
            ("Send", "an email to a guest", false),
            ("Delete", "the staging database", false),
            ("Delete", "src/checkout/old.ts", true),
        ] {
            assert_eq!(lead_may_grant(&state, action, target).is_ok(), allowed, "{action} {target}");
        }
    }

    #[test]
    fn what_a_builder_may_write() {
        let mut state = state();
        let mut task = crate::state::TaskRecord::new(1, "Checkout", 0.0);
        task.may_touch = vec!["src/checkout/**".into()];
        state.tasks.insert(1, task);
        assert_eq!(may_write(&state, "Builder-1", 1, "src/checkout/a.ts"), Access::Standing);
        assert!(matches!(may_write(&state, "Builder-1", 1, "src/layout/a.ts"), Access::Refused(_)));
        assert!(matches!(may_write(&state, "Builder-1", 1, ".openidea/factory/plan.md"), Access::Refused(_)));
        state.grants.push(Grant {
            id: "g".into(),
            task: 1,
            by: "Builder-1".into(),
            action: "Edit".into(),
            target: "src/layout/a.ts".into(),
            why: String::new(),
            until: String::new(),
            state: GrantState::Active,
            asked_ms: 0.0,
            answered_ms: None,
            ended_ms: None,
            answered_by: Some("Lead".into()),
            note: None,
            used: None,
            revision: 1,
        });
        assert_eq!(may_write(&state, "Builder-1", 1, "src/layout/a.ts"), Access::Grant("g".into()));
        assert!(matches!(may_write(&state, "Builder-2", 1, "src/layout/a.ts"), Access::Refused(_)));
        state.grants[0].state = GrantState::Ended;
        assert!(matches!(may_write(&state, "Builder-1", 1, "src/layout/a.ts"), Access::Refused(_)));
    }
}
